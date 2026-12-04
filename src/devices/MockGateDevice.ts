import type { CommandIntent } from '../commands';
import { MockCommandRpc } from '../transport/MockCommandRpc';
import { capabilitiesFor } from './GateDevice';
import { ShellyGateDevice } from './ShellyGateDevice';

export class MockGateDevice extends ShellyGateDevice {
  override readonly capabilities = capabilitiesFor('mock');
  private readonly commands: MockCommandRpc;

  constructor(send: (frame: string) => void) {
    super(send, 'shelly1g3-mock', 'mock');
    this.commands = new MockCommandRpc(send);
  }
  override execute(intent: CommandIntent) {
    return this.commands.execute(intent);
  }
  override receive(frame: string) {
    super.receive(frame);
    this.commands.receive(frame);
  }
  override disconnect() {
    super.disconnect();
    this.commands.disconnect();
  }
}
