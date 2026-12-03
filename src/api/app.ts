import { Hono } from 'hono';
import { version } from '../../package.json';
import { createMockApi } from './mock';
import type { MockGateway } from './mock';

export function createApp(mock?: MockGateway) {
  const app = new Hono();

  app.get('/health', (context) => {
    context.header('Cache-Control', 'no-store');
    return context.json({ status: 'ok', service: 'smart-gate', version });
  });
  if (mock) app.route('/', createMockApi(mock));
  return app;
}

export default createApp();
