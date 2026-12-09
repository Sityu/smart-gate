import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { mockGate } from './test/gateFixtures';

const session = {
  user: { id: 'user-1', name: null, email: 'owner@example.invalid' },
  gates: [{ id: 'mock', permissions: ['read'] }],
  activeGate: { ...mockGate, permissions: ['read', 'details'] },
};
const telemetry = {
  id: 'mock',
  simulated: true,
  online: true,
  firmware: '2.2.0',
  temperature: 31.7,
  wifiRssi: -60,
  relayActive: false,
  gatePosition: 'unknown',
  observedAt: '2026-12-03T14:00:00Z',
  lastTriggeredAt: null,
};
const shellyGate = {
  ...mockGate,
  device: 'shelly',
  simulated: false,
  permissions: ['read', 'details'],
  capabilities: { fullOpening: false, stop: false, partialOpening: false },
};
let statusCode = 200;
let statusBody: unknown = telemetry;
let sessionCode = 200;
let sessionBody: unknown = session;
const respond = async (path: string) =>
  Response.json(
    path === '/api/v1/gates/main/openings'
      ? {
          openings: (statusBody as typeof telemetry).lastTriggeredAt
            ? [
                {
                  id: 'one',
                  at: (statusBody as typeof telemetry).lastTriggeredAt,
                  by: (statusBody as { lastTriggeredBy: unknown })
                    .lastTriggeredBy,
                },
              ]
            : [],
        }
      : path === '/api/v1/me'
        ? sessionBody
        : statusBody,
    {
      status: path === '/api/v1/me' ? sessionCode : statusCode,
    },
  );
const requests = vi.fn(respond);

async function advance(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}
function renderLive() {
  return render(<App mode="live" />);
}

function expectDetailsHidden() {
  expect(
    screen.queryByRole('button', { name: 'Device status from temperature' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Device status' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('dialog', { name: 'Device status' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Device temperature')).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /Wi-Fi/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Last triggered')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Recent openings')).not.toBeInTheDocument();
}
beforeEach(() => {
  vi.stubGlobal('location', { replace: vi.fn() });
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T14:00:00Z'));
  statusCode = sessionCode = 200;
  statusBody = { ...telemetry };
  sessionBody = session;
  requests.mockReset().mockImplementation(respond);
  vi.stubGlobal('fetch', requests);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ['mock', true],
  ['mock', false],
  ['shelly', true],
  ['shelly', false],
] as const)(
  'hides %s details without permission even if status redaction is %s',
  async (device, redacted) => {
    sessionBody = {
      ...session,
      activeGate: {
        ...mockGate,
        device,
        simulated: device === 'mock',
        permissions: ['read', 'control'],
      },
    };
    statusBody = {
      ...telemetry,
      id: device,
      simulated: device === 'mock',
      temperature: redacted ? null : 31.7,
      wifiRssi: redacted ? null : -60,
      lastTriggeredAt: redacted ? null : '2026-12-03T13:55:00Z',
      lastTriggeredBy: redacted
        ? null
        : { name: 'Private opener', email: 'private@example.invalid' },
    };
    renderLive();
    await advance();
    expectDetailsHidden();
    expect(screen.getByTestId('device-status')).toHaveTextContent(
      'Device online',
    );
    expect(
      screen.getByRole('button', { name: 'Full opening' }),
    ).toHaveAttribute('aria-disabled', 'false');
    await advance(30_000);
    expect(
      requests.mock.calls.some(([path]) =>
        /openings|history/.test(String(path)),
      ),
    ).toBe(false);
  },
);

it('aborts pending history when details are revoked and ignores its late response', async () => {
  let finishHistory!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  requests.mockImplementation((path: string, options?: RequestInit) => {
    if (path.endsWith('/openings')) {
      signal = options?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        finishHistory = resolve;
      });
    }
    return respond(path);
  });
  renderLive();
  await advance();
  fireEvent.click(
    screen.getByLabelText('Last triggered').querySelector('summary')!,
  );
  await advance(1);
  sessionBody = {
    ...session,
    activeGate: { ...mockGate, permissions: ['read', 'control'] },
  };
  await advance(30_000);
  expect(signal?.aborted).toBe(true);
  expectDetailsHidden();
  await act(async () =>
    finishHistory(
      Response.json({
        openings: [
          {
            id: 'secret',
            at: '2026-12-03T13:55:00Z',
            by: { name: 'Private opener', email: 'private@example.invalid' },
          },
        ],
      }),
    ),
  );
  expect(screen.queryByText(/Private opener/)).not.toBeInTheDocument();
  sessionBody = { ...session, activeGate: mockGate };
  statusBody = {
    ...telemetry,
    temperature: 29,
    observedAt: new Date().toISOString(),
  };
  await advance(30_000);
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '29.0 °C',
  );
  expect(screen.getByLabelText('Last triggered')).toHaveTextContent('Unknown');
});

it('hides all details immediately after history returns 403 without disabling control', async () => {
  sessionBody = { ...session, activeGate: mockGate };
  requests.mockImplementation((path: string) =>
    path.endsWith('/openings')
      ? Promise.resolve(Response.json({ error: 'FORBIDDEN' }, { status: 403 }))
      : respond(path),
  );
  renderLive();
  await advance();
  fireEvent.click(
    screen.getByLabelText('Last triggered').querySelector('summary')!,
  );
  await advance(1);
  expectDetailsHidden();
  expect(screen.getByRole('button', { name: 'Full opening' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  expect(location.replace).not.toHaveBeenCalled();
});

it.each([200, 503])(
  'does not restore details from a status response (%s) started before history access was revoked',
  async (status) => {
    sessionBody = { ...session, activeGate: mockGate };
    renderLive();
    await advance();
    let finishStatus!: (response: Response) => void;
    requests.mockImplementation((path: string) => {
      if (path.endsWith('/status'))
        return new Promise<Response>((resolve) => {
          finishStatus = resolve;
        });
      if (path.endsWith('/openings'))
        return Promise.resolve(
          Response.json({ error: 'FORBIDDEN' }, { status: 403 }),
        );
      return respond(path);
    });
    await advance(30_000);
    fireEvent.click(
      screen.getByLabelText('Last triggered').querySelector('summary')!,
    );
    await advance(1);
    expectDetailsHidden();
    await act(async () =>
      finishStatus(
        Response.json(
          status === 200
            ? { ...telemetry, observedAt: new Date().toISOString() }
            : { error: 'DEVICE_OFFLINE' },
          { status },
        ),
      ),
    );
    expectDetailsHidden();
    expect(
      screen.getByRole('button', { name: 'Full opening' }),
    ).toHaveAttribute('aria-disabled', status === 200 ? 'false' : 'true');
  },
);

it.each([false, true])(
  'refreshes discovery while visible when switching to Shelly (offline: %s)',
  async (offline) => {
    renderLive();
    await advance();
    sessionBody = { ...session, activeGate: shellyGate };
    statusCode = offline ? 503 : 200;
    statusBody = offline
      ? { error: 'DEVICE_OFFLINE' }
      : {
          ...telemetry,
          id: 'shelly',
          simulated: false,
          temperature: 26.4,
          observedAt: new Date().toISOString(),
        };
    await advance(30_000);
    expect(screen.getByTestId('device-status')).toHaveTextContent(
      offline ? 'Device offline' : 'Device online',
    );
    expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
      offline ? 'Unavailable' : '26.4 °C',
    );
    screen
      .getAllByRole('button', { name: /partial opening|full opening|STOP/i })
      .forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'true'),
      );
    expect(
      requests.mock.calls.filter(([path]) => path === '/api/v1/me'),
    ).toHaveLength(2);
  },
);

it('rediscovers immediately when status changes source after the session read', async () => {
  renderLive();
  await advance();
  statusBody = {
    ...telemetry,
    id: 'shelly',
    simulated: false,
    temperature: 26.4,
  };
  sessionBody = { ...session, activeGate: shellyGate };
  requests.mockImplementationOnce(async () => Response.json(session));
  await advance(30_001);
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '26.4 °C',
  );
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Device online',
  );
  expect(
    requests.mock.calls.filter(([path]) => path === '/api/v1/me'),
  ).toHaveLength(3);
});

it('backs off persistent source mismatches and clears old source data', async () => {
  renderLive();
  await advance();
  statusBody = { ...telemetry, id: 'shelly', simulated: false };
  await advance(31_000);
  expectDetailsHidden();
  expect(screen.getByRole('button', { name: /full opening/i })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(
    requests.mock.calls.filter(([path]) => path === '/api/v1/me'),
  ).toHaveLength(3);
  const count = requests.mock.calls.length;
  await advance(30_000);
  expect(requests).toHaveBeenCalledTimes(count);
});

it('revokes control permission on a normal visible-page refresh', async () => {
  sessionBody = { ...session, activeGate: mockGate };
  renderLive();
  await advance();
  expect(screen.getByRole('button', { name: /full opening/i })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  sessionBody = session;
  await advance(30_000);
  expect(screen.getByRole('button', { name: /full opening/i })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

it('clears the previous user telemetry while loading status for a new identity', async () => {
  renderLive();
  await advance();
  sessionBody = {
    ...session,
    user: { id: 'user-2', name: 'New user', email: 'new@example.invalid' },
  };
  requests.mockImplementation(async (path) =>
    path === '/api/v1/me' ? respond(path) : new Promise(() => {}),
  );
  fireEvent(window, new Event('focus'));
  await advance();
  expect(screen.getByLabelText('Signed-in user')).toHaveTextContent('New user');
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    'Unavailable',
  );
});

it('clears and aborts old history on a device switch and reads history for the new source', async () => {
  statusBody = {
    ...telemetry,
    lastTriggeredAt: '2026-12-03T13:55:00Z',
    lastTriggeredBy: { name: 'Old opener', email: 'old@example.invalid' },
  };
  let finishOldHistory!: (response: Response) => void;
  let historySignal: AbortSignal | undefined;
  let historyReads = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, options: RequestInit = {}) => {
      if (path.endsWith('/openings')) {
        historyReads++;
        if (historyReads === 1) {
          historySignal = options.signal ?? undefined;
          return new Promise<Response>((resolve) => {
            finishOldHistory = resolve;
          });
        }
      }
      return respond(path);
    }),
  );
  renderLive();
  await advance();
  fireEvent.click(
    screen.getByLabelText('Last triggered').querySelector('summary')!,
  );
  await advance(1);
  expect(historyReads).toBe(1);
  sessionBody = { ...session, activeGate: shellyGate };
  statusBody = { ...telemetry, id: 'shelly', simulated: false };
  fireEvent(window, new Event('focus'));
  await advance();
  expect(historySignal?.aborted).toBe(true);
  expect(screen.getByLabelText('Last triggered')).toHaveTextContent('Unknown');
  await act(async () =>
    finishOldHistory(
      Response.json({
        openings: [
          {
            id: 'old',
            at: '2026-12-03T13:55:00Z',
            by: { name: 'Old opener', email: 'old@example.invalid' },
          },
        ],
      }),
    ),
  );
  fireEvent.click(
    screen.getByLabelText('Last triggered').querySelector('summary')!,
  );
  await advance(1);
  expect(historyReads).toBe(2);
  expect(screen.getByLabelText('Recent openings')).not.toHaveTextContent(
    'Old opener',
  );
});

it.each([
  [-55, 'Strong'],
  [-67, 'Good'],
  [-75, 'Weak'],
  [-86, 'Very weak'],
])(
  'shows device Wi-Fi strength at %s dBm next to the temperature',
  async (rssi, strength) => {
    statusBody = { ...telemetry, wifiRssi: rssi };
    renderLive();
    await advance();
    const label = `Wi-Fi signal: ${strength} (${rssi} dBm)`;
    const wifi = screen.getByRole('img', { name: label });
    expect(wifi).toHaveAttribute('title', label);
    expect(
      screen.getByLabelText('Device temperature').nextElementSibling,
    ).toContainElement(wifi);
    expect(wifi.closest('header')).not.toBeNull();
  },
);

it('marks cached Wi-Fi signal unavailable when the device goes offline', async () => {
  renderLive();
  await advance();
  expect(screen.getByRole('img', { name: /Wi-Fi signal:/ })).toBeVisible();
  statusCode = 503;
  statusBody = { error: 'DEVICE_OFFLINE' };
  await advance(30_000);
  expect(screen.getByRole('img', { name: /Wi-Fi/ })).toHaveAccessibleName(
    'Wi-Fi signal unavailable · Last reported: -60 dBm',
  );
});

it('does not show stale Wi-Fi signal as a current reading', async () => {
  renderLive();
  await advance();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(45_000);
  expect(screen.getByRole('img', { name: /Wi-Fi/ })).toHaveAccessibleName(
    'Wi-Fi signal unavailable · Last reported: -60 dBm',
  );
});

it('shows Wi-Fi signal as unavailable before any telemetry arrives', async () => {
  statusCode = 503;
  statusBody = { error: 'DEVICE_OFFLINE' };
  renderLive();
  await advance();
  expect(screen.getByRole('img', { name: /Wi-Fi/ })).toHaveAccessibleName(
    'Wi-Fi signal unavailable',
  );
});

it('does not overlap a pending read and aborts it on unmount', async () => {
  let requestSignal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((_path: string, options: RequestInit) => {
      requestSignal = options.signal ?? undefined;
      return new Promise(() => {});
    }),
  );
  const view = renderLive();
  await advance(5_000);
  fireEvent(document, new Event('visibilitychange'));
  await advance();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent(
    /checking your session/i,
  );
  view.unmount();
  expect(requestSignal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('times out a hung request and waits before retrying', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_path: string, options: RequestInit) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    ),
  );
  renderLive();
  await advance(10_000);
  expect(screen.getByRole('status')).toHaveTextContent(/service unavailable/i);
  await advance(59_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('uses the session and backend telemetry without enabling motion or inventing history', async () => {
  renderLive();
  await advance();
  expect(screen.getByLabelText('Signed-in user')).toHaveTextContent(
    'owner@example.invalid',
  );
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '31.7 °C',
  );
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Device online',
  );
  expect(screen.getByLabelText('Last triggered')).toHaveTextContent('Unknown');
  expect(screen.getByRole('status')).toHaveTextContent(/view-only access/i);
  screen
    .getAllByRole('button', { name: /partial opening|full opening|stop/i })
    .forEach((button) => {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-busy', 'false');
    });
  expect(requests.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/me',
    '/api/v1/gates/main/status',
  ]);
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/me',
    expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
  );
});

it('signs out from the account menu and reloads only after the session is revoked', async () => {
  const replace = vi.fn();
  vi.stubGlobal('location', { replace });
  let finishLogout!: (response: Response) => void;
  const fetchRequest = vi.fn((path: string) =>
    path === '/api/v1/auth/logout'
      ? new Promise<Response>((resolve) => {
          finishLogout = resolve;
        })
      : requests(path),
  );
  vi.stubGlobal('fetch', fetchRequest);
  renderLive();
  await advance();
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(fetchRequest).toHaveBeenCalledWith(
    '/api/v1/auth/logout',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      body: '{}',
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  expect(screen.getByRole('button', { name: /signing out/i })).toBeDisabled();
  expect(replace).not.toHaveBeenCalled();
  finishLogout(Response.json({ authenticated: false }));
  await advance();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/');
});

it('keeps the user signed in and offers retry when sign out fails', async () => {
  const replace = vi.fn();
  vi.stubGlobal('location', { replace });
  vi.stubGlobal('fetch', (path: string) =>
    path === '/api/v1/auth/logout'
      ? Promise.resolve(
          Response.json({ error: 'AUTH_UNAVAILABLE' }, { status: 503 }),
        )
      : requests(path),
  );
  renderLive();
  await advance();
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await advance();
  expect(screen.getByRole('status')).toHaveTextContent(/could not sign out/i);
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  expect(screen.getByLabelText('Signed-in user')).toHaveTextContent(
    'owner@example.invalid',
  );
  expect(replace).not.toHaveBeenCalled();
});

it('redirects to passkey sign-in without polling or sample identity when unauthorized', async () => {
  sessionCode = 401;
  sessionBody = { error: 'UNAUTHORIZED' };
  renderLive();
  await advance(120_000);
  expect(
    screen.queryByRole('link', { name: /sign in with passkey/i }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Signed-in user')).not.toBeInTheDocument();
  expectDetailsHidden();
  expect(requests).toHaveBeenCalledTimes(1);
  expect(location.replace).toHaveBeenCalledWith('/auth');
});

it('does not request status without the mock read permission', async () => {
  sessionBody = { ...session, gates: [], activeGate: null };
  renderLive();
  await advance(120_000);
  expect(screen.getByRole('status')).toHaveTextContent(/no access/i);
  expect(requests).toHaveBeenCalledTimes(1);
});

it.each([
  [503, 'DEVICE_OFFLINE', /Device offline/, /Available/],
  [503, 'RPC_BUSY', /Status unknown/, /Available/],
  [503, 'DEVICE_NOT_CONFIGURED', /Status unknown/, /Unavailable/],
  [503, 'MOCK_NOT_CONFIGURED', /Status unknown/, /Unavailable/],
  [503, 'AUTH_UNAVAILABLE', /Status unknown/, /Unavailable/],
  [504, 'RPC_TIMEOUT', /Status unknown/, /Available/],
])(
  'distinguishes %s %s from fresh device connectivity',
  async (code, error, device, service) => {
    statusCode = code;
    statusBody = { error };
    renderLive();
    await advance();
    expect(location.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('device-status')).toHaveTextContent(device);
    if (service.source === 'Available')
      expect(screen.queryByTestId('service-status')).not.toBeInTheDocument();
    else
      expect(screen.getByTestId('service-status')).toHaveTextContent(service);
    expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
      'Unavailable',
    );
  },
);

it('refreshes no sooner than 30 seconds and stops after session expiry', async () => {
  renderLive();
  await advance(29_999);
  expect(requests).toHaveBeenCalledTimes(2);
  statusCode = 401;
  statusBody = { error: 'UNAUTHORIZED' };
  await advance(1);
  expect(
    screen.queryByRole('link', { name: /sign in with passkey/i }),
  ).not.toBeInTheDocument();
  expect(location.replace).toHaveBeenCalledWith('/auth');
  expectDetailsHidden();
  await advance(120_000);
  expect(requests).toHaveBeenCalledTimes(4);
});

it('pauses reads while hidden, marks 45-second observations stale, and cleans up', async () => {
  const view = renderLive();
  await advance();
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(45_000);
  expect(requests).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Device status stale',
  );
  visibility.mockReturnValue('visible');
  statusBody = {
    ...telemetry,
    temperature: 32,
    observedAt: new Date().toISOString(),
  };
  fireEvent(document, new Event('visibilitychange'));
  await advance();
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '32.0 °C',
  );
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('backs off failed reads and retains only a marked last-known temperature', async () => {
  renderLive();
  await advance();
  statusCode = 503;
  statusBody = { error: 'DEVICE_OFFLINE' };
  await advance(30_000);
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    /31.7 °C.*Last known/,
  );
  await advance(59_999);
  expect(requests).toHaveBeenCalledTimes(4);
  await advance(1);
  expect(requests).toHaveBeenCalledTimes(6);
  await advance(119_999);
  expect(requests).toHaveBeenCalledTimes(6);
  await advance(1);
  expect(requests).toHaveBeenCalledTimes(8);
});

it.each([
  { ...telemetry, temperature: '31.7' },
  { ...telemetry, observedAt: 'not-a-date' },
  { ...telemetry, observedAt: '2099-01-01T00:00:00Z' },
])('rejects malformed or future telemetry', async (value) => {
  statusBody = value;
  renderLive();
  await advance();
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Status unknown',
  );
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    'Unavailable',
  );
});

it('refreshes immediately on return, rechecks identity, and avoids duplicate reads', async () => {
  renderLive();
  await advance();
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(5_000);
  sessionBody = { ...session, user: { ...session.user, name: 'Éva' } };
  statusBody = {
    ...telemetry,
    temperature: 33,
    observedAt: new Date().toISOString(),
  };
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  fireEvent(window, new Event('focus'));
  await advance();
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '33.0 °C',
  );
  expect(screen.getByLabelText('Signed-in user')).toHaveTextContent('Éva');
  expect(requests).toHaveBeenCalledTimes(4);
  fireEvent(window, new Event('focus'));
  await advance();
  expect(requests).toHaveBeenCalledTimes(4);
  visibility.mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  await advance(30_000);
  expect(requests).toHaveBeenCalledTimes(8);
});

it('rechecks after a quick app switch and blocks opening until fresh status arrives', async () => {
  sessionBody = {
    ...session,
    gates: [{ id: 'mock', permissions: ['read', 'control'] }],
    activeGate: mockGate,
  };
  renderLive();
  await advance();
  const car = () => screen.getByRole('button', { name: /full opening/i });
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  fireEvent(window, new Event('focus'));
  await advance();
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));

  let finishStatus!: (response: Response) => void;
  requests.mockImplementationOnce(async () => Response.json(sessionBody));
  requests.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishStatus = resolve;
      }),
  );
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  fireEvent(window, new Event('focus'));
  await advance();
  expect(screen.getByTestId('device-status')).toHaveTextContent(/checking/i);
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(car());
  expect(requests).toHaveBeenCalledTimes(6);
  expect(
    requests.mock.calls.every(
      ([path]) => path === '/api/v1/me' || path.endsWith('/status'),
    ),
  ).toBe(true);

  await act(async () =>
    finishStatus(Response.json({ ...telemetry, temperature: 29 })),
  );
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '29.0 °C',
  );
});

it('discards an unfinished pre-sleep read and ignores its late response', async () => {
  const view = renderLive();
  await advance();
  let finishOldRead!: (response: Response) => void;
  let oldSignal: AbortSignal | undefined;
  const fetcher = vi.fn((path: string, options: RequestInit) => {
    if (!oldSignal) {
      oldSignal = options.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        finishOldRead = resolve;
      });
    }
    return requests(path);
  });
  vi.stubGlobal('fetch', fetcher);
  await advance(30_000);
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(oldSignal?.aborted).toBe(true);
  statusBody = {
    ...telemetry,
    temperature: 28,
    observedAt: new Date().toISOString(),
  };
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  await advance();
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '28.0 °C',
  );
  await act(async () =>
    finishOldRead(Response.json({ ...telemetry, temperature: 40 })),
  );
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '28.0 °C',
  );
  await advance(30_000);
  expect(fetcher).toHaveBeenCalledTimes(5);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('rechecks a restored browser page and redirects if the session expired while away', async () => {
  renderLive();
  await advance();
  sessionCode = 401;
  sessionBody = { error: 'UNAUTHORIZED' };
  fireEvent(window, new PageTransitionEvent('pagehide', { persisted: true }));
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
  await advance();
  expect(location.replace).toHaveBeenCalledWith('/auth');
  expect(screen.queryByLabelText('Signed-in user')).not.toBeInTheDocument();
  expect(requests).toHaveBeenCalledTimes(3);
});

it('recovers immediately when connectivity returns after a failed resume', async () => {
  sessionBody = {
    ...session,
    gates: [{ id: 'mock', permissions: ['read', 'control'] }],
    activeGate: mockGate,
  };
  renderLive();
  await advance();
  statusCode = 503;
  statusBody = { error: 'DEVICE_OFFLINE' };
  fireEvent(window, new Event('focus'));
  await advance();
  expect(screen.getByRole('button', { name: /full opening/i })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  statusCode = 200;
  statusBody = { ...telemetry, temperature: 27 };
  fireEvent(window, new Event('online'));
  await advance();
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '27.0 °C',
  );
  expect(screen.getByRole('button', { name: /full opening/i })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
});

it('shows checking feedback throughout a resume even when the previous reading is stale', async () => {
  renderLive();
  await advance();
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(60_000);
  let finishSession!: (response: Response) => void;
  requests.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishSession = resolve;
      }),
  );
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.getByRole('status')).toHaveTextContent(/checking device/i);
  statusBody = { ...telemetry, observedAt: new Date().toISOString() };
  await act(async () => finishSession(Response.json(session)));
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Device online',
  );
});

it.each([
  [{ name: 'Éva', email: 'eva@example.invalid' }, 'Éva'],
  [{ name: null, email: 'eva@example.invalid' }, 'eva@example.invalid'],
])(
  'shows the last opener independently of the signed-in user',
  async (opener, label) => {
    statusBody = {
      ...telemetry,
      lastTriggeredAt: '2026-12-03T13:55:00Z',
      lastTriggeredBy: opener,
    };
    renderLive();
    await advance();
    const history = screen.getByLabelText('Last triggered');
    fireEvent.click(history.querySelector('summary')!);
    await advance(1);
    expect(history).toHaveTextContent(`Opened by ${label}`);
    expect(history.querySelector('summary')).toHaveAttribute(
      'title',
      expect.stringContaining(label),
    );
    expect(history).not.toHaveTextContent('owner@example.invalid');
  },
);

it('keeps sign out in a dismissible account menu', async () => {
  renderLive();
  await advance();
  const menu = screen.getByRole('button', { name: 'Account menu' });
  expect(
    screen.queryByRole('button', { name: 'Sign out' }),
  ).not.toBeInTheDocument();
  fireEvent.click(menu);
  expect(menu).toHaveAttribute('aria-expanded', 'true');
  const signOut = screen.getByRole('button', { name: 'Sign out' });
  fireEvent.pointerDown(signOut);
  expect(signOut).toBeVisible();
  signOut.focus();
  fireEvent.keyDown(signOut, { key: 'Escape' });
  expect(menu).toHaveFocus();
  expect(
    screen.queryByRole('button', { name: 'Sign out' }),
  ).not.toBeInTheDocument();
  fireEvent.click(menu);
  fireEvent.pointerDown(screen.getByLabelText('Device temperature'));
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.queryByRole('button', { name: 'Sign out' }),
  ).not.toBeInTheDocument();
});

it('updates an open device panel with live readings and clears it when details access is revoked', async () => {
  renderLive();
  await advance();
  const requestCount = requests.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Device status' }));
  const panel = screen.getByRole('dialog', { name: 'Device status' });
  expect(panel).toHaveTextContent('-60 dBm');
  expect(panel).toHaveTextContent('31.7 °C');
  expect(requests.mock.calls).toHaveLength(requestCount);
  statusBody = {
    ...telemetry,
    wifiRssi: -72,
    temperature: 29,
    relayActive: true,
    observedAt: '2026-12-03T14:00:30Z',
  };
  await advance(30_000);
  expect(panel).toHaveTextContent('-72 dBm');
  expect(panel).toHaveTextContent('29.0 °C');
  expect(panel).toHaveTextContent('Active');
  sessionBody = {
    ...session,
    activeGate: { ...mockGate, permissions: ['read', 'control'] },
  };
  await advance(30_000);
  expectDetailsHidden();
  expect(panel).not.toBeInTheDocument();
});
