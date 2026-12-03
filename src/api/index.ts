import { createApp } from './app';
import { createBrowserApi, browserSession } from './browser';
import { createCommandApi } from './commands';
import { validDeviceToken, tokensMatch } from '../transport/deviceToken';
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
      lastTriggeredAt: () => connection().lastTriggeredAt(),
    });
    app.route('/', createBrowserApi(env));
    app.route(
      '/',
      createCommandApi({
        origin: env.APP_ORIGIN,
        session: (request) => browserSession(request, env),
        configured: async () =>
          validDeviceToken(env.MOCK_DEVICE_TOKEN) &&
          validDeviceToken(env.MOCK_READER_TOKEN) &&
          !(await tokensMatch(env.MOCK_DEVICE_TOKEN, env.MOCK_READER_TOKEN)),
        submit: (input) => connection().submit(input),
        command: (id) => connection().command(id),
        history: () => connection().history(),
      }),
    );
    return app.fetch(request);
  },
} satisfies ExportedHandler<Env>;
