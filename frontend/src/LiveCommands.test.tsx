import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';

const commandId = '11111111-1111-4111-8111-111111111111';
const stopId = '22222222-2222-4222-8222-222222222222';
let allowed = true;
let offline = false;
let loseResponse = false;
let terminal = 'acknowledged';
let replyStatus = 202;
let postError = 0;
const posted: { path: string; options: RequestInit }[] = [];
const commands = new Map<string, Record<string, unknown>>();

async function advance(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}
function car() {
  return screen.getByRole('button', { name: /Full opening|Close gate/i });
}
function stop() {
  return screen.getByRole('button', { name: 'STOP' });
}
beforeEach(() => {
  vi.stubGlobal('location', { replace: vi.fn() });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T14:00:00Z'));
  sessionStorage.clear();
  posted.length = 0;
  commands.clear();
  allowed = true;
  offline = false;
  loseResponse = false;
  terminal = 'acknowledged';
  replyStatus = 202;
  postError = 0;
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
              id: 'mock',
              simulated: true,
              online: true,
              firmware: '2.2.0',
              temperature: 28,
              wifiRssi: -50,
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
        const intent = path.endsWith('/stop') ? 'stop' : 'full_open';
        const id = intent === 'stop' ? stopId : commandId;
        const body = JSON.parse(String(options.body));
        const command = {
          id,
          gateId: 'mock',
          simulated: true,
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

it('sends one expiring opening request, tracks its ACK, and leaves partial opening disabled', async () => {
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
  expect(posted[0].path).toBe('/api/v1/gates/mock/trigger');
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
  await advance(14_000);
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(car());
  expect(posted).toHaveLength(1);
  expect(screen.getByRole('status')).not.toHaveTextContent(
    /gate opened|gate stopped/i,
  );
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closes in 20s/i,
  );
  await advance(34_900);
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

it('sends STOP during the opening animation and immediately releases the animation lock', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(stop());
  await advance();
  expect(posted[1].path).toBe('/api/v1/gates/mock/stop');
  expect(JSON.parse(String(posted[1].options.body))).toEqual({
    expiresAt: '2026-12-03T14:00:16.000Z',
  });
  expect(car()).toHaveAttribute('aria-busy', 'false');
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  await advance(1_000);
  expect(screen.getByRole('status')).toHaveTextContent(
    /stop request acknowledged/i,
  );
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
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
  await advance(9_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  await advance(35_000);
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
});

it('preserves a lost response across remount and only retries explicitly with the original key and body', async () => {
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
});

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

it.each([3_000, 35_000])(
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
    expect(posted[1].path).toBe('/api/v1/gates/mock/stop');
    expect(car()).toHaveAttribute('aria-disabled', 'false');
    expect(stop()).toHaveAttribute('aria-disabled', 'true');
    const position = screen
      .getByTestId('sliding-gate-leaf')
      .getAttribute('data-position');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closes in 20s/i,
    );
    await advance(19_900);
    expect(screen.getByTestId('sliding-gate-leaf')).toHaveAttribute(
      'data-position',
      position,
    );
    await advance(100);
    expect(car()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closing/i,
    );
    await advance(Number(position) * 15_000);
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
  await advance(16_000);
  fireEvent.click(stop());
  await advance();
  expect(posted).toHaveLength(2);
  expect(posted[1].path).toBe('/api/v1/gates/mock/stop');
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closing/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  await advance(7_500);
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(0.5);
  await advance(7_500);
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
  await advance(16_000);
  replyStatus = 409;
  fireEvent.click(stop());
  await advance();
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closes in 19s/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  await advance(34_000);
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(posted).toHaveLength(2);
});

it('closes the paused gate when By car is pressed again and sends one deliberate request', async () => {
  render(<App mode="live" />);
  await advance();
  fireEvent.click(car());
  await advance();
  await advance(1_000);
  fireEvent.click(stop());
  await advance();
  await advance(1_000);
  fireEvent.click(car());
  await advance();
  expect(posted).toHaveLength(3);
  expect(posted[2].path).toBe('/api/v1/gates/mock/trigger');
  expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
    /closing/i,
  );
  expect(car()).toHaveAttribute('aria-disabled', 'true');
  expect(stop()).toHaveAttribute('aria-disabled', 'false');
  await advance(500);
  expect(
    Number(
      screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
    ),
  ).toBeCloseTo(1 / 30);
  await advance(500);
  expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
    transform: 'translateX(0px)',
  });
  expect(car()).toHaveAttribute('aria-disabled', 'false');
  await advance(20_000);
  expect(posted).toHaveLength(3);
});
