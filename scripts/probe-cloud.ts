import { mockCloudSettings } from './lib/mock-cloud-settings';

try {
  const { base, readerToken } = mockCloudSettings();
  const started = performance.now();
  const response = await fetch(new URL('/api/v1/gates/mock/status', base), {
    headers: { Authorization: `Bearer ${readerToken}` },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  console.log(
    `HTTP ${response.status}; round trip ${Math.round(performance.now() - started)} ms`,
  );
  // Only print the documented response fields, not arbitrary upstream output.
  const body = (await response.json()) as Record<string, unknown>;
  if (response.ok && body.simulated === true) {
    const {
      id,
      simulated,
      online,
      firmware,
      temperature,
      wifiRssi,
      relayActive,
      gatePosition,
      observedAt,
    } = body;
    console.log(
      JSON.stringify(
        {
          id,
          simulated,
          online,
          firmware,
          temperature,
          wifiRssi,
          relayActive,
          gatePosition,
          observedAt,
        },
        null,
        2,
      ),
    );
  } else {
    console.error(
      'No fresh mock telemetry. Check the mock process and matching deployed tokens.',
    );
    process.exitCode = 1;
  }
} catch {
  console.error('Cloud probe failed. Check .dev.vars and connectivity.');
  process.exitCode = 1;
}
