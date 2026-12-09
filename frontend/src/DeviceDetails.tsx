import { useEffect, useId, useRef, useState } from 'react';
import { Thermometer, X } from 'lucide-react';
import { WifiSignal } from './WifiSignal';
import type { GateObservation } from './demo';

function formatDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Unavailable';
  return new Date(value).toLocaleString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function readingAge(observedAt: string, now: number) {
  const timestamp = Date.parse(observedAt);
  if (!Number.isFinite(timestamp)) return 'Reading time unavailable';
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  if (minutes === 0) return 'Updated just now';
  const unit = minutes < 60 ? 'minute' : minutes < 1440 ? 'hour' : 'day';
  const amount = Math.floor(
    minutes / (unit === 'minute' ? 1 : unit === 'hour' ? 60 : 1440),
  );
  return `Updated ${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
}

export function DeviceDetails({
  observation,
  current,
  deviceStatus,
  serviceStatus,
  lastOpenedAt,
  openedBy,
  open,
  onOpenChange,
}: {
  observation: GateObservation | null;
  current: boolean;
  deviceStatus: string;
  serviceStatus: string;
  lastOpenedAt?: string;
  openedBy?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [now, setNow] = useState(Date.now);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();
  const titleId = useId();
  const telemetry = observation?.telemetry;
  const temperature = telemetry?.temperature;
  const hasTemperature =
    typeof temperature === 'number' && Number.isFinite(temperature);
  const rssi = telemetry?.wifiRssi;
  const hasRssi = typeof rssi === 'number' && Number.isFinite(rssi);

  function close() {
    onOpenChange(false);
    triggerRef.current?.focus();
  }
  function toggle(trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setNow(Date.now());
    onOpenChange(!open);
  }
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      )
        onOpenChange(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const focusInside = rootRef.current?.contains(document.activeElement);
      onOpenChange(false);
      if (focusInside) triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onOpenChange]);

  const readings = [
    ['Connection', deviceStatus],
    ['Service', serviceStatus],
    ['Wi-Fi RSSI', hasRssi ? `${rssi} dBm` : 'Unavailable'],
    [
      'Temperature',
      hasTemperature ? `${temperature.toFixed(1)} °C` : 'Unavailable',
    ],
    ['Firmware', telemetry?.firmware || 'Unavailable'],
    [
      'Relay',
      telemetry
        ? telemetry.relayActive
          ? 'Active'
          : 'Inactive'
        : 'Unavailable',
    ],
    ['Gate position', 'Not reported'],
    ['Device', telemetry?.id ?? 'Unavailable'],
    [
      'Source',
      telemetry
        ? telemetry.simulated
          ? 'Preview'
          : 'Live device'
        : 'Unavailable',
    ],
    ['Latest reading', formatDate(telemetry?.observedAt)],
    ['Last opening', formatDate(lastOpenedAt)],
    ['Opened by', openedBy || 'Unavailable'],
  ];

  return (
    <div className="temperature-and-wifi" ref={rootRef}>
      <div aria-label="Device temperature">
        <button
          className="temperature-summary device-details-toggle"
          type="button"
          aria-label="Device status from temperature"
          title="Device status"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={(event) => toggle(event.currentTarget)}
        >
          <Thermometer size={18} aria-hidden="true" />
          <span>
            {hasTemperature ? `${temperature.toFixed(1)} °C` : 'Unavailable'}
          </span>
          {hasTemperature && !current && (
            <span className="detail-note">Last known</span>
          )}
        </button>
      </div>
      <button
        type="button"
        className="wifi-details-toggle device-details-toggle"
        aria-label="Device status"
        title="Device status"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(event) => toggle(event.currentTarget)}
      >
        <WifiSignal rssi={rssi} current={current} />
      </button>
      {open && (
        <div
          id={panelId}
          ref={panelRef}
          className="device-details-panel"
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
        >
          <div className="device-details-heading">
            <h2 id={titleId}>Device status</h2>
            <button
              type="button"
              className="device-details-close"
              aria-label="Close device status"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <p className="device-details-note">
            {!telemetry
              ? 'No device reading available.'
              : current
                ? 'Latest device readings'
                : 'Last-known readings'}
          </p>
          {telemetry && (
            <p className="device-details-freshness" data-current={current}>
              <time
                dateTime={telemetry.observedAt}
                title={formatDate(telemetry.observedAt)}
              >
                {readingAge(telemetry.observedAt, now)}
              </time>
            </p>
          )}
          <dl>
            {readings.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
