import { DurableObject } from 'cloudflare:workers';
import { isRecord, ReadonlyShellyRpc } from '../transport/ReadonlyShellyRpc';
import { readMockStatus } from '../transport/readMockStatus';

export class GateConnection extends DurableObject<Env> {
  private readonly clients = new Map<WebSocket, ReadonlyShellyRpc>();

  private socket() {
    return this.ctx
      .getWebSockets('mock')
      .find((socket) => socket.readyState === WebSocket.OPEN);
  }

  private client(socket: WebSocket) {
    let client = this.clients.get(socket);
    if (!client) {
      const attachment: unknown = socket.deserializeAttachment();
      if (!isRecord(attachment) || attachment.deviceId !== 'shelly1g3-mock')
        throw new Error('DEVICE_OFFLINE');
      client = new ReadonlyShellyRpc(
        (frame) => socket.send(frame),
        attachment.deviceId,
      );
      this.clients.set(socket, client);
    }
    return client;
  }

  // Only the authenticated Worker route forwards an upgrade here.
  fetch(request: Request) {
    if (
      request.method !== 'GET' ||
      new URL(request.url).pathname !== '/devices/mock/connect' ||
      request.headers.get('Upgrade')?.toLowerCase() !== 'websocket'
    )
      return this.error('NOT_FOUND', 404);
    if (this.socket()) return this.error('DEVICE_ALREADY_CONNECTED', 409);
    const pair = new WebSocketPair();
    pair[1].serializeAttachment({ deviceId: 'shelly1g3-mock' });
    this.ctx.acceptWebSocket(pair[1], ['mock']);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async status() {
    const socket = this.socket();
    if (!socket) return this.error('DEVICE_OFFLINE', 503);
    try {
      const status = await readMockStatus(this.client(socket));
      return Response.json(status, {
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'RPC_BUSY') return this.error(code, 503);
      this.drop(socket);
      if (code === 'RPC_TIMEOUT') return this.error(code, 504);
      if (code === 'DEVICE_OFFLINE') return this.error(code, 503);
      return this.error('INVALID_DEVICE_STATUS', 502);
    }
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (
      typeof message !== 'string' ||
      new TextEncoder().encode(message).byteLength > 65536
    ) {
      this.drop(socket);
      return;
    }
    this.client(socket).receive(message);
  }

  webSocketClose(socket: WebSocket) {
    this.drop(socket);
  }
  webSocketError(socket: WebSocket) {
    this.drop(socket);
  }

  private drop(socket: WebSocket) {
    this.clients.get(socket)?.disconnect();
    this.clients.delete(socket);
    socket.close(1000, 'Connection ended');
  }

  private error(error: string, status: number) {
    return Response.json(
      { error },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
