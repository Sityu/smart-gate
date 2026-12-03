import { isRecord, ReadonlyShellyRpc } from './ReadonlyShellyRpc';

export async function readMockStatus(rpc: ReadonlyShellyRpc) {
  const [device, status] = await Promise.all([
    rpc.request('Shelly.GetDeviceInfo'),
    rpc.request('Shelly.GetStatus'),
  ]);
  const relay = status['switch:0'];
  const wifi = status.wifi;
  if (
    device.id !== 'shelly1g3-mock' ||
    typeof device.ver !== 'string' ||
    device.ver.length === 0 ||
    device.ver.length > 64 ||
    !isRecord(relay) ||
    typeof relay.output !== 'boolean' ||
    !isRecord(relay.temperature) ||
    typeof relay.temperature.tC !== 'number' ||
    !Number.isFinite(relay.temperature.tC) ||
    !isRecord(wifi) ||
    typeof wifi.rssi !== 'number' ||
    !Number.isInteger(wifi.rssi) ||
    wifi.rssi > 0 ||
    wifi.rssi < -127
  )
    throw new Error('INVALID_DEVICE_STATUS');
  return {
    id: 'mock',
    simulated: true,
    online: true,
    firmware: device.ver,
    temperature: relay.temperature.tC,
    wifiRssi: wifi.rssi,
    relayActive: relay.output,
    gatePosition: 'unknown',
    observedAt: new Date().toISOString(),
  };
}
