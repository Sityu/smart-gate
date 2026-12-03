import { expect, it } from 'vitest';
import { MockPulseRpc } from '../src/transport/MockPulseRpc';

it('ignores acknowledgements from a different device, request or destination', async () => {
  let request!: { id: string; src: string };
  const rpc = new MockPulseRpc((frame) => {
    request = JSON.parse(frame);
  });
  const pulse = rpc.pulse();
  const reply = {
    id: request.id,
    dst: request.src,
    src: 'shelly1g3-mock',
    result: { was_on: false },
  };
  for (const change of [
    { id: 'unrelated' },
    { dst: 'unrelated' },
    { src: 'another-device' },
  ])
    rpc.receive(JSON.stringify({ ...reply, ...change }));
  // The pending slot must remain occupied until the matching acknowledgement.
  await expect(rpc.pulse()).rejects.toThrow('RPC_BUSY');
  rpc.receive(JSON.stringify(reply));
  await expect(pulse).resolves.toBeUndefined();
});

it('does not interpret an already-active relay as a newly acknowledged trigger', async () => {
  let request!: { id: string; src: string };
  const rpc = new MockPulseRpc((frame) => {
    request = JSON.parse(frame);
  });
  const result = expect(rpc.pulse()).rejects.toThrow('INVALID_ACKNOWLEDGEMENT');
  rpc.receive(
    JSON.stringify({
      id: request.id,
      dst: request.src,
      src: 'shelly1g3-mock',
      result: { was_on: true },
    }),
  );
  await result;
});
