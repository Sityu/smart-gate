import { afterEach, expect, it, vi } from 'vitest';
import { ShellyDeviceAuth } from '../src/transport/ShellyDeviceAuth';

const token = 'a'.repeat(64);
function session(timeout = 100) {
  const frames: Array<Record<string, unknown>> = [];
  const auth = new ShellyDeviceAuth(
    (frame) => frames.push(JSON.parse(frame)),
    'shelly1g3-mock',
    token,
    timeout,
  );
  const reply = (result: unknown, fields: Record<string, unknown> = {}) =>
    JSON.stringify({
      id: frames[0]?.id,
      src: 'shelly1g3-mock',
      dst: frames[0]?.src,
      result,
      ...fields,
    });
  return { auth, frames, reply };
}
afterEach(() => vi.useRealTimers());

it('cannot authenticate after disconnecting during verification', async () => {
  const { auth, reply } = session();
  const outcome = expect(auth.authenticated).rejects.toThrow(
    /^DEVICE_AUTH_FAILED$/,
  );
  const verifying = auth.receive(reply({ value: token }));
  auth.disconnect();
  await verifying;
  await outcome;
});

it('authenticates using only a fixed native KVS read without sending the expected secret', async () => {
  const { auth, frames, reply } = session();
  const outcome = expect(auth.authenticated).resolves.toBeUndefined();
  expect(frames).toEqual([
    {
      id: expect.any(String),
      src: expect.any(String),
      method: 'KVS.Get',
      params: { key: 'smartgate_auth' },
    },
  ]);
  expect(JSON.stringify(frames)).not.toContain(token);
  await auth.receive(reply({ value: token, etag: 'synthetic' }));
  await outcome;
});

it.each([null, {}, { value: 'b'.repeat(64) }, { value: 123 }, { value: '' }])(
  'rejects invalid credential result %j without exposing it',
  async (value) => {
    const { auth, reply } = session();
    const outcome = expect(auth.authenticated).rejects.toThrow(
      /^DEVICE_AUTH_FAILED$/,
    );
    await auth.receive(reply(value));
    await outcome;
  },
);

it('ignores notifications and misaddressed replies until a matching credential reply arrives', async () => {
  const { auth, reply } = session();
  const outcome = expect(auth.authenticated).resolves.toBeUndefined();
  for (const raw of [
    '{',
    'null',
    JSON.stringify({
      src: 'shelly1g3-mock',
      method: 'NotifyFullStatus',
      params: {},
    }),
    reply({ value: token }, { id: 'old-id' }),
    reply({ value: token }, { src: 'another-device' }),
    reply({ value: token }, { dst: 'another-client' }),
  ])
    await auth.receive(raw);
  await auth.receive(reply({ value: token }));
  await outcome;
});

it('rejects missing-key RPC errors without exposing device-supplied error text', async () => {
  const { auth, frames } = session();
  const outcome = expect(auth.authenticated).rejects.toThrow(
    /^DEVICE_AUTH_FAILED$/,
  );
  await auth.receive(
    JSON.stringify({
      id: frames[0]?.id,
      src: 'shelly1g3-mock',
      dst: frames[0]?.src,
      error: { code: -105, message: token },
    }),
  );
  await outcome;
});

it('times out a silent candidate without retries', async () => {
  vi.useFakeTimers();
  const { auth, frames } = session();
  const outcome = expect(auth.authenticated).rejects.toThrow(
    /^DEVICE_AUTH_FAILED$/,
  );
  await vi.advanceTimersByTimeAsync(100);
  await outcome;
  expect(frames).toHaveLength(1);
});

it('does not let a previous connection response authenticate a new session', async () => {
  const first = session();
  const firstResult = expect(first.auth.authenticated).resolves.toBeUndefined();
  const captured = first.reply({ value: token });
  await first.auth.receive(captured);
  await firstResult;
  const second = session();
  const secondResult = expect(second.auth.authenticated).rejects.toThrow(
    /^DEVICE_AUTH_FAILED$/,
  );
  await second.auth.receive(captured);
  second.auth.disconnect();
  await secondResult;
});
