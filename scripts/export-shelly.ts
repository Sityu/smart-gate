import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { collectExport, createLocalReader } from './lib/shelly-export';

try {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: 'http://192.168.1.207' },
      'device-id': { type: 'string', default: 'shelly1g3-d885ac029654' },
      'script-id': { type: 'string', default: '1' },
    },
  });
  const password = readFileSync(0, 'utf8');
  const result = await collectExport(
    createLocalReader(values.host, password),
    values['device-id'],
    Number(values['script-id']),
  );
  const root = fileURLToPath(
    new URL('../device/private-exports/', import.meta.url),
  );
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(root, 'snapshot-'));
  await writeFile(join(directory, 'script.js'), result.code, {
    mode: 0o600,
    flag: 'wx',
  });
  await writeFile(
    join(directory, 'metadata.json'),
    `${JSON.stringify(result.metadata, null, 2)}\n`,
    { mode: 0o600, flag: 'wx' },
  );
  console.log(`Exported to ${directory}`);
  console.log(`SHA-256: ${result.metadata.sha256}`);
  console.log(
    'Private local backup only. Review for secrets before copying any file into Git.',
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : 'EXPORT_FAILED');
  process.exitCode = 1;
}
