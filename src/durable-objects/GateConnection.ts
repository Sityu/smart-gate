import { DurableObject } from 'cloudflare:workers';
import { isRecord } from '../transport/ReadonlyShellyRpc';
import { capabilitiesFor, type GateDevice } from '../devices/GateDevice';
import { MockGateDevice } from '../devices/MockGateDevice';
import { ShellyGateDevice } from '../devices/ShellyGateDevice';
import {
  controlEnabled,
  deviceConfigured,
  deviceIdentity,
  deviceToken,
  selectedDevice,
  type DeviceMode,
} from '../device';
import { ShellyDeviceAuth } from '../transport/ShellyDeviceAuth';
import { CommandJournal } from './CommandJournal';
import type { CommandInput } from '../commands';

export class GateConnection extends DurableObject<Env> {
  private readonly clients = new Map<WebSocket, GateDevice>();
  private readonly candidates = new Map<WebSocket, ShellyDeviceAuth>();
  private readonly journal: CommandJournal;
  private readonly mode: DeviceMode;
  private readonly deviceId: string;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.mode = ctx.id.equals(env.GATE_CONNECTION.idFromName('shelly'))
      ? 'shelly'
      : 'mock';
    if (!ctx.id.equals(env.GATE_CONNECTION.idFromName(this.mode)))
      throw new Error('UNKNOWN_DEVICE');
    this.deviceId = deviceIdentity(env, this.mode);
    this.journal = new CommandJournal(ctx.storage.sql, this.mode);
    for (const socket of ctx.getWebSockets()) {
      const attachment: unknown = socket.deserializeAttachment();
      if (
        !isRecord(attachment) ||
        attachment.authenticated !== true ||
        attachment.deviceId !== this.deviceId ||
        selectedDevice(env) !== this.mode
      )
        socket.close(1008, 'Connection ended');
    }
  }

  private socket() {
    if (selectedDevice(this.env) !== this.mode) return undefined;
    return this.ctx.getWebSockets(this.mode).find((socket) => {
      const attachment: unknown = socket.deserializeAttachment();
      return (
        socket.readyState === WebSocket.OPEN &&
        isRecord(attachment) &&
        attachment.authenticated === true &&
        attachment.deviceId === this.deviceId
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
        attachment.deviceId !== this.deviceId
      )
        throw new Error('DEVICE_OFFLINE');
      const send = (frame: string) => socket.send(frame);
      client =
        this.mode === 'mock'
          ? new MockGateDevice(send)
          : new ShellyGateDevice(
              send,
              this.deviceId,
              'shelly',
              controlEnabled(this.env, this.mode),
            );
      this.clients.set(socket, client);
    }
    return client;
  }

  // An upgrade is untrusted until the native KVS credential read succeeds.
  async fetch(request: Request) {
    if (
      request.method !== 'GET' ||
      new URL(request.url).pathname !== `/devices/${this.mode}/connect` ||
      selectedDevice(this.env) !== this.mode ||
      request.headers.get('Upgrade')?.toLowerCase() !== 'websocket'
    )
      return this.error('NOT_FOUND', 404);
    if (!(await deviceConfigured(this.env, this.mode)))
      return this.error('DEVICE_NOT_CONFIGURED', 503);
    if (this.candidates.size >= 2) return this.error('DEVICE_AUTH_BUSY', 429);
    const pair = new WebSocketPair();
    pair[1].serializeAttachment({
      deviceId: this.deviceId,
      authenticated: false,
    });
    this.ctx.acceptWebSocket(pair[1], [this.mode]);
    const authentication = new ShellyDeviceAuth(
      (frame) => pair[1].send(frame),
      this.deviceId,
      deviceToken(this.env, this.mode)!,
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
        deviceId: this.deviceId,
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
      const status = await this.client(socket).readStatus();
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
    // Apply the deployment guard to internal callers as well as HTTP requests.
    if (!controlEnabled(this.env, this.mode))
      return { status: 403, body: { error: 'CONTROL_DISABLED' } };
    const socket = this.socket();
    const capabilities = capabilitiesFor(
      this.mode,
      controlEnabled(this.env, this.mode),
    );
    const unsupported =
      input.intent === 'pedestrian' && !capabilities.partialOpening;
    const reply = this.journal.admit(
      input,
      !!socket,
      unsupported ? 'PEDESTRIAN_NOT_SUPPORTED' : undefined,
    );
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
      await this.client(socket).preflight(input.intent);
      if (
        !(await this.env.HOUSEHOLD_AUTH.getByName('home').canControlGate(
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
      dispatched = true;
      await this.client(socket).execute(input.intent);
      this.journal.transition(id, 'acknowledged');
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (!dispatched && code === 'RELAY_ACTIVE') {
        this.journal.transition(id, 'rejected', 'RELAY_ACTIVE');
        return;
      }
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
