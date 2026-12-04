import { useEffect, useState } from 'react';
import { GateScreen } from './GateScreen';
import { useLiveGate } from './useLiveGate';
import { useCommand } from './useCommand';
import { readOpenings, signOut } from './api';
import { useGateAnimation } from './useGateAnimation';
import type { FeedbackTone } from './GateScreen';

function commandFeedback(
  entry: NonNullable<ReturnType<typeof useCommand>['entry']>,
): { message: string; tone: FeedbackTone } {
  const action = entry.request.intent === 'stop' ? 'STOP' : 'Opening';
  if (entry.phase === 'sending')
    return {
      message: `Sending ${action === 'Opening' ? 'opening' : 'STOP'} request…`,
      tone: 'pending',
    };
  if (entry.phase === 'checking')
    return {
      message: `Checking ${action === 'Opening' ? 'opening' : 'STOP'} request…`,
      tone: 'pending',
    };
  if (entry.phase === 'uncertain')
    return {
      message: `${action} outcome unknown. Check the request.`,
      tone: 'warning',
    };
  if (entry.error)
    return {
      message:
        entry.error === 'STORAGE_UNAVAILABLE'
          ? `${action} not sent. Browser storage unavailable.`
          : `${action} failed. Check your access.`,
      tone: 'error',
    };
  const command = entry.command;
  if (!command)
    return {
      message: `${action} outcome unknown. Check the gate.`,
      tone: 'warning',
    };
  if (command.state === 'acknowledged')
    return { message: `${action} request acknowledged.`, tone: 'success' };
  if (command.state === 'accepted' || command.state === 'dispatching')
    return { message: `${action} · Waiting for device…`, tone: 'pending' };
  if (command.state === 'unknown')
    return {
      message: `${action} outcome unknown. Check the gate.`,
      tone: 'warning',
    };
  if (command.state === 'expired')
    return {
      message: `${action} expired. Try again when ready.`,
      tone: 'error',
    };
  const reasons: Record<string, string> = {
    COMMAND_BUSY: 'Device busy.',
    DEVICE_OFFLINE: 'Device offline.',
    RELAY_ACTIVE: 'Relay is active.',
    CONTROL_REVOKED: 'Control access revoked.',
    PEDESTRIAN_NOT_SUPPORTED: 'Partial opening unavailable.',
  };
  return {
    message: `${action} failed. ${reasons[command.reason ?? ''] ?? 'Check the device before retrying.'}`,
    tone: 'error',
  };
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
  const acknowledgedRequest =
    latest?.phase === 'complete' && latest.command?.state === 'acknowledged'
      ? latest.request.key
      : undefined;
  const [dismissedAck, setDismissedAck] = useState<string>();
  useEffect(() => {
    if (!acknowledgedRequest) return;
    const timer = setTimeout(() => setDismissedAck(acknowledgedRequest), 4_000);
    return () => clearTimeout(timer);
  }, [acknowledgedRequest]);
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
    stop.entry?.phase !== 'uncertain' &&
    stop.entry?.phase !== 'checking';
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
  let feedback = live.canControl ? '' : live.message;
  let feedbackTone: FeedbackTone | undefined;
  if (live.observation?.issue || live.refreshing) feedback = live.message;
  if (live.stale && !live.refreshing && !live.observation?.issue)
    feedback = 'Device status is stale. Waiting for a fresh reading…';
  // Keep the command outcome visible even if a background status read fails.
  if (
    latest &&
    (!acknowledgedRequest || acknowledgedRequest !== dismissedAck)
  ) {
    const command = commandFeedback(latest);
    feedback = command.message;
    feedbackTone = command.tone;
  }
  if (authError) {
    feedback =
      authError === 401
        ? 'Session expired. Sign in again.'
        : 'Control access unavailable. Reload to check permissions.';
    feedbackTone = 'error';
  }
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
      feedbackTone={
        signingOut ? 'pending' : signOutError ? 'error' : feedbackTone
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
          {(opening.entry?.phase === 'uncertain' ||
            opening.entry?.phase === 'checking') && (
            <button
              className="recovery-button"
              onClick={opening.check}
              disabled={opening.entry.phase === 'checking'}
              aria-busy={opening.entry.phase === 'checking'}
            >
              Check opening request
            </button>
          )}
          {(stop.entry?.phase === 'uncertain' ||
            stop.entry?.phase === 'checking') && (
            <button
              className="recovery-button"
              onClick={stop.check}
              disabled={stop.entry.phase === 'checking'}
              aria-busy={stop.entry.phase === 'checking'}
            >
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
