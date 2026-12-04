import { Wifi, WifiHigh, WifiLow, WifiOff, WifiZero } from 'lucide-react';

export function WifiSignal({
  rssi,
  current,
}: {
  rssi?: number | null;
  current: boolean;
}) {
  const hasReading = typeof rssi === 'number' && Number.isFinite(rssi);
  // Broad display bands; RSSI alone does not measure connection reliability.
  const strength =
    !current || !hasReading
      ? null
      : rssi >= -60
        ? { label: 'Strong', Icon: Wifi }
        : rssi >= -70
          ? { label: 'Good', Icon: WifiHigh }
          : rssi >= -80
            ? { label: 'Weak', Icon: WifiLow }
            : { label: 'Very weak', Icon: WifiZero };
  const Icon = strength?.Icon ?? WifiOff;
  const label = strength
    ? `Wi-Fi signal: ${strength.label} (${rssi} dBm)`
    : `Wi-Fi signal unavailable${hasReading ? ` · Last reported: ${rssi} dBm` : ''}`;

  return (
    <span
      className={`wifi-signal${strength ? '' : ' wifi-unavailable'}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {strength && (
        <Wifi className="wifi-inactive" size={16} aria-hidden="true" />
      )}
      <Icon size={16} aria-hidden="true" />
    </span>
  );
}
