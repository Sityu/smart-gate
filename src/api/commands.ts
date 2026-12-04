import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { isRecord } from '../transport/ReadonlyShellyRpc';
import type { CommandGateway, CommandIntent } from '../commands';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function createCommandApi(gateway: CommandGateway) {
  type User = NonNullable<Awaited<ReturnType<CommandGateway['session']>>>;
  const app = new Hono<{ Variables: { user: User } }>();
  const gatePaths = (gateway.gateIds ?? ['mock']).map(
    (id) => `/api/v1/gates/${id}`,
  );
  for (const path of [
    ...gatePaths.flatMap((path) =>
      ['trigger', 'stop', 'pedestrian', 'history', 'openings'].map(
        (action) => `${path}/${action}`,
      ),
    ),
    '/api/v1/commands/:id',
  ]) {
    app.use(
      path,
      bodyLimit({
        maxSize: 1024,
        onError: (c) => c.json({ error: 'BODY_TOO_LARGE' }, 413),
      }),
    );
    app.use(path, async (c, next) => {
      c.header('Cache-Control', 'no-store');
      if (new URL(c.req.url).search)
        return c.json({ error: 'QUERY_NOT_ALLOWED' }, 400);
      const user = await gateway.session(c.req.raw);
      if (!user) return c.json({ error: 'UNAUTHORIZED' }, 401);
      if (c.req.method === 'POST' && gateway.controlEnabled === false)
        return c.json({ error: 'CONTROL_DISABLED' }, 403);
      if (
        !user.canReadGate ||
        (c.req.method === 'POST' && !user.canControlGate)
      )
        return c.json({ error: 'FORBIDDEN' }, 403);
      if (
        c.req.method === 'GET' &&
        /\/(history|openings)$/.test(c.req.path) &&
        !user.canViewGateDetails
      )
        return c.json({ error: 'FORBIDDEN' }, 403);
      c.set('user', user);
      await next();
    });
  }
  app.get('/api/v1/commands/:id', async (c) => {
    if (!uuid.test(c.req.param('id')))
      return c.json({ error: 'NOT_FOUND' }, 404);
    const command = await gateway.command(c.req.param('id'));
    const user = c.get('user');
    return command && (user.canViewGateDetails || command.actor.id === user.id)
      ? c.json({ command })
      : c.json({ error: 'NOT_FOUND' }, 404);
  });
  for (const path of gatePaths) {
    app.get(`${path}/history`, async (c) =>
      c.json({ commands: await gateway.history() }),
    );
    app.get(`${path}/openings`, async (c) =>
      c.json({ openings: await gateway.openings() }),
    );
    for (const action of ['trigger', 'stop', 'pedestrian'])
      app.post(`${path}/${action}`, async (c) => {
        if (
          c.req.header('Origin') !== gateway.origin ||
          c.req.header('Sec-Fetch-Site') === 'cross-site'
        )
          return c.json({ error: 'ORIGIN_REJECTED' }, 403);
        if (
          c.req.header('Content-Type')?.split(';')[0].trim() !==
          'application/json'
        )
          return c.json({ error: 'JSON_REQUIRED' }, 415);
        if (!(await gateway.configured()))
          return c.json({ error: 'MOCK_NOT_CONFIGURED' }, 503);
        const key = c.req.header('Idempotency-Key') ?? '';
        if (!uuid.test(key))
          return c.json({ error: 'IDEMPOTENCY_KEY_REQUIRED' }, 400);
        let body: unknown;
        try {
          body = await c.req.json();
        } catch {
          return c.json({ error: 'INVALID_JSON' }, 400);
        }
        if (
          !isRecord(body) ||
          typeof body.expiresAt !== 'string' ||
          !Number.isFinite(Date.parse(body.expiresAt))
        )
          return c.json({ error: 'INVALID_REQUEST' }, 400);
        const expiry = Date.parse(body.expiresAt);
        if (
          new Date(expiry).toISOString() !== body.expiresAt ||
          expiry > Date.now() + 30000
        )
          return c.json({ error: 'INVALID_EXPIRY' }, 400);
        const intent = action === 'trigger' ? body.intent : action;
        const allowedKeys =
          action === 'trigger' ? ['intent', 'expiresAt'] : ['expiresAt'];
        if (
          Object.keys(body).some((key) => !allowedKeys.includes(key)) ||
          !['full_open', 'stop', 'pedestrian'].includes(String(intent)) ||
          (action === 'trigger' && intent !== 'full_open' && intent !== 'stop')
        )
          return c.json({ error: 'INVALID_REQUEST' }, 400);
        const user = c.get('user');
        const reply = await gateway.submit({
          actor: { id: user.id, email: user.email },
          key: key.toLowerCase(),
          intent: intent as CommandIntent,
          expiresAt: body.expiresAt,
        });
        if (reply.body.command)
          c.header('Location', `/api/v1/commands/${reply.body.command.id}`);
        return c.json(reply.body, reply.status as ContentfulStatusCode);
      });
  }
  app.onError((_error, c) => c.json({ error: 'COMMAND_UNAVAILABLE' }, 503));
  return app;
}
