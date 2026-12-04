# Mock and real Shelly connections

> Current production — 2026-12-04, 19:55 Europe/Budapest: backend version
> `9e93dd1e-5cd1-4e21-b94b-57868429f256` enables real full opening, STOP and pedestrian
> control for existing gate controllers. The owner verified the installed native
> script bridge. Frontend assets and secrets were preserved. The owner subsequently confirmed that the deployed application works. Earlier read-only/not-deployed notes below are historical.
> See [hardware acceptance](hardware-acceptance.md).

## Partial opening update — 2026-12-04 (not deployed)

The localhost HTTP approach was rejected by the physical device with HTTP 401;
the inner request requires device authentication independently of the outer RPC.
It is no longer used. No admin password is stored in the backend.

Append [the native RPC bridge](../device/pedestrian-rpc-bridge.js) to the existing
script 1 before enabling control. Firmware 2.2.0 supports the custom RPC handlers
introduced in firmware 2.0.0. The backend invokes `Script.GatePedestrian {id:1}`
over the authenticated outbound WebSocket. The bridge calls the existing
`pedestrian()` function and forwards its response. The original HTTP endpoint,
busy guard, two 500 ms pulses and 9,500 ms timer remain in the device script.

ACK requires the bridge's code 202 and original accepted pedestrian response.
Known pre-pulse busy/relay/status failures are definite failures; timeout, stopped
script, first-pulse failure or malformed replies remain uncertain, with no replay.
The script's second pulse is not awaited or scheduled by the backend. A separate
STOP/full-opening pulse still does not cancel the original script's pending timer.

The bridge also exposes read-only `Script.GatePedestrianStatus {id:1}`, returning
`{bridge:1,busy:false,delay_ms:9500,pulse_sec:0.5}` when ready and idle. Installing
it requires stopping, appending to, saving and restarting script 1 **only when no
pedestrian sequence is pending**. Do not replace the script with the bridge alone.
Neither the bridge nor the backend changes have been deployed. Control remains
disabled until bridge readiness and the supervised hardware test are verified.

References: [native script RPC handlers](https://shelly-api-docs.shelly.cloud/gen2/Scripts/APIs/RPCHandlers/),
[firmware changelog](https://shelly-api-docs.shelly.cloud/gen2/changelog/).

## Current implementation

The backend has a shared `GateDevice` interface for status, relay preflight,
commands, inbound RPC and disconnect handling. `MockGateDevice` implements mock
controls; `ShellyGateDevice` implements native Shelly reads and fixed relay pulses. Device
authentication, browser permissions, command expiry, deduplication and the
persistent journal remain shared backend responsibilities.

| Setting                  | Mock                                | Real Shelly                                 |
| ------------------------ | ----------------------------------- | ------------------------------------------- |
| `GATE_DEVICE`            | `mock`                              | `shelly`                                    |
| Expected RPC device ID   | `shelly1g3-mock`                    | Exact `SHELLY_DEVICE_ID`                    |
| Secret                   | `MOCK_DEVICE_TOKEN`                 | Separate `SHELLY_DEVICE_TOKEN`              |
| Device connection        | `/devices/mock/connect`             | `/devices/shelly/connect`                   |
| Durable Object / history | `mock`                              | `shelly`                                    |
| Status                   | Simulated telemetry                 | Read-only telemetry                         |
| Controls                 | Full opening, STOP, partial opening | Full opening, STOP and partial when enabled |

Production and the committed configuration select Shelly with `SHELLY_CONTROL_ENABLED=false`. The new control implementation is not deployed yet. An invalid mode or incomplete credentials
fail closed. There is no automatic mock fallback when the real device is offline.
Only the selected device connection route is exposed. Mock credentials cannot
authenticate a real device, and a mock read token cannot read real-device status.
The real credential must also differ from the mock reader and administrator tokens.

Switching modes selects a different database. It neither deletes mock history nor
copies it into real history. Existing passkeys and household sessions stay in the
same authentication object. Existing read permission permits household status
reads. The existing controller grant belongs to the logical gate in either mode; physical commands additionally require `SHELLY_CONTROL_ENABLED=true`. No new user grant is created by switching adapters.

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
mode `device` is `shelly` and `simulated` is false. With the control setting disabled, permissions contain only `read` and all capabilities are false. When enabled, full-opening and STOP capabilities are true, partial opening is supported through the installed script, and existing controllers receive `read` plus `control`. Capabilities describe the device; a client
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
With physical control disabled, mutation requests return 403 `CONTROL_DISABLED` without issuing RPC. When enabled, pedestrian commands invoke the installed native RPC bridge. The script must be running; a missing bridge or uncertain response never triggers a fallback relay pulse.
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

The first real connection and telemetry are verified; see [hardware acceptance](hardware-acceptance.md). The repeatable setup sequence is:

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
Enabling real control requires the physical acceptance described below. Partial opening remains a separate device implementation task.

## Real full opening and STOP

Both intents send exactly `Switch.Set {id: 0, on: true, toggle_after: 0.5}` over
the authenticated native WSS connection. There is no arbitrary-RPC browser route,
cloud timer, script edit or automatically queued/replayed command. The device
handles auto-off. The backend returns the matching acknowledgement in the original
HTTP response and records uncertainty after timeout/disconnection.

The physical adapter rejects an active relay during preflight, including STOP:
setting an already-on relay to on does not establish a new pulse. A race reported
as `was_on: true` is uncertain, not acknowledged. This differs from the simulator,
where STOP can cancel its internal timer even while the simulated relay is on.

STOP remains the same pulse as full opening; the motor's current physical state
determines its effect. No stop-only outcome or gate position is guaranteed. The
installed local pedestrian script is unchanged: a cloud single pulse does not
cancel its pending second pulse. Real pedestrian requests use the bridge and existing sequence; future cancellation changes belong in the Shelly implementation.

## Device-neutral authorization and storage

`users.can_read_gate` and `users.can_control_gate` represent access to the logical
gate. The constructor renames the legacy `can_read_mock`/`can_control_mock` columns
once, preserving grants and denials. Credentials, invitations, sessions and user
IDs are unchanged. New controllers still need an explicit administrator grant.
There are no device-specific permission columns or grants.

Administration uses `POST /api/v1/admin/gate-control` with `{email, enabled}` and
the existing administrator credential. The old `/admin/mock-control` route and
`--mock-control` CLI option remain compatibility aliases for this same grant.
Use `npm run auth:invite -- --email person@example.invalid --gate-control grant`
or replace `grant` with `revoke`; these operations do not create an invitation.

Command records retain their execution source for audit and recovery. Existing
mock and real journals remain separate so a recovered mock request cannot become
a physical dispatch. The journal stores outcomes; adapter capabilities decide
hardware support, and the adapter owns relay preflight behavior.

The permission rename is a forward schema change. After it has run, roll back
control by deploying the new code with `SHELLY_CONTROL_ENABLED=false`, not by
restoring an older Worker that still queries the old column names.

## Controlled live acceptance

The new code has not been deployed and no physical command has been tested. Keep
`SHELLY_CONTROL_ENABLED=false` until someone can observe the gate and confirm no
local pedestrian sequence is pending. For a coordinated live test:

1. Deploy the verified backend with `SHELLY_CONTROL_ENABLED=true`, preserving the
   current frontend assets. Existing controller sessions keep their access.
2. Verify fresh real telemetry and `/me` capabilities, then have the observer send
   one full-opening request from the signed-in app. Check the physical pulse,
   auto-off, returned ACK and persisted command. Do not retry an uncertain result.
3. Test STOP deliberately while observing gate motion and after relay auto-off.
   Verify the same single-pulse request and record the motor's actual response.
4. Check reconnect status without replaying any command. If control is unreliable,
   deploy the same code with the setting false; leave telemetry available.

[Switch.Set reference](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch/#switchset).
Historical mock deployment checks are recorded in Git; the current live connection
and deployment evidence are in [hardware acceptance](hardware-acceptance.md).
