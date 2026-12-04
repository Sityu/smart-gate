import { useCallback, useEffect, useRef, useState } from 'react';
import { fullTravelMs, partialOpeningFraction } from './demo';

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
const holdMs = 20_000;
const closed: GateFrame = { position: 0, phase: 'closed', seconds: 0 };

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
  const closingDuration = cycle.target * fullTravelMs;
  if (!closingDuration) return closed;
  const closing = (now - cycle.closingAt) / closingDuration;
  return {
    position: cycle.target * Math.max(0, 1 - closing),
    phase: closing < 1 ? 'closing' : 'closed',
    seconds: 0,
  };
}

export function useGateAnimation({
  partialOpeningMs = partialOpeningFraction * fullTravelMs,
}: { partialOpeningMs?: number } = {}) {
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  const beforeStop = useRef<Cycle | null>(null);
  const progress = cycle ? frameAt(cycle, pausedAt ?? now) : closed;
  const frame: GateFrame =
    pausedAt !== null ? { ...progress, phase: 'paused', seconds: 0 } : progress;
  const active = frame.phase !== 'closed' && frame.phase !== 'paused';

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
        cycle.closingAt + cycle.target * fullTravelMs,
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

  function start(action: Action) {
    const startedAt = Date.now();
    const current = cycle ? frameAt(cycle, pausedAt ?? startedAt) : closed;
    const target = action === 'start' ? 1 : partialOpeningFraction;
    const travelMs =
      action === 'pedestrian'
        ? partialOpeningMs / partialOpeningFraction
        : fullTravelMs;
    const duration = Math.abs(target - current.position) * travelMs;
    if (cycle && current.phase === 'paused') {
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
  }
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
    action: frame.phase === 'opening' && cycle ? cycle.action : null,
    completed: !!cycle && frame.phase === 'closed',
    endsAt: cycle ? cycle.closingAt + cycle.target * fullTravelMs : 0,
    start,
    stop,
    pressStop,
    resume,
  };
}
