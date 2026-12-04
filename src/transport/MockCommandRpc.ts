import { GateCommandRpc } from './GateCommandRpc';

export class MockCommandRpc extends GateCommandRpc {
  constructor(send: (frame: string) => void) {
    super(send, 'shelly1g3-mock', 'mock');
  }
}
