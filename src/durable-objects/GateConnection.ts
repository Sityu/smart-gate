import { DurableObject } from 'cloudflare:workers';
import { isRecord, ReadonlyShellyRpc } from '../transport/ReadonlyShellyRpc';
import { readMockStatus } from '../transport/readMockStatus';
import { ShellyDeviceAuth } from '../transport/ShellyDeviceAuth';

export class GateConnection extends DurableObject<Env> {
  private readonly clients = new Map<WebSocket, ReadonlyShellyRpc>();
  private readonly candidates = new Map<WebSocket, ShellyDeviceAuth>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const socket of ctx.getWebSockets('mock')) {
      const attachment: unknown = socket.deserializeAttachment();
      if (
        !isRecord(attachment) ||
        attachment.authenticated !== true ||
        attachment.deviceId !== 'shelly1g3-mock'
      )
        socket.close(1008, 'Connection ended');
    }
  }

  private socket() {
    return this.ctx.getWebSockets('mock').find((socket) => {
      const attachment: unknown = socket.deserializeAttachment();
      return (
        socket.readyState === WebSocket.OPEN &&
        isRecord(attachment) &&
        attachment.authenticated === true &&
        attachment.deviceId === 'shelly1g3-mock'
      );
    });
  }

  private client(socket: WebSocket) {
    let client = this.clients.get(socket);
    if (!client) {
      const attachment: unknown = socket.deserializeAttachment();
      if (
        !isRecord(attachment) ||
        attachment.authenticated !== true ||
        attachment.deviceId !== 'shelly1g3-mock'
      )
        throw new Error('DEVICE_OFFLINE');
      client = new ReadonlyShellyRpc(
        (frame) => socket.send(frame),
        attachment.deviceId,
      );
      this.clients.set(socket, client);
    }
    return client;
  }

  // An upgrade is untrusted until the native KVS credential read succeeds.
  fetch(request: Request) {
    if (
      request.method !== 'GET' ||
      new URL(request.url).pathname !== '/devices/mock/connect' ||
      request.headers.get('Upgrade')?.toLowerCase() !== 'websocket'
    )
      return this.error('NOT_FOUND', 404);
    if (this.candidates.size >= 2) return this.error('DEVICE_AUTH_BUSY', 429);
    const pair = new WebSocketPair();
    pair[1].serializeAttachment({
      deviceId: 'shelly1g3-mock',
      authenticated: false,
    });
    this.ctx.acceptWebSocket(pair[1], ['mock']);
    const authentication = new ShellyDeviceAuth(
      (frame) => pair[1].send(frame),
      'shelly1g3-mock',
      this.env.MOCK_DEVICE_TOKEN,
    );
    this.candidates.set(pair[1], authentication);
    // Keeps verification alive until settled; idle authenticated sockets hibernate.
    this.ctx.waitUntil(this.verify(pair[1], authentication));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private async verify(socket: WebSocket, authentication: ShellyDeviceAuth) {
    try {
      await authentication.authenticated;
      if (socket.readyState !== WebSocket.OPEN || this.socket()) {
        this.drop(socket, 1008);
        return;
      }
      socket.serializeAttachment({
        deviceId: 'shelly1g3-mock',
        authenticated: true,
      });
    } catch {
      this.drop(socket, 1008);
    } finally {
      this.candidates.delete(socket);
    }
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

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (
      typeof message !== 'string' ||
      new TextEncoder().encode(message).byteLength > 65536
    ) {
      this.drop(socket);
      return;
    }
    const authentication = this.candidates.get(socket);
    if (authentication) await authentication.receive(message);
    else {
      const attachment: unknown = socket.deserializeAttachment();
      if (!isRecord(attachment) || attachment.authenticated !== true) {
        this.drop(socket, 1008);
        return;
      }
      this.client(socket).receive(message);
    }
  }

  webSocketClose(socket: WebSocket) {
    this.drop(socket);
  }
  webSocketError(socket: WebSocket) {
    this.drop(socket);
  }

  private drop(socket: WebSocket, code = 1000) {
    this.candidates.get(socket)?.disconnect();
    this.candidates.delete(socket);
    this.clients.get(socket)?.disconnect();
    this.clients.delete(socket);
    socket.close(code, 'Connection ended');
  }

  private error(error: string, status: number) {
    return Response.json(
      { error },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
