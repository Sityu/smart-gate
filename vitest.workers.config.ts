import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Explicit synthetic bindings: never load local credentials into tests.
export function workersConfig(
  device: 'mock' | 'shelly',
  physicalControl = false,
) {
  return defineConfig({
    plugins: [
      cloudflareTest({
        main: './src/api/index.ts',
        miniflare: {
          compatibilityDate: '2026-12-03',
          durableObjects: {
            HOUSEHOLD_AUTH: { className: 'HouseholdAuth', useSQLite: true },
            GATE_CONNECTION: { className: 'GateConnection', useSQLite: true },
          },
          bindings: {
            APP_ORIGIN: 'https://example.com',
            GATE_DEVICE: device,
            SHELLY_CONTROL_ENABLED: physicalControl ? 'true' : 'false',
            SHELLY_DEVICE_ID: 'shelly1g3-012345abcdef',
            SHELLY_DEVICE_TOKEN: '4'.repeat(64),
            AUTH_ADMIN_TOKEN: '3'.repeat(64),
            MOCK_DEVICE_TOKEN: '1'.repeat(64),
            MOCK_READER_TOKEN: '2'.repeat(64),
          },
        },
      }),
    ],
    test: {
      include:
        device === 'shelly'
          ? [
              physicalControl
                ? 'tests/workers/shelly-control.test.ts'
                : 'tests/workers/shelly-connection.test.ts',
            ]
          : ['tests/workers/*.test.ts'],
      exclude:
        device === 'mock'
          ? [
              'tests/workers/shelly-control.test.ts',
              'tests/workers/shelly-connection.test.ts',
            ]
          : [],
      testTimeout: 10000,
    },
  });
}
export default workersConfig('mock');
