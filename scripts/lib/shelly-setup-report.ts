import { mkdir, mkdtemp, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configureConnection, loadDeviceToken } from './shelly-connect';
import type { SetupRpc } from './shelly-connect';

export function setupErrorCode(error: unknown): string {
  return error instanceof Error &&
    /^[A-Z0-9_]+(?::[A-Za-z.]+)?$/.test(error.message)
    ? error.message
    : 'CONNECTION_SETUP_FAILED';
}

export async function runReportedSetup(options: {
  reportRoot: string;
  varsFile: string;
  expectedId: string;
  createRpc: () => SetupRpc;
  onReportCreated?: (path: string) => void;
}) {
  let directory: string;
  try {
    await mkdir(options.reportRoot, { recursive: true, mode: 0o700 });
    directory = await mkdtemp(join(options.reportRoot, 'connection-'));
  } catch {
    throw new Error('SETUP_REPORT_CREATE_FAILED');
  }
  const path = join(directory, 'report.json');
  const progress: Record<string, unknown> = {
    startedAt: new Date().toISOString(),
    status: 'running',
    stage: 'initialize-rpc',
  };
  const save = async () => {
    try {
      // Atomic replacement keeps readers from observing half-written JSON.
      await writeFile(
        join(directory, 'report.tmp'),
        `${JSON.stringify({ ...progress, checkedAt: new Date().toISOString() }, null, 2)}\n`,
        { mode: 0o600 },
      );
      await rename(join(directory, 'report.tmp'), path);
    } catch {
      throw new Error('SETUP_REPORT_WRITE_FAILED');
    }
  };
  await save();
  options.onReportCreated?.(path);
  try {
    const rpc = options.createRpc();
    progress.stage = 'load-credential';
    await save();
    const token = await loadDeviceToken(options.varsFile);
    const trackedRpc: SetupRpc = async (method, params) => {
      progress.stage = 'device-rpc';
      progress.lastRpc = method;
      await save();
      return rpc(method, params);
    };
    const report = await configureConnection(
      trackedRpc,
      options.expectedId,
      token,
    );
    Object.assign(progress, report, { status: 'succeeded', stage: 'complete' });
    await save();
    return { path, report };
  } catch (error) {
    const code = setupErrorCode(error);
    Object.assign(progress, { status: 'failed', error: code });
    await save();
    // eslint-disable-next-line preserve-caught-error -- A nested cause could expose credentials through caller logging.
    throw new Error(code);
  }
}
