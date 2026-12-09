export type CommandIntent = 'full_open' | 'stop' | 'pedestrian';
export type CommandState =
  | 'accepted'
  | 'dispatching'
  | 'acknowledged'
  | 'rejected'
  | 'expired'
  | 'failed'
  | 'unknown';
export type CommandInput = {
  actor: { id: string; email: string };
  key: string;
  intent: CommandIntent;
  expiresAt: string;
};
export type Command = {
  id: string;
  gateId: 'mock' | 'shelly';
  simulated: boolean;
  actor: { id: string; email: string };
  intent: CommandIntent;
  state: CommandState;
  reason: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  dispatchedAt: string | null;
  acknowledgedAt: string | null;
  physicalOutcome: 'unknown';
};
export type CommandReply = {
  status: number;
  body: { command?: Command; duplicate?: boolean; error?: string };
};
export type CommandGateway = {
  gateIds?: string[];
  controlEnabled?: boolean;
  origin: string;
  configured: () => Promise<boolean>;
  session: (request: Request) => Promise<{
    id: string;
    email: string;
    canReadGate: boolean;
    canControlGate: boolean;
    canViewGateDetails: boolean;
  } | null>;
  submit: (input: CommandInput) => Promise<CommandReply>;
  command: (id: string) => Promise<Command | null>;
  history: () => Promise<Command[]>;
  openings: () => Promise<
    Array<{
      id: string;
      at: string;
      intent: 'full_open' | 'pedestrian';
      by: { name: string | null; email: string };
    }>
  >;
};
