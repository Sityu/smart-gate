import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { ShellyGateDevice } from '../src/devices/ShellyGateDevice';

afterEach(() => vi.useRealTimers());
function script() {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  type Reply = { code: number; body: string };
  type Handler = (
    request: {
      result: (result: Reply) => void;
      error: (code: number, message: string) => void;
    },
    params: { id: number },
  ) => void;
  const handlers = new Map<string, Handler>();
  const endpoints = new Map<
    string,
    (request: unknown, response: unknown) => void
  >();
  const pulses: Array<{ at: number; params: unknown }> = [];
  const callbacks: Array<() => void> = [];
  const timers: Array<() => void> = [];
  let relay = false;
  let hold: string | null = null;
  let failSet = false;
  runInNewContext(
    readFileSync(new URL('../device/smart-gate.js', import.meta.url), 'utf8') +
      '\n' +
      readFileSync(
        new URL('../device/pedestrian-rpc-bridge.js', import.meta.url),
        'utf8',
      ),
    {
      print() {},
      Script: {
        addRpcHandler(name: string, handler: Handler) {
          handlers.set(name, handler);
        },
      },
      HTTPServer: {
        registerEndpoint(
          name: string,
          handler: NonNullable<ReturnType<typeof endpoints.get>>,
        ) {
          endpoints.set(name, handler);
        },
      },
      Timer: {
        set(
          ms: number,
          _repeat: boolean,
          callback: (data: unknown) => void,
          data: unknown,
        ) {
          const run = () => callback(data);
          timers.push(run);
          return setTimeout(run, ms);
        },
        clear(handle: ReturnType<typeof setTimeout>) {
          clearTimeout(handle);
        },
      },
      Shelly: {
        call(
          method: string,
          params: unknown,
          callback: (
            result: unknown,
            error: number,
            message: string,
            data: unknown,
          ) => void,
          data: unknown,
        ) {
          const wasOn = relay;
          if (method === 'Switch.Set') {
            pulses.push({ at: Date.now(), params });
            relay = true;
            setTimeout(() => {
              relay = false;
            }, 500);
          }
          const result =
            method === 'Switch.Set' ? { was_on: wasOn } : { output: relay };
          const error = method === 'Switch.Set' && failSet ? -1 : 0;
          const done = () => callback(result, error, '', data);
          if (hold === method) callbacks.push(done);
          else done();
        },
      },
    },
  );
  function invoke(name: string): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const handler = handlers.get(name);
      if (!handler) {
        reject(new Error('RPC_HANDLER_MISSING'));
        return;
      }
      handler(
        {
          result: resolve,
          error: (_code, message) => reject(new Error(message)),
        },
        { id: 1 },
      );
    });
  }
  const device = new ShellyGateDevice(
    (raw) => {
      const request = JSON.parse(raw);
      const handler = handlers.get(request.method.replace('Script.', ''));
      if (!handler) throw new Error('RPC_HANDLER_MISSING');
      handler(
        {
          result: (result) =>
            device.receive(
              JSON.stringify({
                id: request.id,
                src: 'physical',
                dst: request.src,
                result,
              }),
            ),
          error: (code, message) =>
            device.receive(
              JSON.stringify({
                id: request.id,
                src: 'physical',
                dst: request.src,
                error: { code, message },
              }),
            ),
        },
        request.params,
      );
    },
    'physical',
    'shelly',
    true,
  );
  return {
    device,
    invoke,
    pulses,
    callbacks,
    timers,
    endpoints,
    hold(method: string | null) {
      hold = method;
    },
    fail() {
      failSet = true;
    },
  };
}
it('keeps uninterrupted partial opening at two 500ms pulses 9 seconds apart', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  await expect(s.device.execute('pedestrian')).rejects.toThrow(
    'DEVICE_REJECTED',
  );
  await vi.advanceTimersByTimeAsync(8999);
  expect(s.pulses.map((p) => p.at)).toEqual([0]);
  await vi.advanceTimersByTimeAsync(1);
  expect(s.pulses).toEqual(
    [0, 9000].map((at) => ({
      at,
      params: { id: 0, on: true, toggle_after: 0.5 },
    })),
  );
});
it('STOP cancels the waiting pulse and allows a new partial sequence after relay release', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  const staleTimer = s.timers[0];
  await vi.advanceTimersByTimeAsync(4000);
  await s.device.execute('stop');
  staleTimer(); // A cancelled callback that was already queued must also be harmless.
  await vi.advanceTimersByTimeAsync(600);
  await s.device.execute('pedestrian');
  await vi.advanceTimersByTimeAsync(9000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 4000, 4600, 13600]);
});
it.each([8999, 9000, 9001, 9599])(
  'STOP at %d ms cannot add a pulse beside the scheduled second pulse',
  async (at) => {
    const s = script();
    await s.device.execute('pedestrian');
    await vi.advanceTimersByTimeAsync(at);
    await s.device.execute('stop');
    await vi.advanceTimersByTimeAsync(12000);
    expect(s.pulses.map((p) => p.at)).toEqual([0, Math.min(at, 9000)]);
  },
);
it('cancels a second-pulse status callback already in flight', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  s.hold('Switch.GetStatus');
  await vi.advanceTimersByTimeAsync(9000);
  s.hold(null);
  await s.device.execute('stop');
  s.callbacks.shift()!();
  await vi.advanceTimersByTimeAsync(12000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 9000]);
});
it('shares an already-dispatched second pulse and waits for its acknowledgement', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  s.hold('Switch.Set');
  await vi.advanceTimersByTimeAsync(9000);
  let done = false;
  const stop = s.device.execute('stop').then(() => {
    done = true;
  });
  await Promise.resolve();
  expect(done).toBe(false);
  s.callbacks.shift()!();
  await stop;
  await vi.advanceTimersByTimeAsync(12000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 9000]);
});
it('never retries or acknowledges an uncertain final pulse', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  s.fail();
  await vi.advanceTimersByTimeAsync(9000);
  await expect(s.device.execute('stop')).rejects.toThrow(
    'INVALID_ACKNOWLEDGEMENT',
  );
  await vi.advanceTimersByTimeAsync(12000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 9000]);
});

it('coalesces overlapping STOP calls while the relay check is pending', async () => {
  const s = script();
  await s.device.execute('pedestrian');
  await vi.advanceTimersByTimeAsync(4000);
  s.hold('Switch.GetStatus');
  const first = s.invoke('GateStop');
  const duplicate = s.invoke('GateStop');
  expect(s.callbacks).toHaveLength(1);
  s.callbacks.shift()!();
  expect((await first).code).toBe(202);
  expect(await duplicate).toEqual(await first);
  await vi.advanceTimersByTimeAsync(12000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 4000]);
});

it('cancels the follow-up even if STOP arrives before the starting pulse acknowledgement', async () => {
  const s = script();
  s.hold('Switch.Set');
  const partial = s.device.execute('pedestrian');
  await expect(s.device.execute('stop')).rejects.toThrow('RPC_BUSY');
  // Direct script entry exercises the device-side race; the backend serializes commands.
  expect((await s.invoke('GateStop')).code).toBe(409);
  s.callbacks.shift()!();
  await partial;
  await vi.advanceTimersByTimeAsync(12000);
  expect(s.pulses.map((p) => p.at)).toEqual([0]);
  s.hold(null);
  await s.device.execute('pedestrian');
  await vi.advanceTimersByTimeAsync(9000);
  expect(s.pulses.map((p) => p.at)).toEqual([0, 12000, 21000]);
});

it('reports v2 readiness and rejects HTTP GET without actuating the relay', async () => {
  const s = script();
  expect(await s.invoke('GatePedestrianStatus')).toEqual({
    bridge: 2,
    busy: false,
    delay_ms: 9000,
    pulse_sec: 0.5,
  });
  for (const name of ['pedestrian', 'stop']) {
    const response = { code: 0, send() {} };
    s.endpoints.get(name)!({ method: 'GET' }, response);
    expect(response.code).toBe(405);
  }
  expect(s.pulses).toEqual([]);
});
