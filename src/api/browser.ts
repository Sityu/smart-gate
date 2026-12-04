import { Hono } from 'hono';
import { authPage } from '../auth/page';
import { getCookie } from 'hono/cookie';
import { bodyLimit } from 'hono/body-limit';
import { tokensMatch, validDeviceToken } from '../transport/deviceToken';
import { isRecord } from '../transport/ReadonlyShellyRpc';
import type { AuthReply } from '../durable-objects/HouseholdAuth';
import { controlEnabled, selectedDevice } from '../device';
import { capabilitiesFor } from '../devices/GateDevice';

export const sessionCookie = '__Host-smartgate_session';
const ceremonyCookie = '__Host-smartgate_ceremony';
export function browserSession(request: Request, env: Env) {
  // Session lookup is shared by /me and the existing status endpoint.
  const token =
    request.headers
      .get('Cookie')
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${sessionCookie}=`))
      ?.slice(sessionCookie.length + 1) ?? '';
  if (new URL(request.url).origin !== env.APP_ORIGIN)
    return Promise.resolve(null);
  return env.HOUSEHOLD_AUTH.getByName('home').session(token);
}
export function createBrowserApi(env: Env) {
  const app = new Hono();
  app.get('/auth', () => authPage());
  app.use('/api/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  const auth = () => env.HOUSEHOLD_AUTH.getByName('home');
  app.use(
    '/api/v1/auth/*',
    bodyLimit({
      maxSize: 32768,
      onError: (c) => c.json({ error: 'BODY_TOO_LARGE' }, 413),
    }),
  );
  app.use(
    '/api/v1/admin/*',
    bodyLimit({
      maxSize: 1024,
      onError: (c) => c.json({ error: 'BODY_TOO_LARGE' }, 413),
    }),
  );
  for (const prefix of ['/api/v1/auth/*', '/api/v1/admin/*', '/api/v1/me'])
    app.use(prefix, async (c, next) => {
      c.header('Cache-Control', 'no-store');
      if (!env.APP_ORIGIN || new URL(c.req.url).origin !== env.APP_ORIGIN)
        return c.json({ error: 'AUTH_NOT_CONFIGURED' }, 503);
      if (c.req.method === 'POST') {
        const origin = c.req.header('Origin');
        const admin = c.req.path.startsWith('/api/v1/admin/');
        if ((!admin || origin) && origin !== env.APP_ORIGIN)
          return c.json({ error: 'ORIGIN_REJECTED' }, 403);
        if (c.req.header('Sec-Fetch-Site') === 'cross-site')
          return c.json({ error: 'ORIGIN_REJECTED' }, 403);
        if (
          c.req.header('Content-Type')?.split(';')[0].trim() !==
          'application/json'
        )
          return c.json({ error: 'JSON_REQUIRED' }, 415);
      }
      await next();
    });
  app.use('/api/v1/admin/*', async (c, next) => {
    const expected = env.AUTH_ADMIN_TOKEN;
    if (!validDeviceToken(expected))
      return c.json({ error: 'AUTH_NOT_CONFIGURED' }, 503);
    const authorization = c.req.header('Authorization') ?? '';
    const provided = authorization.startsWith('Bearer ')
      ? authorization.slice(7)
      : '';
    if (!validDeviceToken(provided) || !(await tokensMatch(provided, expected)))
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    await next();
  });
  app.use('/api/v1/auth/*', async (c, next) => {
    if (
      !(await auth().allowAttempt(c.req.header('CF-Connecting-IP') ?? 'local'))
    ) {
      c.header('Retry-After', '60');
      return c.json({ error: 'RATE_LIMITED' }, 429);
    }
    await next();
  });
  app.get('/api/v1/me', async (c) => {
    const user = await browserSession(c.req.raw, env);
    if (!user) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const mode = selectedDevice(env);
    const permissions =
      mode && controlEnabled(env, mode) && user.canControlGate
        ? ['read', 'control']
        : ['read'];
    if (user.canViewGateDetails) permissions.push('details');
    return c.json({
      user: { id: user.id, email: user.email, name: user.name },
      activeGate:
        mode && user.canReadGate
          ? {
              id: 'main',
              device: mode,
              simulated: mode === 'mock',
              capabilities: capabilitiesFor(mode, controlEnabled(env, mode)),
              permissions,
            }
          : null,
      gates:
        mode && user.canReadGate
          ? [
              {
                id: mode,
                permissions,
              },
            ]
          : [],
    });
  });
  const paths = [
    'register/options',
    'register/verify',
    'login/options',
    'login/verify',
    'logout',
    'profile',
    'admin/invites',
    'admin/revoke',
    'admin/mock-control', // Legacy administration alias.
    'admin/gate-control',
    'admin/gate-details',
  ];
  for (const action of paths) {
    const path = action.startsWith('admin/')
      ? `/api/v1/${action}`
      : `/api/v1/auth/${action}`;
    app.post(path, async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: 'INVALID_JSON' }, 400);
      }
      if (!isRecord(body)) return c.json({ error: 'INVALID_REQUEST' }, 400);
      const ceremony = getCookie(c, ceremonyCookie) ?? '';
      let reply: AuthReply;
      switch (action) {
        case 'admin/gate-details':
          reply = await auth().setGateDetails(body.email, body.enabled);
          break;
        case 'admin/gate-control':
        case 'admin/mock-control':
          reply = await auth().setGateControl(body.email, body.enabled);
          break;
        case 'admin/invites':
          reply = await auth().invite(body.email);
          break;
        case 'admin/revoke':
          reply = await auth().revoke(body.email);
          break;
        case 'register/options':
          if (typeof body.token !== 'string' || !validDeviceToken(body.token))
            return c.json({ error: 'INVITATION_INVALID' }, 403);
          reply = await auth().registrationOptions(body.token);
          break;
        case 'register/verify':
          reply = await auth().register(ceremony, body, body.name);
          break;
        case 'profile':
          reply = await auth().updateProfile(
            getCookie(c, sessionCookie) ?? '',
            body.name,
          );
          break;
        case 'login/options':
          reply = await auth().loginOptions();
          break;
        case 'login/verify':
          reply = await auth().login(ceremony, body);
          break;
        default:
          reply = await auth().logout(getCookie(c, sessionCookie) ?? '');
      }
      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      const set = (name: string, token: string, age: number) =>
        headers.append(
          'Set-Cookie',
          `${name}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`,
        );
      if (reply.ceremony) set(ceremonyCookie, reply.ceremony, 300);
      if (reply.session !== undefined)
        set(sessionCookie, reply.session, reply.session ? 43200 : 0);
      if (action.endsWith('/verify') || action === 'logout')
        set(ceremonyCookie, '', 0);
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers,
      });
    });
  }
  app.onError((_error, c) => c.json({ error: 'AUTH_UNAVAILABLE' }, 503));
  return app;
}
