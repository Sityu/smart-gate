import { startCloudMock } from './lib/cloud-mock';
import { mockCloudSettings } from './lib/mock-cloud-settings';

try {
  const { base, deviceToken } = mockCloudSettings();
  const target = new URL('/devices/mock/connect', base);
  target.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  console.log(`Starting simulated Shelly for ${base.origin}. Ctrl+C stops it.`);
  const mock = startCloudMock(target.href, deviceToken, (state) => {
    console.log(`Mock cloud connection: ${state}`);
    if (state.startsWith('rejected:')) process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => mock.stop());
} catch {
  console.error(
    'Mock setup failed. Run npm run mock:setup and check --url. No credential values are logged.',
  );
  process.exitCode = 1;
}
