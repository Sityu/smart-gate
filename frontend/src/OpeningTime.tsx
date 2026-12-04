import { useEffect, useState } from 'react';

export function OpeningTime({ date }: { date: Date }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  const unit = seconds < 3600 ? 'minute' : seconds < 86400 ? 'hour' : 'day';
  const amount = Math.floor(
    seconds / (unit === 'minute' ? 60 : unit === 'hour' ? 3600 : 86400),
  );
  const relative =
    seconds < 60
      ? 'Just now'
      : `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
  const fullDate = date.toLocaleString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return (
    <details className="opening-time">
      <summary title={fullDate}>
        <time dateTime={date.toISOString()}>{relative}</time>
      </summary>
      <span className="history-date">{fullDate}</span>
    </details>
  );
}
