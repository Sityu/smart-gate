import { Hono } from 'hono';
import { version } from '../../package.json';
import { createGateApi } from './gate';
import type { GateGateway } from './gate';

export function createApp(gate?: GateGateway) {
  const app = new Hono();

  app.get('/health', (context) => {
    context.header('Cache-Control', 'no-store');
    return context.json({ status: 'ok', service: 'smart-gate', version });
  });
  if (gate) app.route('/', createGateApi(gate));
  return app;
}

export default createApp();
