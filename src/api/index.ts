import { createApp } from './app';
import { createBrowserApi, browserSession } from './browser';
export { HouseholdAuth } from '../durable-objects/HouseholdAuth';
export { GateConnection } from '../durable-objects/GateConnection';

export default {
  fetch(request, env) {
    // Fixed mock identity; no route to the physical home gate is registered.
    const connection = () => env.GATE_CONNECTION.getByName('mock');
    const app = createApp({
      session: (request) => browserSession(request, env),
      deviceToken: env.MOCK_DEVICE_TOKEN,
      readerToken: env.MOCK_READER_TOKEN,
      connect: (request) => connection().fetch(request),
      readStatus: () => connection().status(),
    });
    app.route('/', createBrowserApi(env));
    return app.fetch(request);
  },
} satisfies ExportedHandler<Env>;
