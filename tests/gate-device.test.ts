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
