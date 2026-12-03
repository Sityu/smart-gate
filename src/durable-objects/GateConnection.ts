import { DurableObject } from 'cloudflare:workers';

// M2 will add authenticated device connections. M1 exposes no device operations.
export class GateConnection extends DurableObject {}
