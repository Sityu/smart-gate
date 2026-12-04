import { DurableObject } from 'cloudflare:workers';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { randomToken, tokenHash } from '../auth/secrets';
import { isRegistration, isAuthentication } from '../auth/webauthn-response';

export type AuthReply = {
  status: number;
  body: unknown;
  session?: string;
  ceremony?: string;
};
type Invitation = {
  hash: string;
  user_id: string;
  email: string;
  expires: number;
};
type Ceremony = {
  kind: string;
  challenge: string;
  invite_hash: string | null;
  expires: number;
};
type Credential = {
  id: string;
  user_id: string;
  public_key: string;
  counter: number;
};
export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  canReadGate: boolean;
  canControlGate: boolean;
  canViewGateDetails: boolean;
};
const failure = (status: number, error: string): AuthReply => ({
  status,
  body: { error },
});
const emailAddress = (value: unknown) =>
  typeof value === 'string' &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ? value.trim().toLowerCase()
    : null;

const displayName = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const name = value.trim().normalize('NFC');
  return name.length > 0 &&
    name.length <= 80 &&
    ![...name].some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
    ? name
    : null;
};

// One coordination unit for this household: invitation redemption and credential
// uniqueness must be atomic. Never share this object across unrelated households.
export class HouseholdAuth extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, can_read_gate INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS credentials (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, public_key TEXT NOT NULL, counter INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invitations (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ceremonies (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, challenge TEXT NOT NULL, invite_hash TEXT, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
    `);
    // Existing grants belong to the same logical gate. Preserve them when
    // removing the original mock-specific schema names; no new grant is added.
    this.ctx.storage.transactionSync(() => {
      const columns = this.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .map((column) => column.name);
      if (columns.includes('can_read_mock'))
        this.sql.exec(
          'ALTER TABLE users RENAME COLUMN can_read_mock TO can_read_gate',
        );
      if (columns.includes('can_control_mock'))
        this.sql.exec(
          'ALTER TABLE users RENAME COLUMN can_control_mock TO can_control_gate',
        );
    });
    if (
      !this.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .some((column) => column.name === 'can_control_gate')
    )
      this.sql.exec(
        'ALTER TABLE users ADD COLUMN can_control_gate INTEGER NOT NULL DEFAULT 0',
      );
    if (
      !this.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .some((column) => column.name === 'can_view_gate_details')
    )
      this.sql.exec(
        'ALTER TABLE users ADD COLUMN can_view_gate_details INTEGER NOT NULL DEFAULT 0',
      );
    if (
      !this.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .some((column) => column.name === 'name')
    )
      this.sql.exec('ALTER TABLE users ADD COLUMN name TEXT');
  }
  private cleanup() {
    for (const table of ['invitations', 'ceremonies', 'sessions', 'attempts'])
      this.sql.exec(`DELETE FROM ${table} WHERE expires <= ?`, Date.now());
  }
  async allowAttempt(client: string) {
    const key = await tokenHash(client);
    this.cleanup();
    for (const bucket of ['household', key]) {
      const limit = bucket === 'household' ? 120 : 30;
      this.sql.exec(
        'INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count = count + 1',
        bucket,
        Date.now() + 60000,
      );
      if (
        this.sql
          .exec<{ count: number }>(
            'SELECT count FROM attempts WHERE key = ?',
            bucket,
          )
          .one().count > limit
      )
        return false;
    }
    return true;
  }
  async invite(value: unknown): Promise<AuthReply> {
    const email = emailAddress(value);
    if (!email) return failure(400, 'INVALID_EMAIL');
    this.cleanup();
    if (
      this.sql.exec('SELECT id FROM users WHERE email = ?', email).toArray()
        .length
    )
      return failure(409, 'ALREADY_ENROLLED');
    const token = randomToken();
    const hash = await tokenHash(token);
    const expires = Date.now() + 86400000;
    // Reissue invalidates the previous invitation for this email.
    this.sql.exec(
      'INSERT INTO invitations VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET hash=excluded.hash,user_id=excluded.user_id,expires=excluded.expires',
      hash,
      crypto.randomUUID(),
      email,
      expires,
    );
    return {
      status: 201,
      body: { token, expiresAt: new Date(expires).toISOString() },
    };
  }
  revoke(value: unknown): AuthReply {
    const email = emailAddress(value);
    if (!email) return failure(400, 'INVALID_EMAIL');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('UPDATE users SET revoked=1 WHERE email=?', email);
      this.sql.exec(
        'DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email=?)',
        email,
      );
      this.sql.exec('DELETE FROM invitations WHERE email=?', email);
    });
    return { status: 200, body: { revoked: true } };
  }
  setGateControl(value: unknown, enabled: unknown): AuthReply {
    const email = emailAddress(value);
    if (!email || typeof enabled !== 'boolean')
      return failure(400, 'INVALID_REQUEST');
    const changed = this.sql
      .exec(
        'UPDATE users SET can_control_gate=? WHERE email=? AND revoked=0 RETURNING id',
        enabled ? 1 : 0,
        email,
      )
      .toArray();
    if (!changed.length) return failure(404, 'USER_NOT_FOUND');
    return { status: 200, body: { canControlGate: enabled } };
  }
  setGateDetails(value: unknown, enabled: unknown): AuthReply {
    const email = emailAddress(value);
    if (!email || typeof enabled !== 'boolean')
      return failure(400, 'INVALID_REQUEST');
    const changed = this.sql
      .exec(
        'UPDATE users SET can_view_gate_details=? WHERE email=? AND revoked=0 RETURNING id',
        enabled ? 1 : 0,
        email,
      )
      .toArray();
    if (!changed.length) return failure(404, 'USER_NOT_FOUND');
    return { status: 200, body: { canViewGateDetails: enabled } };
  }
  canControlGate(userId: string): boolean {
    const user = this.user(userId);
    return !!user?.canReadGate && user.canControlGate;
  }
  private invitation(hash: string) {
    return this.sql
      .exec<Invitation>(
        'SELECT * FROM invitations WHERE hash=? AND expires>?',
        hash,
        Date.now(),
      )
      .toArray()[0];
  }
  async registrationOptions(token: string): Promise<AuthReply> {
    const inviteHash = await tokenHash(token);
    const invite = this.invitation(inviteHash);
    if (!invite) return failure(403, 'INVITATION_INVALID');
    const options = await generateRegistrationOptions({
      rpName: 'smartGate',
      rpID: new URL(this.env.APP_ORIGIN).hostname,
      userName: invite.email,
      userID: new Uint8Array(new TextEncoder().encode(invite.user_id)),
      attestationType: 'none',
      supportedAlgorithmIDs: [-7, -257],
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
      preferredAuthenticatorType: 'localDevice',
    });
    return this.challenge('register', options.challenge, options, inviteHash);
  }
  async loginOptions(): Promise<AuthReply> {
    const options = await generateAuthenticationOptions({
      rpID: new URL(this.env.APP_ORIGIN).hostname,
      userVerification: 'required',
      allowCredentials: [],
    });
    return this.challenge('login', options.challenge, options, null);
  }
  private async challenge(
    kind: string,
    challenge: string,
    options: unknown,
    inviteHash: string | null,
  ): Promise<AuthReply> {
    const ceremony = randomToken();
    const hash = await tokenHash(ceremony);
    this.cleanup();
    if (
      this.sql
        .exec<{ count: number }>('SELECT count(*) AS count FROM ceremonies')
        .one().count >= 100
    )
      return failure(429, 'AUTH_BUSY');
    this.sql.exec(
      'INSERT INTO ceremonies VALUES (?,?,?,?,?)',
      hash,
      kind,
      challenge,
      inviteHash,
      Date.now() + 300000,
    );
    return { status: 200, body: options, ceremony };
  }
  private async takeChallenge(token: string, kind: string) {
    const hash = await tokenHash(token);
    const row = this.sql
      .exec<Ceremony>(
        'DELETE FROM ceremonies WHERE hash=? RETURNING kind,challenge,invite_hash,expires',
        hash,
      )
      .toArray()[0];
    return row && row.kind === kind && row.expires > Date.now() ? row : null;
  }
  async register(
    token: string,
    response: unknown,
    suppliedName?: unknown,
  ): Promise<AuthReply> {
    const name = displayName(suppliedName);
    if (suppliedName !== undefined && suppliedName !== '' && !name)
      return failure(400, 'INVALID_NAME');
    const challenge = await this.takeChallenge(token, 'register');
    const invitation = challenge?.invite_hash
      ? this.invitation(challenge.invite_hash)
      : null;
    if (!challenge || !invitation || !isRegistration(response))
      return failure(401, 'AUTH_FAILED');
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: this.env.APP_ORIGIN,
        expectedRPID: new URL(this.env.APP_ORIGIN).hostname,
        requireUserVerification: true,
        supportedAlgorithmIDs: [-7, -257],
      });
    } catch {
      return failure(401, 'AUTH_FAILED');
    }
    if (!verification.verified) return failure(401, 'AUTH_FAILED');
    const credential = verification.registrationInfo.credential;
    const session = randomToken();
    const sessionHash = await tokenHash(session);
    // Recheck after asynchronous verification: only one registration may redeem
    // an invitation, and revocation/reissue must win over an in-flight ceremony.
    const accepted = this.ctx.storage.transactionSync(() => {
      if (
        !this.invitation(invitation.hash) ||
        this.sql
          .exec('SELECT id FROM credentials WHERE id=?', credential.id)
          .toArray().length ||
        this.sql
          .exec('SELECT id FROM users WHERE email=?', invitation.email)
          .toArray().length
      )
        return false;
      this.sql.exec(
        'INSERT INTO users (id,email,name) VALUES (?,?,?)',
        invitation.user_id,
        invitation.email,
        name,
      );
      this.sql.exec(
        'INSERT INTO credentials VALUES (?,?,?,?)',
        credential.id,
        invitation.user_id,
        isoBase64URL.fromBuffer(credential.publicKey),
        credential.counter,
      );
      this.sql.exec('DELETE FROM invitations WHERE hash=?', invitation.hash);
      this.saveSession(sessionHash, invitation.user_id);
      return true;
    });
    return accepted
      ? { status: 200, body: { authenticated: true }, session }
      : failure(401, 'AUTH_FAILED');
  }
  async login(token: string, response: unknown): Promise<AuthReply> {
    const challenge = await this.takeChallenge(token, 'login');
    if (!challenge || !isAuthentication(response))
      return failure(401, 'AUTH_FAILED');
    const credential = this.sql
      .exec<Credential>('SELECT * FROM credentials WHERE id=?', response.id)
      .toArray()[0];
    if (!credential) return failure(401, 'AUTH_FAILED');
    if (
      response.response?.userHandle !==
      isoBase64URL.fromBuffer(
        new Uint8Array(new TextEncoder().encode(credential.user_id)),
      )
    )
      return failure(401, 'AUTH_FAILED');
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: this.env.APP_ORIGIN,
        expectedRPID: new URL(this.env.APP_ORIGIN).hostname,
        requireUserVerification: true,
        credential: {
          id: credential.id,
          publicKey: isoBase64URL.toBuffer(credential.public_key),
          counter: credential.counter,
        },
      });
    } catch {
      return failure(401, 'AUTH_FAILED');
    }
    if (!verification.verified) return failure(401, 'AUTH_FAILED');
    const session = randomToken();
    const sessionHash = await tokenHash(session);
    const accepted = this.ctx.storage.transactionSync(() => {
      if (!this.user(credential.user_id)) return false;
      const current = this.sql
        .exec<Credential>('SELECT * FROM credentials WHERE id=?', credential.id)
        .one();
      const next = verification.authenticationInfo.newCounter;
      if ((current.counter > 0 || next > 0) && next <= current.counter)
        return false;
      this.sql.exec(
        'UPDATE credentials SET counter=? WHERE id=?',
        next,
        credential.id,
      );
      this.saveSession(sessionHash, credential.user_id);
      return true;
    });
    return accepted
      ? { status: 200, body: { authenticated: true }, session }
      : failure(401, 'AUTH_FAILED');
  }
  private saveSession(hash: string, userId: string) {
    this.cleanup();
    // Bound active sessions per household member.
    this.sql.exec(
      'DELETE FROM sessions WHERE hash IN (SELECT hash FROM sessions WHERE user_id=? ORDER BY expires DESC LIMIT -1 OFFSET 9)',
      userId,
    );
    this.sql.exec(
      'INSERT INTO sessions VALUES (?,?,?)',
      hash,
      userId,
      Date.now() + 43200000,
    );
  }
  private user(id: string): SessionUser | null {
    const row = this.sql
      .exec<{
        id: string;
        email: string;
        name: string | null;
        can_read_gate: number;
        can_control_gate: number;
        can_view_gate_details: number;
      }>(
        'SELECT id,email,name,can_read_gate,can_control_gate,can_view_gate_details FROM users WHERE id=? AND revoked=0',
        id,
      )
      .toArray()[0];
    return row
      ? {
          id: row.id,
          email: row.email,
          name: row.name,
          canReadGate: row.can_read_gate === 1,
          canControlGate: row.can_control_gate === 1,
          canViewGateDetails: row.can_view_gate_details === 1,
        }
      : null;
  }
  async updateProfile(token: string, value: unknown): Promise<AuthReply> {
    const user = await this.session(token);
    if (!user) return failure(401, 'UNAUTHORIZED');
    const name = displayName(value);
    if (!name) return failure(400, 'INVALID_NAME');
    this.sql.exec(
      'UPDATE users SET name=? WHERE id=? AND revoked=0',
      name,
      user.id,
    );
    return { status: 200, body: { name } };
  }
  nameForUser(id: string): string | null {
    return (
      this.sql
        .exec<{ name: string | null }>('SELECT name FROM users WHERE id=?', id)
        .toArray()[0]?.name ?? null
    );
  }
  async session(token: string): Promise<SessionUser | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const hash = await tokenHash(token);
    const row = this.sql
      .exec<{ user_id: string }>(
        'SELECT user_id FROM sessions WHERE hash=? AND expires>?',
        hash,
        Date.now(),
      )
      .toArray()[0];
    return row ? this.user(row.user_id) : null;
  }
  async logout(token: string): Promise<AuthReply> {
    this.sql.exec('DELETE FROM sessions WHERE hash=?', await tokenHash(token));
    return { status: 200, body: { authenticated: false }, session: '' };
  }
}
