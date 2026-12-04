import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OpeningTime } from './OpeningTime';
import { ApiError, readOpenings } from './api';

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
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('2026. 12. 03.');
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Éva');
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(
    'alex@example.com',
  );
  expect(loader).toHaveBeenCalledTimes(1);
  await toggle(false);
  await toggle(true);
  await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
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
      '/api/v1/gates/mock/openings',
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
