import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isRecord } from '../../src/transport/ReadonlyShellyRpc';

export type RpcReader = (
  method: string,
  params?: Record<string, string | number>,
) => Promise<Record<string, unknown>>;

const exportMethods = new Set([
  'Shelly.GetDeviceInfo',
  'Script.List',
  'Script.GetCode',
  'Switch.GetConfig',
  'Ws.GetConfig',
  'Ws.GetStatus',
]);
const maxBytes = 128 * 1024;

async function readCode(read: RpcReader, id: number): Promise<string> {
  let code = '';
  let offset = 0;
  let total: number | undefined;
  for (let page = 0; page < 256; page++) {
    const chunk = await read('Script.GetCode', { id, offset, len: 1024 });
    if (
      typeof chunk.data !== 'string' ||
      typeof chunk.left !== 'number' ||
      !Number.isSafeInteger(chunk.left) ||
      chunk.left < 0
    )
      throw new Error('INVALID_SCRIPT_CHUNK');
    const size = Buffer.byteLength(chunk.data, 'utf8');
    if (size === 0 && chunk.left > 0) throw new Error('INVALID_SCRIPT_CHUNK');
    offset += size;
    if (offset + chunk.left > maxBytes) throw new Error('SCRIPT_TOO_LARGE');
    if (total !== undefined && offset + chunk.left !== total)
      throw new Error('SCRIPT_CHANGED_DURING_EXPORT');
    total = offset + chunk.left;
    code += chunk.data;
    if (chunk.left === 0) return code;
  }
  throw new Error('TOO_MANY_SCRIPT_CHUNKS');
}

export async function collectExport(
  read: RpcReader,
  expectedDeviceId: string,
  scriptId = 1,
) {
  if (!Number.isSafeInteger(scriptId) || scriptId < 1)
    throw new Error('INVALID_SCRIPT_ID');
  const device = await read('Shelly.GetDeviceInfo');
  if (device.id !== expectedDeviceId) throw new Error('DEVICE_ID_MISMATCH');
  const list = await read('Script.List');
  const script = Array.isArray(list.scripts)
    ? list.scripts.find((value) => isRecord(value) && value.id === scriptId)
    : undefined;
  if (!isRecord(script)) throw new Error('SCRIPT_NOT_FOUND');
  const code = await readCode(read, scriptId);
  if (code !== (await readCode(read, scriptId)))
    throw new Error('SCRIPT_CHANGED_DURING_EXPORT');
  const relay = await read('Switch.GetConfig', { id: 0 });
  const websocket = await read('Ws.GetConfig');
  const wsStatus = await read('Ws.GetStatus');
  return {
    code,
    metadata: {
      exportedAt: new Date().toISOString(),
      sha256: createHash('sha256').update(code).digest('hex'),
      device: {
        id: device.id,
        model: device.model,
        firmware: device.ver,
        firmwareBuild: device.fw_id,
      },
      script: {
        id: script.id,
        name: script.name,
        enable: script.enable,
        running: script.running,
      },
      relay: {
        id: relay.id,
        initial_state: relay.initial_state,
        in_mode: relay.in_mode,
        auto_off: relay.auto_off,
        auto_off_delay: relay.auto_off_delay,
      },
      websocket: {
        enabled: websocket.enable,
        connected: wsStatus.connected,
        tlsCa: websocket.ssl_ca,
        serverConfigured:
          typeof websocket.server === 'string' && websocket.server.length > 0,
      },
    },
  };
}

export function createLocalReader(
  baseUrl: string,
  password: string,
): RpcReader {
  const base = new URL(baseUrl);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  )
    throw new Error('INVALID_DEVICE_URL');
  if (
    !password ||
    [...password].some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new Error('INVALID_PASSWORD_INPUT');
  // Pass credentials through stdin, never argv, the environment, or a file.
  const config = `user = "admin:${password.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"\n`;
  return async (method, params = {}) => {
    if (!exportMethods.has(method)) throw new Error('METHOD_NOT_ALLOWED');
    const url = new URL(`/rpc/${method}`, base);
    for (const [key, value] of Object.entries(params))
      url.searchParams.set(key, String(value));
    return new Promise((resolve, reject) => {
      const child = spawn(
        'curl',
        [
          '-q',
          '--silent',
          '--fail',
          '--digest',
          '--connect-timeout',
          '3',
          '--max-time',
          '10',
          '--max-filesize',
          '262144',
          '--noproxy',
          '*',
          '--proto',
          '=http,https',
          '--config',
          '-',
          url.href,
        ],
        { stdio: ['pipe', 'pipe', 'ignore'] },
      );
      const chunks: Buffer[] = [];
      let bytes = 0;
      const fail = () => reject(new Error(`LOCAL_RPC_FAILED:${method}`));
      child.on('error', fail);
      child.stdin.on('error', fail);
      child.stdout.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 262144) {
          child.kill();
          fail();
          return;
        }
        chunks.push(chunk);
      });
      child.on('close', (status) => {
        if (status !== 0 || bytes > 262144) {
          fail();
          return;
        }
        try {
          const result: unknown = JSON.parse(
            Buffer.concat(chunks).toString('utf8'),
          );
          if (!isRecord(result) || 'error' in result || 'code' in result) {
            fail();
            return;
          }
          resolve(result);
        } catch {
          fail();
        }
      });
      child.stdin.end(config);
    });
  };
}
