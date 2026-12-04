import { env, exports } from 'cloudflare:workers';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { call, user, device, online, deviceId } from '../helpers/shelly-cloud';

it('reads the configured real identity through native RPC and preserves it over hibernation', async () => {
  const session = await user();
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { email: 'reader@example.invalid', enabled: true },
    true,
  );
  const connected = await device();
  await online(session);
  await evictDurableObject(env.GATE_CONNECTION.getByName('shelly'));
  const response = await call('/api/v1/gates/main/status', session);
  expect(await response.json()).toMatchObject({
    id: 'shelly',
    simulated: false,
    online: true,
    gatePosition: 'unknown',
    temperature: 25,
    lastTriggeredAt: null,
  });
  expect(
    connected.methods.every((method) =>
      ['KVS.Get', 'Shelly.GetDeviceInfo', 'Shelly.GetStatus'].includes(method),
    ),
  ).toBe(true);
  const me = await call('/api/v1/me', session);
  expect(await me.json()).toMatchObject({
    activeGate: {
      id: 'main',
      device: 'shelly',
      simulated: false,
      permissions: ['read', 'details'],
    },
  });
});

it('requires a browser session and never accepts mock reader credentials for real status', async () => {
  expect((await call('/api/v1/gates/main/status')).status).toBe(401);
  const response = await exports.default.fetch(
    'https://example.com/api/v1/gates/main/status',
    { headers: { Authorization: `Bearer ${'2'.repeat(64)}` } },
  );
  expect(response.status).toBe(401);
});

it.each([
  ['1'.repeat(64), deviceId],
  ['4'.repeat(64), 'shelly1g3-mock'],
  ['0'.repeat(64), deviceId],
])(
  'rejects a wrong credential or identity without exposing status',
  async (token, identity) => {
    const session = await user();
    const candidate = await device(token, identity);
    expect((await candidate.closed).code).toBe(1008);
    expect(candidate.methods).toEqual(['KVS.Get']);
    expect((await call('/api/v1/gates/main/status', session)).status).toBe(503);
  },
);

it('rejects duplicates and recovers after disconnect without falling back to the mock', async () => {
  const session = await user();
  const first = await device();
  await online(session);
  const duplicate = await device();
  expect((await duplicate.closed).code).toBe(1008);
  await online(session);
  first.socket.close();
  await first.closed;
  const response = await call('/api/v1/gates/main/status', session);
  expect(await response.json()).toEqual({ error: 'DEVICE_OFFLINE' });
  await device();
  await online(session);
});

it('blocks all physical writes even for mock controllers and direct object calls', async () => {
  const session = await user();
  const connected = await device();
  await online(session);
  for (const action of ['trigger', 'stop', 'pedestrian']) {
    const response = await call(`/api/v1/gates/main/${action}`, session, {
      intent: 'full_open',
      expiresAt: new Date(Date.now() + 20000).toISOString(),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'CONTROL_DISABLED' });
  }
  const direct = await env.GATE_CONNECTION.getByName('shelly').submit({
    actor: { id: 'test', email: 'test@example.invalid' },
    key: crypto.randomUUID(),
    intent: 'full_open',
    expiresAt: new Date(Date.now() + 20000).toISOString(),
  });
  expect(direct).toMatchObject({
    status: 403,
    body: { error: 'CONTROL_DISABLED' },
  });
  expect(connected.methods).not.toContain('Switch.Set');
  expect(await env.GATE_CONNECTION.getByName('shelly').history()).toEqual([]);
  expect((await call('/api/v1/gates/mock/status', session)).status).toBe(404);
  expect(
    (
      await exports.default.fetch('https://example.com/devices/mock/connect', {
        headers: { Upgrade: 'websocket' },
      })
    ).status,
  ).toBe(404);
});

it('keeps simulated history outside the real device journal', async () => {
  const session = await user();
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { email: 'reader@example.invalid', enabled: true },
    true,
  );
  const id = crypto.randomUUID();
  await runInDurableObject(
    env.GATE_CONNECTION.getByName('mock'),
    (_instance, state) => {
      state.storage.sql.exec(
        'INSERT INTO commands VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        'test',
        'test@example.invalid',
        crypto.randomUUID(),
        'full_open',
        new Date().toISOString(),
        'acknowledged',
        null,
        new Date().toISOString(),
        new Date().toISOString(),
        new Date().toISOString(),
        new Date().toISOString(),
      );
    },
  );
  expect(
    await (await call('/api/v1/gates/main/history', session)).json(),
  ).toEqual({ commands: [] });
  expect(
    await (await call('/api/v1/gates/main/openings', session)).json(),
  ).toEqual({ openings: [] });
  expect((await call(`/api/v1/commands/${id}`, session)).status).toBe(404);
});

it.each([true, false])(
  'migrates legacy permission names without changing access (control=%s)',
  async (control) => {
    const session = await user(control);
    const auth = env.HOUSEHOLD_AUTH.getByName('home');
    await runInDurableObject(auth, (_instance, state) => {
      const names = state.storage.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .map((row) => row.name);
      if (names.includes('can_read_gate'))
        state.storage.sql.exec(
          'ALTER TABLE users RENAME COLUMN can_read_gate TO can_read_mock',
        );
      if (names.includes('can_control_gate'))
        state.storage.sql.exec(
          'ALTER TABLE users RENAME COLUMN can_control_gate TO can_control_mock',
        );
    });
    await evictDurableObject(auth);
    const names = await runInDurableObject(auth, (_instance, state) =>
      state.storage.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .map((row) => row.name),
    );
    expect(names).toContain('can_read_gate');
    expect(names).toContain('can_control_gate');
    expect(names).not.toContain('can_control_mock');
    const me = await (
      await call('/api/v1/me', session)
    ).json<{ user: { id: string } }>();
    expect(await auth.canControlGate(me.user.id)).toBe(control);
    await evictDurableObject(auth);
    expect(await auth.canControlGate(me.user.id)).toBe(control);
    expect((await call('/api/v1/me', session)).status).toBe(200);
  },
);
