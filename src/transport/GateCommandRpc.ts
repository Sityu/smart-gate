import { isRecord } from './ReadonlyShellyRpc';
import type { DeviceMode } from '../device';
import type { CommandIntent } from '../commands';

// Fixed command frames only; no caller-supplied method or relay parameters.
export class GateCommandRpc {
  private readonly source = `gate-pulse-${crypto.randomUUID()}`;
  private pending?: {
    id: string;
    intent: CommandIntent;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  constructor(
    private readonly send: (frame: string) => void,
    private readonly deviceId: string,
    private readonly mode: DeviceMode,
  ) {}

  execute(intent: CommandIntent): Promise<void> {
    if (this.pending) return Promise.reject(new Error('RPC_BUSY'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pending = {
        id,
        intent,
        resolve,
        reject,
        timer: setTimeout(() => this.finish('RPC_TIMEOUT'), 3000),
      };
      try {
        this.send(
          JSON.stringify({
            id,
            src: this.source,
            // Mock.Pedestrian is simulator-only, not an asserted Shelly RPC.
            method:
              intent === 'pedestrian'
                ? this.mode === 'mock'
                  ? 'Mock.Pedestrian'
                  : 'Script.GatePedestrian'
                : intent === 'stop' && this.mode === 'shelly'
                  ? 'Script.GateStop'
                  : 'Switch.Set',
            params:
              intent === 'pedestrian' ||
              (intent === 'stop' && this.mode === 'shelly')
                ? this.mode === 'mock'
                  ? {}
                  : {
                      id: 1,
                    }
                : { id: 0, on: true, toggle_after: 0.5 },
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
      frame.src !== this.deviceId ||
      frame.dst !== this.source
    )
      return;
    if (this.mode === 'shelly' && this.pending.intent !== 'full_open') {
      // A script RPC error may follow execution: never call it a definite
      // rejection or retry the invocation. Only the script's known pre-pulse errors
      // establish non-acceptance.
      if (
        !isRecord(frame.result) ||
        'error' in frame ||
        typeof frame.result.body !== 'string'
      ) {
        this.finish('INVALID_ACKNOWLEDGEMENT');
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(frame.result.body);
      } catch {
        this.finish('INVALID_ACKNOWLEDGEMENT');
        return;
      }
      const code = frame.result.code;
      if (
        isRecord(body) &&
        code === 202 &&
        body.accepted === true &&
        (this.pending.intent === 'pedestrian'
          ? body.mode === 'pedestrian' && body.delay_ms === 9000
          : body.mode === 'stop' &&
            body.pulse_sec === 0.5 &&
            body.cancelled === true)
      )
        this.finish();
      else if (
        isRecord(body) &&
        ((code === 409 &&
          ['SCRIPT_BUSY', 'RELAY_NOT_OFF'].includes(String(body.error))) ||
          (code === 503 && body.error === 'STATUS_UNAVAILABLE'))
      )
        this.finish('DEVICE_REJECTED');
      else this.finish('INVALID_ACKNOWLEDGEMENT');
      return;
    }
    if (
      isRecord(frame.error) &&
      Number.isInteger(frame.error.code) &&
      !('result' in frame)
    )
      this.finish('DEVICE_REJECTED');
    else if (
      isRecord(frame.result) &&
      (this.pending.intent === 'pedestrian'
        ? frame.result.accepted === true && frame.result.delay_ms === 8000
        : frame.result.was_on === false ||
          (this.mode === 'mock' &&
            this.pending.intent === 'stop' &&
            frame.result.was_on === true)) &&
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
