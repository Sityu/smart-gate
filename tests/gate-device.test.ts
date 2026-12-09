import { expect, it } from 'vitest';
import { ShellyGateDevice } from '../src/devices/ShellyGateDevice';
import { MockGateDevice } from '../src/devices/MockGateDevice';
import type { GateDevice } from '../src/devices/GateDevice';

it('a real GateDevice refuses all controls without sending RPC', async () => {
  const frames: string[] = [];
  const device: GateDevice = new ShellyGateDevice(
    (frame) => frames.push(frame),
    'shelly1g3-012345abcdef',
  );
  for (const intent of ['full_open', 'stop', 'pedestrian'] as const) {
    await expect(device.execute(intent)).rejects.toThrow('CONTROL_DISABLED');
  }
  expect(frames).toEqual([]);
});

it('the mock adapter uses a simulator-only partial command and validates its acknowledgement', async () => {
  let request!: { id: string; src: string; method: string; params: unknown };
  const device: GateDevice = new MockGateDevice((frame) => {
    request = JSON.parse(frame);
  });
  const command = device.execute('pedestrian');
  expect(request).toMatchObject({ method: 'Mock.Pedestrian', params: {} });
  device.receive(
    JSON.stringify({
      id: request.id,
      src: 'shelly1g3-mock',
      dst: request.src,
      result: { accepted: true, delay_ms: 8000 },
    }),
  );
  await expect(command).resolves.toBeUndefined();
  const invalid = expect(device.execute('pedestrian')).rejects.toThrow(
    'INVALID_ACKNOWLEDGEMENT',
  );
  device.receive(
    JSON.stringify({
      id: request.id,
      src: 'shelly1g3-mock',
      dst: request.src,
      result: { accepted: true, delay_ms: 50 },
    }),
  );
  await invalid;
});

it.each(['full_open', 'stop'] as const)(
  'sends one native 500ms pulse for real %s and correlates its ACK',
  async (intent) => {
    const frames: Array<{
      id: string;
      src: string;
      method: string;
      params: unknown;
    }> = [];
    const device = new ShellyGateDevice(
      (frame) => frames.push(JSON.parse(frame)),
      'physical-shelly',
      'shelly',
      true,
    );
    expect(device.capabilities).toEqual({
      fullOpening: true,
      stop: true,
      partialOpening: true,
    });
    const done = device.execute(intent);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({
      method: intent === 'stop' ? 'Script.GateStop' : 'Switch.Set',
      params:
        intent === 'stop' ? { id: 1 } : { id: 0, on: true, toggle_after: 0.5 },
    });
    const reply = {
      id: frames[0].id,
      dst: frames[0].src,
      src: 'physical-shelly',
      result:
        intent === 'stop'
          ? {
              code: 202,
              body: JSON.stringify({
                accepted: true,
                mode: 'stop',
                pulse_sec: 0.5,
                cancelled: true,
              }),
            }
          : { was_on: false },
    };
    device.receive(JSON.stringify({ ...reply, src: 'shelly1g3-mock' }));
    await expect(device.execute('stop')).rejects.toThrow('RPC_BUSY');
    device.receive(JSON.stringify(reply));
    await expect(done).resolves.toBeUndefined();
    expect(frames).toHaveLength(1);
  },
);

it.each([
  [
    {
      code: 202,
      body: JSON.stringify({
        accepted: true,
        mode: 'pedestrian',
        delay_ms: 9000,
      }),
    },
    null,
  ],
  [
    { code: 409, body: JSON.stringify({ error: 'SCRIPT_BUSY' }) },
    'DEVICE_REJECTED',
  ],
  [
    {
      code: 202,
      body: JSON.stringify({
        accepted: true,
        mode: 'pedestrian',
        delay_ms: 8000,
      }),
    },
    'INVALID_ACKNOWLEDGEMENT',
  ],
  [
    { code: 500, body: JSON.stringify({ error: 'FIRST_PULSE_FAILED' }) },
    'INVALID_ACKNOWLEDGEMENT',
  ],
  [{ code: 202, body: 'invalid' }, 'INVALID_ACKNOWLEDGEMENT'],
] as const)(
  'calls the installed pedestrian endpoint once and validates its response %#',
  async (result, error) => {
    const frames: Array<{ id: string; src: string }> = [];
    const device = new ShellyGateDevice(
      (frame) => frames.push(JSON.parse(frame)),
      'physical-shelly',
      'shelly',
      true,
    );
    const command = device.execute('pedestrian');
    const done = error
      ? expect(command).rejects.toThrow(error)
      : expect(command).resolves.toBeUndefined();
    if (frames[0])
      device.receive(
        JSON.stringify({
          id: frames[0].id,
          src: 'physical-shelly',
          dst: frames[0].src,
          result,
        }),
      );
    await done;
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({
      method: 'Script.GatePedestrian',
      params: { id: 1 },
    });
  },
);

it.each(['full_open', 'stop'] as const)(
  'does not claim a new physical %s pulse when the relay was already active',
  async (intent) => {
    let request!: { id: string; src: string };
    const device = new ShellyGateDevice(
      (frame) => {
        request = JSON.parse(frame);
      },
      'physical-shelly',
      'shelly',
      true,
    );
    const done = expect(device.execute(intent)).rejects.toThrow(
      'INVALID_ACKNOWLEDGEMENT',
    );
    if (request)
      device.receive(
        JSON.stringify({
          id: request.id,
          dst: request.src,
          src: 'physical-shelly',
          result: { was_on: true },
        }),
      );
    await done;
  },
);

it.each([
  { error: { code: -32601, message: 'No handler' } },
  {
    result: {
      code: 202,
      body: JSON.stringify({
        accepted: true,
        mode: 'pedestrian',
        delay_ms: 9000,
      }),
    },
  },
  {
    result: {
      code: 202,
      body: JSON.stringify({
        accepted: true,
        mode: 'stop',
        pulse_sec: 0.5,
        cancelled: false,
      }),
    },
  },
])(
  'never falls back to a raw pulse when STOP cannot confirm cancellation %#',
  async (reply) => {
    const frames: Array<{ id: string; src: string; method: string }> = [];
    const device = new ShellyGateDevice(
      (raw) => frames.push(JSON.parse(raw)),
      'physical',
      'shelly',
      true,
    );
    const rejected = expect(device.execute('stop')).rejects.toThrow(
      'INVALID_ACKNOWLEDGEMENT',
    );
    device.receive(
      JSON.stringify({
        id: frames[0].id,
        dst: frames[0].src,
        src: 'physical',
        ...reply,
      }),
    );
    await rejected;
    expect(frames.map((f) => f.method)).toEqual(['Script.GateStop']);
  },
);
