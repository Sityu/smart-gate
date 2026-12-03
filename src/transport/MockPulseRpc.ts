import { isRecord } from './ReadonlyShellyRpc';

// Only the authenticated mock uses this transport. It cannot issue arbitrary RPC.
export class MockPulseRpc {
  private readonly source = `mock-pulse-${crypto.randomUUID()}`;
  private pending?: {
    id: string;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  constructor(private readonly send: (frame: string) => void) {}

  pulse(): Promise<void> {
    if (this.pending) return Promise.reject(new Error('RPC_BUSY'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pending = {
        id,
        resolve,
        reject,
        timer: setTimeout(() => this.finish('RPC_TIMEOUT'), 3000),
      };
      try {
        this.send(
          JSON.stringify({
            id,
            src: this.source,
            method: 'Switch.Set',
            params: { id: 0, on: true, toggle_after: 0.5 },
          }),
        );
      } catch {
        this.disconnect();
      }
    });
  }
  receive(raw: string) {
    if (raw.length > 65536) return;
    let frame: unknown;
    try {
      frame = JSON.parse(raw);
    } catch {
      return;
    }
    if (
      !isRecord(frame) ||
      !this.pending ||
      frame.id !== this.pending.id ||
      frame.src !== 'shelly1g3-mock' ||
      frame.dst !== this.source
    )
      return;
    if (
      isRecord(frame.error) &&
      Number.isInteger(frame.error.code) &&
      !('result' in frame)
    )
      this.finish('DEVICE_REJECTED');
    else if (
      isRecord(frame.result) &&
      frame.result.was_on === false &&
      !('error' in frame)
    )
      this.finish();
    else this.finish('INVALID_ACKNOWLEDGEMENT');
  }
  disconnect() {
    this.finish('DEVICE_OFFLINE');
  }
  private finish(error?: string) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = undefined;
    clearTimeout(pending.timer);
    if (error) pending.reject(new Error(error));
    else pending.resolve();
  }
}
