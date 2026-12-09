# Physical Shelly acceptance record

## STOP cancellation update — 2026-12-09, physical acceptance pending

The owner installed the complete script and supplied its authenticated, read-only
readiness response on 2026-12-09: `bridge:2`, `busy:false`, `delay_ms:9000`,
`pulse_sec:0.5`. The agent independently confirmed device identity and that the
readiness handler requires authentication; the successful response was obtained
by the owner using curl's hidden password prompt.

Backend commit `6b5f391` is deployed as version
`a6bf5f88-655c-4741-9d3a-9b97d64116ed`. The published frontend assets were preserved.
All 196 simulated backend tests passed, including execution of the generated
combined script. No physical gate commands were sent. Supervised physical
acceptance and verification of startup configuration remain pending.

Use the generated [complete script](smart-gate-complete.js) for script 1. It combines
[smart-gate.js](smart-gate.js) and [pedestrian-rpc-bridge.js](pedestrian-rpc-bridge.js). Replace the old script and
old bridge together; do not append the new core or bridge to an already registered
copy. The reviewed export in `tests/fixtures/installed-pedestrian.txt` is unchanged.
Read-only `Script.GatePedestrianStatus {id:1}` identifies the replacement as
`bridge:2`, with the existing delay, pulse duration and busy fields.

- STOP uses `Script.GateStop {id:1}`. It cancels the device timer and replaces the
  sequence identity before any asynchronous work. Callbacks for the old sequence
  cannot issue pulses or unlock a new sequence.
- If the second pulse has not been dispatched, STOP checks the relay and sends
  one `Switch.Set {id:0,on:true,toggle_after:0.5}`. The cancelled timer cannot fire.
- If the scheduled second pulse has already been dispatched, STOP shares its
  acknowledgement rather than sending another pulse. This also applies during
  the 600 ms release guard after its callback (500 ms pulse plus 100 ms margin).
  The already-issued pulse cannot be recalled. This is one shared final pulse,
  not a claim that the gate's physical position or motion is known.
- Busy remains set until that release guard ends. New partial opening is then
  allowed; it still checks that the relay is off. Uninterrupted partial opening
  uses a device-local 9,000 ms delay after the first pulse acknowledgement,
  reduced by 500 ms from the exported script at the owner's request.
  Actual relay timing includes firmware/RPC callback latency.
- If STOP arrives while the first pulse acknowledgement is still pending, the
  script cancels its follow-up but rejects an extra pulse as `RELAY_NOT_OFF`.
  It does not pretend an additional STOP pulse occurred. Backend command
  serialization normally excludes this direct-device race.
- A failed or missing final-pulse acknowledgement remains uncertain. There is no
  retry, raw-relay fallback or automatic script restart. A missing callback keeps
  the sequence busy rather than permitting overlapping pulses.
- Backend duplicate protection is unchanged: the durable actor/idempotency-key
  journal returns the original outcome, including after a new partial sequence
  or backend restart, without invoking the script again. Overlapping script STOP
  calls share the in-flight pulse. Direct HTTP/RPC calls with no backend key are
  not durably deduplicated after the release guard or script restart.

The browser STOP route, intent, permissions, idempotency key and command-result
schema remain unchanged. The UI timing estimate should be aligned to 9 seconds when this replacement
is installed; see the frontend timing handoff. No command API change is required. An ACK still
means device acceptance, not proof the physical gate stopped. Full-opening RPC
continues to use the built-in single pulse and does not cancel a pedestrian timer;
use STOP for cancellation. Local remotes/raw RPC are outside script arbitration.

Simulation covers both orders at the timer boundary, queued timer and status
callbacks, an issued pulse with delayed callback, uncertain results, duplicate
requests, cooldown and a new partial sequence after cancellation. It runs the
replacement script and bridge in a JavaScript VM with a simulated relay and
clock; it is not firmware or physical-safety certification.

Before a future coordinated rollout: export a backup; arrange a stationary,
visible gate with no pending sequence; install the complete replacement in script
1; verify startup configuration and bridge 2 readiness without motion; deploy the
matching backend; then explicitly test normal partial, waiting-period STOP,
boundary behavior and recovery under supervision. Do not deploy the backend first:
the old bridge lacks `GateStop`, and STOP would return an uncertain failure.

References: [Shelly Timer API](https://shelly-api-docs.shelly.cloud/gen2/Scripts/APIs/Timer/)
and [custom RPC handlers](https://shelly-api-docs.shelly.cloud/gen2/Scripts/APIs/RPCHandlers/).

## Verified export: 2026-12-04

- Device: `shelly1g3-d885ac029654`, Shelly 1 Gen3, `S3SW-001X16EU`.
- Firmware: `2.2.0`, build `20261109-150519/2.2.0-g7968dca`.
- Script 1: `smartGate`, enabled for startup and reported running.
- Script SHA-256: `ab2516c2d2af8f2bad95d799bf0d88c0ad8eebeed9cb60fe30635bcec118e664`.
- Relay 0: detached input, initial state off, auto-off enabled at 0.5 seconds.
- Outbound WebSocket at export: disabled and disconnected, no server configured,
  built-in CA bundle selected.

The exact script and metadata remain in an ignored private local backup. No
script or relay configuration was changed during export or review.

## Script behavior and implementation boundary

The installed pedestrian HTTP endpoint sends a 500 ms pulse, then schedules a
second pulse after **9,500 ms** following the first RPC acknowledgement. It checks
the relay is off before the second pulse and rejects concurrent pedestrian
requests while busy. This differs from the earlier 8-second reconstruction and
the current mock's 8-second simulation. Neither delay measures gate position.

Per the owner, STOP uses the same single relay pulse as full opening. Any handling
of a pending pedestrian timer belongs inside the Shelly implementation. The
browser and shared backend command API must not schedule an extra pulse, add a
cancel-timer API, or reinterpret STOP as opening intent. The current exported
script has no explicit timer cancellation; a later single pulse does not by
itself prove that the scheduled second pulse was cancelled. This is a device
implementation acceptance item, not a request to change the stable API.

The pedestrian endpoint is a script-local HTTP endpoint. Native outbound
WebSocket connectivity does not establish that it is callable as a custom RPC.
The real adapter must retain disabled control capabilities until the physical
command path is implemented and verified. Keep the existing script unchanged
during read-only connection setup.

## Local setup and backend deployment: 2026-12-04

Local setup completed at 18:27:40 Europe/Budapest. The private report records
`status: succeeded`, `configured: true`, `connected: false`,
`restartRequired: true`, and BLE RPC disabled. The credential and validated-TLS
WebSocket settings were read back successfully. The device requested a restart;
no reboot was sent.

Production version `eb148297-6e36-4f38-b5c3-1495232e17e9` selects `GATE_DEVICE=shelly`
and the verified device ID. `SHELLY_DEVICE_TOKEN` was uploaded as a Cloudflare
secret, with all prior secrets preserved. The temporary upload file was removed.
The eight live frontend assets were verified byte-for-byte and preserved;
Wrangler reported no asset updates. The previous mock simulator was stopped.

Validation: the isolated release passed all checks, including 147 backend tests,
138 frontend tests and deployment dry runs. Live checks verified health HTTP 200,
the configured Shelly upgrade route HTTP 426 without an upgrade request, the old
mock route HTTP 404, and status HTTP 401 both without a browser session and with
the old mock reader token. All physical control capabilities remain disabled.

Those deployment checks alone did not establish a live device connection. The
subsequent physical check below completed that acceptance step.

## Verified physical telemetry: 2026-12-04

After the owner used the Shelly settings page's pending-reboot action, the owner
supplied this response from the authenticated `/api/v1/gates/main/status` route,
observed at `2026-12-04T18:13:52.814Z` (19:13:52 Europe/Budapest):

- Device source: `shelly`, `simulated: false`, `online: true`.
- Firmware: `2.2.0`; temperature: 25.1°C; Wi-Fi RSSI: -73 dBm.
- Relay: inactive. Physical gate position: unknown.
- Last recorded trigger timestamp and actor: null.

This verifies the first authenticated native outbound WSS connection and a live
status read through the deployed backend. Evidence is the owner's signed-in API
response, not an independently captured browser session. It does not establish
gate position, physical command completion, or repeated reconnect reliability.
No relay pulse was sent, and all real-device control capabilities remain disabled.

The earlier `UNAUTHORIZED` reports were resolved by signing into the smartGate
cloud app rather than the separate Shelly local administration page. The later
`DEVICE_OFFLINE` response was followed by the pending-settings reboot and then
the successful telemetry response above.

## Next acceptance steps

1. Verify subsequent fresh reads and reconnect behavior. Any additional reboot
   or physical pulse test is a separate deliberate hardware step.
2. Implement and verify physical control inside the Shelly adapter/device layer,
   including pedestrian sequencing and interaction with the single-pulse STOP.

For a manual JSON check, use a signed-in smartGate browser session and paste
`https://smart-gate.access-hub.workers.dev/api/v1/gates/main/status` into the
address bar of the signed-in app tab. Following a link from another site can
omit the `SameSite=Strict` session cookie and produce `UNAUTHORIZED` even when
in-app requests are authenticated. Do not interpret that response as device
offline or weaken the cookie setting to run this check.
Production is configured for the physical Shelly in read-only mode. Physical
control and repeated reconnect acceptance are still outstanding.

## Prepared control implementation (not deployed)

Full-opening and STOP now share the fixed native 500 ms pulse in the local backend.
Synthetic Workers tests cover direct ACKs, duplicate suppression across restart,
permission revocation, offline/expiry rejection and uncertain responses without replay.
`SHELLY_CONTROL_ENABLED` remains false in deployment configuration. No physical
pulse, script update or live database migration was performed in this work.

Gate permissions are device-neutral; the next deployment renames the legacy
permission columns while preserving existing grants and sessions. No separate
Shelly permission or passkey enrollment is introduced. Partial control remains
disabled, and the installed local pedestrian timer remains unchanged. See
[connection modes](connection-modes.md) for the controlled physical test procedure.

The isolated implementation snapshot passed `npm run check`: 166 backend tests
(85 Node, 59 mock Workers, 10 read-only Shelly Workers, 12 control-enabled Shelly
Workers), plus 138 tests for the committed frontend, type checking, lint, formatting
and build/dry run. The concurrent UI chat's unfinished files were excluded.
These synthetic checks do not establish physical pulse or motor behavior.

## Pedestrian integration prepared (not deployed)

The adapter now sends one native HTTP.POST to the existing script-1 pedestrian
endpoint through localhost. The exported script remains unchanged. Its own
9,500 ms timer supplies the second pulse; no cloud timer is introduced. A reviewed
credential-free copy is exercised as test input in a VM. The full isolated check
passed with 176 backend and 138 committed-frontend tests. Live loopback HTTP
authentication and physical movement remain unverified; deployment control stays
disabled. A read-only native HTTP.GET to the endpoint should return the script's
405 POST_REQUIRED response before attempting a supervised POST.

## Loopback authentication result and replacement bridge

The owner ran the read-only loopback check. The outer authenticated RPC succeeded,
but its inner HTTP GET returned code 401. The unauthenticated localhost invocation
is therefore unusable on this device and was removed from the backend.

A native RPC bridge is prepared in `device/pedestrian-rpc-bridge.js`; it calls the
existing pedestrian function without changing that function's timer or pulses.
The status handler is read-only. Appending the bridge and restarting script 1
are still pending; no device script, credential or relay was changed by this work.

## Native control deployment — 2026-12-04

The owner installed the combined script and supplied a successful read-only
`Script.GatePedestrianStatus` response: bridge 1, busy false, delay 9500 ms and
pulse 0.5 seconds. This verifies bridge registration/readiness, not gate motion.

Version `9e93dd1e-5cd1-4e21-b94b-57868429f256` was deployed at 19:55 Europe/Budapest with
`GATE_DEVICE=shelly` and `SHELLY_CONTROL_ENABLED=true`. All four existing secrets
were preserved. Full opening, STOP and partial opening are enabled for existing
gate controllers. The gate permission rename preserves existing grants/sessions.

The isolated release passed 176 backend and 145 current-frontend tests, typecheck,
lint, formatting, build and deployment dry run. The eight pre-deployment live UI
assets were preserved byte-for-byte; Wrangler uploaded no changed assets, and
post-deployment comparisons matched. Live checks verified health 200, anonymous
me/status 401, Shelly route 426 without upgrade and inactive mock route 404.
No gate commands were sent. Signed-in end-to-end control and physical movement
remain to be checked by the owner while observing the gate.

## Owner confirmation after deployment

On 2026-12-04 the owner reported that the deployed application is working after
installing the script bridge and deploying native control. This is owner-reported
live acceptance; individual command results and movement traces were not captured
by the assistant. The existing script's pending-timer behavior remains unchanged.
