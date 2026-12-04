import { useEffect, useState } from 'react';
import { readDemoStatus, staleAfterMs } from './demo';
import type { GateObservation, Scenario } from './demo';
import { useGateAnimation } from './useGateAnimation';

type DemoAction = 'start' | 'pedestrian';

export function useGateDemo(scenario: Scenario) {
  const [observation, setObservation] = useState<GateObservation | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [now, setNow] = useState(Date.now);
  const animation = useGateAnimation();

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
  }, []);

  const observedAt = observation?.telemetry?.observedAt;
  const stale = !!observedAt && now - Date.parse(observedAt) >= staleAfterMs;
  const deviceReady =
    !refreshing &&
    !stale &&
    !!observation?.telemetry &&
    !observation.issue &&
    observation.device === 'online';
  const canSimulate = deviceReady && !animation.active;

  function simulate(nextAction: DemoAction, intent: 'open' | 'stop' = 'open') {
    if (
      !deviceReady ||
      !observedAt ||
      Date.now() - Date.parse(observedAt) >= staleAfterMs
    )
      return;
    if (intent === 'stop') {
      if (!animation.active || Date.now() >= animation.endsAt) return;
      animation.pressStop();
      return;
    }
    if (!canSimulate) return;
    animation.start(nextAction);
  }

  return {
    observation,
    refreshing,
    stale,
    action: animation.action,
    animation: animation.frame,
    remainingSeconds: animation.frame.seconds,
    result:
      animation.frame.phase === 'paused'
        ? ('stopped' as const)
        : animation.completed
          ? ('completed' as const)
          : null,
    canSimulate,
    canStop: deviceReady && animation.active,
    simulate,
  };
}
