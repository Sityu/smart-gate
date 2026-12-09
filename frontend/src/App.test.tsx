import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

async function advance(milliseconds = 500) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

function setScenario(scenario: string) {
  window.history.replaceState(null, '', `?scenario=${scenario}`);
}

function buttons() {
  const [partial, full] = screen.getAllByRole('button', {
    name: /partial opening|full opening/i,
  });
  return [full, partial];
}

function expectCloseAvailable() {
  expectUnavailable();
  expect(screen.getByRole('button', { name: 'Close gate' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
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
  it('explains disabled opening controls briefly without hiding command feedback', async () => {
    render(<App />);
    await advance();
    fireEvent.click(buttons()[0]);
    fireEvent.click(buttons()[1]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sending opening request',
    );
    await advance(5_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(buttons()[1]);
    expect(screen.getByRole('status')).toHaveTextContent('Gate is opening.');
    await advance(3_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await advance(20_000);
    fireEvent.click(buttons()[0]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Use Close gate below.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sending closing request',
    );
    await advance(5_000);
    fireEvent.click(buttons()[0]);
    expect(screen.getByRole('status')).toHaveTextContent('Gate is closing.');
    expectUnavailable();
  });

  it('removes an opening hint when the phase changes', async () => {
    render(<App />);
    await advance();
    fireEvent.click(buttons()[0]);
    await advance(27_000);
    fireEvent.click(buttons()[1]);
    expect(screen.getByRole('status')).toHaveTextContent('Gate is opening.');
    await advance(1_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([false, true])(
    'warns only in the final five seconds of the countdown (paused: %s)',
    async (paused) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[0]);
      await advance(paused ? 2_000 : 28_000);
      if (paused) fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
      await advance(38_900);
      expect(screen.getByLabelText('Gate illustration')).not.toHaveTextContent(
        'Closing soon',
      );
      await advance(100);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        'Closing soon · 5s',
      );
      expect(screen.getAllByText('Closing soon · 5s')).toHaveLength(1);
      await advance(4_000);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        'Closing soon · 1s',
      );
      await advance(1_000);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /^Closing$/,
      );
      expect(screen.queryByText(/Closing soon/)).not.toBeInTheDocument();
    },
  );

  it.each([
    [0, 28_000],
    [1, 3_300],
  ])(
    'labels a closing request after opening control %s in the demo',
    async (index, duration) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[index]);
      await advance(duration);
      fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Sending closing request',
      );
      await advance(1_000);
      expect(screen.getByRole('status')).toHaveTextContent(
        'Closing request acknowledged.',
      );
    },
  );

  it.each([
    [0, 0, 28_000, 1],
    [1, 0, 3_300, 0.22],
  ])(
    'closes completed opening %s using the bottom control during the countdown (case %s)',
    async (openingIndex, closingIndex, duration, target) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[openingIndex]);
      await advance(duration - 1);
      expectUnavailable();
      await advance(1);
      const controls = buttons();
      expectCloseAvailable();
      expect(controls[0]).toHaveAccessibleName('Full opening');
      expect(controls[0]).not.toHaveTextContent('Close gate');
      expect(controls[1]).not.toHaveTextContent('Close gate');
      fireEvent.click(controls[1]);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closes in/i,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /^Closing$/,
      );
      expectUnavailable();
      fireEvent.click(controls[1 - closingIndex]);
      await advance(target === 1 ? 14_000 : 4_500);
      expect(
        Number(
          screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
        ),
      ).toBeCloseTo(target / 2);
      await advance(target === 1 ? 14_000 : 4_500);
      expect(
        Number(
          screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
        ),
      ).toBe(0);
      buttons().forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'false'),
      );
    },
  );

  it.each([
    [
      /Partial opening/i,
      /sending partial opening/i,
      /partial opening request acknowledged/i,
    ],
    [/Full opening/i, /sending opening/i, /opening request acknowledged/i],
  ])(
    'shows local command feedback for %s and clears success',
    async (control, sending, acknowledged) => {
      const view = render(<App />);
      await advance();
      fireEvent.click(screen.getByRole('button', { name: control }));
      expect(screen.getByRole('status')).toHaveTextContent(sending);
      expect(screen.getByRole('status')).toHaveAttribute(
        'data-tone',
        'pending',
      );
      await advance(1_000);
      expect(screen.getByRole('status')).toHaveTextContent(acknowledged);
      expect(screen.getByRole('status')).toHaveAttribute(
        'data-tone',
        'success',
      );
      await advance(4_000);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('replaces opening feedback with STOP feedback and ignores unavailable controls', async () => {
    render(<App />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: /Full opening/i }));
    await advance(500);
    fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
    expect(screen.getByRole('status')).toHaveTextContent(/sending STOP/i);
    await advance(500);
    expect(screen.getByRole('status')).toHaveTextContent(/sending STOP/i);
    await advance(500);
    expect(screen.getByRole('status')).toHaveTextContent(
      /STOP request acknowledged/i,
    );
    fireEvent.click(buttons()[0]);
    fireEvent.click(buttons()[1]);
    expect(screen.getByRole('status')).toHaveTextContent(
      /STOP request acknowledged/i,
    );
    await advance(4_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([
    [/Partial opening/i, 3_300, 0.22],
    [/Full opening/i, 28_000, 1],
  ] as const)(
    'animates %s, holds open for 44 seconds, then closes',
    async (name, duration, target) => {
      render(<App />);
      await advance();
      const leaf = () => screen.getByTestId('sliding-gate-leaf');
      fireEvent.click(screen.getByRole('button', { name }));
      await advance(duration / 2);
      expect(Number(leaf().getAttribute('data-position'))).toBeCloseTo(
        target / 2,
      );
      await advance(duration / 2);
      expect(Number(leaf().getAttribute('data-position'))).toBeCloseTo(target);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closes in 44s/i,
      );
      expect(screen.getAllByText(/closes in 44s/i)).toHaveLength(1);
      await advance(43_900);
      expect(Number(leaf().getAttribute('data-position'))).toBeCloseTo(target);
      await advance(100 + (target === 1 ? 14_000 : 4_500));
      expect(Number(leaf().getAttribute('data-position'))).toBeCloseTo(
        target / 2,
      );
      await advance(target === 1 ? 14_000 : 4_500);
      expect(Number(leaf().getAttribute('data-position'))).toBe(0);
    },
  );

  it.each([
    [0, 0, 2_800, 1_400, 0.05],
    [1, 0, 1_650, 2_250, 0.055],
  ])(
    'closes interrupted opening %s using the bottom control (case %s)',
    async (openingIndex, nextIndex, pauseAfter, closingHalf, halfPosition) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[openingIndex]);
      await advance(pauseAfter);
      fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
      await advance(5_000);
      expect(
        screen.getAllByRole('button', { name: 'Close gate' }),
      ).toHaveLength(1);
      expectCloseAvailable();
      fireEvent.click(buttons()[1]);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closes in/i,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closing/i,
      );
      expectUnavailable();
      expect(screen.getByRole('button', { name: 'STOP' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /^Closing$/,
      );
      await advance(closingHalf);
      expect(
        Number(
          screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
        ),
      ).toBeCloseTo(halfPosition);
      await advance(closingHalf);
      expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
        transform: 'translateX(0px)',
      });
      buttons().forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'false'),
      );
      await advance(44_000);
      expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
        transform: 'translateX(0px)',
      });
      fireEvent.click(buttons()[nextIndex]);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /opening/i,
      );
    },
  );

  it.each([/Full opening/i, /Partial opening/i])(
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
      expect(stop).toHaveAccessibleName('Close gate');
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closes in 44s/i,
      );
      expectCloseAvailable();
    },
  );

  it.each([
    [0, 28_000],
    [1, 3_300],
  ])(
    'enables closing during the countdown and only STOP while cycle %s is moving',
    async (index, duration) => {
      render(<App />);
      await advance();
      const stop = screen.getByRole('button', { name: 'STOP' });
      expect(stop).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(stop);
      expect(screen.getByRole('status')).toHaveTextContent(/ready to open/i);
      fireEvent.click(buttons()[index]);
      expect(stop).toHaveAttribute('aria-disabled', 'false');
      await advance(duration);
      expectCloseAvailable();
      expect(stop).toHaveAttribute('aria-disabled', 'false');
      await advance(44_000 + (index === 0 ? 28_000 : 9_000) - 100);
      expectUnavailable();
      fireEvent.click(buttons()[1 - index]);
      expect(stop).toHaveAttribute('aria-disabled', 'false');
      await advance(100);
      expect(stop).toHaveAttribute('aria-disabled', 'true');
      buttons().forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'false'),
      );
    },
  );

  it.each([3_000, 72_000])(
    'allows STOP at %sms and enables the bottom closing action immediately',
    async (elapsed) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[0]);
      await advance(elapsed);
      fireEvent.click(screen.getByRole('button', { name: 'STOP' }));
      expectCloseAvailable();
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
      expectCloseAvailable();
      await advance(100);
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closing/i,
      );
      expectUnavailable();
      await advance(Math.ceil(Number(position) * 28_000));
      expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
        transform: 'translateX(0px)',
      });
    },
  );

  it.each([
    [0, 28_000, 1],
    [1, 3_300, 0.22],
  ])(
    'closes opening %s immediately with Close gate during the hold',
    async (index, duration, target) => {
      render(<App />);
      await advance();
      fireEvent.click(buttons()[index]);
      await advance(duration + 5_000);
      fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
      expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
        /closing/i,
      );
      expectUnavailable();
      await advance(target === 1 ? 14_000 : 4_500);
      expect(
        Number(
          screen.getByTestId('sliding-gate-leaf').getAttribute('data-position'),
        ),
      ).toBeCloseTo(target / 2);
      await advance(target === 1 ? 14_000 : 4_500);
      expect(screen.getByTestId('sliding-gate-leaf')).toHaveStyle({
        transform: 'translateX(0px)',
      });
      buttons().forEach((button) =>
        expect(button).toHaveAttribute('aria-disabled', 'false'),
      );
      expect(screen.getByRole('button', { name: 'STOP' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    },
  );

  it('does not infer an opening time from telemetry or a completed demo', async () => {
    render(<App />);
    await advance();
    expect(screen.getByLabelText('Last opened')).toHaveTextContent('Unknown');
    fireEvent.click(buttons()[0]);
    await advance(15_000);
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
    expect(opening.querySelector('summary')).not.toHaveTextContent('Unknown');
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
    expect(
      screen.queryByRole('link', { name: 'Sign in with passkey' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(5);
  });

  it.each([
    [{ name: 'Alex', email: 'alex@example.com' }, 'Alex'],
    [{ name: ' ', email: 'alex@example.com' }, 'alex@example.com'],
  ])('shows the provided user name with email as a fallback', (user, label) => {
    render(<App user={user} />);
    expect(screen.getByLabelText('Signed-in user')).toHaveTextContent(label);
    expect(
      screen.queryByRole('link', { name: 'Sign in with passkey' }),
    ).not.toBeInTheDocument();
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
    expect(screen.getAllByRole('button')).toHaveLength(5);
    expect(screen.getByRole('status')).toHaveTextContent(/checking/i);
    expectUnavailable();
    await advance();
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.getByRole('status')).toHaveTextContent(/ready to open/i);
    expect(screen.queryByTestId('service-status')).not.toBeInTheDocument();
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
      expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
      buttons().forEach((button) => {
        fireEvent.click(button);
        expect(button).toHaveAttribute('aria-busy', 'false');
      });
      expect(screen.getByTestId('device-status')).toHaveTextContent(device);
      if (service.source === 'available')
        expect(screen.queryByTestId('service-status')).not.toBeInTheDocument();
      else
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
      'true',
    );
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('marks only the pressed button busy and blocks repeated activation while moving', async () => {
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
    await advance(27_499);
    expect(gate).toHaveAttribute('aria-busy', 'true');
    expectUnavailable();
    await advance(1);
    expect(gate).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closes in 44s/i,
    );
    expectCloseAvailable();
    fireEvent.click(pedestrian);
    expectCloseAvailable();
    fireEvent.click(screen.getByRole('button', { name: 'Close gate' }));
    expectUnavailable();
    expect(pedestrian).toHaveAttribute('aria-busy', 'false');
    await advance(35_000);
    buttons().forEach((button) =>
      expect(button).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([
    [/Partial opening/i, 3.3],
    [/Full opening/i, 28],
  ])('counts down the %s animation until completion', async (name, seconds) => {
    render(<App />);
    await advance();
    const active = screen.getByRole('button', { name });
    fireEvent.click(active);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      `Opening · ${Math.ceil(seconds)}s`,
    );
    await advance(1_000);
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      `Opening · ${Math.ceil(seconds - 1)}s`,
    );
    fireEvent.click(active);
    await advance((seconds - 1) * 1_000 - 500);
    expect(active).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      'Opening · 1s',
    );
    await advance(500);
    expect(active).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByLabelText('Gate illustration')).toHaveTextContent(
      /closes in 44s/i,
    );
    expect(screen.getByLabelText('Gate illustration')).not.toHaveTextContent(
      /Opening ·/i,
    );
  });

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

it('ages relative opening history and keeps the full Hungarian date available', async () => {
  render(<App lastOpenedAt="2026-12-03T13:55:00Z" />);
  await advance();
  const history = screen.getByLabelText('Last opened');
  expect(history.querySelector('summary')).toHaveTextContent('5 minutes ago');
  fireEvent.click(history.querySelector('summary')!);
  expect(history.querySelector('details')).toHaveAttribute('open');
  expect(history).toHaveTextContent('Today');
  expect(history.querySelector('li time')).toHaveAttribute(
    'title',
    expect.stringContaining('2026. 12. 03.'),
  );
  await advance(60_000);
  expect(history.querySelector('summary')).toHaveTextContent('6 minutes ago');
});

it('dismisses opening history outside the tooltip or with Escape, preserving inside taps', async () => {
  render(<App user={{ name: 'Alex' }} lastOpenedAt="2026-12-03T13:55:00Z" />);
  await advance();
  const history = screen.getByLabelText('Last opened');
  const summary = history.querySelector('summary')!;
  const details = history.querySelector('details')!;
  fireEvent.click(summary);
  fireEvent.pointerDown(history.querySelector('.history-date')!);
  expect(details).toHaveAttribute('open');
  fireEvent.pointerDown(screen.getByLabelText('Signed-in user'));
  expect(details).not.toHaveAttribute('open');
  fireEvent.click(summary);
  summary.focus();
  fireEvent.keyDown(summary, { key: 'Escape' });
  expect(details).not.toHaveAttribute('open');
  expect(summary).toHaveFocus();
});

it.each([
  ['fresh', 'connection-online'],
  ['offline', 'connection-offline'],
  ['stale', 'connection-uncertain'],
  ['failure', 'connection-uncertain'],
])(
  'distinguishes confirmed connectivity from uncertainty for %s',
  async (scenario, color) => {
    setScenario(scenario);
    render(<App />);
    await advance();
    expect(
      screen
        .getByLabelText('Device connection')
        .querySelector('.connection-indicator'),
    ).toHaveClass(color);
  },
);

it('labels a confirmed offline device in the header without labelling unknown status offline', async () => {
  setScenario('offline');
  const view = render(<App user={{ name: 'Alex Morgan' }} />);
  expect(
    screen.queryByText('Device offline', { exact: true }),
  ).not.toBeInTheDocument();
  await advance();
  const label = screen.getByText('Device offline', { exact: true });
  expect(label.closest('header')).not.toBeNull();
  expect(label).toBeVisible();
  expectUnavailable();
  view.unmount();
  setScenario('fresh');
  render(<App />);
  await advance();
  expect(
    screen.queryByText('Device offline', { exact: true }),
  ).not.toBeInTheDocument();
});

it('opens device status from Wi-Fi and shows every available telemetry field', async () => {
  render(
    <App lastOpenedAt="2026-12-03T13:55:00Z" lastOpenedBy={{ name: 'Alex' }} />,
  );
  await advance();
  const trigger = screen.getByRole('button', { name: 'Device status' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  const panel = screen.getByRole('dialog', { name: 'Device status' });
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(panel).toHaveFocus();
  for (const value of [
    'Device online',
    'Available',
    '-67 dBm',
    '24.2 °C',
    '2.2.0',
    'Inactive',
    'Not reported',
    'mock',
    'Preview',
    'Alex',
  ])
    expect(within(panel).getByText(value, { exact: true })).toBeVisible();
  expect(panel).toHaveTextContent('2026. 12. 03.');
  expect(panel).toHaveTextContent('Latest reading');
  fireEvent.pointerDown(within(panel).getByText('-67 dBm'));
  expect(panel).toBeInTheDocument();
  fireEvent.keyDown(panel, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Close device status' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Full opening' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each(['offline', 'stale'])(
  'marks %s device details as last-known readings',
  async (scenario) => {
    setScenario(scenario);
    render(<App />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Device status' }));
    const panel = screen.getByRole('dialog', { name: 'Device status' });
    expect(panel).toHaveTextContent('Last-known readings');
    expect(panel).toHaveTextContent(
      scenario === 'offline'
        ? 'Updated 10 minutes ago'
        : 'Updated 5 minutes ago',
    );
    expect(panel).toHaveTextContent('-67 dBm');
    expect(panel).toHaveTextContent(
      scenario === 'offline' ? 'Device offline' : 'Device status stale',
    );
    await advance(60_000);
    expect(panel).toHaveTextContent(
      scenario === 'offline'
        ? 'Updated 11 minutes ago'
        : 'Updated 6 minutes ago',
    );
  },
);

it('shows unavailable device fields without inventing readings', async () => {
  setScenario('failure');
  render(<App />);
  await advance();
  fireEvent.click(screen.getByRole('button', { name: 'Device status' }));
  const panel = screen.getByRole('dialog', { name: 'Device status' });
  expect(panel).toHaveTextContent('No device reading available.');
  expect(panel).toHaveTextContent('Status unknown');
  expect(panel).not.toHaveTextContent('dBm');
  expect(panel).not.toHaveTextContent('°C');
  expect(panel).not.toHaveTextContent('Updated');
});

it('keeps only one header popup open when switching with keyboard-style clicks', async () => {
  render(<App user={{ name: 'Alex' }} />);
  await advance();
  const history = document.querySelector('details')!;
  const summary = history.querySelector('summary')!;
  const device = screen.getByRole('button', { name: 'Device status' });
  const account = screen.getByRole('button', { name: 'Account menu' });
  fireEvent.click(summary);
  await advance(1);
  expect(history.open).toBe(true);
  fireEvent.click(device);
  await advance(1);
  expect(history.open).toBe(false);
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(summary);
  await advance(1);
  expect(history.open).toBe(true);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(account);
  await advance(1);
  expect(history.open).toBe(false);
  expect(account).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(device);
  expect(account).toHaveAttribute('aria-expanded', 'false');
  expect(device).toHaveAttribute('aria-expanded', 'true');
});

it('opens the same device panel from temperature and returns focus on dismissal', async () => {
  render(<App />);
  await advance();
  const temperature = screen.getByRole('button', {
    name: 'Device status from temperature',
  });
  fireEvent.click(temperature);
  const panel = screen.getByRole('dialog', { name: 'Device status' });
  expect(panel).toHaveTextContent('24.2 °C');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.keyDown(panel, { key: 'Escape' });
  expect(temperature).toHaveFocus();
  expect(temperature).toHaveAttribute('aria-expanded', 'false');
});
