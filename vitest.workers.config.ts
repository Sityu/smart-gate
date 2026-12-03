import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Explicit synthetic bindings: never load local credentials into tests.
export default defineConfig({
  plugins: [
    cloudflareTest({
      main: './src/api/index.ts',
      miniflare: {
        compatibilityDate: '2026-12-03',
        durableObjects: {
          GATE_CONNECTION: { className: 'GateConnection', useSQLite: true },
        },
        bindings: {
          MOCK_DEVICE_TOKEN: '1'.repeat(64),
          MOCK_READER_TOKEN: '2'.repeat(64),
        },
      },
    }),
  ],
  test: { include: ['tests/workers/*.test.ts'], testTimeout: 10000 },
});
