import { randomBytes } from 'node:crypto';
import { appendFile, chmod, readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { isRecord } from '../../src/transport/ReadonlyShellyRpc';

export type SetupRpc = (
  method: string,
  params?: Record<string, unknown>,
) => Promise<Record<string, unknown>>;
export const connectionServer =
  'wss://smart-gate.access-hub.workers.dev/devices/shelly/connect';
const key = 'smartgate_auth';

export async function configureConnection(
  rpc: SetupRpc,
  expectedId: string,
  token: string,
) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new Error('INVALID_DEVICE_CREDENTIAL');
  const device = await rpc('Shelly.GetDeviceInfo');
  if (device.id !== expectedId) throw new Error('DEVICE_ID_MISMATCH');
  if (device.auth_en !== true) throw new Error('LOCAL_AUTH_REQUIRED');
  const ws = await rpc('Ws.GetConfig');
  if (ws.server && ws.server !== connectionServer)
    throw new Error('EXISTING_WS_DESTINATION');
  const mqtt = await rpc('MQTT.GetConfig');
  if (
    mqtt.enable !== false &&
    !(mqtt.enable === true && mqtt.enable_rpc === false)
  )
    throw new Error('MQTT_RPC_REVIEW_REQUIRED');
  const ble = await rpc('BLE.GetConfig');
  if (!isRecord(ble.rpc) || typeof ble.rpc.enable !== 'boolean')
    throw new Error('BLE_RPC_REVIEW_REQUIRED');
  const list = await rpc('KVS.List', { match: key });
  if (!isRecord(list.keys)) throw new Error('INVALID_KVS_LIST');
  if (!Object.hasOwn(list.keys, key))
    await rpc('KVS.Set', { key, value: token });
  const credential = await rpc('KVS.Get', { key });
  if (credential.value !== token) throw new Error('DEVICE_CREDENTIAL_MISMATCH');
  let restartRequired = false;
  if (
    ws.enable !== true ||
    ws.server !== connectionServer ||
    ws.ssl_ca !== 'ca.pem'
  ) {
    const result = await rpc('Ws.SetConfig', {
      config: { enable: true, server: connectionServer, ssl_ca: 'ca.pem' },
    });
    restartRequired = result.restart_required === true;
  }
  const verified = await rpc('Ws.GetConfig');
  if (
    verified.enable !== true ||
    verified.server !== connectionServer ||
    verified.ssl_ca !== 'ca.pem'
  )
    throw new Error('WS_CONFIG_NOT_VERIFIED');
  const status = await rpc('Ws.GetStatus');
  return {
    deviceId: expectedId,
    bleRpcEnabled: ble.rpc.enable,
    configured: true,
    connected: status.connected === true,
    restartRequired,
  };
}

export async function loadDeviceToken(file: string): Promise<string> {
  // Keep the existing file and tokens. A failed device setup can be rerun safely
  // with the same credential, including after a partially successful write.
  const contents = await readFile(file, 'utf8');
  const vars = parseEnv(contents);
  const token = vars.SHELLY_DEVICE_TOKEN ?? randomBytes(32).toString('hex');
  if (
    !/^[a-f0-9]{64}$/.test(token) ||
    [
      vars.MOCK_DEVICE_TOKEN,
      vars.MOCK_READER_TOKEN,
      vars.AUTH_ADMIN_TOKEN,
    ].includes(token)
  )
    throw new Error('INVALID_DEVICE_CREDENTIAL');
  await chmod(file, 0o600);
  if (vars.SHELLY_DEVICE_TOKEN === undefined)
    await appendFile(file, `\nSHELLY_DEVICE_TOKEN=${token}\n`);
  return token;
}
