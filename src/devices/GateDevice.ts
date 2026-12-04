import type { CommandIntent } from '../commands';
import type { DeviceMode } from '../device';
import type { readShellyStatus } from '../transport/readShellyStatus';

export type GateCapabilities = {
  fullOpening: boolean;
  stop: boolean;
  partialOpening: boolean;
};

export function capabilitiesFor(
  mode: DeviceMode,
  physicalControl = false,
): GateCapabilities {
  return {
    fullOpening: mode === 'mock' || physicalControl,
    stop: mode === 'mock' || physicalControl,
    partialOpening: mode === 'mock' || physicalControl,
  };
}

// Device-specific behavior; permissions, expiry and durable tracking stay in the backend.
export interface GateDevice {
  readonly capabilities: GateCapabilities;
  readStatus(): ReturnType<typeof readShellyStatus>;
  preflight(intent: CommandIntent): Promise<void>;
  execute(intent: CommandIntent): Promise<void>;
  receive(frame: string): void;
  disconnect(): void;
}
