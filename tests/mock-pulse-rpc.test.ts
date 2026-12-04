import { expect, it } from 'vitest';
import { MockCommandRpc } from '../src/transport/MockCommandRpc';

it('ignores acknowledgements from a different device, request or destination', async () => {
  let request!: { id: string; src: string };
  const rpc = new MockCommandRpc((frame) => {
    request = JSON.parse(frame);
  });
  const pulse = rpc.execute('full_open');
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
  await expect(rpc.execute('full_open')).rejects.toThrow('RPC_BUSY');
  rpc.receive(JSON.stringify(reply));
  await expect(pulse).resolves.toBeUndefined();
});

it('does not interpret an already-active relay as a newly acknowledged trigger', async () => {
  let request!: { id: string; src: string };
  const rpc = new MockCommandRpc((frame) => {
    request = JSON.parse(frame);
  });
  const result = expect(rpc.execute('full_open')).rejects.toThrow(
    'INVALID_ACKNOWLEDGEMENT',
  );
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
