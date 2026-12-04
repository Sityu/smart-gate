import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { ShellyGateDevice } from '../src/devices/ShellyGateDevice';

afterEach(() => vi.useRealTimers());
it('retains device timing and rejects concurrent requests through native script RPC', async () => {
  vi.useFakeTimers();
  let endpoint!: (request: unknown, response: unknown) => void;
  const handlers = new Map<
    string,
    (
      request: {
        result: (result: unknown) => void;
        error: (code: number, message: string) => void;
      },
      params: { id: number },
    ) => void
  >();
  const pulses: unknown[] = [];
  runInNewContext(
    readFileSync(
      new URL('./fixtures/installed-pedestrian.txt', import.meta.url),
      'utf8',
    ) +
      '\n' +
      readFileSync(
        new URL('../device/pedestrian-rpc-bridge.js', import.meta.url),
        'utf8',
      ),
    {
      print() {},
      Script: {
        addRpcHandler(
          name: string,
          handler: NonNullable<ReturnType<typeof handlers.get>>,
        ) {
          handlers.set(name, handler);
          return handlers.size;
        },
      },
      HTTPServer: {
        registerEndpoint(_name: string, handler: typeof endpoint) {
          endpoint = handler;
        },
      },
      Timer: {
        set(ms: number, _repeat: boolean, callback: () => void) {
          return setTimeout(callback, ms);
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
          if (method === 'Switch.Set') pulses.push(params);
          callback(
            method === 'Switch.Set' ? { was_on: false } : { output: false },
            0,
            '',
            data,
          );
        },
      },
    },
  );
  const readiness: unknown[] = [];
  handlers.get('GatePedestrianStatus')?.(
    {
      result(value) {
        readiness.push(value);
      },
      error() {
        throw new Error('UNEXPECTED_ERROR');
      },
    },
    { id: 1 },
  );
  expect(readiness).toEqual([
    { bridge: 1, busy: false, delay_ms: 9500, pulse_sec: 0.5 },
  ]);
  expect(pulses).toEqual([]);
  const frames: unknown[] = [];
  const device = new ShellyGateDevice(
    (raw) => {
      const request = JSON.parse(raw);
      frames.push(request);
      const handler = handlers.get(request.method.replace('Script.', ''));
      if (!handler) throw new Error('RPC_HANDLER_MISSING');
      handler(
        {
          result(result) {
            device.receive(
              JSON.stringify({
                id: request.id,
                src: 'physical',
                dst: request.src,
                result,
              }),
            );
          },
          error(code, message) {
            device.receive(
              JSON.stringify({
                id: request.id,
                src: 'physical',
                dst: request.src,
                error: { code, message },
              }),
            );
          },
        },
        request.params,
      );
    },
    'physical',
    'shelly',
    true,
  );
  await device.execute('pedestrian');
  expect(pulses).toEqual([{ id: 0, on: true, toggle_after: 0.5 }]);
  await expect(device.execute('pedestrian')).rejects.toThrow('DEVICE_REJECTED');
  await vi.advanceTimersByTimeAsync(9499);
  expect(pulses).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(pulses).toEqual([
    { id: 0, on: true, toggle_after: 0.5 },
    { id: 0, on: true, toggle_after: 0.5 },
  ]);
  expect(frames).toHaveLength(2);
  let responseCode = 0;
  endpoint(
    { method: 'GET' },
    {
      set code(value: number) {
        responseCode = value;
      },
      send() {},
    },
  );
  expect(responseCode).toBe(405);
  expect(pulses).toHaveLength(2);
});
