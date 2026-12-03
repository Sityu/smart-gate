import { env, exports } from 'cloudflare:workers';
import { evictDurableObject, reset } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';

const deviceToken = '1'.repeat(64);
const readerToken = '2'.repeat(64);
const statusPath = '/api/v1/gates/mock/status';
const connectPath = '/devices/mock/connect';
const sockets: WebSocket[] = [];

function call(path: string, token?: string, upgrade = false) {
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (upgrade) headers.set('Upgrade', 'websocket');
  return exports.default.fetch(`https://example.com${path}`, { headers });
}

async function connect(reply = true) {
  const response = await call(connectPath, deviceToken, true);
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  socket.accept();
  sockets.push(socket);
  if (reply)
    socket.addEventListener('message', (event) => {
      const request = JSON.parse(String(event.data));
      const result =
        request.method === 'Shelly.GetDeviceInfo'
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
  return socket;
}

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  await reset();
});

it.each([
  [statusPath, undefined, false],
  [statusPath, deviceToken, false],
  [connectPath, undefined, true],
  [connectPath, readerToken, true],
])('rejects unauthorized access to %s', async (path, token, upgrade) => {
  const response = await call(path, token, upgrade);
  expect(response.status).toBe(401);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ error: 'UNAUTHORIZED' });
});

it('reports offline when no authenticated mock is connected', async () => {
  const response = await call(statusPath, readerToken);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'DEVICE_OFFLINE' });
});

it('returns fresh simulated telemetry and recovers the socket after hibernation', async () => {
  await connect();
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call(statusPath, readerToken);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      id: 'mock',
      simulated: true,
      online: true,
      firmware: '2.2.0',
      temperature: 24.2,
      wifiRssi: -67,
      relayActive: false,
      gatePosition: 'unknown',
      observedAt: expect.any(String),
    });
    if (attempt === 0)
      await evictDurableObject(env.GATE_CONNECTION.getByName('mock'));
  }
});

it('rejects a duplicate connection without replacing the active mock', async () => {
  await connect();
  expect((await call(connectPath, deviceToken, true)).status).toBe(409);
  expect((await call(statusPath, readerToken)).status).toBe(200);
});

it('times out a silent device, then permits a fresh connection', async () => {
  await connect(false);
  const response = await call(statusPath, readerToken);
  expect(response.status).toBe(504);
  expect(await response.json()).toEqual({ error: 'RPC_TIMEOUT' });
  await connect();
  expect((await call(statusPath, readerToken)).status).toBe(200);
});

it('reports disconnects and reads through a new connection', async () => {
  const socket = await connect();
  const closed = new Promise((resolve) =>
    socket.addEventListener('close', resolve, { once: true }),
  );
  socket.close(1000, 'test disconnect');
  await closed;
  expect((await call(statusPath, readerToken)).status).toBe(503);
  await connect();
  expect((await call(statusPath, readerToken)).status).toBe(200);
});

it('never returns success for malformed telemetry or a wrong device identity', async () => {
  const socket = await connect(false);
  socket.addEventListener('message', (event) => {
    const request = JSON.parse(String(event.data));
    socket.send(
      JSON.stringify({
        id: request.id,
        src: 'shelly1g3-mock',
        dst: request.src,
        result: {
          id: 'real-device',
          ver: '2.2.0',
          'switch:0': { output: 'false' },
        },
      }),
    );
  });
  const response = await call(statusPath, readerToken);
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: 'INVALID_DEVICE_STATUS' });
});

it('fails pending reads promptly when the mock disconnects mid-request', async () => {
  const socket = await connect(false);
  socket.addEventListener('message', () => socket.close(1000), { once: true });
  const response = await call(statusPath, readerToken);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'DEVICE_OFFLINE' });
});

it.each([
  '/api/v1/gates/mock/trigger',
  '/api/v1/gates/home/status',
  '/rpc/Switch.Set',
])('does not expose %s', async (path) => {
  const response = await exports.default.fetch(`https://example.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${readerToken}` },
  });
  expect(response.status).toBe(404);
});
