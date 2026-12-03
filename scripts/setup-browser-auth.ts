import { randomBytes } from 'node:crypto';
import { readFile, appendFile, chmod } from 'node:fs/promises';
import { parseEnv } from 'node:util';

try {
  const file = new URL('../.dev.vars', import.meta.url);
  const contents = await readFile(file, 'utf8');
  const vars = parseEnv(contents);
  if (vars.AUTH_ADMIN_TOKEN) {
    if (!/^[a-f0-9]{64}$/.test(vars.AUTH_ADMIN_TOKEN))
      throw new Error('Invalid existing token');
    console.log('Existing private auth administrator credential retained.');
  } else {
    await chmod(file, 0o600);
    await appendFile(
      file,
      `\nAUTH_ADMIN_TOKEN=${randomBytes(32).toString('hex')}\n`,
    );
    console.log(
      'Added a separate private auth administrator credential to .dev.vars.',
    );
  }
} catch {
  console.error(
    'Auth setup failed. Check the existing private .dev.vars file; no credential values are logged.',
  );
  process.exitCode = 1;
}
