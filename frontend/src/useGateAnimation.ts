import { useCallback, useEffect, useRef, useState } from 'react';
import { gateTimings, partialOpeningFraction } from './gateTimings';

type Action = 'start' | 'pedestrian';
type Cycle = {
  action: Action;
  startedAt: number;
  duration: number;
  closingAt: number;
  from: number;
  target: number;
  paused?: boolean;
  closeRequested?: boolean;
};
export type GateFrame = {
  position: number;
  phase: 'closed' | 'opening' | 'holding' | 'closing' | 'paused';
  seconds: number;
};
const closed: GateFrame = { position: 0, phase: 'closed', seconds: 0 };

export function isOpenCountdown(frame: GateFrame) {
  return (
    (frame.phase === 'holding' || frame.phase === 'paused') && frame.seconds > 0
  );
}

function closingDuration(cycle: Cycle) {
  return cycle.action === 'pedestrian'
    ? (cycle.target / partialOpeningFraction) * gateTimings.partialClosingMs
    : cycle.target * gateTimings.fullClosingMs;
}

function frameAt(cycle: Cycle, now: number): GateFrame {
  const elapsed = Math.max(0, now - cycle.startedAt);
  if (elapsed < cycle.duration)
    return {
      position:
        cycle.from + ((cycle.target - cycle.from) * elapsed) / cycle.duration,
      phase: 'opening',
      seconds: Math.ceil((cycle.duration - elapsed) / 1_000),
    };
  if (now < cycle.closingAt)
    return {
      position: cycle.target,
      phase: cycle.paused ? 'paused' : 'holding',
      seconds: Math.ceil((cycle.closingAt - now) / 1_000),
    };
  const duration = closingDuration(cycle);
  // Match the timer's absolute boundary; fractional travel can round when added to a timestamp.
  if (!duration || now >= cycle.closingAt + duration) return closed;
  const closing = (now - cycle.closingAt) / duration;
  return {
    position: cycle.target * Math.max(0, 1 - closing),
    phase: 'closing',
    seconds: 0,
  };
}

export function useGateAnimation({
  partialOpeningMs = gateTimings.demoPartialOpeningMs,
}: { partialOpeningMs?: number } = {}) {
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  const beforeStop = useRef<Cycle | null>(null);
  const progress = cycle ? frameAt(cycle, pausedAt ?? now) : closed;
  const frame: GateFrame =
    pausedAt !== null ? { ...progress, phase: 'paused', seconds: 0 } : progress;
  const active = frame.phase !== 'closed' && frame.phase !== 'paused';
  const canClose = isOpenCountdown(frame);
  // After Close gate, another shared pulse reopens the device instead of pausing it.
  const canStop =
    (active || canClose) &&
    !(cycle?.closeRequested && frame.phase === 'closing');

  useEffect(() => {
    if (!cycle || pausedAt !== null) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const currentTime = Date.now();
      setNow(currentTime);
      const nextBoundary = [
        cycle.startedAt + cycle.duration,
        cycle.closingAt,
        cycle.closingAt + closingDuration(cycle),
      ].find((boundary) => boundary > currentTime);
      if (nextBoundary !== undefined)
        timer = setTimeout(
          tick,
          Math.min(gateTimings.frameIntervalMs, nextBoundary - currentTime),
        );
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [cycle, pausedAt]);

  const start = useCallback(
    (action: Action) => {
      const startedAt = Date.now();
      const current = cycle ? frameAt(cycle, pausedAt ?? startedAt) : closed;
      if (current.phase !== 'closed' && pausedAt === null) return false;
      if (action === 'pedestrian' && current.phase !== 'closed') return false;
      const target = action === 'start' ? 1 : partialOpeningFraction;
      const travelMs =
        action === 'pedestrian'
          ? partialOpeningMs / partialOpeningFraction
          : gateTimings.fullOpeningMs;
      const duration = Math.abs(target - current.position) * travelMs;
      setCycle({
        action,
        startedAt,
        duration,
        closingAt: startedAt + duration + gateTimings.autoCloseDelayMs,
        from: current.position,
        target,
      });
      setPausedAt(null);
      beforeStop.current = null;
      setNow(startedAt);
      return true;
    },
    [cycle, partialOpeningMs, pausedAt],
  );
  const stop = useCallback(() => setPausedAt(Date.now()), []);
  function pressStop() {
    if (!cycle || pausedAt !== null || !canStop) return false;
    const pressedAt = Date.now();
    const current = frameAt(cycle, pressedAt);
    // Do not turn a stale Close gate tap into STOP (or a stale STOP into closing).
    if (
      current.phase === 'closed' ||
      (cycle.closeRequested && current.phase === 'closing') ||
      isOpenCountdown(current) !== canClose
    ) {
      setNow(pressedAt);
      return false;
    }
    beforeStop.current = cycle;
    if (isOpenCountdown(current)) {
      setCycle({
        ...cycle,
        paused: false,
        closingAt: pressedAt,
        closeRequested: true,
      });
      setNow(pressedAt);
    } else {
      setCycle({
        ...cycle,
        startedAt: pressedAt,
        duration: 0,
        target: current.position,
        from: current.position,
        closingAt: pressedAt + gateTimings.autoCloseDelayMs,
        paused: true,
      });
      setNow(pressedAt);
    }
    return true;
  }
  // A rejected request leaves the previous movement/hold schedule in effect.
  const resume = useCallback(() => {
    if (beforeStop.current) setCycle(beforeStop.current);
    setPausedAt(null);
    setNow(Date.now());
  }, []);

  return {
    frame,
    active,
    canClose,
    canStop,
    action: frame.phase === 'opening' && cycle ? cycle.action : null,
    completed: !!cycle && frame.phase === 'closed',
    endsAt: cycle ? cycle.closingAt + closingDuration(cycle) : 0,
    start,
    stop,
    pressStop,
    resume,
  };
}
