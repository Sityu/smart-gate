import { Hono } from 'hono';

export type MockGateway = {
  deviceToken?: string;
  readerToken?: string;
  connect: (request: Request) => Promise<Response>;
  readStatus: () => Promise<Response>;
};

// Standard Web Crypto HMAC verification avoids timing-sensitive string equality
// and works without provider-specific APIs. Tokens are random 256-bit hex values.
async function tokensMatch(provided: string, expected: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(expected),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(provided),
  );
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(expected));
}

export function createMockApi(gateway: MockGateway) {
  const app = new Hono();
  for (const [path, role] of [
    ['/devices/mock/connect', 'device'],
    ['/api/v1/gates/mock/status', 'reader'],
  ] as const) {
    app.get(path, async (context) => {
      context.header('Cache-Control', 'no-store');
      const { deviceToken, readerToken } = gateway;
      const validToken = (value?: string): value is string =>
        !!value && /^[a-f0-9]{64}$/.test(value);
      if (
        !validToken(deviceToken) ||
        !validToken(readerToken) ||
        (await tokensMatch(deviceToken, readerToken))
      )
        return context.json({ error: 'MOCK_NOT_CONFIGURED' }, 503);
      const expected = role === 'device' ? deviceToken : readerToken;
      const authorization = context.req.header('Authorization') ?? '';
      const provided = authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : '';
      if (!validToken(provided) || !(await tokensMatch(provided, expected))) {
        context.header('WWW-Authenticate', 'Bearer');
        return context.json({ error: 'UNAUTHORIZED' }, 401);
      }
      if (new URL(context.req.url).search)
        return context.json({ error: 'QUERY_NOT_ALLOWED' }, 400);
      if (role === 'device') {
        if (context.req.header('Upgrade')?.toLowerCase() !== 'websocket')
          return context.json({ error: 'WEBSOCKET_REQUIRED' }, 426);
        return gateway.connect(context.req.raw);
      }
      return gateway.readStatus();
    });
  }
  return app;
}
