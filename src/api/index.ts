import { createApp } from './app';
import { createBrowserApi, browserSession } from './browser';
import { createCommandApi } from './commands';
import { controlEnabled, deviceConfigured, selectedDevice } from '../device';
export { HouseholdAuth } from '../durable-objects/HouseholdAuth';
export { GateConnection } from '../durable-objects/GateConnection';

export default {
  fetch(request, env) {
    const selected = selectedDevice(env);
    if (
      !selected &&
      /^\/(devices\/|api\/v1\/(gates\/|commands\/))/.test(
        new URL(request.url).pathname,
      )
    )
      return Response.json(
        { error: 'DEVICE_NOT_CONFIGURED' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    const mode = selected ?? 'mock';
    const gateIds = ['main', mode];
    const connection = () => env.GATE_CONNECTION.getByName(mode);
    const configured = () => deviceConfigured(env, mode);
    const app = createApp({
      gateIds,
      devicePath: `/devices/${mode}/connect`,
      configured,
      allowReaderToken: mode === 'mock',
      session: (request) => browserSession(request, env),
      deviceToken: env.MOCK_DEVICE_TOKEN,
      readerToken: env.MOCK_READER_TOKEN,
      connect: (request) => connection().fetch(request),
      readStatus: () => connection().status(),
      lastTrigger: async () => {
        const trigger = await connection().lastTrigger();
        if (!trigger) return null;
        return {
          at: trigger.at,
          by: {
            name: await env.HOUSEHOLD_AUTH.getByName('home').nameForUser(
              trigger.userId,
            ),
            email: trigger.email,
          },
        };
      },
    });
    app.route('/', createBrowserApi(env));
    app.route(
      '/',
      createCommandApi({
        gateIds,
        controlEnabled: controlEnabled(env, mode),
        origin: env.APP_ORIGIN,
        session: (request) => browserSession(request, env),
        configured,
        submit: (input) => connection().submit(input),
        command: (id) => connection().command(id),
        history: () => connection().history(),
        openings: async () => {
          const openings = await connection().openings();
          const names = new Map(
            await Promise.all(
              [...new Set(openings.map((opening) => opening.userId))].map(
                async (id) =>
                  [
                    id,
                    await env.HOUSEHOLD_AUTH.getByName('home').nameForUser(id),
                  ] as const,
              ),
            ),
          );
          return openings.map(({ id, at, intent, userId, email }) => ({
            id,
            at,
            intent,
            by: { name: names.get(userId) ?? null, email },
          }));
        },
      }),
    );
    return app.fetch(request);
  },
} satisfies ExportedHandler<Env>;
