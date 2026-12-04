import type { CommandIntent } from '../commands';
import type { DeviceMode } from '../device';
import { ReadonlyShellyRpc } from '../transport/ReadonlyShellyRpc';
import { readShellyStatus } from '../transport/readShellyStatus';
import { capabilitiesFor, type GateDevice } from './GateDevice';

export class ShellyGateDevice implements GateDevice {
  readonly capabilities = capabilitiesFor('shelly');
  private readonly rpc: ReadonlyShellyRpc;

  constructor(
    send: (frame: string) => void,
    private readonly deviceId: string,
    private readonly mode: DeviceMode = 'shelly',
  ) {
    this.rpc = new ReadonlyShellyRpc(send, deviceId);
  }
  readStatus() {
    return readShellyStatus(this.rpc, this.deviceId, this.mode);
  }
  readRelay() {
    return this.rpc.request('Switch.GetStatus');
  }
  execute(intent: CommandIntent): Promise<void> {
    void intent; // All physical intents stay blocked until hardware verification.
    return Promise.reject(new Error('CONTROL_DISABLED'));
  }
  receive(frame: string) {
    this.rpc.receive(frame);
  }
  disconnect() {
    this.rpc.disconnect();
  }
}
