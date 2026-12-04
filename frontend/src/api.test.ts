import { afterEach, expect, it, vi } from 'vitest';
import { readSession, readStatus } from './api';
import { mockGate } from './test/gateFixtures';

afterEach(() => vi.unstubAllGlobals());

it.each([
  undefined,
  { ...mockGate, device: 'other' },
  { ...mockGate, simulated: false },
  {
    ...mockGate,
    capabilities: { ...mockGate.capabilities, partialOpening: 'yes' },
  },
])(
  'rejects invalid discovery instead of assuming mock control support',
  async (activeGate) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          user: { id: 'one', name: null, email: 'owner@example.invalid' },
          gates: [{ id: 'mock', permissions: ['read', 'control'] }],
          activeGate,
        }),
      ),
    );
    await expect(
      readSession(new AbortController().signal),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  },
);

it.each([
  { id: 'shelly', simulated: false },
  { id: 'mock', simulated: false },
])(
  'rejects telemetry from a source that does not match discovery',
  async (source) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ...source,
          online: true,
          firmware: '2.2.0',
          temperature: 24,
          wifiRssi: -50,
          relayActive: false,
          gatePosition: 'unknown',
          observedAt: new Date().toISOString(),
          lastTriggeredAt: null,
        }),
      ),
    );
    await expect(
      readStatus(new AbortController().signal, mockGate),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  },
);
