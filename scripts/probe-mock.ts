import { once } from 'node:events';
import WebSocket from 'ws';
import { ReadonlyShellyRpc } from '../src/transport/ReadonlyShellyRpc';
import { MOCK_DEVICE_ID } from './lib/mock-shelly';

const socket = new WebSocket('ws://127.0.0.1:8788/rpc', {
  handshakeTimeout: 3000,
});
let rpc: ReadonlyShellyRpc | undefined;
try {
  await once(socket, 'open');
  rpc = new ReadonlyShellyRpc((frame) => socket.send(frame), MOCK_DEVICE_ID);
  socket.on('message', (frame) => rpc?.receive(frame.toString()));
  socket.on('close', () => rpc?.disconnect());
  socket.on('error', () => rpc?.disconnect());
  const started = performance.now();
  const [device, status] = await Promise.all([
    rpc.request('Shelly.GetDeviceInfo'),
    rpc.request('Shelly.GetStatus'),
  ]);
  console.log(
    JSON.stringify(
      {
        simulated: true,
        device,
        status,
        gatePosition: 'unknown',
        roundTripMs: Math.round(performance.now() - started),
      },
      null,
      2,
    ),
  );
} catch {
  console.error('Mock probe failed. Start npm run mock:shelly first.');
  process.exitCode = 1;
} finally {
  rpc?.disconnect();
  socket.terminate();
}
