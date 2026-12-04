import { useEffect, useState } from 'react';
import { GateScreen } from './GateScreen';
import { useLiveGate } from './useLiveGate';
import { useCommand } from './useCommand';
import { readOpenings, signOut } from './api';
import { useGateAnimation } from './useGateAnimation';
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
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      await signOut(controller.signal);
      location.replace('/');
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    } finally {
      clearTimeout(timeout);
    }
  }
  const opening = useCommand(live.user?.id, 'full_open');
  const stop = useCommand(live.user?.id, 'stop');
  const animation = useGateAnimation();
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
  useEffect(() => {
    if (live.needsSignIn || authError === 401) location.replace('/auth');
  }, [live.needsSignIn, authError]);
  const observedAt = live.observation?.telemetry?.observedAt;
  const deviceReady =
    !signingOut &&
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
  const { stop: pauseAnimation, resume: resumeAnimation } = animation;
  useEffect(() => {
    if (openingFailed) pauseAnimation();
    else if (lastIntent === 'stop' && stopFailed) resumeAnimation();
  }, [openingFailed, lastIntent, stopFailed, pauseAnimation, resumeAnimation]);
  const animated = animation.action !== null && !openingFailed;
  const canOpen =
    deviceReady &&
    !animation.active &&
    !opening.unresolved &&
    stop.entry?.phase !== 'uncertain';
  const canStop =
    deviceReady && animation.active && !openingFailed && !stop.unresolved;
  const remainingSeconds = animation.frame.seconds;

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
      if (!canStop || Date.now() >= animation.endsAt) return;
      animation.pressStop();
      setLastIntent('stop');
      stop.send();
    } else {
      if (!canOpen) return;
      setLastIntent('full_open');
      animation.start('start');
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
  if (live.observation?.issue || live.refreshing) feedback = live.message;
  if (live.stale && !live.refreshing && !live.observation?.issue)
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
  const localOpeningIsLatest =
    acknowledgedAt &&
    (!live.lastTriggeredAt ||
      Date.parse(acknowledgedAt) > Date.parse(live.lastTriggeredAt));
  const lastTriggeredAt = localOpeningIsLatest
    ? acknowledgedAt
    : live.lastTriggeredAt;
  const lastTriggeredBy = localOpeningIsLatest
    ? live.user
    : live.lastTriggeredBy;
  return (
    <GateScreen
      gate={{
        observation: live.observation,
        refreshing: live.refreshing,
        stale: live.stale,
        action: animated ? 'start' : null,
        animation: animation.frame,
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
      lastOpenedBy={lastTriggeredBy}
      loadOpeningHistory={readOpenings}
      historyLabel="Last triggered"
      feedbackOverride={
        signingOut
          ? 'Signing out…'
          : signOutError
            ? 'Could not sign out. Please try again.'
            : feedback
      }
      signInRequired={live.needsSignIn || authError === 401}
      accountAction={
        <button
          className="account-link"
          onClick={handleSignOut}
          disabled={signingOut}
          aria-busy={signingOut}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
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
