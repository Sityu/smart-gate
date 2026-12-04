import { tokensMatch, validDeviceToken } from './transport/deviceToken';

export type DeviceMode = 'mock' | 'shelly';
type DeviceSettings = {
  GATE_DEVICE?: string;
  SHELLY_DEVICE_ID?: string;
  SHELLY_CONTROL_ENABLED?: string;
  SHELLY_DEVICE_TOKEN?: string;
  MOCK_DEVICE_TOKEN?: string;
  MOCK_READER_TOKEN?: string;
  AUTH_ADMIN_TOKEN?: string;
};

export function selectedDevice(env: DeviceSettings): DeviceMode | null {
  const mode = env.GATE_DEVICE ?? 'mock';
  return mode === 'mock' || mode === 'shelly' ? mode : null;
}

// Deployment opt-in; permissions remain attached to the logical gate.
export function controlEnabled(env: DeviceSettings, mode: DeviceMode) {
  return (
    selectedDevice(env) === mode &&
    (mode === 'mock' || env.SHELLY_CONTROL_ENABLED === 'true')
  );
}

export function deviceIdentity(env: DeviceSettings, mode: DeviceMode) {
  return mode === 'mock' ? 'shelly1g3-mock' : (env.SHELLY_DEVICE_ID ?? '');
}

export function deviceToken(env: DeviceSettings, mode: DeviceMode) {
  return mode === 'mock' ? env.MOCK_DEVICE_TOKEN : env.SHELLY_DEVICE_TOKEN;
}

export async function deviceConfigured(env: DeviceSettings, mode: DeviceMode) {
  const token = deviceToken(env, mode);
  if (!validDeviceToken(token)) return false;
  if (mode === 'mock')
    return (
      validDeviceToken(env.MOCK_READER_TOKEN) &&
      !(await tokensMatch(token, env.MOCK_READER_TOKEN))
    );
  const identity = deviceIdentity(env, mode);
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/.test(identity) ||
    identity === 'shelly1g3-mock'
  )
    return false;
  for (const other of [
    env.MOCK_DEVICE_TOKEN,
    env.MOCK_READER_TOKEN,
    env.AUTH_ADMIN_TOKEN,
  ]) {
    if (validDeviceToken(other) && (await tokensMatch(token, other)))
      return false;
  }
  return true;
}

// Optional in mock deployments: do not make real credentials a prerequisite for local development.
declare global {
  interface Env {
    SHELLY_DEVICE_TOKEN?: string;
  }
}
