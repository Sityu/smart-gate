const methods = new Map<string, Record<string, number>>([
  ['Shelly.GetDeviceInfo', {}],
  ['Shelly.GetStatus', {}],
  ['Switch.GetStatus', { id: 0 }],
  ['WiFi.GetStatus', {}],
  ['Script.GetStatus', { id: 1 }],
]);

type PendingRequest = {
  resolve: (result: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Transport-neutral: a WebSocket adapter supplies send/receive/disconnect.
// Connection authentication must happen before constructing this client.
export class ReadonlyShellyRpc {
  private readonly source = `smart-gate-${crypto.randomUUID()}`;
  private readonly pending = new Map<string, PendingRequest>();
  private closed = false;

  constructor(
    private readonly send: (frame: string) => void,
    private readonly deviceId: string,
    private readonly timeoutMs = 3000,
  ) {}

  request(method: string): Promise<Record<string, unknown>> {
    const params = methods.get(method);
    if (!params) return Promise.reject(new Error('METHOD_NOT_ALLOWED'));
    if (this.closed) return Promise.reject(new Error('DEVICE_OFFLINE'));
    if (this.pending.size >= 8) return Promise.reject(new Error('RPC_BUSY'));

    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('RPC_TIMEOUT'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.send(JSON.stringify({ id, src: this.source, method, params }));
      } catch {
        this.disconnect();
      }
    });
  }

  receive(raw: string): void {
    if (raw.length > 65536) return;
    let frame: unknown;
    try {
      frame = JSON.parse(raw);
    } catch {
      return;
    }
    if (
      !isRecord(frame) ||
      frame.src !== this.deviceId ||
      frame.dst !== this.source ||
      typeof frame.id !== 'string'
    )
      return;
    const pending = this.pending.get(frame.id);
    if (!pending) return;
    const hasResult = isRecord(frame.result) && !('error' in frame);
    const hasError =
      isRecord(frame.error) &&
      Number.isInteger(frame.error.code) &&
      !('result' in frame);
    if (!hasResult && !hasError) return;

    clearTimeout(pending.timer);
    this.pending.delete(frame.id);
    if (hasResult && isRecord(frame.result)) pending.resolve(frame.result);
    else if (isRecord(frame.error))
      pending.reject(new Error(`RPC_ERROR:${frame.error.code}`));
  }

  disconnect(): void {
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('DEVICE_OFFLINE'));
    }
    this.pending.clear();
  }
}
