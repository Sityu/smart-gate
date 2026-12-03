import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadonlyShellyRpc } from '../src/transport/ReadonlyShellyRpc';

const deviceId = 'shelly1g3-test';

function connection(timeoutMs = 3000) {
  const frames: Array<Record<string, unknown>> = [];
  const client = new ReadonlyShellyRpc(
    (frame) => frames.push(JSON.parse(frame)),
    deviceId,
    timeoutMs,
  );
  function reply(index: number, result: Record<string, unknown>) {
    const request = frames[index];
    client.receive(
      JSON.stringify({
        id: request.id,
        src: deviceId,
        dst: request.src,
        result,
      }),
    );
  }
  return { client, frames, reply };
}

afterEach(() => vi.useRealTimers());

describe('read-only Shelly RPC', () => {
  it('correlates concurrent responses even when they arrive out of order', async () => {
    const { client, frames, reply } = connection();
    const info = client.request('Shelly.GetDeviceInfo');
    const relay = client.request('Switch.GetStatus');
    expect(frames).toEqual([
      {
        id: expect.any(String),
        src: expect.any(String),
        method: 'Shelly.GetDeviceInfo',
        params: {},
      },
      {
        id: expect.any(String),
        src: expect.any(String),
        method: 'Switch.GetStatus',
        params: { id: 0 },
      },
    ]);
    expect(frames[0].id).not.toBe(frames[1].id);
    reply(1, { output: false });
    reply(0, { id: deviceId });
    await expect(info).resolves.toEqual({ id: deviceId });
    await expect(relay).resolves.toEqual({ output: false });
  });

  it.each([
    'Switch.Set',
    'Script.Eval',
    'Ws.SetConfig',
    'Script.Start',
    'Unknown.GetStatus',
    'KVS.Get',
    'KVS.Set',
  ])('rejects %s without sending it', async (method) => {
    const { client, frames } = connection();
    await expect(client.request(method)).rejects.toThrow('METHOD_NOT_ALLOWED');
    expect(frames).toEqual([]);
  });

  it.each([
    ['Shelly.GetStatus', {}],
    ['WiFi.GetStatus', {}],
    ['Script.GetStatus', { id: 1 }],
  ])('uses fixed parameters for %s', async (method, params) => {
    const { client, frames, reply } = connection();
    const result = client.request(method);
    expect(frames[0]).toMatchObject({ method, params });
    reply(0, { ok: true });
    await expect(result).resolves.toEqual({ ok: true });
  });

  it('ignores malformed, unrelated, and wrongly addressed frames', async () => {
    const { client, frames, reply } = connection();
    const result = client.request('Shelly.GetStatus');
    const request = frames[0];
    for (const raw of [
      '{',
      'null',
      '[]',
      'x'.repeat(65537),
      JSON.stringify({
        id: request.id,
        src: 'another-device',
        dst: request.src,
        result: { wrong: true },
      }),
      JSON.stringify({
        id: request.id,
        src: deviceId,
        dst: 'another-client',
        result: { wrong: true },
      }),
      JSON.stringify({
        id: request.id,
        src: deviceId,
        dst: request.src,
        result: {},
        error: { code: 1 },
      }),
      JSON.stringify({ src: deviceId, method: 'NotifyStatus', params: {} }),
    ])
      client.receive(raw);
    reply(0, { valid: true });
    await expect(result).resolves.toEqual({ valid: true });
  });

  it('times out without retrying and ignores a late reply', async () => {
    vi.useFakeTimers();
    const { client, frames, reply } = connection(100);
    const result = expect(client.request('Shelly.GetStatus')).rejects.toThrow(
      'RPC_TIMEOUT',
    );
    await vi.advanceTimersByTimeAsync(100);
    await result;
    reply(0, { late: true });
    expect(frames).toHaveLength(1);
  });

  it('rejects outstanding and future reads when disconnected, without queuing', async () => {
    const { client, frames } = connection();
    const pending = client.request('Shelly.GetStatus');
    client.disconnect();
    await expect(pending).rejects.toThrow('DEVICE_OFFLINE');
    await expect(client.request('Shelly.GetStatus')).rejects.toThrow(
      'DEVICE_OFFLINE',
    );
    expect(frames).toHaveLength(1);
  });

  it('limits concurrent requests and permits another after one finishes', async () => {
    const { client, reply } = connection();
    const pending = Array.from({ length: 8 }, () =>
      client.request('Shelly.GetStatus'),
    );
    await expect(client.request('Shelly.GetStatus')).rejects.toThrow(
      'RPC_BUSY',
    );
    reply(0, {});
    await pending[0];
    const next = client.request('Shelly.GetStatus');
    for (let index = 1; index < 9; index++) reply(index, {});
    await Promise.all([...pending, next]);
  });

  it('reports device errors without exposing device-supplied messages', async () => {
    const { client, frames } = connection();
    const result = client.request('Script.GetStatus');
    client.receive(
      JSON.stringify({
        id: frames[0].id,
        src: deviceId,
        dst: frames[0].src,
        error: { code: -105, message: 'private device data' },
      }),
    );
    await expect(result).rejects.toThrow(/^RPC_ERROR:-105$/);
  });

  it('handles a failed send without leaking the transport error', async () => {
    const client = new ReadonlyShellyRpc(() => {
      throw new Error('secret URL');
    }, deviceId);
    await expect(client.request('Shelly.GetStatus')).rejects.toThrow(
      /^DEVICE_OFFLINE$/,
    );
  });
});
