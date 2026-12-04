import { DurableObject } from 'cloudflare:workers';
import { isRecord, ReadonlyShellyRpc } from '../transport/ReadonlyShellyRpc';
import { readMockStatus } from '../transport/readMockStatus';
import { ShellyDeviceAuth } from '../transport/ShellyDeviceAuth';
import { MockPulseRpc } from '../transport/MockPulseRpc';
import { CommandJournal } from './CommandJournal';
import type { CommandInput } from '../commands';

export class GateConnection extends DurableObject<Env> {
  private readonly clients = new Map<WebSocket, ReadonlyShellyRpc>();
  private readonly candidates = new Map<WebSocket, ShellyDeviceAuth>();
  private readonly pulses = new Map<WebSocket, MockPulseRpc>();
  private readonly journal: CommandJournal;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.journal = new CommandJournal(ctx.storage.sql);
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

  command(id: string) {
    const row = this.journal.get(id);
    return row ? this.journal.view(row) : null;
  }
  history() {
    return this.journal.history();
  }
  lastTrigger() {
    return this.journal.lastTrigger();
  }
  openings() {
    return this.journal.openings();
  }
  async submit(input: CommandInput) {
    const socket = this.socket();
    const reply = this.journal.admit(input, !!socket);
    if (
      reply.status === 202 &&
      reply.body.command &&
      !reply.body.duplicate &&
      socket
    ) {
      const id = reply.body.command.id;
      const execution = this.execute(id, input, socket);
      // Keep tracking if the browser disconnects, but return the actual outcome
      // on this request when it stays connected. No polling delay on the normal path.
      this.ctx.waitUntil(execution);
      await execution;
      return {
        status: 200,
        body: { command: this.command(id)!, duplicate: false },
      };
    }
    return reply;
  }
  private async execute(id: string, input: CommandInput, socket: WebSocket) {
    let dispatched = false;
    const validConnection = () => {
      if (Date.parse(input.expiresAt) <= Date.now()) {
        this.journal.transition(id, 'expired', 'COMMAND_EXPIRED');
        return false;
      }
      if (this.socket() !== socket) {
        this.journal.transition(id, 'rejected', 'DEVICE_OFFLINE');
        return false;
      }
      return true;
    };
    try {
      const status = await this.client(socket).request('Switch.GetStatus');
      if (status.id !== 0 || typeof status.output !== 'boolean')
        throw new Error('INVALID_DEVICE_STATUS');
      if (status.output) {
        this.journal.transition(id, 'rejected', 'RELAY_ACTIVE');
        return;
      }
      if (
        !(await this.env.HOUSEHOLD_AUTH.getByName('home').canControlMock(
          input.actor.id,
        ))
      ) {
        this.journal.transition(id, 'rejected', 'CONTROL_REVOKED');
        return;
      }
      if (!validConnection()) return;
      this.journal.transition(id, 'dispatching');
      // Persist uncertainty BEFORE the network side effect. Never retry this operation.
      await this.ctx.storage.sync();
      if (!validConnection()) return;
      let pulse = this.pulses.get(socket);
      if (!pulse) {
        pulse = new MockPulseRpc((frame) => socket.send(frame));
        this.pulses.set(socket, pulse);
      }
      dispatched = true;
      await pulse.pulse();
      this.journal.transition(id, 'acknowledged');
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (dispatched) {
        const rejected = code === 'DEVICE_REJECTED';
        this.journal.transition(
          id,
          rejected ? 'failed' : 'unknown',
          rejected ? code : 'ACKNOWLEDGEMENT_UNCERTAIN',
        );
        if (!rejected) this.drop(socket);
      } else {
        this.journal.transition(id, 'failed', 'PREFLIGHT_FAILED');
        if (code !== 'RPC_BUSY') this.drop(socket);
      }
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
      this.pulses.get(socket)?.receive(message);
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
    this.pulses.get(socket)?.disconnect();
    this.pulses.delete(socket);
    socket.close(code, 'Connection ended');
  }

  private error(error: string, status: number) {
    return Response.json(
      { error },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
