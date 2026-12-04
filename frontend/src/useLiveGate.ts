import { useEffect, useState } from 'react';
import { ApiError, readSession, readStatus } from './api';
import type { LastOpener, Session } from './api';
import type { GateObservation } from './demo';

type LiveState = {
  canControl?: boolean;
  activeGate?: Session['activeGate'];
  user?: Session['user'];
  observation: GateObservation | null;
  refreshing: boolean;
  message: string;
  needsSignIn: boolean;
  lastTriggeredAt?: string;
  lastTriggeredBy?: LastOpener;
};

export function useLiveGate() {
  const [state, setState] = useState<LiveState>({
    observation: null,
    refreshing: true,
    needsSignIn: false,
    message: 'Checking your session…',
  });
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let disposed = false;
    let stopped = false;
    let pending = false;
    let suspended = false;
    let failures = 0;
    let nextReadAt = 0;
    let lastResumeAt = 0;
    let session: Session | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;

    const pageVisible = () => document.visibilityState !== 'hidden';

    async function refresh(force = false) {
      if (disposed || stopped || suspended || pending || !pageVisible()) return;
      clearTimeout(timer);
      if (!force && Date.now() < nextReadAt) {
        timer = setTimeout(refresh, nextReadAt - Date.now());
        return;
      }
      pending = true;
      if (force) {
        session = undefined;
        setState((previous) => ({
          ...previous,
          refreshing: true,
          message: 'Checking device…',
        }));
      }
      const request = new AbortController();
      controller = request;
      const requestTimeout = setTimeout(() => request.abort(), 10_000);
      timeout = requestTimeout;
      try {
        const currentSession = session ?? (await readSession(request.signal));
        if (disposed || controller !== request) return;
        session = currentSession;
        const gate = session.activeGate;
        if (!gate?.permissions.includes('read'))
          throw new ApiError(403, 'FORBIDDEN');
        setState((previous) => ({
          ...previous,
          user: session?.user,
          activeGate: gate,
          observation:
            previous.activeGate?.device === gate.device
              ? previous.observation
              : null,
          lastTriggeredAt:
            previous.activeGate?.device === gate.device
              ? previous.lastTriggeredAt
              : undefined,
          lastTriggeredBy:
            previous.activeGate?.device === gate.device
              ? previous.lastTriggeredBy
              : undefined,
          canControl:
            previous.activeGate?.device === gate.device && previous.canControl,
          message: 'Checking device…',
        }));
        const status = await readStatus(request.signal, gate);
        if (disposed || controller !== request) return;
        failures = 0;
        setState({
          canControl: gate.permissions.includes('control'),
          activeGate: gate,
          user: session.user,
          refreshing: false,
          needsSignIn: false,
          observation: {
            telemetry: status,
            device: status.online ? 'online' : 'offline',
            service: 'available',
            issue: status.online ? undefined : 'offline',
          },
          lastTriggeredAt: status.lastTriggeredAt ?? undefined,
          lastTriggeredBy: status.lastTriggeredBy ?? undefined,
          message: status.online
            ? 'Device connected. View-only access.'
            : 'Device offline.',
        });
      } catch (error) {
        if (disposed || controller !== request) return;
        failures++;
        const unauthorized = error instanceof ApiError && error.status === 401;
        const forbidden = error instanceof ApiError && error.status === 403;
        stopped = unauthorized || forbidden;
        const code = error instanceof ApiError ? error.code : 'NETWORK_ERROR';
        const offline = code === 'DEVICE_OFFLINE';
        const busy = code === 'RPC_BUSY';
        const timedOut = code === 'RPC_TIMEOUT';
        const message = unauthorized
          ? 'Sign in to view your gate.'
          : forbidden
            ? 'Your account has no access to this gate.'
            : offline
              ? 'Device offline. Retrying…'
              : busy
                ? 'Device busy. Retrying…'
                : timedOut
                  ? 'Device did not respond. Retrying…'
                  : 'Service unavailable. Retrying…';
        setState((previous) => ({
          user: unauthorized ? undefined : session?.user,
          activeGate: unauthorized ? undefined : session?.activeGate,
          needsSignIn: unauthorized,
          refreshing: false,
          message,
          lastTriggeredAt: stopped ? undefined : previous.lastTriggeredAt,
          lastTriggeredBy: stopped ? undefined : previous.lastTriggeredBy,
          observation: {
            telemetry: stopped ? undefined : previous.observation?.telemetry,
            device: offline ? 'offline' : 'unknown',
            service:
              stopped || offline || busy || timedOut
                ? 'available'
                : 'unavailable',
            issue: unauthorized
              ? 'unauthorized'
              : offline
                ? 'offline'
                : busy
                  ? 'busy'
                  : timedOut
                    ? 'timeout'
                    : 'failure',
          },
        }));
      } finally {
        clearTimeout(requestTimeout);
        if (controller === request) {
          controller = undefined;
          pending = false;
          if (!disposed && !stopped && !suspended) {
            const delay = failures
              ? Math.min(120_000, 30_000 * 2 ** Math.min(failures, 2))
              : 30_000;
            nextReadAt = Date.now() + delay;
            if (pageVisible()) timer = setTimeout(refresh, delay);
          }
        }
      }
    }
    function suspend() {
      suspended = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      controller?.abort();
      controller = undefined;
      pending = false;
      // Retain the last reading, but require a new check before another opening.
      setState((previous) => ({ ...previous, canControl: false }));
    }
    function visibilityChanged() {
      setNow(Date.now());
      if (pageVisible()) resume();
      else suspend();
    }
    function resume(event?: Event) {
      if (!pageVisible() || stopped || disposed || pending) return;
      if (
        !suspended &&
        event?.type !== 'online' &&
        Date.now() - lastResumeAt < 1_000
      )
        return;
      suspended = false;
      lastResumeAt = Date.now();
      setNow(Date.now());
      void refresh(true);
    }
    function pageShown(event: PageTransitionEvent) {
      if (event.persisted) resume();
    }
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', pageShown);
    void refresh();
    return () => {
      disposed = true;
      controller?.abort();
      clearTimeout(timer);
      clearTimeout(timeout);
      clearInterval(clock);
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', pageShown);
    };
  }, []);

  const observedAt = state.observation?.telemetry?.observedAt;
  const stale = !!observedAt && now - Date.parse(observedAt) >= 45_000;
  return { ...state, stale, now };
}
