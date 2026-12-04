import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { parseArgs, parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

try {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      revoke: { type: 'boolean', default: false },
      'gate-control': { type: 'string' },
      'gate-details': { type: 'string' },
      'mock-control': { type: 'string' }, // Legacy CLI alias.
    },
  });
  if (!values.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))
    throw new Error('Email required');
  const control = values['gate-control'] ?? values['mock-control'];
  if (values['gate-control'] && values['mock-control'])
    throw new Error('Use one control option');
  if (
    control !== undefined &&
    (!['grant', 'revoke'].includes(control) || values.revoke)
  )
    throw new Error(
      'Use --gate-control grant or --gate-control revoke separately from --revoke',
    );
  const details = values['gate-details'];
  if (
    details !== undefined &&
    (!['grant', 'revoke'].includes(details) ||
      control !== undefined ||
      values.revoke)
  )
    throw new Error('Use --gate-details grant|revoke separately');
  const permission = details ?? control;
  const base = 'https://smart-gate.access-hub.workers.dev';
  const vars = parseEnv(
    await readFile(new URL('../.dev.vars', import.meta.url), 'utf8'),
  );
  if (!/^[a-f0-9]{64}$/.test(vars.AUTH_ADMIN_TOKEN ?? ''))
    throw new Error('Run auth:setup');
  const response = await fetch(
    `${base}/api/v1/admin/${details ? 'gate-details' : control ? 'gate-control' : values.revoke ? 'revoke' : 'invites'}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${vars.AUTH_ADMIN_TOKEN}`,
      },
      body: JSON.stringify({
        email: values.email,
        ...(permission ? { enabled: permission === 'grant' } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw new Error('Admin request failed');
  if (permission)
    console.log(
      `Gate-${details ? 'details' : 'control'} permission ${permission === 'grant' ? 'granted' : 'revoked'}.`,
    );
  else if (values.revoke)
    console.log(
      'Access revoked, including existing sessions and pending invitations.',
    );
  else {
    const result = (await response.json()) as {
      token?: unknown;
      expiresAt?: unknown;
    };
    if (
      typeof result.token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(result.token) ||
      typeof result.expiresAt !== 'string'
    )
      throw new Error('Invalid response');
    const folder = new URL('../.auth/', import.meta.url);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const file = new URL(`invitation-${randomUUID()}.txt`, folder);
    await writeFile(
      file,
      `smartGate invitation for ${values.email}\nExpires: ${result.expiresAt}\n\n${base}/auth#invite=${result.token}\n\nShare only with the invited person. This single-use link authorizes passkey enrollment.\n`,
      { mode: 0o600, flag: 'wx' },
    );
    console.log(`Invitation saved privately: ${fileURLToPath(file)}`);
    console.log(
      'No email was sent. The enrollment link is not printed or committed.',
    );
  }
} catch {
  console.error(
    'Auth administration failed. Check --email, optional --gate-control or --gate-details grant|revoke, local auth setup, and the deployed backend. No credential values are logged.',
  );
  process.exitCode = 1;
}
