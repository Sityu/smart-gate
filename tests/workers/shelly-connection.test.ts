import { env, exports } from 'cloudflare:workers';
import { evictDurableObject, reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';
import { passkey } from '../helpers/passkey';

const deviceId = 'shelly1g3-012345abcdef';
const sockets: WebSocket[] = [];
const cookie = (response: Response) =>
  response.headers.get('Set-Cookie')!.split(';')[0];
function call(path: string, session?: string, body?: unknown, admin = false) {
  return exports.default.fetch(`https://example.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(session ? { Cookie: session } : {}),
      ...(body === undefined
        ? {}
        : {
            Origin: 'https://example.com',
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          }),
      ...(admin ? { Authorization: `Bearer ${'3'.repeat(64)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function user() {
  const email = 'reader@example.invalid';
  const invited = await call(
    '/api/v1/admin/invites',
    undefined,
    { email },
    true,
  );
  const { token } = await invited.json<{ token: string }>();
  const options = await call('/api/v1/auth/register/options', undefined, {
    token,
  });
  const { challenge } = await options.json<{ challenge: string }>();
  const key = await passkey();
  const registered = await call(
    '/api/v1/auth/register/verify',
    cookie(options),
    await key.registration(challenge),
  );
  expect(registered.status).toBe(200);
  await call(
    '/api/v1/admin/mock-control',
    undefined,
    { email, enabled: true },
    true,
  );
  return cookie(registered);
}
async function device(token = '4'.repeat(64), identity = deviceId) {
  const upgraded = await exports.default.fetch(
    'https://example.com/devices/shelly/connect',
    { headers: { Upgrade: 'websocket' } },
  );
  expect(upgraded.status).toBe(101);
  const socket = upgraded.webSocket!;
  sockets.push(socket);
  const methods: string[] = [];
  const closed = new Promise<CloseEvent>((resolve) =>
    socket.addEventListener('close', resolve, { once: true }),
  );
  socket.addEventListener('message', (event) => {
    const request = JSON.parse(String(event.data));
    methods.push(request.method);
    const result =
      request.method === 'KVS.Get'
        ? { value: token, etag: 'synthetic' }
        : request.method === 'Shelly.GetDeviceInfo'
          ? { id: identity, ver: 'synthetic-firmware' }
          : {
              'switch:0': { output: false, temperature: { tC: 25 } },
              wifi: { rssi: -60 },
            };
    socket.send(
      JSON.stringify({
        id: request.id,
        src: identity,
        dst: request.src,
        result,
      }),
    );
  });
  socket.accept();
  return { socket, methods, closed };
}
async function online(session: string) {
  await expect
    .poll(async () => {
      const response = await call('/api/v1/gates/main/status', session);
      await response.arrayBuffer();
      return response.status;
    })
    .toBe(200);
}
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  await reset();
});

it('reads the configured real identity through native RPC and preserves it over hibernation', async () => {
  const session = await user();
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
      permissions: ['read'],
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
