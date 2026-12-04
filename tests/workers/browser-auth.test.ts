import { exports, env } from 'cloudflare:workers';
import { reset, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';
import { passkey } from '../helpers/passkey';

const admin = '3'.repeat(64);
const email = 'invited@example.invalid';
function call(
  path: string,
  body?: unknown,
  cookie?: string,
  administrator = false,
  origin = 'https://example.com',
) {
  const headers = new Headers();
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    headers.set('Origin', origin);
  }
  if (cookie) headers.set('Cookie', cookie);
  if (administrator) headers.set('Authorization', `Bearer ${admin}`);
  return exports.default.fetch(`https://example.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const cookie = (response: Response) =>
  response.headers.get('Set-Cookie')!.split(';')[0];
async function invite() {
  const response = await call(
    '/api/v1/admin/invites',
    { email },
    undefined,
    true,
  );
  expect(response.status).toBe(201);
  return (await response.json<{ token: string }>()).token;
}
async function enroll(name?: string) {
  const token = await invite();
  const response = await call('/api/v1/auth/register/options', { token });
  expect(response.status).toBe(200);
  const options = await response.json<{
    challenge: string;
    user: { id: string };
    authenticatorSelection: unknown;
  }>();
  const key = await passkey();
  const proof = await key.registration(options.challenge);
  const done = await call(
    '/api/v1/auth/register/verify',
    { ...proof, name },
    cookie(response),
  );
  expect(done.status).toBe(200);
  return {
    key,
    token,
    userHandle: options.user.id,
    session: cookie(done),
    done,
  };
}
afterEach(reset);

it('requires a private administrator credential for invitations and denies public enrollment', async () => {
  expect((await call('/api/v1/admin/invites', { email })).status).toBe(401);
  expect(
    (await call('/api/v1/auth/register/options', { token: '0'.repeat(64) }))
      .status,
  ).toBe(403);
  expect((await call('/api/v1/me')).status).toBe(401);
});
it('enrolls only an invited address with a verified passkey, then exposes identity and read-only permission', async () => {
  const { session, token, done } = await enroll();
  expect(done.headers.get('Set-Cookie')).toMatch(/HttpOnly/);
  expect(done.headers.get('Set-Cookie')).toMatch(/Secure/);
  expect(done.headers.get('Set-Cookie')).toMatch(/SameSite=Strict/);
  const me = await call('/api/v1/me', undefined, session);
  expect(await me.json()).toMatchObject({
    user: { email, name: null },
    gates: [{ id: 'mock', permissions: ['read'] }],
  });
  expect(me.headers.get('Cache-Control')).toBe('no-store');
  const status = await call('/api/v1/gates/mock/status', undefined, session);
  expect(status.status).toBe(503);
  expect(await status.json()).toEqual({ error: 'DEVICE_OFFLINE' });
  expect((await call('/api/v1/auth/register/options', { token })).status).toBe(
    403,
  );
  expect((await call('/api/v1/gates/mock/trigger', {}, session)).status).toBe(
    403,
  );
});
it.each(['https://evil.invalid', 'null'])(
  'rejects cross-origin enrollment before issuing a challenge: %s',
  async (origin) => {
    const token = await invite();
    expect(
      (
        await call(
          '/api/v1/auth/register/options',
          { token },
          undefined,
          false,
          origin,
        )
      ).status,
    ).toBe(403);
  },
);
it.each([
  ['wrong-origin', true],
  ['unverified', false],
] as const)(
  'rejects invalid registration %s and consumes the ceremony',
  async (kind, verified) => {
    const token = await invite();
    const response = await call('/api/v1/auth/register/options', { token });
    const { challenge } = await response.json<{ challenge: string }>();
    const key = await passkey();
    expect(
      (
        await call(
          '/api/v1/auth/register/verify',
          await key.registration(
            challenge,
            kind === 'wrong-origin'
              ? 'https://evil.invalid'
              : 'https://example.com',
            verified,
          ),
          cookie(response),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await call(
          '/api/v1/auth/register/verify',
          await key.registration(challenge),
          cookie(response),
        )
      ).status,
    ).toBe(401);
  },
);
it('signs in with a real passkey signature, rejects replay, and revokes the session on logout', async () => {
  const { key, userHandle, session } = await enroll();
  await call('/api/v1/auth/logout', {}, session);
  expect((await call('/api/v1/me', undefined, session)).status).toBe(401);
  const response = await call('/api/v1/auth/login/options', {});
  const { challenge } = await response.json<{ challenge: string }>();
  const proof = await key.authentication(challenge, userHandle);
  const signedIn = await call(
    '/api/v1/auth/login/verify',
    proof,
    cookie(response),
  );
  expect(signedIn.status).toBe(200);
  expect((await call('/api/v1/me', undefined, cookie(signedIn))).status).toBe(
    200,
  );
  expect(
    (await call('/api/v1/auth/login/verify', proof, cookie(response))).status,
  ).toBe(401);
  await call('/api/v1/admin/revoke', { email }, undefined, true);
  expect((await call('/api/v1/me', undefined, cookie(signedIn))).status).toBe(
    401,
  );
});

it('rejects bare administrator tokens and does not accept a session cookie as administration', async () => {
  const response = await exports.default.fetch(
    'https://example.com/api/v1/admin/invites',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: admin },
      body: JSON.stringify({ email }),
    },
  );
  expect(response.status).toBe(401);
});
it('requires user verification and the registered private key at sign-in', async () => {
  const { key, userHandle } = await enroll();
  for (const mode of [
    'unverified',
    'tampered',
    'wrong-origin',
    'wrong-handle',
  ]) {
    const begin = await call('/api/v1/auth/login/options', {});
    const { challenge } = await begin.json<{ challenge: string }>();
    const proof = await key.authentication(
      challenge,
      mode === 'wrong-handle' ? 'wrong' : userHandle,
      mode === 'wrong-origin' ? 'https://evil.invalid' : 'https://example.com',
      mode !== 'unverified',
    );
    if (mode === 'tampered') proof.response.signature = 'AAAA';
    expect(
      (await call('/api/v1/auth/login/verify', proof, cookie(begin))).status,
    ).toBe(401);
  }
});
it('requires a browser-bound ceremony cookie and never authorizes malformed proofs', async () => {
  const token = await invite();
  const begin = await call('/api/v1/auth/register/options', { token });
  const { challenge } = await begin.json<{ challenge: string }>();
  const key = await passkey();
  expect(
    (
      await call(
        '/api/v1/auth/register/verify',
        await key.registration(challenge),
      )
    ).status,
  ).toBe(401);
  expect(
    (await call('/api/v1/auth/register/verify', {}, cookie(begin))).status,
  ).toBe(401);
});

it('retains sessions across eviction and enforces gate permission on each read', async () => {
  const { session } = await enroll();
  const stub = env.HOUSEHOLD_AUTH.getByName('home');
  await evictDurableObject(stub);
  expect((await call('/api/v1/me', undefined, session)).status).toBe(200);
  await runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec('UPDATE users SET can_read_gate=0').toArray(),
  );
  expect(
    (await call('/api/v1/gates/mock/status', undefined, session)).status,
  ).toBe(403);
  expect(
    await (await call('/api/v1/me', undefined, session)).json(),
  ).toMatchObject({ gates: [] });
});
it('expires invitations, ceremonies and sessions without relying on cookies or browser timers', async () => {
  let token = await invite();
  const stub = env.HOUSEHOLD_AUTH.getByName('home');
  await runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec('UPDATE invitations SET expires=0').toArray(),
  );
  expect((await call('/api/v1/auth/register/options', { token })).status).toBe(
    403,
  );
  token = await invite();
  const begin = await call('/api/v1/auth/register/options', { token });
  const { challenge } = await begin.json<{ challenge: string }>();
  const key = await passkey();
  await runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec('UPDATE ceremonies SET expires=0').toArray(),
  );
  expect(
    (
      await call(
        '/api/v1/auth/register/verify',
        await key.registration(challenge),
        cookie(begin),
      )
    ).status,
  ).toBe(401);
  const { session } = await enroll();
  await runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec('UPDATE sessions SET expires=0').toArray(),
  );
  expect((await call('/api/v1/me', undefined, session)).status).toBe(401);
});
it('allows only one concurrent redemption of an invitation', async () => {
  const token = await invite();
  const attempts = await Promise.all(
    [0, 1].map(async () => {
      const begin = await call('/api/v1/auth/register/options', { token });
      const { challenge } = await begin.json<{ challenge: string }>();
      const key = await passkey();
      return {
        proof: await key.registration(challenge),
        cookie: cookie(begin),
      };
    }),
  );
  const results = await Promise.all(
    attempts.map((a) =>
      call('/api/v1/auth/register/verify', a.proof, a.cookie),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
});
it('rate limits repeated authentication attempts and bounds public challenge allocation', async () => {
  let response: Response | undefined;
  for (let i = 0; i < 31; i++)
    response = await call('/api/v1/auth/login/options', {});
  expect(response!.status).toBe(429);
  expect(response!.headers.get('Retry-After')).toBe('60');
});
it('rejects missing origins, non-JSON mutation bodies, and oversized proofs', async () => {
  const missing = await exports.default.fetch(
    'https://example.com/api/v1/auth/login/options',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  expect(missing.status).toBe(403);
  const form = await exports.default.fetch(
    'https://example.com/api/v1/auth/login/options',
    {
      method: 'POST',
      headers: { Origin: 'https://example.com', 'Content-Type': 'text/plain' },
      body: '{}',
    },
  );
  expect(form.status).toBe(415);
  expect(
    (await call('/api/v1/auth/register/verify', { padding: 'x'.repeat(33000) }))
      .status,
  ).toBe(413);
});

it('returns fresh simulated telemetry to a permitted passkey session without exposing developer credentials', async () => {
  const { session } = await enroll();
  expect(
    (
      await call(
        '/api/v1/admin/gate-details',
        { email, enabled: true },
        undefined,
        true,
      )
    ).status,
  ).toBe(200);
  const response = await exports.default.fetch(
    'https://example.com/devices/mock/connect',
    { headers: { Upgrade: 'websocket' } },
  );
  const socket = response.webSocket!;
  socket.accept();
  socket.addEventListener('message', (event) => {
    const request = JSON.parse(String(event.data));
    const result =
      request.method === 'KVS.Get'
        ? { value: '1'.repeat(64), etag: 'fixture' }
        : request.method === 'Shelly.GetDeviceInfo'
          ? { id: 'shelly1g3-mock', ver: '2.2.0' }
          : {
              'switch:0': { output: false, temperature: { tC: 24.2 } },
              wifi: { rssi: -67 },
            };
    socket.send(
      JSON.stringify({
        id: request.id,
        src: 'shelly1g3-mock',
        dst: request.src,
        result,
      }),
    );
  });
  try {
    await expect
      .poll(async () => {
        const status = await call(
          '/api/v1/gates/mock/status',
          undefined,
          session,
        );
        await status.arrayBuffer();
        return status.status;
      })
      .toBe(200);
    const status = await call('/api/v1/gates/mock/status', undefined, session);
    const text = await status.text();
    expect(JSON.parse(text)).toMatchObject({
      id: 'mock',
      simulated: true,
      online: true,
      temperature: 24.2,
      gatePosition: 'unknown',
      lastTriggeredAt: null,
      observedAt: expect.any(String),
    });
    expect(text).not.toContain('1'.repeat(64));
    expect(text).not.toContain('2'.repeat(64));
    expect(status.headers.get('Cache-Control')).toBe('no-store');
  } finally {
    socket.close();
  }
});
it('revocation blocks pending enrollment and subsequent passkey sign-in', async () => {
  const token = await invite();
  const begin = await call('/api/v1/auth/register/options', { token });
  const { challenge } = await begin.json<{ challenge: string }>();
  const key = await passkey();
  await call('/api/v1/admin/revoke', { email }, undefined, true);
  expect(
    (
      await call(
        '/api/v1/auth/register/verify',
        await key.registration(challenge),
        cookie(begin),
      )
    ).status,
  ).toBe(401);
  const enrolled = await enroll();
  await call('/api/v1/admin/revoke', { email }, undefined, true);
  const login = await call('/api/v1/auth/login/options', {});
  const loginOptions = await login.json<{ challenge: string }>();
  expect(
    (
      await call(
        '/api/v1/auth/login/verify',
        await enrolled.key.authentication(
          loginOptions.challenge,
          enrolled.userHandle,
        ),
        cookie(login),
      )
    ).status,
  ).toBe(401);
});

it('stores an optional registration name and retains it across eviction', async () => {
  const { session } = await enroll('  Éva Sandorfi  ');
  await evictDurableObject(env.HOUSEHOLD_AUTH.getByName('home'));
  expect(
    await (await call('/api/v1/me', undefined, session)).json(),
  ).toMatchObject({
    user: { email, name: 'Éva Sandorfi' },
    gates: [{ id: 'mock', permissions: ['read'] }],
  });
});

it('lets an existing signed-in user set a name without changing identity or permissions', async () => {
  const { session } = await enroll();
  expect((await call('/api/v1/auth/profile', { name: 'Éva' })).status).toBe(
    401,
  );
  expect(
    (
      await call(
        '/api/v1/auth/profile',
        { name: 'Éva' },
        session,
        false,
        'https://evil.invalid',
      )
    ).status,
  ).toBe(403);
  for (const name of ['', ' ', 'x'.repeat(81), 42, 'line\nfeed']) {
    expect((await call('/api/v1/auth/profile', { name }, session)).status).toBe(
      400,
    );
  }
  expect(
    (
      await call(
        '/api/v1/auth/profile',
        { name: ' Éva ', email: 'other@example.invalid' },
        session,
      )
    ).status,
  ).toBe(200);
  await evictDurableObject(env.HOUSEHOLD_AUTH.getByName('home'));
  expect(
    await (await call('/api/v1/me', undefined, session)).json(),
  ).toMatchObject({
    user: { email, name: 'Éva' },
    gates: [{ id: 'mock', permissions: ['read'] }],
  });
  await call('/api/v1/auth/logout', {}, session);
  expect(
    (await call('/api/v1/auth/profile', { name: 'Changed' }, session)).status,
  ).toBe(401);
});

it('adds the name column to existing users without losing sessions and can reopen repeatedly', async () => {
  const { session } = await enroll();
  const stub = env.HOUSEHOLD_AUTH.getByName('home');
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec('ALTER TABLE users DROP COLUMN name');
  });
  for (let i = 0; i < 2; i++) {
    await evictDurableObject(stub);
    expect(
      await (await call('/api/v1/me', undefined, session)).json(),
    ).toMatchObject({ user: { email, name: null } });
  }
});
