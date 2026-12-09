import type { CommandIntent } from '../commands';
import type { DeviceMode } from '../device';
import { GateCommandRpc } from '../transport/GateCommandRpc';
import { ReadonlyShellyRpc } from '../transport/ReadonlyShellyRpc';
import { readShellyStatus } from '../transport/readShellyStatus';
import { capabilitiesFor, type GateDevice } from './GateDevice';

export class ShellyGateDevice implements GateDevice {
  readonly capabilities;
  private readonly physicalCommands: GateCommandRpc;
  private readonly rpc: ReadonlyShellyRpc;

  constructor(
    send: (frame: string) => void,
    private readonly deviceId: string,
    private readonly mode: DeviceMode = 'shelly',
    private readonly controlEnabled = false,
  ) {
    this.rpc = new ReadonlyShellyRpc(send, deviceId);
    this.physicalCommands = new GateCommandRpc(send, deviceId, 'shelly');
    this.capabilities = capabilitiesFor('shelly', controlEnabled);
  }
  readStatus() {
    return readShellyStatus(this.rpc, this.deviceId, this.mode);
  }
  async preflight(intent: CommandIntent) {
    const status = await this.rpc.request('Switch.GetStatus');
    if (status.id !== 0 || typeof status.output !== 'boolean')
      throw new Error('INVALID_DEVICE_STATUS');
    // STOP must reach the device arbiter even during its scheduled second pulse.
    // The script checks the relay and shares an already-issued final pulse.
    if (status.output && intent !== 'stop') throw new Error('RELAY_ACTIVE');
  }
  execute(intent: CommandIntent): Promise<void> {
    if (!this.controlEnabled)
      return Promise.reject(new Error('CONTROL_DISABLED'));
    return this.physicalCommands.execute(intent);
  }
  receive(frame: string) {
    this.rpc.receive(frame);
    this.physicalCommands.receive(frame);
  }
  disconnect() {
    this.rpc.disconnect();
    this.physicalCommands.disconnect();
  }
}
