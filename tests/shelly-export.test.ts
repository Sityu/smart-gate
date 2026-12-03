import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectExport, createLocalReader } from '../scripts/lib/shelly-export';
import type { RpcReader } from '../scripts/lib/shelly-export';
import {
  MOCK_DEVICE_ID,
  MOCK_PASSWORD,
  MOCK_SCRIPT,
  startMockShelly,
} from '../scripts/lib/mock-shelly';

let mock: Awaited<ReturnType<typeof startMockShelly>>;
beforeAll(async () => {
  mock = await startMockShelly(0);
});
afterAll(async () => {
  await mock?.close();
});

describe('read-only script export', () => {
  it('exports exact script bytes and selected metadata through Digest SHA-256', async () => {
    const read = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
    const result = await collectExport(read, MOCK_DEVICE_ID);
    expect(result.code).toBe(MOCK_SCRIPT);
    expect(result.metadata).toMatchObject({
      device: { id: MOCK_DEVICE_ID, model: 'S3SW-001X16EU', firmware: '2.2.0' },
      script: { id: 1, enable: true, running: true },
      relay: { initial_state: 'off', auto_off: true, auto_off_delay: 0.5 },
      websocket: {
        enabled: false,
        connected: false,
        tlsCa: 'ca.pem',
        serverConfigured: false,
      },
    });
    expect(JSON.stringify(result.metadata)).not.toContain(MOCK_PASSWORD);
  });

  it('fails with the wrong password without returning server response data', async () => {
    const read = createLocalReader(mock.baseUrl, 'wrong-password');
    await expect(read('Script.List')).rejects.toThrow(
      /^LOCAL_RPC_FAILED:Script.List$/,
    );
  });

  it('rejects a different device before reading its scripts', async () => {
    const seen: string[] = [];
    const read: RpcReader = async (method) => {
      seen.push(method);
      return { id: 'another-device' };
    };
    await expect(collectExport(read, MOCK_DEVICE_ID)).rejects.toThrow(
      'DEVICE_ID_MISMATCH',
    );
    expect(seen).toEqual(['Shelly.GetDeviceInfo']);
  });

  it.each(['Switch.Set', 'Script.Eval', 'Script.Start', 'Ws.SetConfig'])(
    'refuses %s even if the caller asks for it',
    async (method) => {
      const read = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
      await expect(read(method)).rejects.toThrow('METHOD_NOT_ALLOWED');
    },
  );

  it('uses UTF-8 byte offsets and checks that two consecutive reads agree', async () => {
    const calls: number[] = [];
    const real = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
    const read: RpcReader = async (method, params) => {
      if (method !== 'Script.GetCode') return real(method, params);
      calls.push(Number(params?.offset));
      return params?.offset === 0
        ? { data: '// árvíz\n', left: 3 }
        : { data: '//\n', left: 0 };
    };
    const result = await collectExport(read, MOCK_DEVICE_ID);
    expect(result.code).toBe('// árvíz\n//\n');
    expect(calls).toEqual([0, 11, 0, 11]);
  });

  it('rejects changing script content instead of producing an inconsistent backup', async () => {
    const real = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
    let pass = 0;
    const read: RpcReader = (method, params) =>
      method === 'Script.GetCode'
        ? Promise.resolve({ data: `version${pass++}`, left: 0 })
        : real(method, params);
    await expect(collectExport(read, MOCK_DEVICE_ID)).rejects.toThrow(
      'SCRIPT_CHANGED_DURING_EXPORT',
    );
  });

  it('rejects pagination that makes no progress', async () => {
    const real = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
    const read: RpcReader = (method, params) =>
      method === 'Script.GetCode'
        ? Promise.resolve({ data: '', left: 10 })
        : real(method, params);
    await expect(collectExport(read, MOCK_DEVICE_ID)).rejects.toThrow(
      'INVALID_SCRIPT_CHUNK',
    );
  });

  it('does not include a WebSocket URL or arbitrary configuration in metadata', async () => {
    const real = createLocalReader(mock.baseUrl, MOCK_PASSWORD);
    const read: RpcReader = (method, params) =>
      method === 'Ws.GetConfig'
        ? Promise.resolve({
            enable: true,
            server: 'wss://private.example/device?token=secret',
            ssl_ca: 'ca.pem',
            password: 'secret',
          })
        : real(method, params);
    const result = await collectExport(read, MOCK_DEVICE_ID);
    expect(result.metadata.websocket).toEqual({
      enabled: true,
      connected: false,
      tlsCa: 'ca.pem',
      serverConfigured: true,
    });
    expect(JSON.stringify(result.metadata)).not.toContain('secret');
    expect(JSON.stringify(result.metadata)).not.toContain('private.example');
  });
});
