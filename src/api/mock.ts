import { Hono } from 'hono';
import { tokensMatch, validDeviceToken } from '../transport/deviceToken';
import type { SessionUser } from '../durable-objects/HouseholdAuth';

export type MockGateway = {
  session?: (request: Request) => Promise<SessionUser | null>;
  deviceToken?: string;
  readerToken?: string;
  connect: (request: Request) => Promise<Response>;
  readStatus: () => Promise<Response>;
  lastTrigger?: () => Promise<{
    at: string;
    by: { name: string | null; email: string };
  } | null>;
};

export function createMockApi(gateway: MockGateway) {
  const app = new Hono();
  for (const [path, role] of [
    ['/devices/mock/connect', 'device'],
    ['/api/v1/gates/mock/status', 'reader'],
  ] as const) {
    app.get(path, async (context) => {
      context.header('Cache-Control', 'no-store');
      const { deviceToken, readerToken } = gateway;
      if (
        !validDeviceToken(deviceToken) ||
        !validDeviceToken(readerToken) ||
        (await tokensMatch(deviceToken, readerToken))
      )
        return context.json({ error: 'MOCK_NOT_CONFIGURED' }, 503);
      if (new URL(context.req.url).search)
        return context.json({ error: 'QUERY_NOT_ALLOWED' }, 400);
      if (role === 'device') {
        if (context.req.header('Upgrade')?.toLowerCase() !== 'websocket')
          return context.json({ error: 'WEBSOCKET_REQUIRED' }, 426);
        return gateway.connect(context.req.raw);
      }
      const authorization = context.req.header('Authorization') ?? '';
      if (!authorization && gateway.session) {
        const user = await gateway.session(context.req.raw);
        if (user) {
          if (!user.canReadMock)
            return context.json({ error: 'FORBIDDEN' }, 403);
          const response = await gateway.readStatus();
          if (!response.ok) return response;
          const status = await response.json<Record<string, unknown>>();
          const trigger = await gateway.lastTrigger?.();
          return context.json({
            ...status,
            lastTriggeredAt: trigger?.at ?? null,
            lastTriggeredBy: trigger?.by ?? null,
          });
        }
      }
      const provided = authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : '';
      if (
        !validDeviceToken(provided) ||
        !(await tokensMatch(provided, readerToken))
      ) {
        context.header('WWW-Authenticate', 'Bearer');
        return context.json({ error: 'UNAUTHORIZED' }, 401);
      }
      return gateway.readStatus();
    });
  }
  return app;
}
