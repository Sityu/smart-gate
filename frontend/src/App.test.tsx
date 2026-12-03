import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

async function advance(milliseconds = 500) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

function setScenario(scenario: string) {
  window.history.replaceState(null, '', `?scenario=${scenario}`);
}

function buttons() {
  return [
    screen.getByRole('button', { name: /By car.*full opening/i }),
    screen.getByRole('button', { name: /On foot/i }),
  ];
}

function expectUnavailable() {
  buttons().forEach((button) =>
    expect(button).toHaveAttribute('aria-disabled', 'true'),
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T14:00:00Z'));
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Unexpected network request');
    }),
  );
  vi.stubGlobal(
    'WebSocket',
    vi.fn(() => {
      throw new Error('Unexpected device connection');
    }),
  );
});

afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(WebSocket).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('gate controls', () => {
  it.each([/By car.*full opening/i, /On foot/i])(
    'stops the active %s demo and cancels its pending completion',
    async (name) => {
      render(<App />);
      await advance();
      const active = screen.getByRole('button', { name });
      const stop = screen.getByRole('button', { name: 'STOP' });
      fireEvent.click(active);
      await advance(1_000);
      expect(stop).toHaveAttribute('aria-disabled', 'false');
      stop.focus();
      fireEvent.click(stop);
      expect(stop).toHaveFocus();
      expect(active).toHaveAttribute('aria-busy', 'false');
      expect(stop).toHaveAttribute('aria-disabled', 'false');
      expect(screen.getByRole('status')).toHaveTextContent(
        /ready for another opening/i,
      );
      buttons().forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'false'),
      );
      fireEvent.click(buttons()[0]);
      expect(buttons()[0]).toHaveAttribute('aria-busy', 'true');
      await advance(11_999);
      expect(buttons()[0]).toHaveAttribute('aria-busy', 'true');
      await advance(1);
      expect(buttons()[0]).toHaveAttribute('aria-busy', 'false');
      expect(screen.getByRole('status')).toHaveTextContent(/please wait/i);
    },
  );

  it('allows STOP whenever the device is online, including idle and cooldown', async () => {
    render(<App />);
    await advance();
    const stop = screen.getByRole('button', { name: 'STOP' });
    expect(stop).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(stop);
    expect(screen.getByRole('status')).toHaveTextContent(
      /ready for another opening/i,
    );
    expect(stop).toHaveAttribute('aria-disabled', 'false');
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    fireEvent.click(buttons()[0]);
    await advance(12_000);
    expectUnavailable();
    expect(stop).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(stop);
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    fireEvent.click(buttons()[1]);
    expect(buttons()[1]).toHaveAttribute('aria-busy', 'true');
  });

  it('does not infer an opening time from telemetry or a completed demo', async () => {
    render(<App />);
    await advance();
    expect(screen.getByLabelText('Last opened')).toHaveTextContent('Unknown');
    fireEvent.click(buttons()[0]);
    await advance(12_000);
    expect(screen.getByLabelText('Last opened')).toHaveTextContent('Unknown');
  });

  it('shows a supplied opening time separately from the latest observation', async () => {
    render(<App lastOpenedAt="2026-12-02T18:30:00Z" />);
    await advance();
    const opening = screen.getByLabelText('Last opened');
    expect(opening.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-12-02T18:30:00.000Z',
    );
    expect(opening).not.toHaveTextContent('Unknown');
  });

  it('keeps malformed opening history unknown', () => {
    render(<App lastOpenedAt="not-a-date" />);
    expect(screen.getByLabelText('Last opened')).toHaveTextContent('Unknown');
  });

  it('shows device temperature from the observation and no invented user', async () => {
    render(<App />);
    expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
      'Unavailable',
    );
    await advance();
    expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
      '24.2 °C',
    );
    expect(screen.getByLabelText('Signed-in user')).toHaveTextContent(
      'Not signed in',
    );
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it.each([
    [{ name: 'Alex', email: 'alex@example.com' }, 'Alex'],
    [{ name: ' ', email: 'alex@example.com' }, 'alex@example.com'],
  ])('shows the provided user name with email as a fallback', (user, label) => {
    render(<App user={user} />);
    expect(screen.getByLabelText('Signed-in user')).toHaveTextContent(label);
  });

  it('identifies an offline temperature as a last-known reading', async () => {
    setScenario('offline');
    render(<App />);
    await advance();
    expect(screen.getByLabelText('Device temperature')).toHaveTextContent(
      /24.2 °C.*last known/i,
    );
  });

  it('offers two opening demos and STOP after status loads', async () => {
    render(<App />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('status')).toHaveTextContent(/checking/i);
    expectUnavailable();
    await advance();
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.getByRole('status')).toHaveTextContent(/ready to open/i);
  });

  it.each([
    ['loading', /checking/i, /checking/i],
    ['stale', /last seen/i, /available/i],
    ['offline', /offline/i, /available/i],
    ['unauthorized', /unknown/i, /available/i],
    ['busy', /unknown/i, /available/i],
    ['timeout', /unknown/i, /available/i],
    ['failure', /unknown/i, /unavailable/i],
  ])(
    'blocks interactions in the %s scenario',
    async (scenario, device, service) => {
      setScenario(scenario);
      render(<App />);
      await advance();
      expectUnavailable();
      const stop = screen.getByRole('button', { name: 'STOP' });
      expect(stop).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(stop);
      expect(screen.getByRole('status')).not.toHaveTextContent(
        /ready for another opening/i,
      );
      buttons().forEach((button) => {
        fireEvent.click(button);
        expect(button).toHaveAttribute('aria-busy', 'false');
      });
      expect(screen.getByTestId('device-status')).toHaveTextContent(device);
      expect(screen.getByTestId('service-status')).toHaveTextContent(service);
    },
  );

  it('refreshes the online demo without changing opening history and cleans up on unmount', async () => {
    const view = render(<App lastOpenedAt="2026-12-03T12:00:00Z" />);
    await advance();
    const firstObservation = screen
      .getByTestId('device-status')
      .querySelector('time')?.dateTime;
    await advance(61_000);
    expect(screen.getByTestId('device-status')).toHaveTextContent(
      'Device online',
    );
    expect(
      screen.getByTestId('device-status').querySelector('time')?.dateTime,
    ).not.toBe(firstObservation);
    expect(
      screen.getByLabelText('Last opened').querySelector('time'),
    ).toHaveAttribute('datetime', '2026-12-03T12:00:00.000Z');
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.getByRole('button', { name: 'STOP' })).toHaveAttribute(
      'aria-disabled',
      'false',
    );
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('marks only the pressed button busy and prevents repeated activation through cooldown', async () => {
    render(<App />);
    await advance();
    const [gate, pedestrian] = buttons();
    gate.focus();
    fireEvent.click(gate);
    expect(gate).toHaveAttribute('aria-busy', 'true');
    expect(gate).toHaveFocus();
    expect(pedestrian).toHaveAttribute('aria-busy', 'false');
    expectUnavailable();
    await advance(500);
    fireEvent.click(gate);
    fireEvent.click(pedestrian);
    await advance(11_499);
    expect(gate).toHaveAttribute('aria-busy', 'true');
    expectUnavailable();
    await advance(1);
    expect(gate).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('status')).toHaveTextContent(/please wait/i);
    expectUnavailable();
    fireEvent.click(pedestrian);
    expect(pedestrian).toHaveAttribute('aria-busy', 'false');
    await advance(2_000);
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      /ready for another opening/i,
    );
  });

  it.each([
    [/On foot/i, 'Partial opening', 8],
    [/By car.*full opening/i, 'Full opening', 12],
  ])(
    'counts down the %s animation until completion',
    async (name, label, seconds) => {
      render(<App />);
      await advance();
      const active = screen.getByRole('button', { name });
      fireEvent.click(active);
      expect(screen.getByRole('status')).toHaveTextContent(
        `${label} · ${seconds}s remaining`,
      );
      await advance(3_000);
      expect(screen.getByRole('status')).toHaveTextContent(
        `${label} · ${seconds - 3}s remaining`,
      );
      fireEvent.click(active);
      await advance((seconds - 3) * 1_000 - 500);
      expect(active).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('status')).toHaveTextContent('1s remaining');
      await advance(500);
      expect(active).toHaveAttribute('aria-busy', 'false');
      expect(screen.getByRole('status')).toHaveTextContent(/please wait/i);
      expect(screen.getByRole('status')).not.toHaveTextContent(/remaining/i);
    },
  );

  it('discards the previous read when a different scenario loads', async () => {
    const view = render(<App />);
    setScenario('offline');
    view.rerender(<App />);
    await advance();
    expect(screen.getByTestId('device-status')).toHaveTextContent(/offline/i);
    expectUnavailable();
  });

  it('cancels the animation when a different scenario loads', async () => {
    const view = render(<App />);
    await advance();
    fireEvent.click(buttons()[1]);
    setScenario('timeout');
    view.rerender(<App />);
    await advance(10_000);
    expect(screen.getByRole('status')).toHaveTextContent(/outcome unknown/i);
    expect(screen.getByRole('status')).not.toHaveTextContent(/complete/i);
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-busy', 'false'),
    );
    expectUnavailable();
  });
});
