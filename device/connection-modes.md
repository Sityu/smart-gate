# Mock and real Shelly connections

## Current implementation

The backend has a shared `GateDevice` interface for status, relay preflight,
commands, inbound RPC and disconnect handling. `MockGateDevice` implements mock
controls; `ShellyGateDevice` implements read-only native Shelly RPC. Device
authentication, browser permissions, command expiry, deduplication and the
persistent journal remain shared backend responsibilities.

| Setting                  | Mock                                | Real Shelly                      |
| ------------------------ | ----------------------------------- | -------------------------------- |
| `GATE_DEVICE`            | `mock`                              | `shelly`                         |
| Expected RPC device ID   | `shelly1g3-mock`                    | Exact `SHELLY_DEVICE_ID`         |
| Secret                   | `MOCK_DEVICE_TOKEN`                 | Separate `SHELLY_DEVICE_TOKEN`   |
| Device connection        | `/devices/mock/connect`             | `/devices/shelly/connect`        |
| Durable Object / history | `mock`                              | `shelly`                         |
| Status                   | Simulated telemetry                 | Read-only telemetry              |
| Controls                 | Full opening, STOP, partial opening | Disabled in both API and adapter |

The committed default is mock mode. An invalid mode or incomplete credentials
fail closed. There is no automatic mock fallback when the real device is offline.
Only the selected device connection route is exposed. Mock credentials cannot
authenticate a real device, and a mock read token cannot read real-device status.
The real credential must also differ from the mock reader and administrator tokens.

Switching modes selects a different database. It neither deletes mock history nor
copies it into real history. Existing passkeys and household sessions stay in the
same authentication object. Existing read permission permits household status
reads; mock control permission never enables physical control.

## Stable browser API

Clients should discover `activeGate` from `GET /api/v1/me`:

```json
{
  "id": "main",
  "device": "mock",
  "simulated": true,
  "permissions": ["read", "control"],
  "capabilities": { "fullOpening": true, "stop": true, "partialOpening": true }
}
```

This is an additional response field; existing `user` and `gates` remain available.
It is `null` for an invalid mode or a user without gate read permission. In Shelly
mode `device` is `shelly`, `simulated` is false, permissions contain only `read`,
and all control capabilities are false. Capabilities describe the device; a client
must also check the user's permissions.

Use the following routes in either mode:

- `GET /api/v1/gates/main/status`
- `POST /api/v1/gates/main/trigger`, `/stop`, `/pedestrian`
- `GET /api/v1/gates/main/history`, `/openings`
- `GET /api/v1/commands/:id` for command recovery

Command bodies, same-origin session requirements, expiry and idempotency headers
are unchanged. Status `id` and command `gateId` identify the selected source
(`mock` or `shelly`); `simulated` must match that source. The stable logical route
is `main`. Physical `gatePosition` and command `physicalOutcome` remain `unknown`.
Real-mode mutation requests return 403 `CONTROL_DISABLED` without issuing RPC.
Command lookup/history resolve only in the selected device's database.

The existing `/gates/mock/...` routes remain aliases while mock is selected, using
the same journal and idempotency keys. They return 404 in Shelly mode rather than
silently addressing real hardware. `/gates/shelly/...` is available only in Shelly
mode. A stale browser must refresh discovery after a deployment changes the mode;
never resubmit an uncertain command automatically after a switch.

## Partial opening in the mock

`POST /api/v1/gates/main/pedestrian` accepts `{ "expiresAt": "..." }` with the
same controller session and UUID `Idempotency-Key` required for other commands.
The mock adapter sends the simulator-only `Mock.Pedestrian` request. This is
**not a Shelly firmware RPC or a claim about the installed script**.

The mock process simulates a 500 ms relay pulse followed by another 500 ms pulse
eight seconds after the first. Its acknowledgement means the simulated sequence
was accepted, not that the gate reached a position or the second pulse completed.
The deadline limits initial dispatch, not the already accepted sequence.

A fixed `Switch.Set` pulse (full opening or STOP) cancels any pending second pulse
in the simulator before applying the new pulse. STOP uses exactly the same RPC
and parameters as full opening. STOP is allowed while the first simulated relay
pulse is active, so cancellation does not have to wait for auto-off. An active
relay still blocks a new opening request. A second partial sequence is rejected
while one is pending. Disconnecting or stopping the mock cancels its pending
second pulse; reconnect never replays it.

The backend still allows only one in-flight command RPC. If the preceding request
has not settled, STOP receives an explicit busy rejection; it is not queued or
reported as cancelled. An acknowledged partial sequence no longer occupies that
slot. Lost acknowledgements remain `unknown`, with no automatic command replay.

The general command history includes partial commands. The existing last-trigger
and recent-openings projections still describe acknowledged **full-opening**
requests; this change does not redefine their timestamps as physical openings.
Restart the mock process after updating its code to enable the new simulator RPC.

## Local development

Use the existing private `.dev.vars` mock credentials, then run in two terminals:

```sh
npm run dev
npm run mock:local
```

`npm run dev` explicitly forces local mock mode even if deployment configuration
later selects Shelly. `npm run mock:local:probe` checks local telemetry. This uses
local Durable Object storage, not the deployed databases. Existing `mock:cloud`
and `mock:cloud:probe` commands remain available for intentional cloud mock work.

The frontend's Vite demo remains a separate UI development mode. Browser passkey
flows require the configured `APP_ORIGIN` and RP ID to match the browser origin;
the local telemetry probe uses the mock reader credential and needs no passkey.

## First real-device connection

Preparation does not configure or contact the disconnected Shelly. When it is
available:

1. Export its installed script and settings using the existing export workflow.
   Confirm its exact device ID and the existing authentication/RPC channels.
2. Generate a fresh random 32-byte credential locally, store it only in a private
   ignored file, and provision it as `smartgate_auth` using native `KVS.Set` over
   the trusted local connection. Do not reuse a mock or administrator token.
   Provision the same value as the Cloudflare `SHELLY_DEVICE_TOKEN` secret using
   Wrangler's private input workflow. Do not put it in Git, logs, command arguments,
   browser code, or a connection URL.
3. Set `SHELLY_DEVICE_ID` to the verified device ID and `GATE_DEVICE` to `shelly` in
   deployment configuration. Run `npm run types`, `npm run check`, then the
   existing local Wrangler deployment workflow. Coordinate the UI's adoption of
   the stable API first; older mock-only clients deliberately fail closed.
4. Configure native outbound WebSocket to
   `wss://<deployed-host>/devices/shelly/connect`, with certificate verification
   enabled (`ssl_ca: "ca.pem"`). Keep relay and script configuration unchanged.
5. Verify the KVS authentication exchange, fresh status, disconnect/reconnect,
   reboot and TLS trust on the actual device. The mock tests do not establish
   firmware compatibility. Real controls remain disabled after these steps.

To return to cloud mock mode, select `GATE_DEVICE=mock`, deploy, and start the cloud
mock. There is no data migration or credential exchange between devices. Local
development needs no change when the deployed mode switches.

The real path uses the documented [outbound WebSocket RPC channel](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Ws/)
and [KVS API](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/KVS/).
Enabling real full/partial control remains a later, separately verified milestone.

## Verification — 2026-12-04

132 backend tests passed: 65 Node tests, 59 mock-mode Workers tests, and eight
Shelly-mode Workers tests using synthetic device frames and credentials. Checks
cover source/credential rejection, connection hibernation and reconnect, journal
isolation, control blocking, partial-pulse timing/cancellation, and idempotent
command recovery. Type checking, backend lint, formatting and deployment dry run
also passed.

The local Worker and `mock:local` process connected successfully on an isolated
test port; `mock:local:probe` returned HTTP 200 with fresh simulated telemetry.
Temporary test processes were stopped. No real device was contacted and no real
credential was provisioned.

## Deployment — 2026-12-04

Backend commit `619bc97` was deployed to
<https://smart-gate.access-hub.workers.dev> in version
`fd267d48-5d88-46fe-a8f1-8dec4da57139`, with `GATE_DEVICE=mock` and the real device
ID left unset. The isolated release snapshot passed all checks, including 132
backend and 100 frontend tests. It used the committed frontend; unfinished UI
changes were excluded. No new frontend assets needed uploading.

Live checks returned health HTTP 200, HTTP 401 for unauthenticated session/status
reads, HTTP 404 for the inactive real-device route, and fresh authenticated mock
telemetry (HTTP 200) through both `/gates/main/status` and `/gates/mock/status`.
No command was sent in these deployment checks. Restart the running mock process
to load its simulator-only partial-opening support. Frontend adoption remains
work for the UI chat. No GitHub push was performed.
