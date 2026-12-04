import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createConnectionRpc } from '../scripts/lib/shelly-connection-rpc';
import { afterEach, describe, expect, it } from 'vitest';
import {
  configureConnection,
  loadDeviceToken,
  type SetupRpc,
} from '../scripts/lib/shelly-connect';

const token = 'a'.repeat(64);
const server = 'wss://smart-gate.access-hub.workers.dev/devices/shelly/connect';
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

describe('local provisioning transport', () => {
  it('reads public and protected endpoints with GET, writes with Digest POST, and sanitizes failures', async () => {
    const password = 'fake-"\\-password';
    const hash = (value: string) =>
      createHash('sha256').update(value).digest('hex');
    const requests: unknown[] = [];
    const http = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      if (req.method === 'POST' && !body) {
        res.writeHead(400).end('Bad Request');
        return;
      }
      // Physical firmware rejects curl's initial empty Digest POST here:
      // this public method does not issue an authentication challenge.
      if (req.url === '/rpc/Shelly.GetDeviceInfo') {
        if (req.method !== 'GET') {
          res.writeHead(400).end('Bad Request');
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end('{"id":"shelly1g3-test","auth_en":true}');
        return;
      }
      const fields = Object.fromEntries(
        [
          ...String(req.headers.authorization ?? '').matchAll(
            /(\w+)=(?:"([^"]*)"|([^,\s]+))/g,
          ),
        ].map((m) => [m[1], m[2] ?? m[3]]),
      );
      const expected = hash(
        `${hash(`admin:fixture:${password}`)}:nonce:${fields.nc}:${fields.cnonce}:auth:${hash(`${req.method}:${req.url}`)}`,
      );
      if (fields.response !== expected || fields.username !== 'admin') {
        res
          .writeHead(401, {
            'WWW-Authenticate':
              'Digest realm="fixture", nonce="nonce", algorithm=SHA-256, qop="auth"',
          })
          .end();
        return;
      }
      requests.push({
        method: req.method,
        url: req.url,
        body: body ? JSON.parse(body) : null,
      });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/rpc/KVS.Set') res.end('{"etag":"saved","rev":1}');
      else if (req.url === '/rpc/Ws.SetConfig')
        res.writeHead(503).end(`sensitive ${token}`);
      else if (req.url === '/rpc/KVS.Get?key=smartgate_auth')
        res.end(JSON.stringify({ value: token, etag: 'saved' }));
      else res.end(JSON.stringify({ code: -1, message: `sensitive ${token}` }));
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    try {
      const address = http.address();
      if (!address || typeof address === 'string')
        throw new Error('NO_ADDRESS');
      const rpc = createConnectionRpc(
        `http://127.0.0.1:${address.port}`,
        password,
      );
      await expect(rpc('Shelly.GetDeviceInfo')).resolves.toEqual({
        id: 'shelly1g3-test',
        auth_en: true,
      });
      await expect(
        rpc('KVS.Set', { key: 'smartgate_auth', value: token }),
      ).resolves.toEqual({ etag: 'saved', rev: 1 });
      expect(requests[0]).toEqual({
        method: 'POST',
        url: '/rpc/KVS.Set',
        body: { key: 'smartgate_auth', value: token },
      });
      await expect(rpc('KVS.Get', { key: 'smartgate_auth' })).resolves.toEqual({
        value: token,
        etag: 'saved',
      });
      expect(requests[1]).toEqual({
        method: 'GET',
        url: '/rpc/KVS.Get?key=smartgate_auth',
        body: null,
      });
      await expect(rpc('Ws.GetStatus')).rejects.toThrow(
        /^LOCAL_RPC_FAILED:Ws.GetStatus$/,
      );
      await expect(
        rpc('Ws.SetConfig', {
          config: { enable: true, server, ssl_ca: 'ca.pem' },
        }),
      ).rejects.toThrow(/^LOCAL_RPC_HTTP_503:Ws.SetConfig$/);
      for (const [method, params] of [
        ['Switch.Set', { id: 0, on: true }],
        ['Script.Stop', { id: 1 }],
        ['Shelly.Reboot', {}],
        ['KVS.Set', { key: 'unrelated', value: token }],
        ['Ws.SetConfig', { config: { enable: true, server, ssl_ca: '*' } }],
      ] as const)
        await expect(rpc(method, params)).rejects.toThrow('METHOD_NOT_ALLOWED');
      expect(requests).toHaveLength(4);
    } finally {
      await new Promise<void>((resolve, reject) =>
        http.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

function fixture(overrides: Record<string, Record<string, unknown>> = {}) {
  const writes: { method: string; params: Record<string, unknown> }[] = [];
  let credential: unknown;
  let websocket: Record<string, unknown> = {
    enable: false,
    server: null,
    ssl_ca: 'ca.pem',
  };
  const rpc: SetupRpc = async (method, params = {}) => {
    if (method.endsWith('.Set') || method.endsWith('.SetConfig'))
      writes.push({ method, params });
    if (overrides[method]) return overrides[method];
    switch (method) {
      case 'Shelly.GetDeviceInfo':
        return { id: 'shelly1g3-test', auth_en: true };
      case 'MQTT.GetConfig':
        return { enable: false, enable_rpc: true };
      case 'BLE.GetConfig':
        return { rpc: { enable: true } };
      case 'Ws.GetConfig':
        return websocket;
      case 'Ws.GetStatus':
        return { connected: false };
      case 'KVS.List':
        return {
          keys: credential ? { smartgate_auth: { etag: 'etag' } } : {},
          rev: 1,
        };
      case 'KVS.Get':
        return { value: credential, etag: 'etag' };
      case 'KVS.Set':
        credential = params.value;
        return { etag: 'etag', rev: 2 };
      case 'Ws.SetConfig':
        websocket = params.config as Record<string, unknown>;
        return { restart_required: true };
      default:
        throw new Error('UNEXPECTED_RPC');
    }
  };
  return { rpc, writes };
}

describe('physical Shelly connection setup', () => {
  it('provisions only the credential and verified-TLS destination; reruns preserve the credential', async () => {
    const device = fixture();
    const report = await configureConnection(
      device.rpc,
      'shelly1g3-test',
      token,
    );
    expect(device.writes).toEqual([
      { method: 'KVS.Set', params: { key: 'smartgate_auth', value: token } },
      {
        method: 'Ws.SetConfig',
        params: { config: { enable: true, server, ssl_ca: 'ca.pem' } },
      },
    ]);
    expect(report).toEqual({
      deviceId: 'shelly1g3-test',
      bleRpcEnabled: true,
      configured: true,
      connected: false,
      restartRequired: true,
    });
    expect(JSON.stringify(report)).not.toContain(token);
    await configureConnection(device.rpc, 'shelly1g3-test', token);
    expect(device.writes).toHaveLength(2);
  });

  it.each([
    [
      'Shelly.GetDeviceInfo',
      { id: 'wrong', auth_en: true },
      'DEVICE_ID_MISMATCH',
    ],
    [
      'Shelly.GetDeviceInfo',
      { id: 'shelly1g3-test', auth_en: false },
      'LOCAL_AUTH_REQUIRED',
    ],
    [
      'MQTT.GetConfig',
      { enable: true, enable_rpc: true },
      'MQTT_RPC_REVIEW_REQUIRED',
    ],
    ['MQTT.GetConfig', {}, 'MQTT_RPC_REVIEW_REQUIRED'],
    [
      'Ws.GetConfig',
      { enable: true, server: 'wss://another.example', ssl_ca: 'ca.pem' },
      'EXISTING_WS_DESTINATION',
    ],
    ['KVS.List', {}, 'INVALID_KVS_LIST'],
  ])(
    'refuses unsafe or unknown %s settings before any write',
    async (method, value, error) => {
      const device = fixture({
        [method as string]: value as Record<string, unknown>,
      });
      await expect(
        configureConnection(device.rpc, 'shelly1g3-test', token),
      ).rejects.toThrow(error as string);
      expect(device.writes).toEqual([]);
    },
  );

  it('refuses to replace an existing different credential', async () => {
    const device = fixture({
      'KVS.List': { keys: { smartgate_auth: { etag: 'old' } } },
      'KVS.Get': { value: 'different-secret' },
    });
    await expect(
      configureConnection(device.rpc, 'shelly1g3-test', token),
    ).rejects.toThrow('DEVICE_CREDENTIAL_MISMATCH');
    expect(device.writes).toEqual([]);
  });

  it('does not enable WSS if credential readback fails', async () => {
    const device = fixture({ 'KVS.Get': { value: 'incorrect' } });
    await expect(
      configureConnection(device.rpc, 'shelly1g3-test', token),
    ).rejects.toThrow('DEVICE_CREDENTIAL_MISMATCH');
    expect(device.writes.map((write) => write.method)).toEqual(['KVS.Set']);
  });

  it('fails when the device does not retain the secure websocket settings', async () => {
    const device = fixture({
      'Ws.GetConfig': { enable: false, server: null, ssl_ca: '*' },
    });
    await expect(
      configureConnection(device.rpc, 'shelly1g3-test', token),
    ).rejects.toThrow('WS_CONFIG_NOT_VERIFIED');
  });

  it('creates a private credential without changing existing variables, and reuses it', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'shelly-setup-test-'));
    directories.push(directory);
    const file = join(directory, '.dev.vars');
    const original = `MOCK_DEVICE_TOKEN=${'b'.repeat(64)}\nAUTH_ADMIN_TOKEN=${'c'.repeat(64)}\n`;
    await writeFile(file, original, { mode: 0o644 });
    const result = await loadDeviceToken(file);
    expect(result).toMatch(/^[a-f0-9]{64}$/);
    expect(result).not.toBe('b'.repeat(64));
    expect(await readFile(file, 'utf8')).toBe(
      `${original}\nSHELLY_DEVICE_TOKEN=${result}\n`,
    );
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await loadDeviceToken(file)).toBe(result);
    await writeFile(
      file,
      `${original}\nSHELLY_DEVICE_TOKEN=${'b'.repeat(64)}\n`,
    );
    await expect(loadDeviceToken(file)).rejects.toThrow(
      'INVALID_DEVICE_CREDENTIAL',
    );
  });
});
