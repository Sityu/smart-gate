import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCommand } from './useCommand';
import { mockGate } from './test/gateFixtures';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it.each(['full_open', 'stop', 'pedestrian'] as const)(
  'uses the %s result from the POST without scheduling a lookup',
  async (intent) => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () =>
      Response.json({
        duplicate: false,
        command: {
          id: '11111111-1111-4111-8111-111111111111',
          gateId: 'mock',
          simulated: true,
          intent,
          state: 'acknowledged',
          reason: null,
          acknowledgedAt: new Date().toISOString(),
          physicalOutcome: 'unknown',
        },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() =>
      useCommand('controller', intent, mockGate),
    );
    await act(async () => {
      result.current.send();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.entry).toMatchObject({
      phase: 'complete',
      command: { state: 'acknowledged', intent },
    });
    expect(result.current.unresolved).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      `/api/v1/gates/main/${intent === 'full_open' ? 'trigger' : intent}`,
      expect.objectContaining({ method: 'POST' }),
    );
  },
);
