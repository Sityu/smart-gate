import { useEffect, useRef, useState } from 'react';
import { demoDurationMs, readDemoStatus, staleAfterMs } from './demo';
import type { GateObservation, Scenario } from './demo';

type DemoAction = 'start' | 'pedestrian';

export function useGateDemo(scenario: Scenario) {
  const [observation, setObservation] = useState<GateObservation | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [action, setAction] = useState<DemoAction | null>(null);
  const [actionEndsAt, setActionEndsAt] = useState<number | null>(null);
  const [result, setResult] = useState<'completed' | 'stopped' | null>(null);
  const [coolingDown, setCoolingDown] = useState(false);
  const actionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    function refresh() {
      readDemoStatus(scenario, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setObservation(result);
          setNow(Date.now());
          setRefreshing(false);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setObservation({
            device: 'unknown',
            service: 'unavailable',
            issue: 'failure',
          });
          setRefreshing(false);
        });
    }
    refresh();
    // Keep the normal preview online by renewing local fixtures, without network I/O.
    const refreshTimer =
      scenario === 'fresh' ? setInterval(refresh, 30_000) : null;
    return () => {
      if (refreshTimer) clearInterval(refreshTimer);
      controller.abort();
    };
  }, [scenario]);

  useEffect(() => {
    // This clock ages observations and counts down animations, without polling.
    const tick = () => setNow(Date.now());
    const clock = setInterval(tick, 1_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(clock);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [actionEndsAt]);

  useEffect(() => {
    return () => {
      if (actionTimer.current) clearTimeout(actionTimer.current);
    };
  }, []);

  const observedAt = observation?.telemetry?.observedAt;
  const stale = !!observedAt && now - Date.parse(observedAt) >= staleAfterMs;
  const deviceReady =
    !refreshing &&
    !stale &&
    !!observation?.telemetry &&
    !observation.issue &&
    observation.device === 'online';
  const canSimulate = deviceReady && !action && !coolingDown;

  function finishDemo(outcome: 'completed' | 'stopped') {
    if (actionTimer.current) clearTimeout(actionTimer.current);
    actionTimer.current = null;
    setAction(null);
    setActionEndsAt(null);
    setNow(Date.now());
    setCoolingDown(outcome === 'completed');
    setResult(outcome);
    if (outcome === 'stopped') return;
    actionTimer.current = setTimeout(() => {
      actionTimer.current = null;
      setCoolingDown(false);
    }, 2_000);
  }

  function simulate(nextAction: DemoAction, intent: 'open' | 'stop' = 'open') {
    if (
      !deviceReady ||
      !observedAt ||
      Date.now() - Date.parse(observedAt) >= staleAfterMs
    )
      return;
    // STOP uses the same START command; intent only changes the local demo.
    if (intent === 'stop') {
      if (!action || !actionEndsAt || Date.now() >= actionEndsAt) return;
      finishDemo('stopped');
      return;
    }
    // aria-disabled keeps keyboard focus stable; the handler enforces the lock.
    if (!canSimulate || actionTimer.current) return;
    const startedAt = Date.now();
    setNow(startedAt);
    setActionEndsAt(startedAt + demoDurationMs[nextAction]);
    setAction(nextAction);
    setResult(null);
    actionTimer.current = setTimeout(
      () => finishDemo('completed'),
      demoDurationMs[nextAction],
    );
  }

  return {
    observation,
    refreshing,
    stale,
    action,
    remainingSeconds:
      actionEndsAt === null
        ? 0
        : Math.max(0, Math.ceil((actionEndsAt - now) / 1_000)),
    result,
    canSimulate,
    canStop: deviceReady && action !== null,
    simulate,
  };
}
