import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

// Exclusive create: never overwrite existing credentials or print their values.
try {
  await writeFile(
    new URL('../.dev.vars', import.meta.url),
    `MOCK_DEVICE_TOKEN=${randomBytes(32).toString('hex')}\nMOCK_READER_TOKEN=${randomBytes(32).toString('hex')}\n`,
    { mode: 0o600, flag: 'wx' },
  );
  console.log(
    'Created private .dev.vars with separate random mock device and reader tokens.',
  );
} catch {
  console.error(
    'Could not create .dev.vars. If it already exists, keep it; no values were overwritten.',
  );
  process.exitCode = 1;
}
