# UI handoff: stable API and mock/Shelly switching

Prepared for the UI chat on 2026-12-04. This is the current backend contract;
the original endpoint audit in `backend-integration-handoff.md` is historical.
Shared checkout: `/Users/isandorfi/DEV/sityu/git/smart-gate`.

## Objective and current progress

Deployment update: production now selects the **read-only physical Shelly** in
version `eb148297-6e36-4f38-b5c3-1495232e17e9` (2026-12-04). Local provisioning
succeeded, and the owner confirmed live physical telemetry after the requested
reboot at 19:13 Europe/Budapest. All control capabilities are false. Existing frontend assets
were preserved. See [the hardware acceptance record](../device/hardware-acceptance.md).
The mock deployment evidence below is historical; local mock development remains
available through `npm run dev` and `npm run mock:local`.

Use the same browser API when the backend selects the mock or real Shelly. Enable
actions from discovered permissions and capabilities, rather than assuming every
connected device is a controllable mock. Device selection is backend deployment
configuration (`GATE_DEVICE=mock|shelly`), not a browser toggle or request parameter.

Backend implementation: `619bc97`; deployment record: `77abd00`. The verified
backend deployment was `fd267d48-5d88-46fe-a8f1-8dec4da57139` at
<https://smart-gate.access-hub.workers.dev>, in mock mode. Its release passed 132
backend tests and 100 frontend tests. Live checks verified protected stable and
legacy status routes with the mock online. The updated cloud mock was subsequently
restarted and returned fresh telemetry. Physical Shelly connectivity was later
verified as noted above; real control remains disabled in both the HTTP API and device adapter.

Frontend commit `f4a3762` already adds `activeGate` types, stable routes, partial
opening, and device-scoped command state. Start from that implementation and
verify the acceptance cases below rather than duplicating it. This handoff is a
contract review, not a fresh claim that all current UI work has passed checks or
been deployed. Preserve other in-progress changes in this shared checkout.

## Discovery and control availability

`GET /api/v1/me` returns the existing `user` and `gates` plus `activeGate`:

```json
{
  "user": {
    "id": "example-user-id",
    "name": "Example User",
    "email": "person@example.invalid"
  },
  "gates": [{ "id": "mock", "permissions": ["read", "control"] }],
  "activeGate": {
    "id": "main",
    "device": "mock",
    "simulated": true,
    "permissions": ["read", "control"],
    "capabilities": {
      "fullOpening": true,
      "stop": true,
      "partialOpening": true
    }
  }
}
```

`main` is the stable logical route. `activeGate.device` identifies the selected
source. In real mode it is `shelly`, `simulated` is false, permissions contain only
`read`, and all three control capabilities are false. A mock reader also has only
`read` permission, even though its device advertises control capabilities.
`activeGate` is null for an invalid mode or a user without gate read permission.

Enable an action only when the session is valid, telemetry is fresh/online,
`permissions` includes `control`, and its corresponding capability is true. Keep
existing busy/recovery rules and the owner's UI rules for STOP availability.
Capability alone is not authorization. Real-mode status must work with controls
disabled. Display the account name with email as the fallback.

## Routes and request shapes

Use relative same-origin URLs with session cookies (`credentials: 'same-origin'`),
`cache: 'no-store'`, and `redirect: 'error'`. Send JSON for POST requests. Never put
device, reader or administrator tokens in the browser, and do not connect the
browser to `/devices/.../connect`.

| Method | Route                           | Body/result                                                          |
| ------ | ------------------------------- | -------------------------------------------------------------------- |
| GET    | `/api/v1/me`                    | User and active-device discovery                                     |
| GET    | `/api/v1/gates/main/status`     | Status and last full-opening request metadata                        |
| POST   | `/api/v1/gates/main/trigger`    | `{ "intent": "full_open", "expiresAt": "..." }`                      |
| POST   | `/api/v1/gates/main/stop`       | `{ "expiresAt": "..." }`                                             |
| POST   | `/api/v1/gates/main/pedestrian` | `{ "expiresAt": "..." }`                                             |
| GET    | `/api/v1/commands/:id`          | `{ "command": ... }` for recovery                                    |
| GET    | `/api/v1/gates/main/history`    | `{ "commands": [...] }`, up to 50 records                            |
| GET    | `/api/v1/gates/main/openings`   | `{ "openings": [...] }`, up to 10 acknowledged full-opening requests |

All three command POSTs need a UUID `Idempotency-Key` header and a canonical UTC
ISO timestamp, e.g. `new Date(Date.now() + 5000).toISOString()`. Expiry cannot be
more than 30 seconds in the future. Preserve the exact key and body for recovery;
extra body fields are rejected, including a client-supplied device or actor.
`intent` belongs only on `/trigger`, not `/stop` or `/pedestrian`.

The legacy `/gates/mock/...` routes work only in mock mode. They deliberately
return 404 in real mode, rather than silently targeting physical hardware.

## Response semantics

A successful session-authenticated status response has:

```ts
type Status = {
  id: 'mock' | 'shelly';
  simulated: boolean;
  online: true;
  firmware: string;
  temperature: number;
  wifiRssi: number;
  relayActive: boolean;
  gatePosition: 'unknown';
  observedAt: string;
  lastTriggeredAt: string | null;
  lastTriggeredBy: { name: string | null; email: string } | null;
};
```

Validate `id === activeGate.device` and `simulated === activeGate.simulated`.
Do not require `id === 'main'`: the path is logical, but the payload names its
source. An offline device returns HTTP 503 `{ "error": "DEVICE_OFFLINE" }`, not
a successful payload with `online: false`. Distinguish that from service failure,
HTTP 504 `RPC_TIMEOUT`, and HTTP 503 `RPC_BUSY`. Never replace failed live reads
with demo data or infer physical position from relay output.

POST responses normally return HTTP 200 with `{ command, duplicate: false }`
after acknowledgement or failure. HTTP success alone does not mean success of
the command: inspect `command.state`. A duplicate still in flight returns 202;
tracked rejections may return 409, 410 or 503 **with a command object**. An error
envelope without a command is a separate failure case.

Validate command ID, expected intent, `gateId === capturedDevice`,
`simulated === (capturedDevice === 'mock')`, and `physicalOutcome === 'unknown'`.
States are `accepted`, `dispatching`, `acknowledged`, `rejected`, `expired`,
`failed`, and `unknown`. Acknowledged means the device accepted the request; it
does not establish gate position or completion. Consume the original POST's
terminal result immediately. Use command lookup only for pending/uncertain
recovery; never introduce normal-path polling delay or automatic command replay.

HTTP 401 means sign-in is needed. HTTP 403 `FORBIDDEN` means permission is absent;
403 `CONTROL_DISABLED` is the real-mode write guard. HTTP 503
`DEVICE_NOT_CONFIGURED`/`MOCK_NOT_CONFIGURED` means configuration is unavailable.
Disable controls and refresh discovery where appropriate; do not loop POST retries.

## Partial opening and STOP

The mock accepts the pedestrian request and simulates two 500 ms pulses eight
seconds apart. Its ACK is acceptance of that simulated sequence, not completion
of the second pulse. The timer belongs to the mock process; the UI must not send
the second pulse or infer a physical completion from its animation.

STOP uses the same fixed `Switch.Set` pulse as full opening. In the mock, either
single-pulse action cancels a pending second pulse before applying its pulse.
STOP is allowed during the first mock relay pulse; a new opening is still blocked
while the relay is active. The backend allows one in-flight command RPC, so STOP
can receive a busy rejection while a prior request is awaiting ACK. Do not report
successful cancellation in that case, and do not queue or automatically retry it.
An already acknowledged partial sequence does not occupy that in-flight slot.

A mock disconnect cancels its pending second pulse. Real partial opening and
cancellation are not validated or enabled. The existing last-trigger and recent
openings projections include acknowledged **full-opening** requests only; partial
commands appear in general history. Do not fabricate a new last-opened timestamp
from an animation or a partial ACK.

## Switching and recovery

The backend switches configuration through deployment; there is no public switch
endpoint. No browser build setting should select mock versus real. Keep Vite's
intentional local demo separate from live API discovery.

Revalidate discovery on page return/reconnect and when responses no longer match
the selected source. Cover a mode change while the page remains visible too: a
cached `/me` must not leave the UI stuck validating Shelly responses as mock data.
On source mismatch, stop controls and refresh `/me` before accepting new status.

When user/device identity changes:

1. Abort or disregard outstanding reads using the old identity.
2. Clear old telemetry, last-trigger data, recent history and animation state.
3. Keep pending command recovery tied to its original user and device. An aborted
   HTTP request does not prove that the command failed to execute.
4. Never retry an old command against the new device, even with its old idempotency
   key. Journals and deduplication are separate per device. An old command lookup
   can return 404 after a mode switch; that does not prove non-execution.
5. Fetch fresh status and history for the newly discovered device. Enable only
   its authorized, advertised capabilities. Real offline mode stays real/offline;
   there is no fallback to mock behavior.

The current backend cannot enable real writes, but keep these rules so that future
capability changes do not turn recovery into unintended cross-device dispatch.

## UI acceptance checks and ownership

- Mock controller: full opening, STOP and partial opening use stable routes;
  valid direct ACKs update feedback immediately and start only the correct animation.
- Mock reader: telemetry works; every command remains disabled.
- Real device: valid `simulated: false` status renders; every control stays disabled.
- Offline, stale, null discovery, 401 and permission changes disable controls
  without presenting cached mock data as current real telemetry.
- Switching with a pending read, command or animation clears stale presentation
  and never causes an automatic resend. Returning to mock may read its preserved
  history, but must not replay old commands.
- Source mismatches and same-page deployment switches trigger fresh discovery.
- Partial ACK, busy STOP rejection, successful STOP, uncertain acknowledgement
  and reconnect are represented according to the semantics above.
- Keep frontend parser/hooks/interaction tests focused on these behaviors. Run
  `npm run check:frontend` and the agreed release checks before deployment.

The UI chat owns implementation and presentation. The backend chat owns device
configuration and hardware verification. Do not change auth, device credentials,
transport or backend capability guards to make a frontend fixture pass. Record
any missing contract here for the backend chat; do not introduce a browser bypass.

References: [connection modes](../device/connection-modes.md),
[command contract](../backend-mock-commands.md), and
[browser authentication](../backend-browser-plan.md).
