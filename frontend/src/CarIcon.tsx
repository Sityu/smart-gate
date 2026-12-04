export function CarIcon() {
  return (
    <svg
      className="car-scene"
      viewBox="0 0 240 112"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        className="car-road"
        d="M10 101h220"
        strokeDasharray="10 10"
        strokeWidth="2"
      />
      <g className="car-drive">
        <g className="car-body">
          <path d="M34 28Q76 18 115 22Q137 23 162 44Q202 43 222 57L220 68Q219 71 222 75Q225 80 218 81L204 82C202 66 195 58 183 58C171 58 162 67 161 82H77C76 67 67 58 55 58C43 58 34 67 33 82L23 80Q13 78 13 70Q12 65 15 61L17 54L16 47Q15 44 19 41L39 29Z" />
          <path
            className="car-window"
            d="M49 38Q68 25 95 26Q124 24 153 45Q104 46 72 43Q56 42 49 38Z"
          />
          <path d="M104 26L107 44M34 28L46 29L39 32" />
          <path d="M17 46L34 47Q32 51 24 52L17 49M202 55L220 57L217 61Q207 61 202 55Z" />
          <path
            d="M14 68L29 70C34 54 43 51 55 51C68 51 78 59 82 73L155 75C159 58 169 52 183 52C197 52 207 62 209 74L221 72"
            strokeWidth="2.2"
          />
        </g>
        <g className="car-wheel">
          <circle cx="55" cy="79" r="16" />
          <circle cx="55" cy="79" r="11" strokeWidth="2.2" />
          <circle cx="55" cy="79" r="2.5" strokeWidth="2.2" />
          <path
            d="M55 76.5V69M57.4 78.2L64.5 75.9M56.5 81L60.9 87.1M53.5 81L49.1 87.1M52.6 78.2L45.5 75.9"
            strokeWidth="2.2"
          />
        </g>
        <g className="car-wheel">
          <circle cx="183" cy="79" r="16" />
          <circle cx="183" cy="79" r="11" strokeWidth="2.2" />
          <circle cx="183" cy="79" r="2.5" strokeWidth="2.2" />
          <path
            d="M183 76.5V69M185.4 78.2L192.5 75.9M184.5 81L188.9 87.1M181.5 81L177.1 87.1M180.6 78.2L173.5 75.9"
            strokeWidth="2.2"
          />
        </g>
      </g>
    </svg>
  );
}
