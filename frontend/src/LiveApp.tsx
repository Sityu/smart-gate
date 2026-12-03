import { useState } from 'react';
import { GateScreen } from './GateScreen';
import { useLiveGate } from './useLiveGate';
import { useCommand } from './useCommand';
import type { CommandResult } from './api';

function commandMessage(command: CommandResult) {
  if (command.state === 'acknowledged')
    return command.intent === 'stop'
      ? 'STOP request acknowledged.'
      : 'Opening request acknowledged.';
  if (command.state === 'accepted' || command.state === 'dispatching')
    return 'Request accepted. Waiting for acknowledgement…';
  if (command.state === 'unknown')
    return 'Outcome unknown. No automatic retry.';
  if (command.state === 'expired')
    return 'Request expired before dispatch. Try again when ready.';
  const reasons: Record<string, string> = {
    COMMAND_BUSY: 'Device busy. Request was not queued.',
    DEVICE_OFFLINE: 'Device offline. Request was not queued.',
    RELAY_ACTIVE: 'Relay is active. Request was not sent.',
    CONTROL_REVOKED: 'Control access was revoked. Reload to sign in again.',
    PEDESTRIAN_NOT_SUPPORTED: 'Partial opening is not supported yet.',
  };
  return (
    reasons[command.reason ?? ''] ??
    'Request failed. Check the device before trying again.'
  );
}

function ConnectedScreen({ live }: { live: ReturnType<typeof useLiveGate> }) {
  const opening = useCommand(live.user?.id, 'full_open');
  const stop = useCommand(live.user?.id, 'stop');
  const [animationEndsAt, setAnimationEndsAt] = useState<number | null>(null);
  const [lastIntent, setLastIntent] = useState<'full_open' | 'stop' | null>(
    null,
  );
  const latest =
    lastIntent === 'stop'
      ? stop.entry
      : lastIntent === 'full_open'
        ? opening.entry
        : (stop.entry ?? opening.entry);
  const authError = opening.entry?.authError ?? stop.entry?.authError;
  const observedAt = live.observation?.telemetry?.observedAt;
  const deviceReady =
    !!live.canControl &&
    !live.refreshing &&
    !live.stale &&
    !live.observation?.issue &&
    live.observation?.device === 'online' &&
    !authError;
  const openingFailed =
    opening.entry?.phase === 'uncertain' ||
    opening.entry?.error ||
    (opening.entry?.command &&
      ['failed', 'expired', 'rejected', 'unknown'].includes(
        opening.entry.command.state,
      ));
  const stopFailed =
    stop.entry?.phase === 'complete' &&
    (stop.entry.error ||
      (stop.entry.command &&
        ['rejected', 'expired', 'failed'].includes(stop.entry.command.state)));
  const animated =
    !!animationEndsAt &&
    live.now < animationEndsAt &&
    !openingFailed &&
    (lastIntent !== 'stop' || !!stopFailed);
  const canOpen =
    deviceReady &&
    !animated &&
    !opening.unresolved &&
    stop.entry?.phase !== 'uncertain';
  const canStop = deviceReady && animated && !stop.unresolved;
  const remainingSeconds = animationEndsAt
    ? Math.max(0, Math.ceil((animationEndsAt - live.now) / 1_000))
    : 0;

  function simulate(
    action: 'start' | 'pedestrian',
    intent: 'open' | 'stop' = 'open',
  ) {
    if (
      action === 'pedestrian' ||
      !observedAt ||
      Date.now() - Date.parse(observedAt) >= 45_000
    )
      return;
    if (intent === 'stop') {
      if (!canStop || !animationEndsAt || Date.now() >= animationEndsAt) return;
      setLastIntent('stop');
      stop.send();
    } else {
      if (!canOpen) return;
      setLastIntent('full_open');
      setAnimationEndsAt(Date.now() + 12_000);
      opening.send();
    }
  }
  let feedback = live.canControl
    ? 'Mock device ready. Partial opening unavailable.'
    : live.message;
  if (latest?.phase === 'sending') feedback = 'Sending request…';
  else if (latest?.phase === 'uncertain')
    feedback =
      'Outcome unknown. Check the original request before trying again.';
  else if (latest?.command) feedback = commandMessage(latest.command);
  else if (latest?.error)
    feedback =
      latest.error === 'STORAGE_UNAVAILABLE'
        ? 'Cannot save this request. Check browser storage and try again.'
        : 'Request rejected. Reload to check your access.';
  if (
    animated &&
    opening.entry?.command?.state === 'acknowledged' &&
    lastIntent !== 'stop'
  )
    feedback = `Opening request acknowledged · ${remainingSeconds}s remaining`;
  if (live.observation?.issue || live.refreshing) feedback = live.message;
  if (live.stale && !live.observation?.issue)
    feedback = 'Device status is stale. Waiting for a fresh reading…';
  if (authError)
    feedback =
      authError === 401
        ? 'Session expired. Sign in again.'
        : 'Control access unavailable. Reload to check permissions.';
  const acknowledgedAt =
    opening.entry?.command?.intent === 'full_open' &&
    opening.entry.command.state === 'acknowledged'
      ? opening.entry.command.acknowledgedAt
      : undefined;
  const lastTriggeredAt =
    acknowledgedAt &&
    (!live.lastTriggeredAt ||
      Date.parse(acknowledgedAt) > Date.parse(live.lastTriggeredAt))
      ? acknowledgedAt
      : live.lastTriggeredAt;
  return (
    <GateScreen
      gate={{
        observation: live.observation,
        refreshing: live.refreshing,
        stale: live.stale,
        action: animated ? 'start' : null,
        result: null,
        remainingSeconds,
        canSimulate: canOpen,
        canStop,
        simulate,
      }}
      canPedestrian={false}
      user={
        live.user
          ? { name: live.user.name ?? undefined, email: live.user.email }
          : undefined
      }
      lastOpenedAt={lastTriggeredAt}
      historyLabel="Last triggered"
      feedbackOverride={feedback}
      accountLink={
        live.needsSignIn || authError === 401
          ? 'Sign in with passkey'
          : 'Account / sign out'
      }
      recovery={
        <>
          {opening.entry?.phase === 'uncertain' && (
            <button className="recovery-button" onClick={opening.check}>
              Check opening request
            </button>
          )}
          {stop.entry?.phase === 'uncertain' && (
            <button className="recovery-button" onClick={stop.check}>
              Check STOP request
            </button>
          )}
        </>
      }
    />
  );
}

export default function LiveApp() {
  const live = useLiveGate();
  return <ConnectedScreen key={live.user?.id ?? 'anonymous'} live={live} />;
}
