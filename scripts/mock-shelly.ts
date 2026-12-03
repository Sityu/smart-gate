import {
  startMockShelly,
  MOCK_DEVICE_ID,
  MOCK_PASSWORD,
} from './lib/mock-shelly';

const mock = await startMockShelly();
console.log(`Mock Shelly (loopback only): ${mock.baseUrl}`);
console.log(`Device ID: ${MOCK_DEVICE_ID}; fake password: ${MOCK_PASSWORD}`);
console.log(`Read-only WebSocket: ${mock.wsUrl}`);
console.log('This is simulated data. No hardware is contacted.');
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void mock.close().then(() => process.exit(0));
  });
}
