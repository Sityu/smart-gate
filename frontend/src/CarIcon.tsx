export function CarIcon() {
  return (
    <svg
      className="car-scene"
      viewBox="0 0 96 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="car-road" d="M4 57h88" strokeDasharray="10 10" />
      <g className="car-drive">
        <g className="car-body">
          <path d="M17 43h-5V34q0-4 5-5l7-2 9-10q2-2 7-2h14q4 0 7 4l10 10 11 3q4 1 4 5v6h-6M33 43h31" />
          <path className="car-window" d="m30 27 7-8h15q3 0 6 3l5 5Z" />
          <path d="M46 19v8m2 6h5M13 34h5m61 1h6" />
        </g>
        <g className="car-wheel">
          <circle cx="25" cy="43" r="8" />
          <path d="M25 39v8m-4-4h8" strokeWidth="1.5" />
        </g>
        <g className="car-wheel">
          <circle cx="72" cy="43" r="8" />
          <path d="M72 39v8m-4-4h8" strokeWidth="1.5" />
        </g>
      </g>
    </svg>
  );
}
