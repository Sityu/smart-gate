import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createConnectionRpc } from './lib/shelly-connection-rpc';
import { runReportedSetup, setupErrorCode } from './lib/shelly-setup-report';

try {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: 'http://192.168.1.207' },
    },
  });
  console.log('Configuring native WSS for read-only backend connectivity.');
  const { path, report } = await runReportedSetup({
    createRpc: () => createConnectionRpc(values.host, readFileSync(0, 'utf8')),
    expectedId: 'shelly1g3-d885ac029654',
    varsFile: fileURLToPath(new URL('../.dev.vars', import.meta.url)),
    reportRoot: fileURLToPath(
      new URL('../device/private-exports/', import.meta.url),
    ),
    onReportCreated: (path) => console.log(`Private setup report: ${path}`),
  });
  console.log(`Connection settings verified. Private report: ${path}`);
  console.log(
    `WebSocket connected: ${report.connected}; device reports restart required: ${report.restartRequired}.`,
  );
  console.log(
    'No relay, script, or reboot command was sent. Backend credentials, mode and authenticated telemetry must be verified separately.',
  );
} catch (error) {
  // Only print our fixed error codes, never device responses or credential values.
  console.error(setupErrorCode(error));
  console.error(
    'Setup may have partially completed. Keep .dev.vars and rerun with the same credential after resolving the error.',
  );
  process.exitCode = 1;
}
