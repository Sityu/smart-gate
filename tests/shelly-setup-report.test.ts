import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { runReportedSetup } from '../scripts/lib/shelly-setup-report';
import type { SetupRpc } from '../scripts/lib/shelly-connect';

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function setupFiles() {
  const root = await mkdtemp(join(tmpdir(), 'shelly-report-test-'));
  directories.push(root);
  const varsFile = join(root, '.dev.vars');
  await writeFile(varsFile, `SHELLY_DEVICE_TOKEN=${'a'.repeat(64)}\n`);
  return { varsFile, reportRoot: join(root, 'reports') };
}

it('records a failed credential write and never labels it successful or logs response data', async () => {
  const files = await setupFiles();
  const rpc: SetupRpc = async (method) => {
    switch (method) {
      case 'Shelly.GetDeviceInfo':
        return { id: 'test-device', auth_en: true };
      case 'Ws.GetConfig':
        return { enable: false, server: null };
      case 'MQTT.GetConfig':
        return { enable: false };
      case 'BLE.GetConfig':
        return { rpc: { enable: false } };
      case 'KVS.List':
        return { keys: {} };
      default:
        throw new Error('LOCAL_RPC_HTTP_400:KVS.Set');
    }
  };
  await expect(
    runReportedSetup({
      ...files,
      expectedId: 'test-device',
      createRpc: () => rpc,
    }),
  ).rejects.toThrow('LOCAL_RPC_HTTP_400:KVS.Set');
  const entries = await readdir(files.reportRoot);
  expect(entries).toHaveLength(1);
  const file = join(files.reportRoot, entries[0], 'report.json');
  const report = JSON.parse(await readFile(file, 'utf8'));
  expect(report).toMatchObject({
    status: 'failed',
    stage: 'device-rpc',
    lastRpc: 'KVS.Set',
    error: 'LOCAL_RPC_HTTP_400:KVS.Set',
  });
  expect(report.configured).not.toBe(true);
  expect(JSON.stringify(report)).not.toContain('a'.repeat(64));
  expect((await stat(file)).mode & 0o777).toBe(0o600);
});

it('records failures before the first RPC without exposing arbitrary error messages', async () => {
  const files = await setupFiles();
  await expect(
    runReportedSetup({
      ...files,
      expectedId: 'test-device',
      createRpc: () => {
        throw new Error('password=private-value');
      },
    }),
  ).rejects.toThrow('CONNECTION_SETUP_FAILED');
  const [directory] = await readdir(files.reportRoot);
  const report = JSON.parse(
    await readFile(join(files.reportRoot, directory, 'report.json'), 'utf8'),
  );
  expect(report).toMatchObject({
    status: 'failed',
    stage: 'initialize-rpc',
    error: 'CONNECTION_SETUP_FAILED',
  });
  expect(JSON.stringify(report)).not.toContain('private-value');
});

it('persists progress before each RPC and writes success only after configuration verification', async () => {
  const files = await setupFiles();
  let latestPath = '';
  const rpc: SetupRpc = async (method) => {
    const progress = JSON.parse(await readFile(latestPath, 'utf8'));
    expect(progress.status).toBe('running');
    expect(progress.lastRpc).toBe(method);
    switch (method) {
      case 'Shelly.GetDeviceInfo':
        return { id: 'test-device', auth_en: true };
      case 'Ws.GetConfig':
        return {
          enable: true,
          server:
            'wss://smart-gate.access-hub.workers.dev/devices/shelly/connect',
          ssl_ca: 'ca.pem',
        };
      case 'MQTT.GetConfig':
        return { enable: false };
      case 'BLE.GetConfig':
        return { rpc: { enable: false } };
      case 'KVS.List':
        return { keys: { smartgate_auth: { etag: 'etag' } } };
      case 'KVS.Get':
        return { value: 'a'.repeat(64), etag: 'etag' };
      case 'Ws.GetStatus':
        return { connected: false };
      default:
        throw new Error('UNEXPECTED_RPC');
    }
  };
  const result = await runReportedSetup({
    ...files,
    expectedId: 'test-device',
    createRpc: () => rpc,
    onReportCreated: (path) => {
      latestPath = path;
    },
  });
  const report = JSON.parse(await readFile(result.path, 'utf8'));
  expect(report).toMatchObject({
    status: 'succeeded',
    stage: 'complete',
    configured: true,
    connected: false,
  });
  expect(report.error).toBeUndefined();
});
