import type {
  Command,
  CommandInput,
  CommandIntent,
  CommandReply,
  CommandState,
} from '../commands';
import type { DeviceMode } from '../device';
type CommandRow = {
  id: string;
  actor_id: string;
  actor_email: string;
  idempotency_key: string;
  intent: CommandIntent;
  expires_at: string;
  state: CommandState;
  reason: string | null;
  created_at: string;
  updated_at: string;
  dispatched_at: string | null;
  acknowledged_at: string | null;
};
const pending = (state: CommandState) =>
  state === 'accepted' || state === 'dispatching';
export class CommandJournal {
  constructor(
    private readonly sql: SqlStorage,
    private readonly mode: DeviceMode = 'mock',
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS commands (
      id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL,
      idempotency_key TEXT NOT NULL, intent TEXT NOT NULL, expires_at TEXT NOT NULL,
      state TEXT NOT NULL, reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      dispatched_at TEXT, acknowledged_at TEXT, UNIQUE(actor_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS commands_created ON commands(created_at DESC);
    CREATE INDEX IF NOT EXISTS commands_state ON commands(state);`);
    // Recovery records uncertainty; it must never replay a relay operation.
    sql.exec(
      "UPDATE commands SET state='failed', reason='INTERRUPTED_BEFORE_DISPATCH', updated_at=? WHERE state='accepted'",
      new Date().toISOString(),
    );
    sql.exec(
      "UPDATE commands SET state='unknown', reason='EXECUTION_INTERRUPTED', updated_at=? WHERE state='dispatching'",
      new Date().toISOString(),
    );
  }
  get(id: string) {
    return this.sql
      .exec<CommandRow>('SELECT * FROM commands WHERE id=?', id)
      .toArray()[0];
  }
  view(row: CommandRow): Command {
    return {
      id: row.id,
      gateId: this.mode,
      simulated: this.mode === 'mock',
      actor: { id: row.actor_id, email: row.actor_email },
      intent: row.intent,
      state: row.state,
      reason: row.reason,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      dispatchedAt: row.dispatched_at,
      acknowledgedAt: row.acknowledged_at,
      physicalOutcome: 'unknown',
    };
  }
  history() {
    return this.sql
      .exec<CommandRow>(
        'SELECT * FROM commands ORDER BY created_at DESC, rowid DESC LIMIT 50',
      )
      .toArray()
      .map((row) => this.view(row));
  }
  lastTrigger() {
    return (
      this.sql
        .exec<{ at: string; userId: string; email: string }>(
          "SELECT acknowledged_at AS at, actor_id AS userId, actor_email AS email FROM commands WHERE intent IN ('full_open', 'pedestrian') AND state='acknowledged' AND acknowledged_at IS NOT NULL ORDER BY acknowledged_at DESC, rowid DESC LIMIT 1",
        )
        .toArray()[0] ?? null
    );
  }
  openings() {
    return this.sql
      .exec<{
        id: string;
        at: string;
        intent: 'full_open' | 'pedestrian';
        userId: string;
        email: string;
      }>(
        "SELECT id, intent, acknowledged_at AS at, actor_id AS userId, actor_email AS email FROM commands WHERE intent IN ('full_open', 'pedestrian') AND state='acknowledged' AND acknowledged_at IS NOT NULL ORDER BY acknowledged_at DESC, rowid DESC LIMIT 10",
      )
      .toArray();
  }
  transition(id: string, state: CommandState, reason: string | null = null) {
    const now = new Date().toISOString();
    this.sql.exec(
      `UPDATE commands SET state=?,reason=?,updated_at=?,
      dispatched_at=CASE WHEN ?='dispatching' THEN ? ELSE dispatched_at END,
      acknowledged_at=CASE WHEN ?='acknowledged' THEN ? ELSE acknowledged_at END WHERE id=?`,
      state,
      reason,
      now,
      state,
      now,
      state,
      now,
      id,
    );
  }
  admit(
    input: CommandInput,
    online: boolean,
    unsupportedReason?: string,
  ): CommandReply {
    const existing = this.sql
      .exec<CommandRow>(
        'SELECT * FROM commands WHERE actor_id=? AND idempotency_key=?',
        input.actor.id,
        input.key,
      )
      .toArray()[0];
    if (existing) {
      if (
        existing.intent !== input.intent ||
        existing.expires_at !== input.expiresAt
      )
        return { status: 409, body: { error: 'IDEMPOTENCY_CONFLICT' } };
      return {
        status: pending(existing.state) ? 202 : 200,
        body: { command: this.view(existing), duplicate: true },
      };
    }
    this.sql.exec(
      "DELETE FROM commands WHERE state NOT IN ('accepted','dispatching') AND created_at<?",
      new Date(Date.now() - 30 * 86400000).toISOString(),
    );
    if (
      this.sql
        .exec<{ count: number }>('SELECT count(*) AS count FROM commands')
        .one().count >= 10000
    )
      return { status: 503, body: { error: 'COMMAND_STORAGE_FULL' } };
    const busy =
      this.sql
        .exec(
          "SELECT id FROM commands WHERE state IN ('accepted','dispatching') LIMIT 1",
        )
        .toArray().length > 0;
    let state: CommandState = 'accepted',
      reason: string | null = null,
      status = 202;
    if (Date.parse(input.expiresAt) <= Date.now()) {
      state = 'expired';
      reason = 'COMMAND_EXPIRED';
      status = 410;
    } else if (unsupportedReason) {
      state = 'rejected';
      reason = unsupportedReason;
      status = 422;
    } else if (!online) {
      state = 'rejected';
      reason = 'DEVICE_OFFLINE';
      status = 503;
    } else if (busy) {
      state = 'rejected';
      reason = 'COMMAND_BUSY';
      status = 409;
    }
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    this.sql.exec(
      'INSERT INTO commands VALUES (?,?,?,?,?,?,?,?,?,?,NULL,NULL)',
      id,
      input.actor.id,
      input.actor.email,
      input.key,
      input.intent,
      input.expiresAt,
      state,
      reason,
      now,
      now,
    );
    return {
      status,
      body: { command: this.view(this.get(id)!), duplicate: false },
    };
  }
}
