import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

export const MOCK_DEVICE_ID = 'shelly1g3-mock';
export const MOCK_PASSWORD = 'mock-only';
export const MOCK_SCRIPT = 'print("smartGate mock: no relay control");\n';

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export function readResult(method: string, params: Record<string, unknown>) {
  switch (method) {
    case 'Shelly.GetDeviceInfo':
      return {
        id: MOCK_DEVICE_ID,
        model: 'S3SW-001X16EU',
        ver: '2.2.0',
        fw_id: 'mock-firmware',
        auth_en: true,
      };
    case 'Shelly.GetStatus':
      return {
        'switch:0': { id: 0, output: false, temperature: { tC: 24.2 } },
        wifi: { rssi: -67 },
      };
    case 'Switch.GetStatus':
      if (Number(params.id) !== 0) break;
      return { id: 0, output: false, temperature: { tC: 24.2 } };
    case 'Switch.GetConfig':
      if (Number(params.id) !== 0) break;
      return {
        id: 0,
        name: 'MockGate',
        initial_state: 'off',
        in_mode: 'detached',
        auto_off: true,
        auto_off_delay: 0.5,
      };
    case 'WiFi.GetStatus':
      return { status: 'got ip', rssi: -67, sta_ip: '127.0.0.1' };
    case 'Script.List':
      return {
        scripts: [
          { id: 1, name: 'smartGate mock', enable: true, running: true },
        ],
      };
    case 'Script.GetStatus':
      if (Number(params.id) !== 1) break;
      return { id: 1, running: true };
    case 'Script.GetCode': {
      if (Number(params.id) !== 1) break;
      const code = Buffer.from(MOCK_SCRIPT);
      const offset = Number(params.offset ?? 0);
      const length = Math.min(Number(params.len ?? 1024), 1024);
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        !Number.isInteger(length) ||
        length < 1
      )
        break;
      const chunk = code.subarray(offset, offset + length);
      return {
        data: chunk.toString('utf8'),
        left: Math.max(0, code.length - offset - chunk.length),
      };
    }
    case 'Ws.GetConfig':
      return { enable: false, server: null, ssl_ca: 'ca.pem' };
    case 'Ws.GetStatus':
      return { connected: false };
  }
  return {
    code: -103,
    message: 'Mock supports read-only methods with fixed component IDs',
  };
}

// Test fixture only. Never expose this emulator outside loopback or use its
// digest implementation as application authentication. Its password is public.
export async function startMockShelly(port = 8788) {
  const nonce = randomBytes(24).toString('hex');
  const realm = MOCK_DEVICE_ID;
  const ws = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || !url.pathname.startsWith('/rpc/')) {
      response.writeHead(404).end();
      return;
    }
    const method = url.pathname.slice('/rpc/'.length);
    if (method !== 'Shelly.GetDeviceInfo') {
      const fields = Object.fromEntries(
        [
          ...(request.headers.authorization ?? '').matchAll(
            /(\w+)=(?:"([^"]*)"|([^,\s]+))/g,
          ),
        ].map((match) => [match[1], match[2] ?? match[3]]),
      );
      const expected = hash(
        `${hash(`admin:${realm}:${MOCK_PASSWORD}`)}:${nonce}:${fields.nc}:${fields.cnonce}:auth:${hash(`GET:${request.url}`)}`,
      );
      const actual = fields.response ?? '';
      const valid =
        fields.username === 'admin' &&
        fields.realm === realm &&
        fields.nonce === nonce &&
        fields.uri === request.url &&
        fields.qop === 'auth' &&
        actual.length === expected.length &&
        timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
      if (!valid) {
        response
          .writeHead(401, {
            'WWW-Authenticate': `Digest realm="${realm}", nonce="${nonce}", algorithm=SHA-256, qop="auth"`,
          })
          .end();
        return;
      }
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(
      JSON.stringify(readResult(method, Object.fromEntries(url.searchParams))),
    );
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/rpc') {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(request, socket, head, (client) =>
      ws.emit('connection', client),
    );
  });
  ws.on('connection', (client) => {
    client.on('message', (raw) => {
      try {
        const request = JSON.parse(raw.toString());
        if (
          typeof request.method !== 'string' ||
          typeof request.src !== 'string'
        )
          return;
        const result = readResult(request.method, request.params ?? {});
        client.send(
          JSON.stringify({
            id: request.id,
            src: MOCK_DEVICE_ID,
            dst: request.src,
            ...('code' in result ? { error: result } : { result }),
          }),
        );
      } catch {
        client.close(1007, 'Invalid JSON');
      }
    });
    client.on('error', () => client.terminate());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Mock listener failed');
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    wsUrl: `ws://127.0.0.1:${address.port}/rpc`,
    async close() {
      for (const client of ws.clients) client.terminate();
      await new Promise<void>((resolve) => ws.close(() => resolve()));
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
