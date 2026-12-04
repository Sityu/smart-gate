import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { expect, it } from 'vitest';
import { startCloudMock } from '../scripts/lib/cloud-mock';

it('authenticates outbound, limits writes to the fixed pulse, and reconnects after interruption', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected TCP address');
  const connected = once(server, 'connection');
  const mock = startCloudMock(
    `ws://127.0.0.1:${address.port}/devices/mock/connect`,
    'c'.repeat(64),
  );
  try {
    const [socket, request] = await connected;
    expect(request.headers.authorization).toBeUndefined();
    let reply = once(socket, 'message');
    socket.send(
      JSON.stringify({
        id: 'auth1',
        src: 'backend',
        method: 'KVS.Get',
        params: { key: 'smartgate_auth' },
      }),
    );
    expect(JSON.parse(String((await reply)[0]))).toEqual({
      id: 'auth1',
      src: 'shelly1g3-mock',
      dst: 'backend',
      result: { value: 'c'.repeat(64), etag: 'mock-auth' },
    });
    reply = once(socket, 'message');
    socket.send(
      JSON.stringify({
        id: 'private-key',
        src: 'backend',
        method: 'KVS.Get',
        params: { key: 'another_key' },
      }),
    );
    expect(JSON.parse(String((await reply)[0]))).toMatchObject({
      id: 'private-key',
      error: { code: -103 },
    });
    reply = once(socket, 'message');
    socket.send(
      JSON.stringify({
        id: 'read1',
        src: 'backend',
        method: 'Shelly.GetStatus',
        params: {},
      }),
    );
    expect(JSON.parse(String((await reply)[0]))).toMatchObject({
      id: 'read1',
      src: 'shelly1g3-mock',
      dst: 'backend',
      result: { 'switch:0': { output: false, temperature: { tC: 24.2 } } },
    });
    reply = once(socket, 'message');
    socket.send(
      JSON.stringify({
        id: 'write1',
        src: 'backend',
        method: 'Switch.Set',
        params: { id: 0, on: true },
      }),
    );
    expect(JSON.parse(String((await reply)[0]))).toMatchObject({
      id: 'write1',
      error: { code: -103 },
    });
    const rpc = async (method: string, params: Record<string, unknown>) => {
      const received = once(socket, 'message');
      socket.send(
        JSON.stringify({
          id: crypto.randomUUID(),
          src: 'backend',
          method,
          params,
        }),
      );
      return JSON.parse(String((await received)[0]));
    };
    expect(
      await rpc('Switch.Set', { id: 0, on: true, toggle_after: 0.5 }),
    ).toMatchObject({ result: { was_on: false } });
    expect(await rpc('Switch.GetStatus', { id: 0 })).toMatchObject({
      result: { output: true },
    });
    expect(await rpc('Shelly.GetStatus', {})).toMatchObject({
      result: { 'switch:0': { output: true } },
    });
    await expect
      .poll(
        async () => (await rpc('Switch.GetStatus', { id: 0 })).result.output,
      )
      .toBe(false);
    expect(
      await rpc('Switch.Set', { id: 0, on: true, toggle_after: 50 }),
    ).toMatchObject({ error: { code: -103 } });
    expect(
      await rpc('Switch.Set', { id: 1, on: true, toggle_after: 0.5 }),
    ).toMatchObject({ error: { code: -103 } });
    expect(await rpc('Mock.Pedestrian', {})).toMatchObject({
      result: { accepted: true, delay_ms: 8000 },
    });
    expect(await rpc('Switch.GetStatus', { id: 0 })).toMatchObject({
      result: { output: true },
    });
    expect(await rpc('Mock.Pedestrian', {})).toMatchObject({
      error: { code: -104 },
    });
    expect(await rpc('Mock.Pedestrian', { delay_ms: 1 })).toMatchObject({
      error: { code: -103 },
    });
    // STOP uses the identical pulse RPC and cancels the simulator's pending second pulse.
    expect(
      await rpc('Switch.Set', { id: 0, on: true, toggle_after: 0.5 }),
    ).toMatchObject({ result: { was_on: true } });
    const reconnected = once(server, 'connection');
    socket.terminate();
    const [replacement] = await reconnected;
    expect(replacement).not.toBe(socket);
  } finally {
    mock.stop();
    for (const socket of server.clients) socket.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it('refuses cleartext remote URLs before sending a credential', () => {
  expect(() =>
    startCloudMock('ws://example.com/devices/mock/connect', 'c'.repeat(64)),
  ).toThrow('INVALID_MOCK_URL');
});
