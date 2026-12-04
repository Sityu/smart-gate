import {
  CircleCheck,
  CircleHelp,
  CircleX,
  History,
  LoaderCircle,
  Square,
  Thermometer,
} from 'lucide-react';
import { CarIcon } from './CarIcon';
import { FootprintsIcon } from './FootprintsIcon';
import { SlidingGate } from './SlidingGate';
import { isOpenCountdown } from './useGateAnimation';
import { OpeningTime } from './OpeningTime';
import { AccountMenu } from './AccountMenu';
import { WifiSignal } from './WifiSignal';
import type { OpeningEntry } from './api';
import { demoDurationMs } from './demo';
import type { useGateDemo } from './useGateDemo';
import type { ReactNode } from 'react';

const issueMessages = {
  offline: 'Device offline. Service available.',
  unauthorized: 'Session expired. Controls unavailable.',
  busy: 'Device busy. Try again after reloading.',
  timeout: 'Outcome unknown. No automatic retry.',
  failure: 'Service unavailable. Device status unknown.',
};

export type UserDisplay = { name?: string | null; email?: string };
export type FeedbackTone = 'pending' | 'success' | 'error' | 'warning';
const feedbackIcons = {
  pending: LoaderCircle,
  success: CircleCheck,
  error: CircleX,
  warning: CircleHelp,
};

export function GateScreen({
  gate,
  user,
  lastOpenedAt,
  lastOpenedBy,
  openingHistory,
  loadOpeningHistory,
  showDetails = true,
  onDetailsForbidden,
  historyLabel = 'Last opened',
  feedbackOverride,
  feedbackTone,
  accountAction,
  signInRequired = false,
  canPedestrian,
  pedestrianSupported,
  partialOpeningDurationMs = demoDurationMs.pedestrian,
  recovery,
}: {
  gate: ReturnType<typeof useGateDemo>;
  user?: UserDisplay;
  lastOpenedAt?: string;
  lastOpenedBy?: UserDisplay;
  openingHistory?: OpeningEntry[];
  loadOpeningHistory?: (signal: AbortSignal) => Promise<OpeningEntry[]>;
  showDetails?: boolean;
  onDetailsForbidden?: () => void;
  historyLabel?: string;
  feedbackOverride?: string;
  feedbackTone?: FeedbackTone;
  accountAction?: ReactNode;
  signInRequired?: boolean;
  canPedestrian?: boolean;
  pedestrianSupported?: boolean;
  partialOpeningDurationMs?: number;
  recovery?: ReactNode;
}) {
  const { observation, refreshing, stale, action } = gate;
  const observedAt = observation?.telemetry?.observedAt;
  const temperature = observation?.telemetry?.temperature ?? undefined;
  const openedAt = lastOpenedAt ? new Date(lastOpenedAt) : undefined;
  const userLabel = user?.name?.trim() || user?.email?.trim();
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
  const closeNext = isOpenCountdown(gate.animation);
  const canStartPartial =
    (canPedestrian ?? gate.canSimulate) && gate.animation.phase === 'closed';

  let feedback = 'Ready to open.';
  if (gate.result === 'completed') {
    feedback = gate.canSimulate ? '' : 'Please wait a moment…';
  }
  if (gate.animation.phase !== 'closed') feedback = '';
  if (stale) feedback = 'Observation is stale. Reload to refresh.';
  if (observation?.issue) feedback = issueMessages[observation.issue];
  if (refreshing) feedback = 'Checking simulated status…';
  if (feedbackOverride !== undefined) feedback = feedbackOverride;
  const tone =
    feedbackTone ?? (observation?.issue || stale ? 'warning' : undefined);
  const FeedbackIcon = tone ? feedbackIcons[tone] : undefined;

  return (
    <>
      <header className="site-header">
        <section
          className="device-connection"
          aria-label="Device connection"
          data-state={connectionState}
        >
          <span className="connection-status" aria-hidden="true">
            <span
              className={`connection-indicator ${connectionState === 'online' ? 'connection-online' : connectionState === 'offline' ? 'connection-offline' : 'connection-uncertain'}`}
              title={deviceStatus}
            />
            {connectionState === 'offline' && (
              <span className="connection-offline-label">Device offline</span>
            )}
          </span>
          <span
            className="sr-only"
            data-testid="device-status"
            aria-live="polite"
            aria-atomic="true"
          >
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
          {showDetails && (
            <>
              <div className="temperature-and-wifi">
                <div
                  className="temperature-summary"
                  aria-label="Device temperature"
                  title="Device temperature"
                >
                  <Thermometer size={18} aria-hidden="true" />
                  <span>
                    {temperature === undefined
                      ? 'Unavailable'
                      : `${temperature.toFixed(1)} °C`}
                  </span>
                  {temperature !== undefined &&
                    (stale || observation?.issue) && (
                      <span className="detail-note">Last known</span>
                    )}
                </div>
                <WifiSignal
                  rssi={observation?.telemetry?.wifiRssi}
                  current={
                    !refreshing &&
                    !stale &&
                    !observation?.issue &&
                    observation?.device === 'online'
                  }
                />
              </div>
              <dl className="last-opened" aria-label={historyLabel}>
                <dt title={historyLabel}>
                  <History size={18} aria-hidden="true" />
                  <span className="sr-only">{historyLabel}</span>
                </dt>
                <dd>
                  <OpeningTime
                    date={
                      openedAt && !Number.isNaN(openedAt.getTime())
                        ? openedAt
                        : undefined
                    }
                    openedBy={
                      lastOpenedBy?.name?.trim() || lastOpenedBy?.email?.trim()
                    }
                    entries={openingHistory}
                    loadHistory={loadOpeningHistory}
                    onForbidden={onDetailsForbidden}
                  />
                </dd>
              </dl>
            </>
          )}
        </section>
        {!signInRequired && userLabel && (
          <div className="account-summary" aria-label="Signed-in user">
            <span className="account-name" title={userLabel}>
              {userLabel}
            </span>
            <AccountMenu name={userLabel}>
              {accountAction ?? (
                <button className="account-link" disabled>
                  Sign out
                </button>
              )}
            </AccountMenu>
          </div>
        )}
      </header>
      <main className="gate-controller">
        <h1 className="sr-only">Gate control</h1>
        <SlidingGate frame={gate.animation} />

        <p
          className="feedback"
          data-tone={feedback ? tone : undefined}
          role="status"
          aria-atomic="true"
          id="interaction-status"
        >
          {feedback && (
            <span className="feedback-content">
              {FeedbackIcon && <FeedbackIcon size={16} aria-hidden="true" />}
              <span>{feedback}</span>
            </span>
          )}
        </p>

        <div className="controls-grid">
          <button
            className="control-button pedestrian-button"
            aria-label="Partial opening"
            aria-disabled={!canStartPartial}
            aria-busy={action === 'pedestrian'}
            aria-describedby="interaction-status"
            onClick={() => {
              if (canStartPartial) gate.simulate('pedestrian');
            }}
            title={
              (pedestrianSupported ?? canPedestrian) === false
                ? 'Partial opening is not supported yet'
                : 'Partial opening'
            }
          >
            <span className="control-icon">
              <FootprintsIcon />
            </span>
            {action === 'pedestrian' && (
              <span
                className="action-progress"
                style={{ animationDuration: `${partialOpeningDurationMs}ms` }}
                aria-hidden="true"
              />
            )}
          </button>
          <button
            className="control-button gate-button"
            aria-label={closeNext ? 'Close gate' : 'Full opening'}
            title={closeNext ? 'Close gate' : 'Full opening'}
            aria-disabled={!gate.canSimulate}
            aria-busy={action === 'start'}
            aria-describedby="interaction-status"
            onClick={() => gate.simulate('start')}
          >
            <span className="control-icon">
              <CarIcon />
            </span>
            {closeNext && <span className="control-caption">Close gate</span>}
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
          aria-busy={false}
          aria-describedby="interaction-status"
          onClick={() => gate.simulate('start', 'stop')}
        >
          <Square size={16} fill="currentColor" aria-hidden="true" />
          STOP
        </button>

        {recovery}

        {serviceStatus !== 'Available' && (
          <div className="connection-summary" aria-label="Connection details">
            <dl>
              <div>
                <dt>Service</dt>
                <dd data-testid="service-status">{serviceStatus}</dd>
              </div>
            </dl>
          </div>
        )}
      </main>
    </>
  );
}
