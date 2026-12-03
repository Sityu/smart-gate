import { readFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';

export function mockCloudSettings() {
  const { values } = parseArgs({
    options: {
      url: {
        type: 'string',
        default: 'https://smart-gate.sandorfi-istvan.workers.dev',
      },
    },
  });
  const base = new URL(values.url);
  if (
    (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && base.hostname === '127.0.0.1')) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  )
    throw new Error('INVALID_MOCK_URL');
  const tokens = parseEnv(
    readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8'),
  );
  const deviceToken = tokens.MOCK_DEVICE_TOKEN ?? '';
  const readerToken = tokens.MOCK_READER_TOKEN ?? '';
  if (
    !/^[a-f0-9]{64}$/.test(deviceToken) ||
    !/^[a-f0-9]{64}$/.test(readerToken)
  )
    throw new Error('INVALID_MOCK_CREDENTIALS');
  return {
    base,
    deviceToken,
    readerToken,
  };
}
