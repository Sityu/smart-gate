import { isRecord } from './ReadonlyShellyRpc';
import { tokensMatch, validDeviceToken } from './deviceToken';

// A bearer credential read over server-authenticated TLS, not a cryptographic
// challenge protocol. No expected secret is sent to the connecting peer.
export class ShellyDeviceAuth {
  readonly authenticated: Promise<void>;
  private readonly id = crypto.randomUUID();
  private readonly source = `smart-gate-auth-${crypto.randomUUID()}`;
  private readonly timer: ReturnType<typeof setTimeout>;
  private settle!: (accepted: boolean) => void;
  private finished = false;
  private verifying = false;

  constructor(
    send: (frame: string) => void,
    private readonly deviceId: string,
    private readonly token: string,
    timeoutMs = 3000,
  ) {
    this.authenticated = new Promise((resolve, reject) => {
      this.settle = (accepted) => {
        if (this.finished) return;
        this.finished = true;
        clearTimeout(this.timer);
        if (accepted) resolve();
        else reject(new Error('DEVICE_AUTH_FAILED'));
      };
    });
    this.timer = setTimeout(() => this.disconnect(), timeoutMs);
    if (!validDeviceToken(token)) {
      this.disconnect();
      return;
    }
    try {
      // Dots are not supported in Shelly KVS keys on affected firmware.
      send(
        JSON.stringify({
          id: this.id,
          src: this.source,
          method: 'KVS.Get',
          params: { key: 'smartgate_auth' },
        }),
      );
    } catch {
      this.disconnect();
    }
  }

  async receive(raw: string): Promise<void> {
    if (this.finished || this.verifying) return;
    if (raw.length > 65536) {
      this.disconnect();
      return;
    }
    let frame: unknown;
    try {
      frame = JSON.parse(raw);
    } catch {
      return;
    }
    if (
      !isRecord(frame) ||
      frame.id !== this.id ||
      frame.src !== this.deviceId ||
      frame.dst !== this.source
    )
      return;
    if (
      'error' in frame ||
      !isRecord(frame.result) ||
      !validDeviceToken(frame.result.value)
    ) {
      this.disconnect();
      return;
    }
    this.verifying = true;
    try {
      this.settle(await tokensMatch(frame.result.value, this.token));
    } catch {
      this.disconnect();
    }
  }

  disconnect(): void {
    this.settle(false);
  }
}
