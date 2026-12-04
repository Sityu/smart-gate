import { expect, it } from 'vitest';
import { deviceConfigured, selectedDevice } from '../src/device';

const config = {
  GATE_DEVICE: 'shelly',
  SHELLY_DEVICE_ID: 'shelly1g3-012345abcdef',
  SHELLY_DEVICE_TOKEN: '4'.repeat(64),
  MOCK_DEVICE_TOKEN: '1'.repeat(64),
  MOCK_READER_TOKEN: '2'.repeat(64),
  AUTH_ADMIN_TOKEN: '3'.repeat(64),
};

it('selects only explicit supported modes, retaining the pre-configuration mock default', () => {
  expect(selectedDevice({})).toBe('mock');
  expect(selectedDevice(config)).toBe('shelly');
  expect(selectedDevice({ GATE_DEVICE: 'shelley' })).toBeNull();
  expect(selectedDevice({ GATE_DEVICE: '' })).toBeNull();
});

it('requires a separate real credential and exact device identity before enabling connectivity', async () => {
  expect(await deviceConfigured(config, 'shelly')).toBe(true);
  for (const SHELLY_DEVICE_TOKEN of [
    '',
    'short',
    config.MOCK_DEVICE_TOKEN,
    config.MOCK_READER_TOKEN,
    config.AUTH_ADMIN_TOKEN,
  ]) {
    expect(
      await deviceConfigured({ ...config, SHELLY_DEVICE_TOKEN }, 'shelly'),
    ).toBe(false);
  }
  for (const SHELLY_DEVICE_ID of [
    '',
    'shelly1g3-mock',
    'device/path',
    ' device ',
  ]) {
    expect(
      await deviceConfigured({ ...config, SHELLY_DEVICE_ID }, 'shelly'),
    ).toBe(false);
  }
  expect(
    await deviceConfigured(
      { ...config, MOCK_DEVICE_TOKEN: undefined, MOCK_READER_TOKEN: undefined },
      'shelly',
    ),
  ).toBe(true);
  expect(
    await deviceConfigured(
      { ...config, SHELLY_DEVICE_TOKEN: undefined },
      'mock',
    ),
  ).toBe(true);
});
