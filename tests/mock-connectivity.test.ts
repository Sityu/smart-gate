import { once } from 'node:events';
import { afterAll, beforeAll, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startMockShelly, MOCK_DEVICE_ID } from '../scripts/lib/mock-shelly';
import { ReadonlyShellyRpc } from '../src/transport/ReadonlyShellyRpc';

let mock: Awaited<ReturnType<typeof startMockShelly>>;
beforeAll(async () => {
  mock = await startMockShelly(0);
});
afterAll(async () => {
  await mock?.close();
});

it('reads simulated device telemetry over a real local WebSocket and reconnects with a new session', async () => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const socket = new WebSocket(mock.wsUrl);
    await once(socket, 'open');
    const rpc = new ReadonlyShellyRpc(
      (frame) => socket.send(frame),
      MOCK_DEVICE_ID,
    );
    socket.on('message', (frame) => rpc.receive(frame.toString()));
    socket.on('close', () => rpc.disconnect());
    socket.on('error', () => rpc.disconnect());
    try {
      const [device, status, relay] = await Promise.all([
        rpc.request('Shelly.GetDeviceInfo'),
        rpc.request('Shelly.GetStatus'),
        rpc.request('Switch.GetStatus'),
      ]);
      expect(device.id).toBe(MOCK_DEVICE_ID);
      expect(status).toMatchObject({
        'switch:0': { output: false, temperature: { tC: 24.2 } },
        wifi: { rssi: -67 },
      });
      expect(relay.output).toBe(false);
      await expect(rpc.request('Switch.Set')).rejects.toThrow(
        'METHOD_NOT_ALLOWED',
      );
    } finally {
      const closed = once(socket, 'close');
      socket.close();
      await closed;
    }
    await expect(rpc.request('Shelly.GetStatus')).rejects.toThrow(
      'DEVICE_OFFLINE',
    );
  }
});
