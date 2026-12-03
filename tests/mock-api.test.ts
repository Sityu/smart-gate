import { expect, it } from 'vitest';
import { createApp } from '../src/api/app';

const deviceToken = 'a'.repeat(64);
const readerToken = 'b'.repeat(64);
const unused = async () => {
  throw new Error('Must not reach transport');
};

it.each([
  {},
  { deviceToken },
  { deviceToken, readerToken: deviceToken },
  { deviceToken: 'short', readerToken },
])(
  'fails closed with incomplete or shared credentials',
  async (credentials) => {
    const app = createApp({
      ...credentials,
      connect: unused,
      readStatus: unused,
    });
    const response = await app.request('/api/v1/gates/mock/status', {
      headers: { Authorization: `Bearer ${readerToken}` },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'MOCK_NOT_CONFIGURED' });
  },
);

it('rejects query parameters instead of using URL credentials', async () => {
  const app = createApp({
    deviceToken,
    readerToken,
    connect: unused,
    readStatus: unused,
  });
  const response = await app.request('/devices/mock/connect?token=redacted', {
    headers: { Authorization: `Bearer ${deviceToken}`, Upgrade: 'websocket' },
  });
  expect(response.status).toBe(400);
});

it('requires a WebSocket upgrade for an authenticated device', async () => {
  const app = createApp({
    deviceToken,
    readerToken,
    connect: unused,
    readStatus: unused,
  });
  expect(
    (
      await app.request('/devices/mock/connect', {
        headers: { Authorization: `Bearer ${deviceToken}` },
      })
    ).status,
  ).toBe(426);
});
