import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { isRecord } from '../../src/transport/ReadonlyShellyRpc';
import { connectionServer } from './shelly-connect';
import type { SetupRpc } from './shelly-connect';

const readMethods = new Set([
  'Shelly.GetDeviceInfo',
  'MQTT.GetConfig',
  'BLE.GetConfig',
  'Ws.GetConfig',
  'Ws.GetStatus',
]);
const quote = (value: string) =>
  `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

async function writeAuthorization(url: URL, password: string): Promise<string> {
  // Firmware 2.x permits nonce reuse across requests. Obtain the challenge with
  // a harmless read so the write's first POST already has auth and a full body.
  let response: Response;
  try {
    response = await fetch(new URL('/rpc/Ws.GetConfig', url), {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error('LOCAL_AUTH_CHALLENGE_FAILED');
  }
  const challenge = response.headers.get('www-authenticate') ?? '';
  await response.body?.cancel();
  const fields = Object.fromEntries(
    [...challenge.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map((m) => [
      m[1],
      m[2] ?? m[3],
    ]),
  );
  if (
    response.status !== 401 ||
    !challenge.startsWith('Digest ') ||
    fields.algorithm !== 'SHA-256' ||
    fields.qop !== 'auth' ||
    !/^[\w-]+$/.test(fields.realm ?? '') ||
    !/^[A-Za-z0-9+/=_-]+$/.test(fields.nonce ?? '')
  )
    throw new Error('LOCAL_AUTH_CHALLENGE_INVALID');
  const hash = (value: string) =>
    createHash('sha256').update(value).digest('hex');
  const cnonce = randomBytes(16).toString('hex');
  const nc = '00000001';
  const digest = hash(
    `${hash(`admin:${fields.realm}:${password}`)}:${fields.nonce}:${nc}:${cnonce}:auth:${hash(`POST:${url.pathname}`)}`,
  );
  return `Digest username="admin", realm="${fields.realm}", nonce="${fields.nonce}", uri="${url.pathname}", algorithm=SHA-256, qop=auth, nc=${nc}, cnonce="${cnonce}", response="${digest}"`;
}

function allowed(method: string, params: Record<string, unknown>) {
  if (readMethods.has(method)) return Object.keys(params).length === 0;
  if (method === 'KVS.List')
    return JSON.stringify(params) === '{"match":"smartgate_auth"}';
  if (method === 'KVS.Get')
    return JSON.stringify(params) === '{"key":"smartgate_auth"}';
  if (method === 'KVS.Set')
    return (
      Object.keys(params).length === 2 &&
      params.key === 'smartgate_auth' &&
      typeof params.value === 'string' &&
      /^[a-f0-9]{64}$/.test(params.value)
    );
  if (method === 'Ws.SetConfig') {
    const config = params.config;
    return (
      Object.keys(params).length === 1 &&
      isRecord(config) &&
      Object.keys(config).length === 3 &&
      config.enable === true &&
      config.server === connectionServer &&
      config.ssl_ca === 'ca.pem'
    );
  }
  return false;
}

export function createConnectionRpc(
  baseUrl: string,
  password: string,
): SetupRpc {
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
    [...password].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw new Error('INVALID_PASSWORD_INPUT');
  return async (method, params = {}) => {
    if (!allowed(method, params)) throw new Error('METHOD_NOT_ALLOWED');
    const url = new URL(`/rpc/${method}`, base);
    const write = method === 'KVS.Set' || method === 'Ws.SetConfig';
    // Public reads need GET: curl's empty initial Digest POST is rejected by
    // Shelly before any challenge. Write payloads and passwords stay in stdin.
    let config = '';
    if (write) {
      const authorization = await writeAuthorization(url, password);
      config = `header = ${quote(`Authorization: ${authorization}`)}\ndata = ${quote(JSON.stringify(params))}\n`;
    } else {
      config = `user = ${quote(`admin:${password}`)}\n`;
      for (const [key, value] of Object.entries(params))
        url.searchParams.set(key, String(value));
    }
    return new Promise((resolve, reject) => {
      const child = spawn(
        'curl',
        [
          '-q',
          '--silent',
          '--fail',
          ...(write ? [] : ['--digest']),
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
          '--header',
          'Content-Type: application/json',
          '--config',
          '-',
          '--write-out',
          '\n%{http_code}',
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
        const output = Buffer.concat(chunks).toString('utf8');
        const split = output.lastIndexOf('\n');
        const httpStatus = Number(output.slice(split + 1));
        if (status !== 0 || bytes > 262144) {
          if (bytes <= 262144 && httpStatus >= 400 && httpStatus <= 599)
            reject(new Error(`LOCAL_RPC_HTTP_${httpStatus}:${method}`));
          else fail();
          return;
        }
        try {
          const result: unknown = JSON.parse(output.slice(0, split));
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
