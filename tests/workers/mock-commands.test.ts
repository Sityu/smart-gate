import { env, exports } from 'cloudflare:workers';
import { reset, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';
import { passkey } from '../helpers/passkey';

const admin = '3'.repeat(64);
const sockets: WebSocket[] = [];
function call(
  path: string,
  body?: unknown,
  session?: string,
  key?: string,
  administrator = false,
  origin = 'https://example.com',
) {
  const headers = new Headers();
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    headers.set('Origin', origin);
  }
  if (session) headers.set('Cookie', session);
  if (key) headers.set('Idempotency-Key', key);
  if (administrator) headers.set('Authorization', `Bearer ${admin}`);
  return exports.default.fetch(`https://example.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function user(control = true, email = 'controller@example.invalid') {
  const invited = await call(
    '/api/v1/admin/invites',
    { email },
    undefined,
    undefined,
    true,
  );
  const { token } = await invited.json<{ token: string }>();
  const begin = await call('/api/v1/auth/register/options', { token });
  const options = await begin.json<{ challenge: string }>();
  const key = await passkey();
  const registered = await call(
    '/api/v1/auth/register/verify',
    await key.registration(options.challenge),
    begin.headers.get('Set-Cookie')!.split(';')[0],
  );
  const session = registered.headers.get('Set-Cookie')!.split(';')[0];
  if (control)
    expect(
      (
        await call(
          '/api/v1/admin/mock-control',
          { email, enabled: true },
          undefined,
          undefined,
          true,
        )
      ).status,
    ).toBe(200);
  return { session, email };
}
async function grantDetails(email: string) {
  expect(
    (
      await call(
        '/api/v1/admin/gate-details',
        { email, enabled: true },
        undefined,
        undefined,
        true,
      )
    ).status,
  ).toBe(200);
}
async function device(mode = 'ack') {
  const upgraded = await exports.default.fetch(
    'https://example.com/devices/mock/connect',
    { headers: { Upgrade: 'websocket' } },
  );
  const socket = upgraded.webSocket!;
  sockets.push(socket);
  const pulses: Array<Record<string, unknown>> = [];
  const acknowledgements: Array<Record<string, unknown>> = [];
  let preflight = true;
  const held: Array<Record<string, unknown>> = [];
  function reply(
    request: Record<string, unknown>,
    result: unknown,
    error = false,
  ) {
    socket.send(
      JSON.stringify({
        id: request.id,
        src: 'shelly1g3-mock',
        dst: request.src,
        ...(error ? { error: result } : { result }),
      }),
    );
  }
  socket.addEventListener('message', (event) => {
    const request = JSON.parse(String(event.data));
    if (request.method === 'KVS.Get')
      reply(request, { value: '1'.repeat(64), etag: 'fixture' });
    else if (request.method === 'Mock.Pedestrian') {
      pulses.push(request);
      reply(request, { accepted: true, delay_ms: 8000 });
    } else if (request.method === 'Switch.Set') {
      pulses.push(request);
      if (mode === 'held-ack') {
        acknowledgements.push(request);
        return;
      }
      if (mode === 'silent') return;
      if (mode === 'disconnect') {
        socket.close();
        return;
      }
      if (mode === 'error')
        reply(
          request,
          { code: -103, message: 'private upstream details' },
          true,
        );
      else
        reply(
          request,
          mode === 'malformed'
            ? { was_on: 'false' }
            : { was_on: mode === 'relay-active' },
        );
    } else if (request.method === 'Switch.GetStatus') {
      if (!preflight) {
        held.push(request);
        return;
      }
      reply(request, { id: 0, output: mode === 'relay-active' });
    } else if (request.method === 'Shelly.GetDeviceInfo')
      reply(request, { id: 'shelly1g3-mock', ver: '2.2.0' });
    else
      reply(request, {
        'switch:0': { output: false, temperature: { tC: 24.2 } },
        wifi: { rssi: -67 },
      });
  });
  socket.accept();
  await expect
    .poll(async () => {
      const r = await exports.default.fetch(
        'https://example.com/api/v1/gates/mock/status',
        { headers: { Authorization: `Bearer ${'2'.repeat(64)}` } },
      );
      await r.arrayBuffer();
      return r.status;
    })
    .toBe(200);
  return {
    socket,
    pulses,
    acknowledge() {
      for (const request of acknowledgements.splice(0))
        reply(request, { was_on: false });
    },
    hold() {
      preflight = false;
    },
    release() {
      preflight = true;
      for (const r of held.splice(0)) reply(r, { id: 0, output: false });
    },
    held,
  };
}
function body(
  intent = 'full_open',
  expiresAt = new Date(Date.now() + 15000).toISOString(),
) {
  return { intent, expiresAt };
}
async function submit(
  session: string,
  input = body(),
  key = crypto.randomUUID(),
) {
  return call('/api/v1/gates/mock/trigger', input, session, key);
}
type Command = {
  id: string;
  state: string;
  reason: string | null;
  intent: string;
  actor: { id: string; email: string };
  acknowledgedAt: string | null;
  simulated: boolean;
};
async function settled(id: string, session: string) {
  let command!: Command;
  await expect
    .poll(
      async () => {
        const r = await call(`/api/v1/commands/${id}`, undefined, session);
        command = (await r.json<{ command: Command }>()).command;
        return command.state;
      },
      { timeout: 5000 },
    )
    .not.toMatch(/^(accepted|dispatching)$/);
  return command;
}
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  await reset();
});

it('requires a passkey session and explicit mock-control permission', async () => {
  expect(
    (
      await call(
        '/api/v1/gates/mock/trigger',
        body(),
        undefined,
        crypto.randomUUID(),
      )
    ).status,
  ).toBe(401);
  const { session } = await user(false);
  expect((await submit(session)).status).toBe(403);
  expect(
    (
      await call(
        '/api/v1/admin/mock-control',
        { email: 'controller@example.invalid', enabled: true },
        session,
      )
    ).status,
  ).toBe(401);
});
it('persists an attributed command, dispatches one fixed pulse, and returns it on retries', async () => {
  const { session, email } = await user();
  const mock = await device();
  const input = body();
  const key = crypto.randomUUID();
  const response = await submit(session, input, key);
  expect(response.status).toBe(200);
  const { command: done } = await response.json<{ command: Command }>();
  expect(done).toMatchObject({
    state: 'acknowledged',
    intent: 'full_open',
    simulated: true,
    actor: { email },
    acknowledgedAt: expect.any(String),
  });
  expect(mock.pulses).toHaveLength(1);
  expect(mock.pulses[0]).toMatchObject({
    method: 'Switch.Set',
    params: { id: 0, on: true, toggle_after: 0.5 },
  });
  const stable = await call('/api/v1/gates/main/trigger', input, session, key);
  expect(stable.status).toBe(200);
  expect(await stable.json()).toMatchObject({
    duplicate: true,
    command: { id: done.id, gateId: 'mock', simulated: true },
  });
  const stableStatus = await call(
    '/api/v1/gates/main/status',
    undefined,
    session,
  );
  expect(await stableStatus.json()).toMatchObject({
    id: 'mock',
    simulated: true,
  });
  const me = await call('/api/v1/me', undefined, session);
  expect(await me.json()).toMatchObject({
    activeGate: {
      id: 'main',
      device: 'mock',
      simulated: true,
      permissions: ['read', 'control'],
    },
  });
  const retry = await submit(session, input, key);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({
    duplicate: true,
    command: { id: done.id, state: 'acknowledged' },
  });
  expect(
    (await submit(session, body('stop', input.expiresAt), key)).status,
  ).toBe(409);
  await evictDurableObject(env.GATE_CONNECTION.getByName('mock'));
  expect((await submit(session, input, key)).status).toBe(200);
  expect(mock.pulses).toHaveLength(1);
  await grantDetails(email);
  const history = await call('/api/v1/gates/mock/history', undefined, session);
  expect(await history.json()).toMatchObject({
    commands: [{ id: done.id, actor: { email } }],
  });
  const status = await call('/api/v1/gates/mock/status', undefined, session);
  expect(await status.json()).toMatchObject({
    lastTriggeredAt: done.acknowledgedAt,
    gatePosition: 'unknown',
  });
});
it('uses exactly the same pulse for STOP without an opening-animation cooldown', async () => {
  const { session } = await user();
  const mock = await device();
  for (const intent of ['full_open', 'stop']) {
    const r =
      intent === 'stop'
        ? await call(
            '/api/v1/gates/mock/stop',
            { expiresAt: body().expiresAt },
            session,
            crypto.randomUUID(),
          )
        : await submit(session, body(intent));
    expect(r.status).toBe(200);
    const { command } = await r.json<{ command: Command }>();
    expect(command).toMatchObject({
      state: 'acknowledged',
      intent,
    });
  }
  expect(mock.pulses.map((p) => p.params)).toEqual([
    { id: 0, on: true, toggle_after: 0.5 },
    { id: 0, on: true, toggle_after: 0.5 },
  ]);
});
it('records offline and expired requests without queuing a pulse on reconnect', async () => {
  const { session } = await user();
  const offline = await submit(session);
  expect(offline.status).toBe(503);
  expect(await offline.json()).toMatchObject({
    command: { state: 'rejected', reason: 'DEVICE_OFFLINE' },
  });
  const mock = await device();
  const expired = await submit(
    session,
    body('full_open', new Date(Date.now() - 1000).toISOString()),
  );
  expect(expired.status).toBe(410);
  expect(await expired.json()).toMatchObject({ command: { state: 'expired' } });
  expect(mock.pulses).toHaveLength(0);
});
it.each(['full_open', 'stop'])(
  'returns %s acknowledgement in the original response without resending an in-flight duplicate',
  async (intent) => {
    const { session } = await user();
    const mock = await device('held-ack');
    const input = body(intent);
    const key = crypto.randomUUID();
    const send = () =>
      intent === 'stop'
        ? call(
            '/api/v1/gates/mock/stop',
            { expiresAt: input.expiresAt },
            session,
            key,
          )
        : submit(session, input, key);
    let responded = false;
    const original = send().then((response) => {
      responded = true;
      return response;
    });
    await expect.poll(() => mock.pulses.length).toBe(1);
    const duplicate = await send();
    expect(duplicate.status).toBe(202);
    const pending = await duplicate.json<{
      command: Command;
      duplicate: boolean;
    }>();
    expect(pending).toMatchObject({
      duplicate: true,
      command: { state: 'dispatching' },
    });
    expect(responded).toBe(false);
    expect((await submit(session, body())).status).toBe(409);
    mock.acknowledge();
    const response = await original;
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      duplicate: false,
      command: {
        id: pending.command.id,
        state: 'acknowledged',
        acknowledgedAt: expect.any(String),
      },
    });
    expect(await (await send()).json()).toMatchObject({
      duplicate: true,
      command: { id: pending.command.id, state: 'acknowledged' },
    });
    expect(mock.pulses).toHaveLength(1);
  },
);
it('tracks mock partial opening once through the simulator adapter', async () => {
  const { session } = await user();
  const mock = await device();
  const input = { expiresAt: body().expiresAt };
  const key = crypto.randomUUID();
  const r = await call('/api/v1/gates/main/pedestrian', input, session, key);
  expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({
    command: {
      state: 'acknowledged',
      intent: 'pedestrian',
      reason: null,
    },
  });
  expect(
    await (
      await call('/api/v1/gates/main/pedestrian', input, session, key)
    ).json(),
  ).toMatchObject({ duplicate: true });
  expect(mock.pulses).toHaveLength(1);
  expect(mock.pulses[0]).toMatchObject({
    method: 'Mock.Pedestrian',
    params: {},
  });
});
it.each(['silent', 'disconnect', 'malformed'])(
  'keeps %s after dispatch unknown and never replays it',
  async (mode) => {
    const { session } = await user();
    const mock = await device(mode);
    const input = body();
    const key = crypto.randomUUID();
    const r = await submit(session, input, key);
    const { command } = await r.json<{ command: Command }>();
    expect(r.status).toBe(200);
    expect(command.state).toBe('unknown');
    await device();
    const retry = await submit(session, input, key);
    expect(await retry.json()).toMatchObject({
      command: { id: command.id, state: 'unknown' },
      duplicate: true,
    });
    expect(mock.pulses).toHaveLength(1);
  },
);
it('records explicit device rejection without exposing device-supplied messages', async () => {
  const { session } = await user();
  await device('error');
  const r = await submit(session);
  const { command } = await r.json<{ command: Command }>();
  expect(await settled(command.id, session)).toMatchObject({
    state: 'failed',
    reason: 'DEVICE_REJECTED',
  });
});
it('serializes competing users and rechecks revocation before sending a pulse', async () => {
  const owner = await user();
  const second = await user(true, 'second@example.invalid');
  const mock = await device();
  mock.hold();
  const first = submit(owner.session);
  await expect.poll(() => mock.held.length).toBe(1);
  const competing = await submit(second.session);
  expect(competing.status).toBe(409);
  await call(
    '/api/v1/admin/revoke',
    { email: owner.email },
    undefined,
    undefined,
    true,
  );
  mock.release();
  const { command } = await (await first).json<{ command: Command }>();
  expect(command).toMatchObject({
    state: 'rejected',
    reason: 'CONTROL_REVOKED',
  });
  expect(mock.pulses).toHaveLength(0);
});
it('rejects relay-active opening preflight without issuing another pulse', async () => {
  const { session } = await user();
  const mock = await device('relay-active');
  const r = await submit(session, body('full_open'));
  const { command } = await r.json<{ command: Command }>();
  expect(await settled(command.id, session)).toMatchObject({
    state: 'rejected',
    reason: 'RELAY_ACTIVE',
  });
  expect(mock.pulses).toHaveLength(0);
});
it('allows STOP to cancel the mock sequence even while its first pulse is active', async () => {
  const { session } = await user();
  const mock = await device('relay-active');
  const response = await submit(session, body('stop'));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    command: { state: 'acknowledged', intent: 'stop' },
  });
  expect(mock.pulses).toHaveLength(1);
  expect(mock.pulses[0]).toMatchObject({
    method: 'Switch.Set',
    params: { id: 0, on: true, toggle_after: 0.5 },
  });
});

it('expires during preflight without sending a pulse', async () => {
  const { session } = await user();
  const mock = await device();
  mock.hold();
  const response = submit(
    session,
    body('full_open', new Date(Date.now() + 500).toISOString()),
  );
  await expect.poll(() => mock.held.length).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 550));
  mock.release();
  const { command } = await (await response).json<{ command: Command }>();
  expect(command).toMatchObject({
    state: 'expired',
    reason: 'COMMAND_EXPIRED',
  });
  expect(mock.pulses).toHaveLength(0);
});
it.each(['accepted', 'dispatching'])(
  'recovers interrupted %s without replay',
  async (state) => {
    const { session } = await user();
    const input = body();
    const key = crypto.randomUUID();
    const response = await submit(session, input, key);
    const { command } = await response.json<{ command: Command }>();
    const stub = env.GATE_CONNECTION.getByName('mock');
    await runInDurableObject(stub, (_instance, ctx) => {
      ctx.storage.sql.exec(
        'UPDATE commands SET state=?,reason=NULL WHERE id=?',
        state,
        command.id,
      );
    });
    await evictDurableObject(stub);
    const mock = await device();
    expect(await settled(command.id, session)).toMatchObject(
      state === 'accepted'
        ? { state: 'failed', reason: 'INTERRUPTED_BEFORE_DISPATCH' }
        : { state: 'unknown', reason: 'EXECUTION_INTERRUPTED' },
    );
    expect((await submit(session, input, key)).status).toBe(200);
    expect(mock.pulses).toHaveLength(0);
  },
);
it('migrates existing sessions without granting control and preserves an explicit grant on restart', async () => {
  const { session, email } = await user(false);
  const auth = env.HOUSEHOLD_AUTH.getByName('home');
  await runInDurableObject(auth, (_instance, ctx) => {
    ctx.storage.sql.exec('ALTER TABLE users DROP COLUMN can_control_gate');
  });
  await evictDurableObject(auth);
  const readonly = await call('/api/v1/me', undefined, session);
  expect(await readonly.json()).toMatchObject({
    user: { email },
    gates: [{ id: 'mock', permissions: ['read'] }],
  });
  await call(
    '/api/v1/admin/mock-control',
    { email, enabled: true },
    undefined,
    undefined,
    true,
  );
  await evictDurableObject(auth);
  expect(
    await (await call('/api/v1/me', undefined, session)).json(),
  ).toMatchObject({
    gates: [{ id: 'mock', permissions: ['read', 'control'] }],
  });
});
it('rejects cross-origin, actor spoofing, raw RPC, missing keys and excessive expiry before dispatch', async () => {
  const { session } = await user();
  const mock = await device();
  expect(
    (
      await call(
        '/api/v1/gates/mock/stop',
        { expiresAt: body().expiresAt },
        session,
        crypto.randomUUID(),
        false,
        'https://evil.invalid',
      )
    ).status,
  ).toBe(403);
  for (const input of [
    { ...body(), actor: { email: 'other@example.invalid' } },
    { ...body(), params: { on: true } },
    body('stop', new Date(Date.now() + 60000).toISOString()),
    body('pedestrian'),
  ])
    expect((await submit(session, input)).status).toBe(400);
  expect(
    (await call('/api/v1/gates/mock/trigger', body(), session)).status,
  ).toBe(400);
  expect(mock.pulses).toHaveLength(0);
  expect((await call('/api/v1/gates/mock/history')).status).toBe(401);
  expect((await call(`/api/v1/commands/${crypto.randomUUID()}`)).status).toBe(
    401,
  );
  expect(
    (
      await call(
        '/api/v1/gates/home/stop',
        { expiresAt: body().expiresAt },
        session,
        crypto.randomUUID(),
      )
    ).status,
  ).toBe(404);
  const bearer = await exports.default.fetch(
    'https://example.com/api/v1/gates/mock/stop',
    { method: 'POST', headers: { Authorization: `Bearer ${'2'.repeat(64)}` } },
  );
  expect(bearer.status).toBe(401);
});

it('pairs the last acknowledged opening with its opener, ignoring STOP and falling back to email', async () => {
  const first = await user(true, 'eva@example.invalid');
  const second = await user(true, 'other@example.invalid');
  await grantDetails(first.email);
  await grantDetails(second.email);
  await call('/api/v1/auth/profile', { name: 'Éva' }, first.session);
  await device();
  const opening = await submit(first.session);
  const { command } = await opening.json<{ command: Command }>();
  expect(command.state).toBe('acknowledged');
  await call(
    '/api/v1/gates/mock/stop',
    { expiresAt: body().expiresAt },
    second.session,
    crypto.randomUUID(),
  );
  await evictDurableObject(env.GATE_CONNECTION.getByName('mock'));
  expect(
    await (
      await call('/api/v1/gates/mock/status', undefined, second.session)
    ).json(),
  ).toMatchObject({
    lastTriggeredAt: command.acknowledgedAt,
    lastTriggeredBy: { name: 'Éva', email: first.email },
  });
  const next = await call(
    '/api/v1/gates/mock/pedestrian',
    { expiresAt: body().expiresAt },
    second.session,
    crypto.randomUUID(),
  );
  const { command: nextCommand } = await next.json<{ command: Command }>();
  expect(nextCommand.state).toBe('acknowledged');
  await call(
    '/api/v1/gates/mock/stop',
    { expiresAt: body().expiresAt },
    first.session,
    crypto.randomUUID(),
  );
  expect(
    await (
      await call('/api/v1/gates/mock/status', undefined, first.session)
    ).json(),
  ).toMatchObject({
    lastTriggeredAt: nextCommand.acknowledgedAt,
    lastTriggeredBy: { name: null, email: second.email },
  });
});

it('returns ten mixed openings while offline, filtering before limiting and breaking timestamp ties by insertion order', async () => {
  const path = '/api/v1/gates/mock/openings';
  expect((await call(path)).status).toBe(401);
  const first = await user(false, 'eva@example.invalid');
  const second = await user(false, 'alex@example.invalid');
  await grantDetails(first.email);
  await grantDetails(second.email);
  await call('/api/v1/auth/profile', { name: 'Éva' }, first.session);
  expect(await (await call(path, undefined, first.session)).json()).toEqual({
    openings: [],
  });
  const firstUser = await (
    await call('/api/v1/me', undefined, first.session)
  ).json<{ user: { id: string } }>();
  const secondUser = await (
    await call('/api/v1/me', undefined, second.session)
  ).json<{ user: { id: string } }>();
  const stub = env.GATE_CONNECTION.getByName('mock');
  const base = Date.now() - 100_000;
  await runInDurableObject(stub, (_instance, ctx) => {
    for (let i = 0; i < 75; i++) {
      const at = new Date(base + Math.floor(i / 2) * 1000).toISOString();
      const actor = i % 2 ? secondUser.user.id : firstUser.user.id;
      const email = i % 2 ? second.email : first.email;
      ctx.storage.sql.exec(
        'INSERT INTO commands (id,actor_id,actor_email,idempotency_key,intent,expires_at,state,created_at,updated_at,acknowledged_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        `entry-${i}`,
        actor,
        email,
        `key-${i}`,
        i < 12
          ? i % 2
            ? 'pedestrian'
            : 'full_open'
          : i === 74
            ? 'pedestrian'
            : i % 2
              ? 'pedestrian'
              : 'stop',
        at,
        i < 12 || i % 2 === 0
          ? 'acknowledged'
          : [
              'failed',
              'unknown',
              'accepted',
              'dispatching',
              'rejected',
              'expired',
            ][Math.floor(i / 2) % 6],
        at,
        at,
        i === 74 ? null : at,
      );
    }
  });
  const response = await call(path, undefined, second.session);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({
    openings: Array.from({ length: 10 }, (_, index) => {
      const i = 11 - index;
      return {
        id: `entry-${i}`,
        intent: i % 2 ? 'pedestrian' : 'full_open',
        at: new Date(base + Math.floor(i / 2) * 1000).toISOString(),
        by:
          i % 2
            ? { name: null, email: second.email }
            : { name: 'Éva', email: first.email },
      };
    }),
  });
  expect(
    (await call(`${path}?limit=20`, undefined, first.session)).status,
  ).toBe(400);
  await runInDurableObject(
    env.HOUSEHOLD_AUTH.getByName('home'),
    (_instance, ctx) => {
      ctx.storage.sql.exec(
        'UPDATE users SET can_read_gate=0 WHERE id=?',
        firstUser.user.id,
      );
    },
  );
  expect((await call(path, undefined, first.session)).status).toBe(403);
});
