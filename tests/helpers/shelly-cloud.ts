import { exports } from 'cloudflare:workers';
import { reset } from 'cloudflare:test';
import { afterEach, expect } from 'vitest';
import { passkey } from './passkey';

export const deviceId = 'shelly1g3-012345abcdef';
const sockets: WebSocket[] = [];
const cookie = (response: Response) =>
  response.headers.get('Set-Cookie')!.split(';')[0];
export function call(
  path: string,
  session?: string,
  body?: unknown,
  admin = false,
  key = crypto.randomUUID(),
) {
  return exports.default.fetch(`https://example.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(session ? { Cookie: session } : {}),
      ...(body === undefined
        ? {}
        : {
            Origin: 'https://example.com',
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
          }),
      ...(admin ? { Authorization: `Bearer ${'3'.repeat(64)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
export async function user(control = true, email = 'reader@example.invalid') {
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
  if (control)
    await call(
      '/api/v1/admin/gate-control',
      undefined,
      { email, enabled: true },
      true,
    );
  return cookie(registered);
}
export async function device(
  token = '4'.repeat(64),
  identity = deviceId,
  mode = 'ack',
) {
  const upgraded = await exports.default.fetch(
    'https://example.com/devices/shelly/connect',
    { headers: { Upgrade: 'websocket' } },
  );
  expect(upgraded.status).toBe(101);
  const socket = upgraded.webSocket!;
  sockets.push(socket);
  const methods: string[] = [];
  const pulses: Array<{ method: string; params: unknown }> = [];
  const held: Array<{ id: string; src: string }> = [];
  let hold = false;
  function relayReply(request: { id: string; src: string }) {
    socket.send(
      JSON.stringify({
        id: request.id,
        src: identity,
        dst: request.src,
        result: { id: 0, output: mode === 'relay-active' },
      }),
    );
  }
  const closed = new Promise<CloseEvent>((resolve) =>
    socket.addEventListener('close', resolve, { once: true }),
  );
  socket.addEventListener('message', (event) => {
    const request = JSON.parse(String(event.data));
    methods.push(request.method);
    if (request.method === 'Switch.GetStatus') {
      if (hold) held.push(request);
      else relayReply(request);
      return;
    }
    if (
      request.method === 'Script.GatePedestrian' ||
      request.method === 'Script.GateStop'
    ) {
      pulses.push(request);
      if (mode === 'silent') return;
      if (mode === 'disconnect') {
        socket.close();
        return;
      }
      socket.send(
        JSON.stringify({
          id: request.id,
          src: identity,
          dst: request.src,
          ...(mode === 'error' && request.method === 'Script.GatePedestrian'
            ? { error: { code: -104, message: 'request timeout' } }
            : {
                result: {
                  code:
                    mode === 'busy' || mode === 'relay-active'
                      ? 409
                      : mode === 'error'
                        ? 503
                        : 202,
                  body:
                    mode === 'busy' ||
                    mode === 'relay-active' ||
                    mode === 'error'
                      ? JSON.stringify({
                          error:
                            mode === 'busy'
                              ? 'SCRIPT_BUSY'
                              : mode === 'error'
                                ? 'STATUS_UNAVAILABLE'
                                : 'RELAY_NOT_OFF',
                        })
                      : mode === 'malformed'
                        ? 'invalid'
                        : JSON.stringify({
                            accepted: true,
                            mode:
                              request.method === 'Script.GateStop'
                                ? 'stop'
                                : 'pedestrian',
                            delay_ms: 9000,
                            pulse_sec: 0.5,
                            cancelled: true,
                          }),
                },
              }),
        }),
      );
      return;
    }
    if (request.method === 'Switch.Set') {
      pulses.push(request);
      if (mode === 'disconnect') {
        socket.close();
        return;
      }
      if (mode === 'silent') return;
      socket.send(
        JSON.stringify({
          id: request.id,
          src: identity,
          dst: request.src,
          ...(mode === 'error'
            ? { error: { code: -103, message: 'private device details' } }
            : {
                result: {
                  was_on:
                    mode === 'malformed' ? 'false' : mode === 'relay-active',
                },
              }),
        }),
      );
      return;
    }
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
  return {
    socket,
    methods,
    closed,
    pulses,
    held,
    hold() {
      hold = true;
    },
    release() {
      hold = false;
      for (const request of held.splice(0)) relayReply(request);
    },
  };
}
export async function online(session: string) {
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
