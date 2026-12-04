# Cloud connectivity with a mock

For the new shared device interface, local development commands, stable routes,
and mock partial-opening behavior, see [connection modes](connection-modes.md).
The new backend is deployed in mock mode; restart the mock process to load its
partial-opening implementation. The historical verification records below
describe the earlier mock implementation.

This is a backend test tool, not a firmware emulator. Device authentication now
uses a native `KVS.Get` credential read instead of custom handshake headers; see
the [authentication design and hardware acceptance checks](native-auth.md).
Reconnect timing and concurrency behavior are backend/mock choices, not measured
Shelly capabilities.

The Mac runs a simulated Shelly that opens an outbound WebSocket to the Cloudflare
backend. The backend sends narrowly allowed read RPC requests over that socket
when an authenticated reader requests status. No port forwarding or Shelly Cloud
is involved. This proof connects only the `mock` gate, not the physical `home` gate.

The [mock command API](../backend-mock-commands.md) now additionally permits one
fixed 500 ms `Switch.Set` pulse through an explicitly authorized browser session.
Full opening and STOP use identical pulse parameters. The cloud mock simulates
relay auto-off, not gate position. Its developer-reader credential remains
read-only, and the separate loopback export mock remains read-only.

## Run it

One-time setup (already performed on the development Mac):

```bash
npm run mock:setup
```

This creates `.dev.vars` with two distinct, random 256-bit tokens and permissions 0600. It refuses to overwrite an existing file. Never copy the file to GitHub,
GitHub Actions secrets, chat, or a frontend.

After deploying the backend and its secrets, start the mock:

```bash
npm run mock:cloud
```

In another terminal:

```bash
npm run mock:cloud:probe
```

Both commands default to `https://smart-gate.access-hub.workers.dev` and
read credentials privately from `.dev.vars`. The probe prints fresh simulated
telemetry and measured HTTP round-trip time. No real device is contacted.
Stop the mock with Ctrl+C; the status endpoint then reports offline. The cloud
backend remains available when the Mac or mock stops.

For a fully local check, run `npm run dev` and pass
`-- --url http://127.0.0.1:8787` to both mock commands. Remote connections require
HTTPS/WSS; cleartext is allowed only on numeric loopback. Redirects are disabled.

## Deploy locally

Authenticate Wrangler locally, verify Workers Free, then:

```bash
npm run check
npm run deploy -- --secrets-file .dev.vars
```

Wrangler supports uploading secrets with the Worker version. The two runtime
tokens are stored as encrypted Cloudflare secret bindings; the Wrangler OAuth
credential remains on the Mac. Later code-only deployments retain existing
secret bindings. [Cloudflare secret documentation](https://developers.cloudflare.com/workers/configuration/secrets/)

To rotate credentials, stop the mock, replace both token values locally with
independent cryptographically random 32-byte hex strings, redeploy with
`--secrets-file .dev.vars`, and restart the mock. Keep `.dev.vars` owner-only.
Existing sockets authenticate at connection time; redeploy/reconnect as part of
rotation rather than treating an edited local file as immediate revocation.

## Routes and behavior

| Route                           | Authorization                                        | Purpose                               |
| ------------------------------- | ---------------------------------------------------- | ------------------------------------- |
| `GET /health`                   | Public                                               | Service health only                   |
| `GET /devices/mock/connect`     | Provisional upgrade, then native KVS credential read | One verified outbound mock connection |
| `GET /api/v1/gates/mock/status` | Bearer `MOCK_READER_TOKEN`                           | Fresh, normalized simulated status    |

The tokens cannot be exchanged between roles. Invalid reader credentials return 401. Device verification failures close the provisional socket with code 1008;
two pending verification slots are allowed, with HTTP 429 when full.
Missing/shared server configuration fails closed with 503. Query
parameters are rejected. No generic RPC proxy or real-device route exists. Mock
control endpoints use separate passkey-session permissions, never these bearer
tokens. All status/error responses use `Cache-Control: no-store`.

Status is obtained with `Shelly.GetDeviceInfo` and `Shelly.GetStatus`. The RPC
client additionally permits only `Switch.GetStatus` (id 0), `WiFi.GetStatus`, and
`Script.GetStatus` (id 1). Requests have unique IDs, a three-second timeout, an
eight-request concurrency cap, and no retry queue. Device identity and returned
telemetry are validated. Responses explicitly include `simulated: true` and
`gatePosition: "unknown"`; relay state does not establish physical gate position.

An absent/disconnected device returns 503; a silent device returns 504 and its
socket is closed. Malformed telemetry returns 502. A duplicate verified device
is closed with code 1008 without displacing the first. The mock retries network
interruptions with delays of 1–30 seconds; policy close 1008 and HTTP 401/403/409
stop retries so configuration or duplicate-process problems can be corrected.
The mock logs socket opening separately from successful authentication; a fresh
successful status probe is the end-to-end readiness check.

The Durable Object uses the hibernation API and socket attachments to restore
device identity. No idle polling or recurring alarms keep it active. In-flight
reads are transient and may fail during redeployment; a later read uses the
reconnected device. [Cloudflare hibernation documentation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)

The existing SQLite Durable Object is compatible with Workers Free. Free-tier
quota exhaustion fails operations; it does not automatically upgrade the plan.
Keep the account on Free. [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## What this proves

Current native-RPC authentication verification on 2026-12-03, version
`aac527ea-13cd-4530-a914-954c230ae8a7`:

- Headerless outbound WSS, native `KVS.Get` credential verification, and fresh
  simulated status: HTTP 200 (initial round trip 2,116 ms).
- Unauthenticated reader: HTTP 401. Wrong device credential and duplicate device
  with the correct credential/identity: WebSocket close 1008. The original
  connection remained readable afterward.
- Mock stopped: HTTP 503; restarting it restored HTTP 200 telemetry.
- 54 Node tests and 18 Workers-runtime tests passed, including provisional auth
  limits/timeouts, restored-socket checks, and authenticated hibernation.

The mock was stopped after verification. Real-device firmware, TLS trust, and
mobile-network latency remain unverified. These results supersede the earlier
header-based authentication behavior below.

Historical verification of the earlier bearer-header implementation on
2026-12-03, version
`c0d9511c-7230-49d6-a5a7-bc0bc2899667`:

- Fresh simulated status: HTTP 200, 255 ms initially and 252 ms after redeployment.
- Missing/wrong/swapped credentials: HTTP 401; duplicate device connection: 409.
- Mock stopped: HTTP 503; restarting it restored HTTP 200 telemetry.
- Real-device status and motion routes: HTTP 404.

The active socket remained usable across redeployment without a visible
reconnect. Forced hibernation and network interruption/reconnect are covered
separately by local runtime and WebSocket tests. Mobile-network latency and
real-device behavior remain unverified. The test mock was stopped afterward.

That version passed 55 automated tests, covering token separation, fail-closed configuration, read-only
telemetry, duplicate rejection, timeout, mid-request disconnect, reconnect, and
forced hibernation in the Workers runtime. The mock connector also has an actual
local WebSocket test covering outbound credentials, read RPC, write rejection,
and reconnection. These tests use synthetic credentials only.

The current native-RPC credential design removes the custom-header assumption.
It does not prove that the real Shelly firmware can validate the deployed
certificate or support the planned custom script RPC.
Before connecting hardware, export the installed script and relay settings,
verify native outbound WSS credentials/TLS on that firmware, and keep physical
motion disabled. The mock-only developer tokens are not the future two-user
authentication system.
