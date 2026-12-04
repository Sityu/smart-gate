# Physical Shelly acceptance record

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
