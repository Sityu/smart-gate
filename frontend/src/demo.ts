export const scenarios = {
  fresh: 'Fresh status',
  loading: 'Loading',
  stale: 'Stale observation',
  offline: 'Device offline',
  unauthorized: 'Session expired',
  busy: 'Device busy',
  timeout: 'Timeout / unknown',
  failure: 'Service failure',
};

export type Scenario = keyof typeof scenarios;

// Matches the read-only mock telemetry, without importing Worker runtime types.
export type GateTelemetry = {
  id: string;
  simulated: boolean;
  online: boolean;
  firmware: string;
  temperature: number;
  wifiRssi: number;
  relayActive: boolean;
  gatePosition: 'unknown';
  observedAt: string;
};

// A frontend view model, not a proposed browser API or authentication contract.
export type GateObservation = {
  telemetry?: GateTelemetry;
  device: 'online' | 'offline' | 'unknown';
  service: 'available' | 'unavailable';
  issue?: Exclude<Scenario, 'fresh' | 'loading' | 'stale'>;
};

export const staleAfterMs = 60_000;
export const fullTravelMs = 15_000;
export const fullOpeningMs = 26_000;
export const partialOpeningFraction = 0.22;
export const demoDurationMs = {
  start: fullOpeningMs,
  pedestrian: fullTravelMs * partialOpeningFraction,
};

function fixture(scenario: Scenario): GateObservation {
  const age = scenario === 'stale' ? 5 * 60_000 : 0;
  const telemetry: GateTelemetry = {
    id: 'mock',
    simulated: true,
    online: true,
    firmware: '2.2.0',
    temperature: 24.2,
    wifiRssi: -67,
    relayActive: false,
    gatePosition: 'unknown',
    observedAt: new Date(Date.now() - age).toISOString(),
  };

  if (scenario === 'fresh' || scenario === 'stale') {
    return { telemetry, device: 'online', service: 'available' };
  }
  if (scenario === 'offline') {
    return {
      telemetry: {
        ...telemetry,
        observedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      },
      device: 'offline',
      service: 'available',
      issue: 'offline',
    };
  }
  return {
    device: 'unknown',
    service: scenario === 'failure' ? 'unavailable' : 'available',
    issue: scenario === 'loading' ? undefined : scenario,
  };
}

// Intentionally local: no fetch, credentials, device transport, or motion API.
// Replace this read boundary after the backend supplies a browser API contract.
export function readDemoStatus(
  scenario: Scenario,
  signal: AbortSignal,
): Promise<GateObservation> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer =
      scenario === 'loading'
        ? undefined
        : setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve(fixture(scenario));
          }, 400);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}
