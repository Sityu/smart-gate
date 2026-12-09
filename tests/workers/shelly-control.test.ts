import { env } from 'cloudflare:workers';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { call, user, device, online, deviceId } from '../helpers/shelly-cloud';

const input = () => ({ expiresAt: new Date(Date.now() + 20000).toISOString() });
async function connected(mode = 'ack') {
  const session = await user();
  const peer = await device('4'.repeat(64), deviceId, mode);
  await online(session);
  return { session, peer };
}

it.each(['full_open', 'stop'] as const)(
  'tracks real %s once and returns the ACK in the original response',
  async (intent) => {
    const { session, peer } = await connected();
    const me = await call('/api/v1/me', session);
    expect(await me.json()).toMatchObject({
      activeGate: {
        device: 'shelly',
        simulated: false,
        permissions: ['read', 'control'],
        capabilities: { fullOpening: true, stop: true, partialOpening: true },
      },
    });
    const path = `/api/v1/gates/main/${intent === 'stop' ? 'stop' : 'trigger'}`;
    const body = intent === 'stop' ? input() : { ...input(), intent };
    const key = crypto.randomUUID();
    const response = await call(path, session, body, false, key);
    expect(response.status).toBe(200);
    const { command } = await response.json<{
      command: { id: string; acknowledgedAt: string };
    }>();
    expect(command).toMatchObject({
      state: 'acknowledged',
      intent,
      gateId: 'shelly',
      simulated: false,
      physicalOutcome: 'unknown',
    });
    expect(peer.pulses).toHaveLength(1);
    expect(peer.pulses[0]).toMatchObject({
      method: intent === 'stop' ? 'Script.GateStop' : 'Switch.Set',
      params:
        intent === 'stop' ? { id: 1 } : { id: 0, on: true, toggle_after: 0.5 },
    });
    await evictDurableObject(env.GATE_CONNECTION.getByName('shelly'));
    expect(
      await (await call(path, session, body, false, key)).json(),
    ).toMatchObject({
      duplicate: true,
      command: { id: command.id, state: 'acknowledged' },
    });
    expect(peer.pulses).toHaveLength(1);
    await call(
      '/api/v1/admin/gate-details',
      undefined,
      { email: 'reader@example.invalid', enabled: true },
      true,
    );
    expect(
      await (await call('/api/v1/gates/main/status', session)).json(),
    ).toMatchObject({
      lastTriggeredAt: intent === 'full_open' ? command.acknowledgedAt : null,
      gatePosition: 'unknown',
    });
  },
);

it('requires a session and the existing explicit gate-control grant', async () => {
  const path = '/api/v1/gates/main/stop';
  expect((await call(path, undefined, input())).status).toBe(401);
  const session = await user(false);
  expect((await call(path, session, input())).status).toBe(403);
  expect(await (await call('/api/v1/me', session)).json()).toMatchObject({
    activeGate: { permissions: ['read'] },
  });
});

it.each(['ack', 'busy', 'error', 'disconnect', 'silent', 'malformed'])(
  'tracks the script pedestrian response (%s) without replay',
  async (mode) => {
    const { session, peer } = await connected(mode);
    const key = crypto.randomUUID(),
      body = input();
    const send = () =>
      call('/api/v1/gates/main/pedestrian', session, body, false, key);
    const expected =
      mode === 'ack' ? 'acknowledged' : mode === 'busy' ? 'failed' : 'unknown';
    expect(await (await send()).json()).toMatchObject({
      command: { intent: 'pedestrian', state: expected },
    });
    expect(await (await send()).json()).toMatchObject({
      duplicate: true,
      command: { state: expected },
    });
    expect(peer.pulses).toHaveLength(1);
    expect(peer.pulses[0]).toMatchObject({
      method: 'Script.GatePedestrian',
      params: { id: 1 },
    });
    expect(peer.methods).not.toContain('Switch.Set');
    expect(peer.methods).not.toContain('Mock.Pedestrian');
  },
);

it.each(['trigger', 'stop'])(
  'rejects real %s while the relay is active instead of claiming another pulse',
  async (action) => {
    const { session, peer } = await connected('relay-active');
    const body =
      action === 'stop' ? input() : { ...input(), intent: 'full_open' };
    const response = await call(`/api/v1/gates/main/${action}`, session, body);
    expect(await response.json()).toMatchObject({
      command:
        action === 'stop'
          ? { state: 'failed', reason: 'DEVICE_REJECTED' }
          : { state: 'rejected', reason: 'RELAY_ACTIVE' },
    });
    expect(peer.pulses).toHaveLength(action === 'stop' ? 1 : 0);
    if (action === 'stop')
      expect(peer.pulses[0].method).toBe('Script.GateStop');
  },
);

it.each(['silent', 'disconnect', 'malformed'])(
  'keeps real %s results uncertain and never replays them',
  async (mode) => {
    const { session, peer } = await connected(mode);
    const body = input(),
      key = crypto.randomUUID();
    const path = '/api/v1/gates/main/stop';
    const response = await call(path, session, body, false, key);
    expect(await response.json()).toMatchObject({
      command: { state: 'unknown', reason: 'ACKNOWLEDGEMENT_UNCERTAIN' },
    });
    await peer.closed;
    const reconnected = await device();
    await online(session);
    expect(
      await (await call(path, session, body, false, key)).json(),
    ).toMatchObject({ duplicate: true, command: { state: 'unknown' } });
    expect(peer.pulses).toHaveLength(1);
    expect(reconnected.pulses).toEqual([]);
  },
);

it('records explicit real-device errors without leaking their messages', async () => {
  const { session } = await connected('error');
  const response = await call('/api/v1/gates/main/stop', session, input());
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    command: { state: 'failed', reason: 'DEVICE_REJECTED' },
  });
  expect(body).not.toContain('private device details');
});

it('rechecks permission after preflight and does not queue a competing STOP', async () => {
  const { session, peer } = await connected();
  peer.hold();
  const pending = call('/api/v1/gates/main/stop', session, input());
  await expect.poll(() => peer.held.length).toBe(1);
  expect((await call('/api/v1/gates/main/stop', session, input())).status).toBe(
    409,
  );
  await call(
    '/api/v1/admin/gate-control',
    undefined,
    { email: 'reader@example.invalid', enabled: false },
    true,
  );
  peer.release();
  expect(await (await pending).json()).toMatchObject({
    command: { state: 'rejected', reason: 'CONTROL_REVOKED' },
  });
  expect(peer.pulses).toEqual([]);
});

it('records offline and expired real requests without later sending them', async () => {
  const session = await user();
  expect((await call('/api/v1/gates/main/stop', session, input())).status).toBe(
    503,
  );
  const peer = await device();
  await online(session);
  const response = await call('/api/v1/gates/main/stop', session, {
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  expect(response.status).toBe(410);
  expect(peer.pulses).toEqual([]);
});

it('hides details by default while retaining control and own command recovery', async () => {
  const { session } = await connected();
  const created = await call('/api/v1/gates/main/trigger', session, {
    ...input(),
    intent: 'full_open',
  });
  const { command } = await created.json<{ command: { id: string } }>();
  expect(
    await (await call('/api/v1/gates/main/status', session)).json(),
  ).toMatchObject({
    temperature: null,
    wifiRssi: null,
    lastTriggeredAt: null,
    lastTriggeredBy: null,
    online: true,
  });
  for (const route of ['history', 'openings'])
    expect((await call('/api/v1/gates/main/' + route, session)).status).toBe(
      403,
    );
  expect((await call('/api/v1/commands/' + command.id, session)).status).toBe(
    200,
  );
});

it('grants and revokes details independently of control and preserves the grant over restart', async () => {
  const { session } = await connected();
  const permission = { email: 'reader@example.invalid', enabled: true };
  expect(
    (await call('/api/v1/admin/gate-details', session, permission)).status,
  ).toBe(401);
  expect(
    (await call('/api/v1/admin/gate-details', undefined, permission, true))
      .status,
  ).toBe(200);
  await evictDurableObject(env.HOUSEHOLD_AUTH.getByName('home'));
  expect(await (await call('/api/v1/me', session)).json()).toMatchObject({
    activeGate: { permissions: ['read', 'control', 'details'] },
  });
  expect(
    await (await call('/api/v1/gates/main/status', session)).json(),
  ).toMatchObject({ temperature: 25, wifiRssi: -60 });
  expect((await call('/api/v1/gates/main/history', session)).status).toBe(200);
  await call(
    '/api/v1/admin/gate-control',
    undefined,
    { ...permission, enabled: false },
    true,
  );
  expect(await (await call('/api/v1/me', session)).json()).toMatchObject({
    activeGate: { permissions: ['read', 'details'] },
  });
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { ...permission, enabled: false },
    true,
  );
  expect(
    await (await call('/api/v1/gates/main/status', session)).json(),
  ).toMatchObject({ temperature: null, wifiRssi: null });
  expect((await call('/api/v1/gates/main/openings', session)).status).toBe(403);
});

it('prevents another user from bypassing history permission through command lookup', async () => {
  const { session } = await connected();
  const { command } = await (
    await call('/api/v1/gates/main/stop', session, input())
  ).json<{ command: { id: string } }>();
  const guest = await user(false, 'guest@example.invalid');
  const path = '/api/v1/commands/' + command.id;
  expect((await call(path, guest)).status).toBe(404);
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { email: 'guest@example.invalid', enabled: true },
    true,
  );
  expect((await call(path, guest)).status).toBe(200);
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { email: 'guest@example.invalid', enabled: false },
    true,
  );
  expect((await call(path, guest)).status).toBe(404);
});

it('adds the details permission denied by default for existing sessions without changing control', async () => {
  const session = await user();
  const auth = env.HOUSEHOLD_AUTH.getByName('home');
  await runInDurableObject(auth, (_instance, state) => {
    if (
      state.storage.sql
        .exec<{ name: string }>('PRAGMA table_info(users)')
        .toArray()
        .some((c) => c.name === 'can_view_gate_details')
    )
      state.storage.sql.exec(
        'ALTER TABLE users DROP COLUMN can_view_gate_details',
      );
  });
  await evictDurableObject(auth);
  expect(await (await call('/api/v1/me', session)).json()).toMatchObject({
    activeGate: { permissions: ['read', 'control'] },
  });
  expect((await call('/api/v1/gates/main/history', session)).status).toBe(403);
  await evictDurableObject(auth);
  expect((await call('/api/v1/gates/main/history', session)).status).toBe(403);
});

it('includes partial openings in Shelly history and last-trigger status without letting STOP replace them', async () => {
  const { session } = await connected();
  await call(
    '/api/v1/admin/gate-details',
    undefined,
    { email: 'reader@example.invalid', enabled: true },
    true,
  );
  const full = await (
    await call('/api/v1/gates/main/trigger', session, {
      ...input(),
      intent: 'full_open',
    })
  ).json<{ command: { id: string } }>();
  const partial = await (
    await call('/api/v1/gates/main/pedestrian', session, input())
  ).json<{ command: { id: string; acknowledgedAt: string; state: string } }>();
  expect(partial.command.state).toBe('acknowledged');
  const expectedStatus = {
    lastTriggeredAt: partial.command.acknowledgedAt,
    lastTriggeredBy: { name: null, email: 'reader@example.invalid' },
    gatePosition: 'unknown',
  };
  expect(
    await (await call('/api/v1/gates/main/status', session)).json(),
  ).toMatchObject(expectedStatus);
  expect(
    await (await call('/api/v1/gates/main/stop', session, input())).json(),
  ).toMatchObject({ command: { state: 'acknowledged' } });
  await evictDurableObject(env.GATE_CONNECTION.getByName('shelly'));
  expect(
    await (await call('/api/v1/gates/main/status', session)).json(),
  ).toMatchObject(expectedStatus);
  for (const id of ['main', 'shelly']) {
    expect(
      await (await call(`/api/v1/gates/${id}/openings`, session)).json(),
    ).toMatchObject({
      openings: [
        {
          id: partial.command.id,
          intent: 'pedestrian',
          at: partial.command.acknowledgedAt,
        },
        { id: full.command.id, intent: 'full_open' },
      ],
    });
  }
});

it('does not re-dispatch a duplicate STOP after a new partial opening or restart', async () => {
  const { session, peer } = await connected();
  const key = crypto.randomUUID();
  const body = input();
  const path = '/api/v1/gates/main/stop';
  expect(
    await (await call(path, session, body, false, key)).json(),
  ).toMatchObject({ command: { state: 'acknowledged' } });
  expect(
    await (
      await call('/api/v1/gates/main/pedestrian', session, input())
    ).json(),
  ).toMatchObject({ command: { state: 'acknowledged' } });
  await evictDurableObject(env.GATE_CONNECTION.getByName('shelly'));
  expect(
    await (await call(path, session, body, false, key)).json(),
  ).toMatchObject({ duplicate: true, command: { state: 'acknowledged' } });
  expect(peer.pulses.map((p) => p.method)).toEqual([
    'Script.GateStop',
    'Script.GatePedestrian',
  ]);
});
