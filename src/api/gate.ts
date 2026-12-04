import { Hono } from 'hono';
import { tokensMatch, validDeviceToken } from '../transport/deviceToken';
import type { SessionUser } from '../durable-objects/HouseholdAuth';

export type GateGateway = {
  gateIds?: string[];
  devicePath?: string;
  configured?: () => Promise<boolean>;
  allowReaderToken?: boolean;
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

export function createGateApi(gateway: GateGateway) {
  const app = new Hono();
  for (const [path, role] of [
    [gateway.devicePath ?? '/devices/mock/connect', 'device'],
    ...(gateway.gateIds ?? ['mock']).map((id) => [
      `/api/v1/gates/${id}/status`,
      'reader',
    ]),
  ] as const) {
    app.get(path, async (context) => {
      context.header('Cache-Control', 'no-store');
      const { deviceToken, readerToken } = gateway;
      const configured = gateway.configured
        ? await gateway.configured()
        : validDeviceToken(deviceToken) &&
          validDeviceToken(readerToken) &&
          !(await tokensMatch(deviceToken, readerToken));
      if (!configured)
        return context.json(
          {
            error:
              gateway.allowReaderToken === false
                ? 'DEVICE_NOT_CONFIGURED'
                : 'MOCK_NOT_CONFIGURED',
          },
          503,
        );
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
          if (!user.canReadGate)
            return context.json({ error: 'FORBIDDEN' }, 403);
          const response = await gateway.readStatus();
          if (!response.ok) return response;
          const status = await response.json<Record<string, unknown>>();
          const trigger = user.canViewGateDetails
            ? await gateway.lastTrigger?.()
            : null;
          return context.json({
            ...status,
            temperature: user.canViewGateDetails ? status.temperature : null,
            wifiRssi: user.canViewGateDetails ? status.wifiRssi : null,
            lastTriggeredAt: trigger?.at ?? null,
            lastTriggeredBy: trigger?.by ?? null,
          });
        }
      }
      const provided = authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : '';
      if (
        gateway.allowReaderToken === false ||
        !validDeviceToken(readerToken) ||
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
