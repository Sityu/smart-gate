import { useEffect, useRef, useState } from 'react';
import { Footprints } from 'lucide-react';
import { CarIcon } from './CarIcon';
import { ApiError } from './api';
import type { OpeningEntry } from './api';

const formatDate = (date: Date) =>
  date.toLocaleString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

function dayLabel(date: Date, now: number) {
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function OpeningTime({
  date,
  openedBy,
  entries,
  loadHistory,
  onForbidden,
  expanded,
  onOpenChange,
}: {
  date?: Date;
  openedBy?: string;
  entries?: OpeningEntry[];
  loadHistory?: (signal: AbortSignal) => Promise<OpeningEntry[]>;
  onForbidden?: () => void;
  expanded?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    entries: OpeningEntry[];
    error?: string;
  } | null>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !loadHistory) return;
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => {
      controller.abort();
      if (active)
        setResult({ entries: [], error: 'History took too long to load.' });
    }, 10_000);
    void loadHistory(controller.signal)
      .then((entries) => {
        if (active && !controller.signal.aborted) setResult({ entries });
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401)
          location.replace('/auth');
        if (error instanceof ApiError && error.status === 403) onForbidden?.();
        setResult({
          entries: [],
          error:
            error instanceof ApiError && error.status === 403
              ? 'History is unavailable for this account.'
              : 'Could not load opening history.',
        });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open, loadHistory, attempt, onForbidden]);
  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const details = detailsRef.current;
      if (
        details?.open &&
        event.target instanceof Node &&
        !details.contains(event.target)
      )
        details.open = false;
    }
    function dismissOnEscape(event: KeyboardEvent) {
      const details = detailsRef.current;
      if (event.key !== 'Escape' || !details?.open) return;
      const focusInside = details.contains(document.activeElement);
      details.open = false;
      if (focusInside) details.querySelector('summary')?.focus();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, []);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const seconds = date
    ? Math.max(0, Math.floor((now - date.getTime()) / 1000))
    : 0;
  const unit = seconds < 3600 ? 'minute' : seconds < 86400 ? 'hour' : 'day';
  const amount = Math.floor(
    seconds / (unit === 'minute' ? 60 : unit === 'hour' ? 3600 : 86400),
  );
  const relative =
    seconds < 60
      ? 'Just now'
      : `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
  const fullDate = date ? formatDate(date) : 'Opening history';
  const history: OpeningEntry[] = loadHistory
    ? (result?.entries ?? [])
    : (entries ??
      (date
        ? [
            {
              id: 'latest',
              at: date.toISOString(),
              by: { name: openedBy ?? null, email: '' },
            },
          ]
        : []));
  const groups = new Map<string, OpeningEntry[]>();
  for (const entry of history.slice(0, 10)) {
    const label = dayLabel(new Date(entry.at), now);
    const group = groups.get(label) ?? [];
    group.push(entry);
    groups.set(label, group);
  }
  return (
    <details
      className="opening-time"
      ref={detailsRef}
      open={expanded}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        if (nextOpen) {
          setNow(Date.now());
          setResult(null);
          if (historyRef.current) historyRef.current.scrollTop = 0;
        }
        setOpen(nextOpen);
        onOpenChange?.(nextOpen);
      }}
    >
      <summary
        title={openedBy ? `${fullDate}\nOpened by ${openedBy}` : fullDate}
      >
        {date ? (
          <time dateTime={date.toISOString()}>{relative}</time>
        ) : (
          'Unknown'
        )}
      </summary>
      <div
        ref={historyRef}
        className="history-date"
        role="region"
        aria-label="Recent openings"
        tabIndex={0}
      >
        <h2>Recent openings</h2>
        {loadHistory && !result ? (
          <p className="history-message" aria-live="polite">
            Loading openings…
          </p>
        ) : result?.error ? (
          <div className="history-message" aria-live="polite">
            <p>{result.error}</p>
            <button
              type="button"
              className="history-retry"
              onClick={() => {
                setResult(null);
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : history.length ? (
          Array.from(groups, ([label, entries]) => (
            <section className="history-day" aria-label={label} key={label}>
              <h3>{label}</h3>
              <ol>
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <div className="history-opening">
                      <time
                        dateTime={entry.at}
                        title={formatDate(new Date(entry.at))}
                      >
                        {new Date(entry.at).toLocaleTimeString('hu-HU', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </time>
                      <span className="history-opener">
                        Opened by{' '}
                        {entry.by.name?.trim() || entry.by.email || 'Unknown'}
                      </span>
                    </div>
                    {entry.intent && (
                      <span
                        className="history-type"
                        role="img"
                        aria-label={
                          entry.intent === 'pedestrian'
                            ? 'Partial open'
                            : 'Full open'
                        }
                        title={
                          entry.intent === 'pedestrian'
                            ? 'Partial open'
                            : 'Full open'
                        }
                      >
                        {entry.intent === 'pedestrian' ? (
                          <Footprints
                            size={28}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : (
                          <CarIcon />
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          ))
        ) : (
          <p className="history-message">No recorded openings yet.</p>
        )}
      </div>
    </details>
  );
}
