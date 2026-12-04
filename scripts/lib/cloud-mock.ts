import WebSocket from 'ws';
import { isRecord } from '../../src/transport/ReadonlyShellyRpc';
import { MOCK_DEVICE_ID, readResult } from './mock-shelly';
import { MockRelay } from './mock-relay';

const methods = new Set([
  'Shelly.GetDeviceInfo',
  'Shelly.GetStatus',
  'Switch.GetStatus',
  'WiFi.GetStatus',
  'Script.GetStatus',
]);

export function startCloudMock(
  url: string,
  token: string,
  onState: (state: string) => void = () => {},
) {
  const target = new URL(url);
  if (
    (target.protocol !== 'wss:' &&
      !(target.protocol === 'ws:' && target.hostname === '127.0.0.1')) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.pathname !== '/devices/mock/connect'
  )
    throw new Error('INVALID_MOCK_URL');
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('INVALID_MOCK_TOKEN');

  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket;
  const relay = new MockRelay();
  function connect() {
    if (stopped) return;
    socket = new WebSocket(target, {
      handshakeTimeout: 10000,
      maxPayload: 65536,
      followRedirects: false,
    });
    socket.on('open', () => {
      attempt = 0;
      onState('socket-open; awaiting credential verification');
    });
    socket.on('message', (data, binary) => {
      if (binary) {
        socket.close(1003, 'Text RPC required');
        return;
      }
      try {
        const request: unknown = JSON.parse(data.toString());
        if (
          !isRecord(request) ||
          typeof request.src !== 'string' ||
          typeof request.id !== 'string' ||
          typeof request.method !== 'string'
        )
          return;
        const credentialRead =
          request.method === 'KVS.Get' &&
          isRecord(request.params) &&
          request.params.key === 'smartgate_auth';
        const fixedPulse =
          request.method === 'Switch.Set' &&
          isRecord(request.params) &&
          Object.keys(request.params).length === 3 &&
          request.params.id === 0 &&
          request.params.on === true &&
          request.params.toggle_after === 0.5;
        const partial =
          request.method === 'Mock.Pedestrian' &&
          isRecord(request.params) &&
          Object.keys(request.params).length === 0;
        let partialResult: Record<string, unknown> = {};
        if (partial) {
          try {
            partialResult = relay.pedestrian();
          } catch {
            partialResult = {
              code: -104,
              message: 'Mock partial opening busy',
            };
          }
        }
        const result: Record<string, unknown> = credentialRead
          ? { value: token, etag: 'mock-auth' }
          : fixedPulse
            ? relay.pulse()
            : partial
              ? partialResult
              : methods.has(request.method) && isRecord(request.params)
                ? readResult(request.method, request.params)
                : { code: -103, message: 'Mock method not allowed' };
        // Simulates only relay output and native auto-off, never gate position.
        if (request.method === 'Switch.GetStatus' && 'output' in result)
          result.output = relay.active;
        if (
          request.method === 'Shelly.GetStatus' &&
          isRecord(result['switch:0'])
        )
          result['switch:0'].output = relay.active;
        socket.send(
          JSON.stringify({
            id: request.id,
            src: MOCK_DEVICE_ID,
            dst: request.src,
            ...('code' in result ? { error: result } : { result }),
          }),
        );
      } catch {
        socket.close(1007, 'Invalid RPC');
      }
    });
    socket.on('unexpected-response', (_request, response) => {
      response.resume();
      if ([401, 403, 409].includes(response.statusCode ?? 0)) {
        stopped = true;
        onState(`rejected:${response.statusCode}`);
      }
      socket.terminate();
    });
    socket.on('error', () => {
      /* Close handler reconnects; never log headers or token. */
    });
    socket.on('close', (code) => {
      relay.cancelPending();
      if (stopped) return;
      if (code === 1008) {
        stopped = true;
        onState('rejected:device-auth-or-duplicate');
        return;
      }
      const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5));
      onState('reconnecting');
      timer = setTimeout(connect, delay);
    });
  }
  connect();
  return {
    stop() {
      relay.cancelPending();
      stopped = true;
      clearTimeout(timer);
      socket.terminate();
    },
  };
}
