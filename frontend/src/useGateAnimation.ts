import { useCallback, useEffect, useRef, useState } from 'react';
import {
  demoDurationMs,
  fullOpeningMs,
  fullClosingMs,
  partialOpeningFraction,
} from './demo';

type Action = 'start' | 'pedestrian';
type Cycle = {
  action: Action;
  startedAt: number;
  duration: number;
  closingAt: number;
  from: number;
  target: number;
  paused?: boolean;
};
export type GateFrame = {
  position: number;
  phase: 'closed' | 'opening' | 'holding' | 'closing' | 'paused';
  seconds: number;
};
const holdMs = 42_000;
const closed: GateFrame = { position: 0, phase: 'closed', seconds: 0 };

export function isOpenCountdown(frame: GateFrame) {
  return (
    (frame.phase === 'holding' || frame.phase === 'paused') && frame.seconds > 0
  );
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
  const closingDuration = cycle.target * fullClosingMs;
  if (!closingDuration) return closed;
  const closing = (now - cycle.closingAt) / closingDuration;
  return {
    position: cycle.target * Math.max(0, 1 - closing),
    phase: closing < 1 ? 'closing' : 'closed',
    seconds: 0,
  };
}

export function useGateAnimation({
  partialOpeningMs = demoDurationMs.pedestrian,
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
        cycle.closingAt + cycle.target * fullClosingMs,
      ].find((boundary) => boundary > currentTime);
      if (nextBoundary !== undefined)
        timer = setTimeout(tick, Math.min(100, nextBoundary - currentTime));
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
      if (action === 'pedestrian' && current.phase !== 'closed') return false;
      // A throttled tab may still show the countdown after closing has started.
      if (canClose && !isOpenCountdown(current)) {
        setNow(startedAt);
        return false;
      }
      const target = action === 'start' ? 1 : partialOpeningFraction;
      const travelMs =
        action === 'pedestrian'
          ? partialOpeningMs / partialOpeningFraction
          : fullOpeningMs;
      const duration = Math.abs(target - current.position) * travelMs;
      if (cycle && isOpenCountdown(current)) {
        setCycle({ ...cycle, paused: false, closingAt: startedAt });
      } else {
        setCycle({
          action,
          startedAt,
          duration,
          closingAt: startedAt + duration + holdMs,
          from: current.position,
          target,
        });
      }
      setPausedAt(null);
      beforeStop.current = null;
      setNow(startedAt);
      return true;
    },
    [cycle, canClose, partialOpeningMs, pausedAt],
  );
  const stop = useCallback(() => setPausedAt(Date.now()), []);
  function pressStop() {
    if (!cycle || !active) return;
    const pressedAt = Date.now();
    beforeStop.current = cycle;
    const current = frameAt(cycle, pressedAt);
    if (current.phase === 'holding') {
      setCycle({ ...cycle, closingAt: pressedAt });
      setNow(pressedAt);
    } else {
      setCycle({
        ...cycle,
        startedAt: pressedAt,
        duration: 0,
        target: current.position,
        from: current.position,
        closingAt: pressedAt + holdMs,
        paused: true,
      });
      setNow(pressedAt);
    }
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
    action: frame.phase === 'opening' && cycle ? cycle.action : null,
    completed: !!cycle && frame.phase === 'closed',
    endsAt: cycle ? cycle.closingAt + cycle.target * fullClosingMs : 0,
    start,
    stop,
    pressStop,
    resume,
  };
}
