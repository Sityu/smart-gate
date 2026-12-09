import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OpeningTime } from './OpeningTime';
import { ApiError, readOpenings } from './api';
import type { OpeningEntry } from './api';

const entries = Array.from({ length: 10 }, (_, index) => ({
  id: String(index),
  at: new Date(Date.UTC(2026, 11, 3, 12 - index)).toISOString(),
  by:
    index % 2
      ? { name: null, email: 'alex@example.com' }
      : { name: 'Éva', email: 'eva@example.com' },
}));
async function toggle(open: boolean) {
  await act(async () => {
    document.querySelector('details')!.open = open;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

it('loads the latest ten entries only on opening and refreshes on reopening', async () => {
  const loader = vi.fn().mockResolvedValue(entries);
  render(<OpeningTime loadHistory={loader} />);
  expect(screen.getByText('Unknown')).toBeInTheDocument();
  expect(loader).not.toHaveBeenCalled();
  await toggle(true);
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(10));
  expect(screen.getByRole('heading', { name: '2026. 12. 03.' })).toBeVisible();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Éva');
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(
    'alex@example.com',
  );
  expect(loader).toHaveBeenCalledTimes(1);
  await toggle(false);
  await toggle(true);
  await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
});

it('groups entries by local calendar day, including yesterday across a month boundary', async () => {
  const now = vi
    .spyOn(Date, 'now')
    .mockReturnValue(new Date(2026, 11, 1, 0, 30).getTime());
  try {
    render(
      <OpeningTime
        entries={[
          { ...entries[0], at: new Date(2026, 11, 1, 0, 10).toISOString() },
          { ...entries[1], at: new Date(2026, 10, 30, 0, 5).toISOString() },
          { ...entries[2], at: new Date(2026, 10, 29, 23, 55).toISOString() },
        ]}
      />,
    );
    await toggle(true);
    const today = screen.getByRole('region', { name: 'Today' });
    const yesterday = screen.getByRole('region', { name: 'Yesterday' });
    const older = screen.getByRole('region', { name: '2026. 11. 29.' });
    expect(today).toHaveTextContent('00:10');
    expect(today).toHaveTextContent('Éva');
    expect(yesterday).toHaveTextContent('00:05');
    expect(yesterday).toHaveTextContent('alex@example.com');
    expect(older).toHaveTextContent('23:55');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  } finally {
    now.mockRestore();
  }
});

it('offers a retry after failure and handles an empty history', async () => {
  const loader = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([]);
  render(<OpeningTime loadHistory={loader} />);
  await toggle(true);
  await screen.findByText('Could not load opening history.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('No recorded openings yet.');
  expect(loader).toHaveBeenCalledTimes(2);
});

it('aborts pending history when dismissed and ignores a late response', async () => {
  let signal!: AbortSignal;
  let resolve!: (value: typeof entries) => void;
  const loader = vi.fn((requestSignal: AbortSignal) => {
    signal = requestSignal;
    return new Promise<typeof entries>((done) => {
      resolve = done;
    });
  });
  const view = render(<OpeningTime loadHistory={loader} />);
  await toggle(true);
  await toggle(false);
  expect(signal.aborted).toBe(true);
  await act(async () => resolve(entries));
  expect(document.querySelectorAll('li')).toHaveLength(0);
  view.unmount();
});

it('reads history with session credentials and rejects malformed entries', async () => {
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ openings: entries }))
    .mockResolvedValueOnce(
      Response.json({ openings: [{ ...entries[0], by: null }] }),
    );
  try {
    const signal = new AbortController().signal;
    expect(await readOpenings(signal)).toEqual(entries);
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/gates/main/openings',
      expect.objectContaining({
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      }),
    );
    await expect(readOpenings(signal)).rejects.toBeInstanceOf(ApiError);
  } finally {
    fetcher.mockRestore();
  }
});

it('shows full and partial opening types without inventing a type for older history', async () => {
  const history: OpeningEntry[] = [
    { ...entries[0], intent: 'pedestrian' },
    { ...entries[1], intent: 'full_open' },
    entries[2],
  ];
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ openings: history }));
  try {
    render(<OpeningTime loadHistory={readOpenings} />);
    await toggle(true);
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(3),
    );
    const rows = screen.getAllByRole('listitem');
    expect(
      within(rows[0]).getByRole('img', { name: 'Partial open' }),
    ).toBeVisible();
    expect(rows[0]).toHaveTextContent('Éva');
    expect(
      within(rows[1]).getByRole('img', { name: 'Full open' }),
    ).toBeVisible();
    expect(rows[1]).toHaveTextContent('alex@example.com');
    expect(within(rows[2]).queryByRole('img')).not.toBeInTheDocument();
  } finally {
    fetcher.mockRestore();
  }
});

it.each(['stop', 'invalid', null])(
  'rejects invalid opening type %s',
  async (intent) => {
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ openings: [{ ...entries[0], intent }] }),
      );
    try {
      await expect(
        readOpenings(new AbortController().signal),
      ).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    } finally {
      fetcher.mockRestore();
    }
  },
);
