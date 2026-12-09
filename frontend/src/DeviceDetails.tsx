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

export function DeviceDetails({
  observation,
  current,
  deviceStatus,
  serviceStatus,
  lastOpenedAt,
  openedBy,
}: {
  observation: GateObservation | null;
  current: boolean;
  deviceStatus: string;
  serviceStatus: string;
  lastOpenedAt?: string;
  openedBy?: string;
}) {
  const [open, setOpen] = useState(false);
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
    setOpen(false);
    triggerRef.current?.focus();
  }
  function toggle(trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setOpen(!open);
  }
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      )
        setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const focusInside = rootRef.current?.contains(document.activeElement);
      setOpen(false);
      if (focusInside) triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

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
