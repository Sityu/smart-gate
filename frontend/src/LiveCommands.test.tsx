import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';

const commandId = '11111111-1111-4111-8111-111111111111';
const stopId = '22222222-2222-4222-8222-222222222222';
let allowed = true;
let detailsAllowed = true;
let offline = false;
let loseResponse = false;
let terminal = 'acknowledged';
let replyStatus = 202;
let postError = 0;
let partialSupported = true;
let device = 'mock';
let physicalControl = false;
const posted: { path: string; options: RequestInit }[] = [];
const commands = new Map<string, Record<string, unknown>>();

async function advance(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}
function car() {
  return screen.getByRole('button', { name: 'Full opening' });
}
function stop() {
  return screen.getByRole('button', { name: /^(STOP|Close gate)$/ });
}
beforeEach(() => {
  vi.stubGlobal('location', { replace: vi.fn() });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T14:00:00Z'));
  sessionStorage.clear();
  posted.length = 0;
  commands.clear();
  allowed = true;
  detailsAllowed = true;
  offline = false;
  loseResponse = false;
  terminal = 'acknowledged';
  replyStatus = 202;
  postError = 0;
  partialSupported = true;
  device = 'mock';
  physicalControl = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/v1/me')
        return Response.json({
          user: {
            id: 'controller',
            name: 'Owner',
            email: 'owner@example.invalid',
          },
          activeGate: {
            id: 'main',
            device,
            simulated: device === 'mock',
            permissions: [
              ...(allowed && (device === 'mock' || physicalControl)
                ? ['read', 'control']
                : ['read']),
              ...(detailsAllowed ? ['details'] : []),
            ],
            capabilities: {
              fullOpening: device === 'mock' || physicalControl,
              stop: device === 'mock' || physicalControl,
              partialOpening:
                (device === 'mock' || physicalControl) && partialSupported,
            },
          },
          gates: [
            {
              id: 'mock',
              permissions: allowed ? ['read', 'control'] : ['read'],
            },
          ],
        });
      if (path.endsWith('/status'))
        return offline
          ? Response.json({ error: 'DEVICE_OFFLINE' }, { status: 503 })
          : Response.json({
              id: device,
              simulated: device === 'mock',
              online: true,
              firmware: '2.2.0',
              temperature: detailsAllowed ? 28 : null,
              wifiRssi: detailsAllowed ? -50 : null,
              relayActive: false,
              gatePosition: 'unknown',
              observedAt: new Date().toISOString(),
              lastTriggeredAt: null,
            });
      if (options.method === 'POST') {
        posted.push({ path, options });
        if (postError)
          return Response.json(
            { error: postError === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN' },
            { status: postError },
          );
        const intent = path.endsWith('/stop')
          ? 'stop'
          : path.endsWith('/pedestrian')
            ? 'pedestrian'
            : 'full_open';
        const id = intent === 'stop' ? stopId : commandId;
        const body = JSON.parse(String(options.body));
        const command = {
          id,
          gateId: device,
          simulated: device === 'mock',
          intent,
          state: replyStatus === 202 ? 'accepted' : 'rejected',
          reason: replyStatus === 409 ? 'COMMAND_BUSY' : null,
          physicalOutcome: 'unknown',
          acknowledgedAt: null,
          expiresAt: body.expiresAt,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          dispatchedAt: null,
          actor: { id: 'controller', email: 'owner@example.invalid' },
        };
        commands.set(id, command);
        if (loseResponse) {
          loseResponse = false;
          throw new TypeError('Connection lost');
        }
        return Response.json(
          { command, duplicate: false },
          { status: replyStatus },
        );
      }
      const id = path.split('/').pop()!;
      const command = {
        ...commands.get(id),
        state: terminal,
        acknowledgedAt:
          terminal === 'acknowledged' ? new Date().toISOString() : null,
      };
      return Response.json({ command });
    }),
  );
});

it.each(['Full opening', 'Partial opening'])(
  'keeps both opening controls locked and switches STOP to Close gate after pausing %s',
  async (name) => {
    render(<App mode="live" />);
    await advance();
    const full = screen.getByRole('button', { name: 'Full opening' });
    const partial = screen.getByRole('button', { name: 'Partial opening' });
    fireEvent.click(screen.getByRole('button', { name }));
    await advance();
    await advance(2_000);
    for (const control of [full, partial]) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(control);
    }
    expect(posted).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
    const close = screen.getByRole('button', { name: 'Close gate' });
    expect(close).toHaveClass('stop-button');
    expect(close).toHaveAttribute('aria-disabled', 'true');
    await advance();
    await advance(1_000);
    expect(close).toHaveAttribute('aria-disabled', 'false');
    for (const control of [full, partial]) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(control);
    }
    expect(posted).toHaveLength(2);
    fireEvent.click(close);
    fireEvent.click(close);
    await advance();
    expect(posted).toHaveLength(3);
    expect(posted[2].path).toBe('/api/v1/gates/main/stop');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /^Closing$/,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Closing');
    expect(close).toHaveAccessibleName('STOP');
    await advance(28_000);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(/^$/);
    for (const control of [full, partial])
      expect(control).toHaveAttribute('aria-disabled', 'false');
    expect(close).toHaveAttribute('aria-disabled', 'true');
  },
);

it.each(['Full opening', 'Partial opening'])(
  'locks every control until a manually closed %s finishes, even after acknowledgement',
  async (name) => {
    render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name }));
    await advance();
    await advance(5_000);
    fireEvent.click(stop());
    await advance();
    await advance(1_000);
    fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
    await advance();
    await advance(1_000);
    const controls = [
      car(),
      screen.getByRole('button', { name: 'Partial opening' }),
      stop(),
    ];
    for (const control of controls) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(control);
    }
    await advance();
    expect(posted).toHaveLength(3);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /^Closing$/,
    );
    await advance(28_000);
    expect(car()).toHaveAttribute('aria-disabled', 'false');
    expect(controls[1]).toHaveAttribute('aria-disabled', 'false');
    expect(stop()).toHaveAttribute('aria-disabled', 'true');
  },
);

it.each([401, 403])(
  'disables commands after an authorization failure (%s)',
  async (status) => {
    postError = status;
    render(<App mode="live" />);
    await advance();
    fireEvent.click(car());
    await advance();
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    expect(stop()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(car());
    fireEvent.click(stop());
    await advance(5_000);
    expect(posted).toHaveLength(1);
    if (status === 401) {
      expect(location.replace).toHaveBeenCalledWith('/auth');
      expect(
        screen.queryByRole('link', { name: /sign in with passkey/i }),
      ).not.toBeInTheDocument();
    } else expect(location.replace).not.toHaveBeenCalled();
  },
);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['Full opening', 'Partial opening'])(
  'allows %s and STOP without details permission',
  async (name) => {
    detailsAllowed = false;
    render(<App mode="live" />);
    await advance(1_000);
    expect(
      screen.queryByLabelText('Device temperature'),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Last triggered')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name }));
    await advance();
    await advance(1_000);
    expect(posted).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(/acknowledged/i);
    await advance(1_000);
    fireEvent.click(stop());
    await advance();
    await advance(1_000);
    expect(posted).toHaveLength(2);
    expect(posted[1].path).toBe('/api/v1/gates/main/stop');
    expect(screen.getByRole('status')).toHaveTextContent(
      /STOP request acknowledged/i,
    );
    expect(screen.queryByLabelText('Last triggered')).not.toBeInTheDocument();
  },
);

it('sends a single partial-opening request, shows its acknowledgement and keeps STOP available during opening', async () => {
  render(<App mode="live" />);
  await advance();
  const foot = () => screen.getByRole('button', { name: /partial opening/i });
  expect(foot()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(foot());
  fireEvent.click(foot());
  fireEvent.click(car());
  expect(screen.getByRole('status')).toHaveTextContent(
    /sending partial opening/i,
  );
  expect(foot()).toHaveAttribute('aria-busy', 'true');
  expect(car()).toHaveAttribute('aria-busy', 'false');
  await advance();
  expect(posted).toHaveLength(1);
  expect(posted[0].path).toBe('/api/v1/gates/main/pedestrian');
  expect(JSON.parse(String(posted[0].options.body))).toEqual({
    expiresAt: '2026-12-03T14:00:15.000Z',
  });
  expect(new Headers(posted[0].options.headers).get('Idempotency-Key')).toMatch(
    /^[a-f0-9-]{36}$/,
  );
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /partial opening request acknowledged/i,
  );
  expect(screen.getByLabelText('Last triggered')).toHaveTextContent('Just now');
  expect(
    screen.getByLabelText('Last triggered').querySelector('summary'),
  ).toHaveAttribute('title', expect.stringContaining('Opened by Owner'));
  await advance(3_000);
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(0.11);
  expect(foot()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(2);
  expect(posted[1].path).toBe('/api/v1/gates/main/stop');
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(0.11);
});

it('allows partial opening only with both permission and capability', async () => {
  partialSupported = false;
  const view = render(<App mode="live" />);
  await advance();
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(
    screen.getByRole('button', { name: /partial opening/i }),
  ).toHaveAttribute('aria-disabled', 'true');
  view.unmount();
  partialSupported = true;
  allowed = false;
  render(<App mode="live" />);
  await advance();
  fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
  expect(posted).toHaveLength(0);
});

it.each([true, false])(
  'recovers a lost partial-opening response with details permission %s only by explicit check',
  async (details) => {
    detailsAllowed = details;
    loseResponse = true;
    const view = render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
    await advance();
    expect(screen.getByRole('status')).toHaveTextContent(
      /partial opening outcome unknown/i,
    );
    view.unmount();
    render(<App mode="live" />);
    await advance(5_000);
    expect(posted).toHaveLength(1);
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(
      screen.getByRole('button', { name: /check partial opening request/i }),
    );
    await advance();
    expect(posted).toHaveLength(2);
    expect(posted[1].options.body).toBe(posted[0].options.body);
    expect(new Headers(posted[1].options.headers).get('Idempotency-Key')).toBe(
      new Headers(posted[0].options.headers).get('Idempotency-Key'),
    );
  },
);

it('refreshes discovery after a command reply names another source without replaying the command', async () => {
  const normalFetch = fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, options: RequestInit = {}) => {
      const response = await normalFetch(path, options);
      if (options.method !== 'POST') return response;
      const body = await response.json();
      device = 'shelly';
      return Response.json({
        ...body,
        command: { ...body.command, gateId: 'shelly', simulated: false },
      });
    }),
  );
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  expect(screen.getByTestId('device-status')).toHaveTextContent(
    'Device online',
  );
  expect(screen.getByRole('status')).toHaveTextContent(/view-only access/i);
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveAttribute(
    'data-position',
    '0',
  );
  await advance(5_000);
  expect(posted).toHaveLength(1);
});

it('switches to read-only Shelly discovery without replaying an uncertain mock request', async () => {
  loseResponse = true;
  render(<App mode="live" />);
  await advance();
  fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
  await advance();
  device = 'shelly';
  fireEvent(window, new Event('focus'));
  await advance(5_000);
  expect(screen.getByTestId('device-status')).toHaveTextContent(/online/i);
  expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
    '28.0 °C',
  );
  for (const button of screen.getAllByRole('button', {
    name: /partial opening|full opening|STOP/i,
  }))
    expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(
    screen.queryByRole('button', { name: /check partial opening/i }),
  ).not.toBeInTheDocument();
  expect(posted).toHaveLength(1);
  device = 'mock';
  fireEvent(window, new Event('focus'));
  await advance(5_000);
  expect(
    screen.getByRole('button', { name: /check partial opening request/i }),
  ).toBeEnabled();
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(posted).toHaveLength(1);
});

it('disables resubmission when partial-opening capability is revoked after a lost response', async () => {
  loseResponse = true;
  render(<App mode="live" />);
  await advance();
  fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
  await advance();
  partialSupported = false;
  fireEvent(window, new Event('focus'));
  await advance();
  const check = screen.getByRole('button', {
    name: /check partial opening request/i,
  });
  expect(check).toBeDisabled();
  fireEvent.click(check);
  expect(posted).toHaveLength(1);
});

it.each([false, true])(
  'keeps closing feedback tied to the request (paused: %s)',
  async (paused) => {
    render(<App mode="live" />);
    await advance();
    fireEvent.click(car());
    await advance();
    await advance(paused ? 2_000 : 28_000);
    if (paused) {
      fireEvent.click(stop());
      await advance();
      await advance(1_000);
    }
    fireEvent.click(stop());
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sending closing request',
    );
    await advance();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Closing · Waiting for device',
    );
    await advance(1_000);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Closing request acknowledged.',
    );
    expect(posted.at(-1)!.path).toBe('/api/v1/gates/main/stop');
    expect(JSON.parse(String(posted.at(-1)!.options.body))).not.toHaveProperty(
      'intent',
    );
    await advance(28_000);
    fireEvent.click(car());
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sending opening request',
    );
    await advance();
  },
);

it('preserves closing feedback across a lost response, remount and explicit recovery', async () => {
  const view = render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(28_000);
  loseResponse = true;
  fireEvent.click(stop());
  await advance();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Closing outcome unknown',
  );
  view.unmount();
  render(<App mode="live" />);
  await advance();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Closing outcome unknown',
  );
  expect(posted).toHaveLength(2);
  loseResponse = false;
  fireEvent.click(
    screen.getByRole('button', { name: 'Check closing request' }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Checking closing request',
  );
  await advance();
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Closing request acknowledged.',
  );
  expect(posted).toHaveLength(3);
  expect(posted[2].options.body).toBe(posted[1].options.body);
  expect(new Headers(posted[2].options.headers).get('Idempotency-Key')).toBe(
    new Headers(posted[1].options.headers).get('Idempotency-Key'),
  );
});

it('identifies a failed closing request as closing', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(28_000);
  terminal = 'failed';
  fireEvent.click(stop());
  await advance();
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent('Closing failed.');
});

it.each([
  ['Partial opening', 8_000, false],
  ['Full opening', 28_000, false],
  ['Partial opening', 2_000, true],
  ['Full opening', 2_000, true],
] as const)(
  'blocks on-foot closing after %s at %sms (paused: %s)',
  async (name, duration, paused) => {
    render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name }));
    await advance();
    await advance(duration);
    if (paused) {
      fireEvent.click(stop());
      await advance();
    }
    const partial = screen.getByRole('button', { name: 'Partial opening' });
    expect(partial).toHaveAttribute('aria-disabled', 'true');
    expect(partial).not.toHaveTextContent('Close gate');
    const requestCount = posted.length;
    fireEvent.click(partial);
    await advance();
    expect(posted).toHaveLength(requestCount);
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(car());
    expect(posted).toHaveLength(requestCount);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closes in/i,
    );
  },
);

it.each([
  ['Partial opening', 8_000, 0, 0.22],
  ['Full opening', 28_000, 0, 1],
] as const)(
  'closes completed %s after %sms using control %s with one pulse',
  async (name, duration, closingIndex, target) => {
    render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name }));
    await advance();
    await advance(duration - 1);
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    await advance(1);
    const controls = screen.getAllByRole('button', { name: 'Close gate' });
    expect(controls).toHaveLength(1);
    const partial = screen.getByRole('button', { name: 'Partial opening' });
    expect(partial).toHaveAttribute('aria-disabled', 'true');
    controls.forEach((control) =>
      expect(control).toHaveAttribute('aria-disabled', 'false'),
    );
    fireEvent.click(controls[closingIndex]);
    fireEvent.click(controls[closingIndex]);
    fireEvent.click(partial);
    await advance();
    expect(posted).toHaveLength(2);
    expect(posted[1].path).toBe('/api/v1/gates/main/stop');
    expect(JSON.parse(String(posted[1].options.body)).intent).toBeUndefined();
    expect(
      new Headers(posted[1].options.headers).get('Idempotency-Key'),
    ).not.toBe(new Headers(posted[0].options.headers).get('Idempotency-Key'));
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /^Closing$/,
    );
    controls.forEach((control) =>
      expect(control).toHaveAttribute('aria-disabled', 'true'),
    );
    await advance(target === 1 ? 14_000 : 4_500);
    expect(
      Number(
        screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
      ),
    ).toBeCloseTo(target / 2);
    await advance(target === 1 ? 14_000 : 4_500);
    expect(car()).toHaveAttribute('aria-disabled', 'false');
    await advance(44_000);
    expect(posted).toHaveLength(2);
    expect(
      Number(
        screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
      ),
    ).toBe(0);
  },
);

it('keeps countdown closing disabled until the opening request is acknowledged', async () => {
  terminal = 'accepted';
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance(28_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(stop());
  expect(posted).toHaveLength(1);
  terminal = 'acknowledged';
  await advance(1_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
});

it('does not send a closing pulse after the countdown elapsed before the UI refreshed', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(28_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  // Renew telemetry before jumping past the closing boundary without a render.
  await advance(30_000);
  vi.setSystemTime(Date.now() + 14_000);
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(1);
  expect(stop()).toHaveAccessibleName('STOP');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  expect(car()).toHaveAttribute('aria-disabled', 'true');
});

it('keeps opening controls disabled while the bottom control closes a paused partial opening', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
  await advance();
  await advance(2_000);
  fireEvent.click(stop());
  await advance();
  await advance(1_000);
  fireEvent.click(screen.getByRole('button', { name: 'Partial opening' }));
  expect(posted).toHaveLength(2);
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(3);
  expect(posted[2].path).toBe('/api/v1/gates/main/stop');
  expect(JSON.parse(String(posted[2].options.body)).intent).toBeUndefined();
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closing/i,
  );
});

it.each(['failed', 'expired', 'unknown'])(
  'shows a partial-opening %s outcome without inventing opening history',
  async (outcome) => {
    terminal = outcome;
    render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
    await advance();
    await advance(1_000);
    expect(screen.getByRole('status')).toHaveTextContent(
      new RegExp(`partial opening.*${outcome}`, 'i'),
    );
    expect(screen.getByLabelText('Last triggered')).toHaveTextContent(
      'Unknown',
    );
    expect(stop()).toHaveAttribute('aria-disabled', 'true');
    await advance(30_000);
    expect(posted).toHaveLength(1);
  },
);

it('aborts an in-flight mock request on a device switch and ignores its late acknowledgement', async () => {
  render(<App mode="live" />);
  await advance();
  const normalFetch = fetch;
  let finish!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, options: RequestInit = {}) => {
      if (options.method === 'POST') {
        signal = options.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return normalFetch(path, options);
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: /partial opening/i }));
  device = 'shelly';
  fireEvent(window, new Event('focus'));
  await advance();
  expect(signal?.aborted).toBe(true);
  await act(async () =>
    finish(
      Response.json({
        command: {
          id: commandId,
          gateId: 'mock',
          simulated: true,
          physicalOutcome: 'unknown',
          intent: 'pedestrian',
          state: 'acknowledged',
          reason: null,
          acknowledgedAt: new Date().toISOString(),
        },
      }),
    ),
  );
  expect(screen.getByRole('status')).not.toHaveTextContent(/acknowledged/i);
  expect(screen.getByLabelText('Gate illustration')).not.toHaveTextContent(
    /opening/i,
  );
  expect(
    screen.getByRole('button', { name: /partial opening/i }),
  ).toHaveAttribute('aria-disabled', 'true');
});

it('keeps idle feedback empty and shows sending, waiting, then a short acknowledgement', async () => {
  render(<App mode="live" />);
  await advance();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  fireEvent.click(car());
  expect(screen.getByRole('status')).toHaveTextContent(/sending opening/i);
  expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'pending');
  await advance();
  expect(screen.getByRole('status')).toHaveTextContent(/waiting for device/i);
  expect(screen.getByRole('status')).not.toHaveTextContent(/acknowledged/i);
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /opening request acknowledged/i,
  );
  expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'success');
  expect(screen.getByRole('status')).not.toHaveTextContent(/gate opened/i);
  await advance(4_000);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(posted).toHaveLength(1);
});

it('replaces opening feedback with STOP feedback without an old success timer clearing it', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  await advance(3_000);
  fireEvent.click(stop());
  expect(screen.getByRole('status')).toHaveTextContent(/sending STOP/i);
  await advance();
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /STOP request acknowledged/i,
  );
  expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'success');
  await advance(3_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /STOP request acknowledged/i,
  );
  await advance(1_000);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(posted).toHaveLength(2);
});

it.each([
  ['failed', 'error', /opening failed/i],
  ['expired', 'error', /opening expired/i],
  ['unknown', 'warning', /opening outcome unknown/i],
])(
  'keeps a %s outcome visible through background status updates',
  async (outcome, tone, message) => {
    terminal = outcome;
    render(<App mode="live" />);
    await advance();
    fireEvent.click(car());
    await advance();
    await advance(1_000);
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('status')).toHaveAttribute('data-tone', tone);
    offline = true;
    await advance(30_000);
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('status')).not.toHaveTextContent(/acknowledged/i);
    expect(screen.getByTestId('device-status')).toHaveTextContent(/offline/i);
    expect(posted).toHaveLength(1);
  },
);

it('preserves uncertain feedback during a refresh and only checks again on request', async () => {
  loseResponse = true;
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  expect(screen.getByRole('status')).toHaveTextContent(
    /opening outcome unknown/i,
  );
  expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'warning');
  fireEvent(window, new Event('focus'));
  expect(screen.getByRole('status')).toHaveTextContent(
    /opening outcome unknown/i,
  );
  await advance(5_000);
  expect(
    screen.getByRole('button', { name: /check opening request/i }),
  ).toBeVisible();
  expect(posted).toHaveLength(1);
  fireEvent.click(
    screen.getByRole('button', { name: /check opening request/i }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    /checking opening request/i,
  );
  expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'pending');
  expect(
    screen.getByRole('button', { name: /check opening request/i }),
  ).toBeDisabled();
  await advance();
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /opening request acknowledged/i,
  );
});

it('keeps opening blocked while an uncertain STOP request is being checked', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  loseResponse = true;
  fireEvent.click(stop());
  await advance();
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('button', { name: /check STOP request/i }));
  expect(screen.getByRole('status')).toHaveTextContent(
    /checking STOP request/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(car());
  expect(posted).toHaveLength(3);
  await advance();
});

it('tracks an expiring opening request and keeps partial opening disabled when unsupported', async () => {
  partialSupported = false;
  render(<App mode="live" />);
  await advance();
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(stop());
  expect(posted).toHaveLength(0);
  const pedestrian = screen.getByRole('button', { name: /Partial opening/i });
  expect(pedestrian).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(pedestrian);
  fireEvent.click(car());
  fireEvent.click(car());
  await advance();
  expect(posted).toHaveLength(1);
  expect(posted[0].path).toBe('/api/v1/gates/main/trigger');
  expect(JSON.parse(String(posted[0].options.body))).toEqual({
    intent: 'full_open',
    expiresAt: '2026-12-03T14:00:15.000Z',
  });
  expect(new Headers(posted[0].options.headers).get('Idempotency-Key')).toMatch(
    /^[a-f0-9-]{36}$/,
  );
  expect(posted[0].options.credentials).toBe('same-origin');
  await advance(1_000);
  expect(screen.getByLabelText('Last triggered')).not.toHaveTextContent(
    'Unknown',
  );
  expect(
    screen.getByLabelText('Last triggered').querySelector('summary'),
  ).toHaveAttribute('title', expect.stringContaining('Opened by Owner'));
  expect(car()).toHaveAttribute('aria-busy', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  await advance(27_000);
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(pedestrian).toHaveAttribute('aria-disabled', 'true');
  expect(pedestrian).toHaveAccessibleName('Partial opening');
  expect(pedestrian).not.toHaveTextContent('Close gate');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  expect(posted).toHaveLength(1);
  expect(screen.getByRole('status')).not.toHaveTextContent(
    /gate opened|gate stopped/i,
  );
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closes in 44s/i,
  );
  await advance(71_900);
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(car());
  await advance(100);
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(posted).toHaveLength(1);
});

it('sends STOP during opening and enables Close gate after acknowledgement', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(stop());
  await advance();
  expect(posted[1].path).toBe('/api/v1/gates/main/stop');
  expect(JSON.parse(String(posted[1].options.body))).toEqual({
    expiresAt: '2026-12-03T14:00:16.000Z',
  });
  expect(car()).toHaveAttribute('aria-busy', 'false');
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /stop request acknowledged/i,
  );
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  expect(stop()).toHaveAccessibleName('Close gate');
});

it('does not send commands without control permission or after status becomes stale', async () => {
  allowed = false;
  const view = render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  fireEvent.click(stop());
  expect(posted).toHaveLength(0);
  view.unmount();
  allowed = true;
  detailsAllowed = true;
  render(<App mode="live" />);
  await advance();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(45_000);
  fireEvent.click(car());
  fireEvent.click(stop());
  expect(posted).toHaveLength(0);
});

it('shows tracked busy rejections without retrying STOP', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  replyStatus = 409;
  fireEvent.click(stop());
  await advance(5_000);
  expect(screen.getByRole('status')).toHaveTextContent(/busy/i);
  expect(posted).toHaveLength(2);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  await advance(22_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  await advance(72_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
});

it.each([true, false])(
  'preserves a lost response across remount with details permission %s and only retries explicitly',
  async (details) => {
    detailsAllowed = details;
    loseResponse = true;
    const view = render(<App mode="live" />);
    await advance();
    fireEvent.click(car());
    await advance();
    expect(screen.getByRole('status')).toHaveTextContent(/unknown/i);
    view.unmount();
    render(<App mode="live" />);
    await advance(5_000);
    expect(posted).toHaveLength(1);
    fireEvent.click(
      screen.getByRole('button', { name: /check opening request/i }),
    );
    await advance();
    expect(posted).toHaveLength(2);
    expect(posted[1].options.body).toBe(posted[0].options.body);
    expect(new Headers(posted[1].options.headers).get('Idempotency-Key')).toBe(
      new Headers(posted[0].options.headers).get('Idempotency-Key'),
    );
    await advance(1_000);
    expect(sessionStorage.length).toBe(0);
  },
);

it('pauses command polling while hidden and keeps unknown outcomes distinct from success', async () => {
  terminal = 'unknown';
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await advance(5_000);
  expect(fetch).not.toHaveBeenCalledWith(
    `/api/v1/commands/${commandId}`,
    expect.anything(),
  );
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(/unknown/i);
  expect(car()).toHaveAttribute('aria-busy', 'false');
  expect(screen.getByLabelText('Last triggered')).toHaveTextContent('Unknown');
});

it.each([3_000, 72_000])(
  'pauses movement and sends STOP at %sms',
  async (elapsed) => {
    render(<App mode="live" />);
    await advance();
    fireEvent.click(car());
    await advance();
    await advance(elapsed);
    fireEvent.click(car());
    expect(posted).toHaveLength(1);
    fireEvent.click(stop());
    await advance();
    expect(posted).toHaveLength(2);
    expect(posted[1].path).toBe('/api/v1/gates/main/stop');
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    expect(stop()).toHaveAttribute('aria-disabled', 'true');
    const position = screen
      .getByTestId('sliding-gate-leaf')
      .getAttribute('data-position');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closes in 44s/i,
    );
    await advance(43_900);
    expect(screen.getByTestId('sliding-gate-leaf')).toHaveAttribute(
      'data-position',
      position,
    );
    await advance(100);
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closing/i,
    );
    await advance(Math.ceil(Number(position) * 28_000));
    expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
      transform: 'translateX(0px)',
    });
    expect(car()).toHaveAttribute('aria-disabled', 'false');

    expect(posted).toHaveLength(2);
  },
);

it('uses the existing STOP request to close early during the open hold', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(29_000);
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(2);
  expect(posted[1].path).toBe('/api/v1/gates/main/stop');
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closing/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  await advance(14_000);
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(0.5);
  await advance(14_000);
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(posted).toHaveLength(2);
});

it('restores the original hold when the early-close STOP request is rejected', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(29_000);
  replyStatus = 409;
  fireEvent.click(stop());
  await advance();
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closes in 43s/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  await advance(71_000);
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(posted).toHaveLength(2);
});

it('closes the paused gate with the bottom Close gate control and sends one deliberate request', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(2_800);
  fireEvent.click(stop());
  await advance();
  await advance(1_000);
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(3);
  expect(posted[2].path).toBe('/api/v1/gates/main/stop');
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closing/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  await advance(1_400);
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(0.05);
  await advance(1_400);
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  await advance(44_000);
  expect(posted).toHaveLength(3);
});

it('keeps the newest local opening in the header across full, partial and STOP requests', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(100_000);
  fireEvent.click(screen.getByRole('button', { name: 'Partial opening' }));
  await advance();
  await advance(1_000);
  const latest = screen.getByLabelText('Last triggered').querySelector('time');
  expect(latest).toHaveAttribute('datetime', '2026-12-03T14:01:41.000Z');
  fireEvent.click(stop());
  await advance();
  await advance(1_000);
  expect(latest).toHaveAttribute('datetime', '2026-12-03T14:01:41.000Z');
});

it.each([
  ['mock', 8_000],
  ['shelly', 9_000],
] as const)(
  'finishes the %s partial-opening estimate after %i ms',
  async (mode, duration) => {
    device = mode;
    physicalControl = true;
    render(<App mode="live" />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Partial opening' }));
    await advance(duration - 100);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      'Opening · 1s',
    );
    expect(stop()).toHaveAccessibleName('STOP');
    await advance(100);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      'Closes in 44s',
    );
    expect(stop()).toHaveAccessibleName('Close gate');
    expect(posted).toHaveLength(1);
  },
);
