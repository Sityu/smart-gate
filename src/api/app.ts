import { Hono } from 'hono';
import { version } from '../../package.json';

const app = new Hono();

app.get('/health', (context) => {
  context.header('Cache-Control', 'no-store');
  return context.json({ status: 'ok', service: 'smart-gate', version });
});

export default app;
