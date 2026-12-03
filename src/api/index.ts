import { createApp } from './app';
export { GateConnection } from '../durable-objects/GateConnection';

export default {
  fetch(request, env) {
    // Fixed mock identity; no route to the physical home gate is registered.
    const connection = () => env.GATE_CONNECTION.getByName('mock');
    return createApp({
      deviceToken: env.MOCK_DEVICE_TOKEN,
      readerToken: env.MOCK_READER_TOKEN,
      connect: (request) => connection().fetch(request),
      readStatus: () => connection().status(),
    }).fetch(request);
  },
} satisfies ExportedHandler<Env>;
