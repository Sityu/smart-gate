import { afterEach, expect, it, vi } from 'vitest';
import { MockRelay } from '../scripts/lib/mock-relay';

afterEach(() => vi.useRealTimers());

it('simulates two 500 ms pulses eight seconds apart', () => {
  vi.useFakeTimers();
  const relay = new MockRelay();
  expect(relay.pedestrian()).toEqual({ accepted: true, delay_ms: 8000 });
  expect(relay.active).toBe(true);
  vi.advanceTimersByTime(500);
  expect(relay.active).toBe(false);
  vi.advanceTimersByTime(7499);
  expect(relay.active).toBe(false);
  vi.advanceTimersByTime(1);
  expect(relay.active).toBe(true);
  vi.advanceTimersByTime(500);
  expect(relay.active).toBe(false);
});

it.each([100, 1000, 7999])(
  'a STOP/full pulse at %i ms cancels the delayed pulse',
  (delay) => {
    vi.useFakeTimers();
    const relay = new MockRelay();
    relay.pedestrian();
    vi.advanceTimersByTime(delay);
    relay.pulse();
    vi.advanceTimersByTime(Math.max(8000, delay + 500) - delay);
    expect(relay.active).toBe(false);
  },
);

it('rejects overlapping partial sequences and cancels pending work on disconnect', () => {
  vi.useFakeTimers();
  const relay = new MockRelay();
  relay.pedestrian();
  vi.advanceTimersByTime(500);
  expect(() => relay.pedestrian()).toThrow('PEDESTRIAN_BUSY');
  relay.cancelPending();
  vi.advanceTimersByTime(7500);
  expect(relay.active).toBe(false);
});
