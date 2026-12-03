import { describe, expect, it } from 'vitest';
import app from '../src/api/app';

describe('M1 public API', () => {
  it('returns only service health and version without device connectivity', async () => {
    const response = await app.request('/health');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      status: 'ok',
      service: 'smart-gate',
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
    });
  });

  it('prevents clients from caching a stale health response', async () => {
    const response = await app.request('/health');

    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['POST', '/health'],
    ['GET', '/api/v1/gates/home/status'],
    ['POST', '/api/v1/gates/home/trigger'],
    ['POST', '/api/v1/gates/home/pedestrian'],
  ])('does not expose %s %s in M1', async (method, path) => {
    const response = await app.request(path, { method });

    expect(response.status).toBe(404);
  });
});
