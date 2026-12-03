import { Square } from 'lucide-react';
import { CarIcon } from './CarIcon';
import { FootprintsIcon } from './FootprintsIcon';
import { demoDurationMs, scenarios } from './demo';
import type { Scenario } from './demo';
import { useGateDemo } from './useGateDemo';

const issueMessages = {
  offline: 'Device offline. Service available.',
  unauthorized: 'Session expired. Controls unavailable.',
  busy: 'Device busy. Try again after reloading.',
  timeout: 'Outcome unknown. No automatic retry.',
  failure: 'Service unavailable. Device status unknown.',
};

type UserDisplay = { name?: string; email?: string };

function GateScreen({
  scenario,
  user,
  lastOpenedAt,
}: {
  scenario: Scenario;
  user?: UserDisplay;
  lastOpenedAt?: string;
}) {
  const gate = useGateDemo(scenario);
  const { observation, refreshing, stale, action } = gate;
  const observedAt = observation?.telemetry?.observedAt;
  const temperature = observation?.telemetry?.temperature;
  const openedAt = lastOpenedAt ? new Date(lastOpenedAt) : undefined;
  const userLabel =
    user?.name?.trim() || user?.email?.trim() || 'Not signed in';
  let connectionState = 'unknown';
  let deviceStatus = 'Status unknown';
  if (refreshing) {
    connectionState = 'checking';
    deviceStatus = 'Checking device…';
  } else if (observation?.device === 'offline') {
    connectionState = 'offline';
    deviceStatus = 'Device offline';
  } else if (observation?.device === 'online') {
    connectionState = stale ? 'stale' : 'online';
    deviceStatus = stale ? 'Device status stale' : 'Device online';
  }
  const serviceStatus = refreshing
    ? 'Checking…'
    : observation?.service === 'available'
      ? 'Available'
      : 'Unavailable';

  let feedback = 'Ready to open.';
  if (gate.result === 'completed') {
    feedback = gate.canSimulate
      ? 'Ready for another opening.'
      : 'Please wait a moment…';
  }
  if (stale) feedback = 'Observation is stale. Reload to refresh.';
  if (observation?.issue) feedback = issueMessages[observation.issue];
  if (gate.result === 'stopped') feedback = 'Ready for another opening.';
  if (action) {
    const opening = action === 'start' ? 'Full opening' : 'Partial opening';
    feedback = `${opening} · ${gate.remainingSeconds}s remaining`;
  }
  if (refreshing) feedback = 'Checking simulated status…';

  return (
    <>
      <header className="site-header">
        <section
          className="device-connection"
          aria-label="Device connection"
          aria-live="polite"
          aria-atomic="true"
        >
          <span
            className={`connection-indicator ${connectionState === 'online' ? 'connection-online' : 'connection-offline'}`}
            title={deviceStatus}
            aria-hidden="true"
          />
          <span className="sr-only" data-testid="device-status">
            {deviceStatus}.{' '}
            {observedAt ? (
              <>
                {connectionState === 'stale' ? 'Last seen · ' : 'Checked · '}
                <time dateTime={observedAt}>
                  {new Date(observedAt).toLocaleTimeString('hu-HU', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </time>
              </>
            ) : (
              'No observation yet'
            )}
          </span>
          <dl className="last-opened" aria-label="Last opened">
            <dt>Last opened</dt>
            <dd>
              {openedAt && !Number.isNaN(openedAt.getTime()) ? (
                <time dateTime={openedAt.toISOString()}>
                  {openedAt.toLocaleString('hu-HU', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </time>
              ) : (
                'Unknown'
              )}
            </dd>
          </dl>
        </section>
        <div className="account-summary" aria-label="Signed-in user">
          <span className="detail-label">Account</span>
          <span className="account-name">{userLabel}</span>
        </div>
      </header>
      <main className="gate-controller">
        <h1>Gate control</h1>

        <div className="controls-grid">
          <button
            className="control-button pedestrian-button"
            aria-disabled={!gate.canSimulate}
            aria-busy={action === 'pedestrian'}
            aria-describedby="interaction-status"
            onClick={() => gate.simulate('pedestrian')}
          >
            <span className="control-icon">
              <FootprintsIcon />
            </span>
            <span className="control-label">On foot</span>
            <span className="control-caption">Partial opening</span>
            {action === 'pedestrian' && (
              <span
                className="action-progress"
                style={{ animationDuration: `${demoDurationMs.pedestrian}ms` }}
                aria-hidden="true"
              />
            )}
          </button>
          <button
            className="control-button gate-button"
            aria-disabled={!gate.canSimulate}
            aria-busy={action === 'start'}
            aria-describedby="interaction-status"
            onClick={() => gate.simulate('start')}
          >
            <span className="control-icon">
              <CarIcon />
            </span>
            <span className="control-label">Gate</span>
            <span className="control-caption">Full opening</span>
            {action === 'start' && (
              <span
                className="action-progress"
                style={{ animationDuration: `${demoDurationMs.start}ms` }}
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        <button
          className="stop-button"
          aria-disabled={!gate.canStop}
          aria-describedby="interaction-status"
          onClick={() => gate.simulate('start', 'stop')}
        >
          <Square size={16} fill="currentColor" aria-hidden="true" />
          STOP
        </button>

        <p
          className={`feedback ${observation?.issue || stale ? 'feedback-warning' : ''}`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          id="interaction-status"
        >
          {feedback}
        </p>

        <div className="connection-summary" aria-label="Connection details">
          <div className="temperature-summary" aria-label="Device temperature">
            <p className="detail-label">Device temperature</p>
            <div className="temperature-value">
              <p className="detail-value">
                {temperature === undefined
                  ? 'Unavailable'
                  : `${temperature.toFixed(1)} °C`}
              </p>
              {temperature !== undefined && (
                <p className="detail-note">
                  {stale || observation?.issue
                    ? 'Last known · simulated'
                    : 'Simulated'}
                </p>
              )}
            </div>
          </div>
          <dl>
            <div>
              <dt>Service</dt>
              <dd data-testid="service-status">{serviceStatus}</dd>
            </div>
          </dl>
        </div>
      </main>
    </>
  );
}

export default function App({
  user,
  lastOpenedAt,
}: {
  user?: UserDisplay;
  lastOpenedAt?: string;
}) {
  // Keep developer scenarios out of the control interface.
  const requested = new URLSearchParams(window.location.search).get('scenario');
  const scenario =
    requested && Object.hasOwn(scenarios, requested)
      ? (requested as Scenario)
      : 'fresh';

  return (
    <div className="app-shell">
      <GateScreen
        key={scenario}
        scenario={scenario}
        user={user}
        lastOpenedAt={lastOpenedAt}
      />
    </div>
  );
}
