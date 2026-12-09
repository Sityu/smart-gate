import type { GateTelemetry } from './demo';

export type Session = {
  user: { id: string; name: string | null; email: string };
  gates: { id: string; permissions: string[] }[];
  activeGate: ActiveGate | null;
};
export type ActiveGate = {
  id: 'main';
  device: 'mock' | 'shelly';
  simulated: boolean;
  permissions: string[];
  capabilities: {
    fullOpening: boolean;
    stop: boolean;
    partialOpening: boolean;
  };
};
export type LastOpener = { name: string | null; email: string };
export type OpeningEntry = {
  id: string;
  at: string;
  by: LastOpener;
  // Optional while older backend responses do not include the trigger type.
  intent?: 'full_open' | 'pedestrian';
};
export type LiveStatus = GateTelemetry & {
  lastTriggeredAt: string | null;
  lastTriggeredBy?: LastOpener | null;
};

export type CommandIntent = 'full_open' | 'stop' | 'pedestrian';
export type CommandResult = {
  id: string;
  intent: CommandIntent;
  state:
    | 'accepted'
    | 'dispatching'
    | 'acknowledged'
    | 'rejected'
    | 'expired'
    | 'failed'
    | 'unknown';
  reason: string | null;
  acknowledgedAt: string | null;
};
export type CommandRequest = {
  userId: string;
  device: ActiveGate['device'];
  key: string;
  intent: CommandIntent;
  expiresAt: string;
};
export const isPending = (command: CommandResult) =>
  command.state === 'accepted' || command.state === 'dispatching';

export async function requestCommand(
  request: CommandRequest,
  signal: AbortSignal,
  id?: string,
): Promise<CommandResult> {
  const response = await fetch(
    id
      ? `/api/v1/commands/${encodeURIComponent(id)}`
      : `/api/v1/gates/main/${request.intent === 'full_open' ? 'trigger' : request.intent}`,
    {
      method: id ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: id
        ? { Accept: 'application/json' }
        : {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'Idempotency-Key': request.key,
          },
      body: id
        ? undefined
        : JSON.stringify(
            request.intent !== 'full_open'
              ? { expiresAt: request.expiresAt }
              : { intent: request.intent, expiresAt: request.expiresAt },
          ),
    },
  );
  const body: unknown = await response.json();
  // Tracked rejections (409/410/503) carry a command, not an error envelope.
  const command = record(body) ? body.command : undefined;
  if (
    record(command) &&
    (command.gateId !== request.device ||
      command.simulated !== (request.device === 'mock'))
  )
    throw new ApiError(502, 'SOURCE_MISMATCH');
  if (
    record(command) &&
    typeof command.id === 'string' &&
    /^[a-f0-9-]{36}$/i.test(command.id) &&
    (!id || command.id === id) &&
    command.gateId === request.device &&
    command.simulated === (request.device === 'mock') &&
    command.intent === request.intent &&
    command.physicalOutcome === 'unknown' &&
    [
      'accepted',
      'dispatching',
      'acknowledged',
      'rejected',
      'expired',
      'failed',
      'unknown',
    ].includes(String(command.state)) &&
    (command.reason === null || typeof command.reason === 'string') &&
    (command.acknowledgedAt === null || validDate(command.acknowledgedAt))
  ) {
    return {
      id: command.id,
      intent: request.intent,
      state: command.state as CommandResult['state'],
      reason: command.reason as string | null,
      acknowledgedAt: command.acknowledgedAt as string | null,
    };
  }
  throw new ApiError(
    response.ok ? 502 : response.status,
    record(body) && typeof body.error === 'string'
      ? body.error
      : 'INVALID_RESPONSE',
  );
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
export async function signOut(signal: AbortSignal): Promise<void> {
  const response = await fetch('/api/v1/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal,
  });
  const body: unknown = await response.json();
  if (!response.ok || !record(body) || body.authenticated !== false)
    throw new Error('Sign out failed');
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value)) &&
    Date.parse(value) <= Date.now() + 5_000
  );
}
function validActiveGate(value: unknown): value is ActiveGate | null {
  return (
    value === null ||
    (record(value) &&
      value.id === 'main' &&
      (value.device === 'mock' || value.device === 'shelly') &&
      value.simulated === (value.device === 'mock') &&
      Array.isArray(value.permissions) &&
      value.permissions.every((permission) => typeof permission === 'string') &&
      record(value.capabilities) &&
      ['fullOpening', 'stop', 'partialOpening'].every(
        (name) =>
          typeof (value.capabilities as Record<string, unknown>)[name] ===
          'boolean',
      ))
  );
}
async function read(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { Accept: 'application/json' },
  });
  const body: unknown = await response.json();
  if (!response.ok)
    throw new ApiError(
      response.status,
      record(body) && typeof body.error === 'string'
        ? body.error
        : 'INVALID_RESPONSE',
    );
  return body;
}
export async function readSession(signal: AbortSignal): Promise<Session> {
  const body = await read('/api/v1/me', signal);
  if (
    !record(body) ||
    !validActiveGate(body.activeGate) ||
    !record(body.user) ||
    typeof body.user.id !== 'string' ||
    typeof body.user.email !== 'string' ||
    (body.user.name !== null && typeof body.user.name !== 'string') ||
    !Array.isArray(body.gates) ||
    !body.gates.every(
      (gate) =>
        record(gate) &&
        typeof gate.id === 'string' &&
        Array.isArray(gate.permissions) &&
        gate.permissions.every((permission) => typeof permission === 'string'),
    )
  )
    throw new ApiError(502, 'INVALID_RESPONSE');
  return body as Session;
}
export async function readStatus(
  signal: AbortSignal,
  gate: ActiveGate,
): Promise<LiveStatus> {
  const body = await read('/api/v1/gates/main/status', signal);
  if (
    record(body) &&
    (body.id !== gate.device || body.simulated !== gate.simulated)
  )
    throw new ApiError(502, 'SOURCE_MISMATCH');
  if (
    !record(body) ||
    typeof body.online !== 'boolean' ||
    typeof body.firmware !== 'string' ||
    (body.temperature !== null &&
      (typeof body.temperature !== 'number' ||
        !Number.isFinite(body.temperature))) ||
    (body.wifiRssi !== null &&
      (typeof body.wifiRssi !== 'number' || !Number.isFinite(body.wifiRssi))) ||
    typeof body.relayActive !== 'boolean' ||
    body.gatePosition !== 'unknown' ||
    !validDate(body.observedAt) ||
    (body.lastTriggeredAt !== null && !validDate(body.lastTriggeredAt)) ||
    (body.lastTriggeredBy !== undefined &&
      body.lastTriggeredBy !== null &&
      (!record(body.lastTriggeredBy) ||
        typeof body.lastTriggeredBy.email !== 'string' ||
        (body.lastTriggeredBy.name !== null &&
          typeof body.lastTriggeredBy.name !== 'string')))
  )
    throw new ApiError(502, 'INVALID_RESPONSE');
  const status = body as LiveStatus;
  return gate.permissions.includes('details')
    ? status
    : {
        ...status,
        temperature: null,
        wifiRssi: null,
        lastTriggeredAt: null,
        lastTriggeredBy: null,
      };
}

export async function readOpenings(
  signal: AbortSignal,
): Promise<OpeningEntry[]> {
  const body = await read('/api/v1/gates/main/openings', signal);
  if (
    !record(body) ||
    !Array.isArray(body.openings) ||
    body.openings.length > 10 ||
    !body.openings.every(
      (entry) =>
        record(entry) &&
        typeof entry.id === 'string' &&
        (entry.intent === undefined ||
          entry.intent === 'full_open' ||
          entry.intent === 'pedestrian') &&
        validDate(entry.at) &&
        record(entry.by) &&
        typeof entry.by.email === 'string' &&
        (entry.by.name === null || typeof entry.by.name === 'string'),
    )
  )
    throw new ApiError(502, 'INVALID_RESPONSE');
  return body.openings as OpeningEntry[];
}
