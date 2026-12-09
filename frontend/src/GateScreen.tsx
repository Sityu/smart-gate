import { useEffect, useState } from 'react';
import {
  ChevronsRightLeft,
  CircleCheck,
  CircleHelp,
  CircleX,
  History,
  LoaderCircle,
  Square,
} from 'lucide-react';
import { CarIcon } from './CarIcon';
import { FootprintsIcon } from './FootprintsIcon';
import { SlidingGate } from './SlidingGate';
import { isOpenCountdown } from './useGateAnimation';
import { OpeningTime } from './OpeningTime';
import { AccountMenu } from './AccountMenu';
import { DeviceDetails } from './DeviceDetails';
import type { OpeningEntry } from './api';
import { gateTimings } from './gateTimings';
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
  partialOpeningDurationMs = gateTimings.demoPartialOpeningMs,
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
  const [headerPopup, setHeaderPopup] = useState<
    'device' | 'history' | 'account' | null
  >(null);
  function setPopupOpen(
    popup: 'device' | 'history' | 'account',
    open: boolean,
  ) {
    setHeaderPopup((current) =>
      open ? popup : current === popup ? null : current,
    );
  }
  const [hint, setHint] = useState<{
    message: string;
    phase: typeof gate.animation.phase;
  } | null>(null);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), gateTimings.controlHintMs);
    return () => clearTimeout(timer);
  }, [hint]);

  const { observation, refreshing, stale, action } = gate;
  const observedAt = observation?.telemetry?.observedAt;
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
  const visibleFeedback =
    !feedback && hint?.phase === gate.animation.phase ? hint.message : feedback;

  function explainDisabledOpening() {
    // Request progress and outcomes take priority over a transient tap hint.
    if (feedback || tone) return;
    const message =
      gate.animation.phase === 'opening'
        ? 'Gate is opening.'
        : gate.animation.phase === 'closing'
          ? 'Gate is closing.'
          : closeNext && gate.canStop
            ? 'Use Close gate below.'
            : 'Controls are currently unavailable.';
    setHint({ message, phase: gate.animation.phase });
  }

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
              <DeviceDetails
                open={headerPopup === 'device'}
                onOpenChange={(open) => setPopupOpen('device', open)}
                observation={observation}
                current={
                  !refreshing &&
                  !stale &&
                  !observation?.issue &&
                  observation?.device === 'online'
                }
                deviceStatus={deviceStatus}
                serviceStatus={serviceStatus}
                lastOpenedAt={lastOpenedAt}
                openedBy={
                  lastOpenedBy?.name?.trim() || lastOpenedBy?.email?.trim()
                }
              />
              <dl className="last-opened" aria-label={historyLabel}>
                <dt title={historyLabel}>
                  <History size={18} aria-hidden="true" />
                  <span className="sr-only">{historyLabel}</span>
                </dt>
                <dd>
                  <OpeningTime
                    expanded={headerPopup === 'history'}
                    onOpenChange={(open) => setPopupOpen('history', open)}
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
            <AccountMenu
              name={userLabel}
              open={headerPopup === 'account'}
              onOpenChange={(open) => setPopupOpen('account', open)}
            >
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
          {visibleFeedback && (
            <span className="feedback-content">
              {FeedbackIcon && <FeedbackIcon size={16} aria-hidden="true" />}
              <span>{visibleFeedback}</span>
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
              else explainDisabledOpening();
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
            aria-label="Full opening"
            title="Full opening"
            aria-disabled={!gate.canSimulate}
            aria-busy={action === 'start'}
            aria-describedby="interaction-status"
            onClick={() => {
              if (gate.canSimulate) gate.simulate('start');
              else explainDisabledOpening();
            }}
          >
            <span className="control-icon">
              <CarIcon />
            </span>
            {action === 'start' && (
              <span
                className="action-progress"
                style={{ animationDuration: `${gateTimings.fullOpeningMs}ms` }}
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        <button
          className={`stop-button${closeNext ? ' close-button' : ''}`}
          aria-disabled={!gate.canStop}
          aria-busy={false}
          aria-describedby="interaction-status"
          onClick={() => gate.simulate('start', 'stop')}
        >
          {closeNext ? (
            <ChevronsRightLeft size={18} aria-hidden="true" />
          ) : (
            <Square size={16} fill="currentColor" aria-hidden="true" />
          )}
          {closeNext ? 'Close gate' : 'STOP'}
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
