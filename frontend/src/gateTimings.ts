export const gateTimings = {
  fullOpeningMs: 28_000,
  fullClosingMs: 28_000,
  partialOpeningMs: 9_000,
  partialClosingMs: 9_000,
  mockPartialOpeningMs: 8_000,
  demoPartialOpeningMs: 3_300,
  autoCloseDelayMs: 44_000,
  frameIntervalMs: 100,
  closingSoonMs: 5_000,
  controlHintMs: 3_000,
} as const;

// Partial opening's visual fraction of the full gate travel.
export const partialOpeningFraction = 0.22;
