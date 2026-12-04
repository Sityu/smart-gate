import { Footprints } from 'lucide-react';

const footprint =
  'M-6 2C-10 7-8 13-6 17L-4 21H3L5 15C8 10 8 4 4 1C1-1-3-1-6 2ZM-4 25H3V29Q3 33-1 33Q-5 33-5 29Z';
const leftFoot = 'translate(27 5) rotate(-10)';
const rightFoot = 'translate(52 9) rotate(10) scale(-1 1)';

export function FootprintsIcon() {
  return (
    <span className="footprints-scene" aria-hidden="true">
      <Footprints className="footprints-idle" size={76} strokeWidth={1.5} />
      <svg
        className="walking-scene"
        viewBox="0 -6 80 56"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g transform={leftFoot}>
          <path className="walking-foot" d={footprint} />
        </g>
        <g transform={rightFoot}>
          <path className="walking-foot walking-foot-right" d={footprint} />
        </g>
      </svg>
    </span>
  );
}
