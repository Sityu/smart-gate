import { useId } from 'react';
import type { CSSProperties } from 'react';
import { isOpenCountdown } from './useGateAnimation';
import type { GateFrame } from './useGateAnimation';
import { gateTimings } from './gateTimings';

export function SlidingGate({ frame }: { frame: GateFrame }) {
  const clipId = useId();

  const closingSoon =
    isOpenCountdown(frame) &&
    frame.seconds <= gateTimings.closingSoonMs / 1_000;

  const caption = closingSoon
    ? `Closing soon · ${frame.seconds}s`
    : frame.phase === 'opening'
      ? `Opening · ${frame.seconds}s`
      : frame.phase === 'paused' && frame.seconds > 0
        ? `Paused · closes in ${frame.seconds}s`
        : frame.phase === 'holding'
          ? `Closes in ${frame.seconds}s`
          : frame.phase === 'closed'
            ? ''
            : frame.phase === 'paused'
              ? 'Paused'
              : 'Closing';

  return (
    <figure className="sliding-gate" aria-label="Gate illustration">
      <figcaption
        className={closingSoon ? 'closing-soon' : undefined}
        aria-live="polite"
        aria-atomic="true"
      >
        {caption}
      </figcaption>
      <svg viewBox="12 0 336 76" fill="none" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <rect x="12" y="0" width="336" height="76" rx="4" />
          </clipPath>
        </defs>
        <path className="gate-track" d="M12 66h336M94 69h172" />
        <path className="gate-driveway" d="m130 72 12-36m84 36-12-36" />
        <g clipPath={`url(#${clipId})`}>
          <g
            className="sliding-gate-leaf"
            data-testid="sliding-gate-leaf"
            data-position={frame.position}
            style={
              {
                transform: `translateX(${frame.position * -176}px)`,
                '--gate-resting-position': `${frame.phase === 'holding' || frame.phase === 'paused' ? frame.position * -176 : 0}px`,
              } as CSSProperties
            }
          >
            <rect x="94" y="15" width="172" height="46" rx="3" />
            {Array.from({ length: 13 }, (_, index) => (
              <path key={index} d={`M${104 + index * 12} 19v38`} />
            ))}
            <path d="M98 51h164" />
            <circle cx="110" cy="64" r="2" />
            <circle cx="250" cy="64" r="2" />
          </g>
          <path className="gate-fence" d="M12 23h78v40H12zM270 23h78v40h-78z" />
          <path
            className="gate-fence-lines"
            d="M24 28v30m14-30v30m14-30v30m14-30v30m14-30v30m202-30v30m14-30v30m14-30v30m14-30v30m14-30v30"
          />
          <rect
            className="gate-post"
            x="87"
            y="10"
            width="8"
            height="56"
            rx="2"
          />
          <rect
            className="gate-post"
            x="265"
            y="10"
            width="8"
            height="56"
            rx="2"
          />
          <circle className="gate-lamp" cx="269" cy="7" r="2" />
        </g>
      </svg>
    </figure>
  );
}
