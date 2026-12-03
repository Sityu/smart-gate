# smartGate frontend handoff

Updated 2026-12-03. Build the frontend in a separate chat while backend work
continues in the original chat. The owner explicitly authorized this parallel
work; this supersedes the older instruction to wait for remote control before
starting React. Start with a useful mobile interface driven by simulated data.
Live device control and browser authentication remain backend dependencies.

## Project and current state

- Local checkout: `/Users/isandorfi/DEV/sityu/git/smart-gate`.
- Public repository: <https://github.com/Sityu/smart-gate>.
- Latest local commits: `b160617` (mock/export tools), `b2764da` (authenticated
  cloud mock connectivity). These were committed locally but not pushed at
  handoff time; use this checkout rather than assuming GitHub has the latest code.
- Backend: TypeScript, Hono, Cloudflare Workers, SQLite-backed Durable Object.
- Live base URL: `https://smart-gate.sandorfi-istvan.workers.dev`.
- Last verified deployment: `c0d9511c-7230-49d6-a5a7-bc0bc2899667`.
- Last full verification: 55 tests and all checks passed. Live mock status,
  rejected credentials, duplicate rejection, stop/restart, and a status read
  after redeployment were verified. This is recorded evidence, not a new test run.
- No frontend exists yet. The physical Shelly is disconnected. The test cloud
  mock was stopped after verification.

Read [README.md](README.md), [the project handoff](smartGate-MVP-handoff.md), and
[the cloud mock runbook](device/cloud-mock.md) for supporting context. Backend
source is authoritative for the current API; planned roadmap endpoints are not
implemented contracts.

## Product and constraints

smartGate is a phone interface for one household's BFT sliding gate controlled by
a Shelly 1 Gen3. The initial users are the owner and his wife. Aim for a simple,
responsive interface that can eventually be installed as a PWA.

- Planned frontend stack: React, TypeScript, Vite, Tailwind CSS in this repository.
  These frontend dependencies have not been installed yet. Use current compatible
  versions when implementing; preserve existing backend tooling.
- Keep recurring hosting costs at 0 HUF. Do not enable paid services or buy a domain.
- Keep UI and API-client code independent of Cloudflare runtime bindings.
- Never upload credentials to GitHub, including GitHub Actions secrets.
- Never expose `.dev.vars`, device tokens, developer reader tokens, or Wrangler
  credentials to the browser. Do not put them in `VITE_*` variables, source,
  localStorage, service workers, build output, or a token-paste UI.
- Authentication is intended to be invitation-only, with independent users and
  eventual passkey support. The provider and enrollment flow are not verified.
  Do not present a simulated login as implemented authentication.

## First frontend deliverable

Create a polished mobile-first gate screen with accessible controls, readable
status, and a small set of explicit demo scenarios. Keep the primary screen
focused on the household's single gate rather than a multi-tenant dashboard.

1. Show device connectivity, last successful observation, and an unmistakable
   **Simulated data** indicator whenever fixtures or the cloud mock supply data.
2. Always show **Gate position unknown** with the current hardware. Online status,
   relay output, temperature, and a successful command acknowledgment cannot
   establish whether the gate is open, closed, or moving.
3. Design the two eventual actions: standard START/step control and pedestrian
   partial opening. Label the standard action to convey open/stop/close cycling,
   not a guaranteed Open command. The local pedestrian prototype uses an
   eight-second sequence; that is not a measured opening distance.
4. Keep real action controls unavailable until the backend exposes authorized
   commands. An explicit demo mode may simulate interactions locally, with no
   network write and no claim that hardware moved.
5. Cover loading, fresh simulated status, stale last-known data, offline,
   unauthorized/session-expired, busy, timeout/unknown, and service failure.
   Preserve the distinction between service health and device connectivity.
6. Optionally add compact temperature/RSSI details and fixture-based activity
   history. Clearly identify history as sample data; no history API exists yet.

Start with manual refresh. If polling is later added, use bounded intervals,
avoid overlapping requests, pause when hidden, and back off on failures. Do not
turn a timeout or unknown result into a success message. Keep motion controls
disabled for stale/offline states, and prevent repeated accidental taps.

PWA work can follow the core screen. Cache only safe app assets. Never cache
authenticated telemetry as fresh, or queue/replay motion requests through a
service worker or background sync. An offline app shell does not mean the gate
can be controlled offline.

## Existing API

These are the only implemented public routes relevant to the handoff:

| Route                           | Current purpose                                                  | Frontend implication                                   |
| ------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| `GET /health`                   | Public service health and version                                | Does not indicate gate connectivity                    |
| `GET /api/v1/gates/mock/status` | Read-only mock telemetry, developer reader bearer token required | Contract reference; not ready for direct browser use   |
| `GET /devices/mock/connect`     | Device-token-authenticated WebSocket upgrade                     | Device transport only; never connect the frontend here |

There is no browser session API, `/api/v1/me`, real `home` gate status, motion,
history, or invitation API. Browser CORS/session integration is not configured.
Do not work around this by exposing a developer token or adding an unauthenticated
public proxy. Start with a small frontend data adapter backed by fixtures; swap
in the real browser API once the backend chat supplies its authentication contract.

Current successful mock status shape, suitable for a clearly labeled fixture:

```json
{
  "id": "mock",
  "simulated": true,
  "online": true,
  "firmware": "2.2.0",
  "temperature": 24.2,
  "wifiRssi": -67,
  "relayActive": false,
  "gatePosition": "unknown",
  "observedAt": "2026-12-03T13:57:10.139Z"
}
```

Use a scenario-appropriate timestamp in fixtures; do not repeatedly show this
historical timestamp as fresh. A successful response represents a new device
read, not a continuously guaranteed online state. Status/error responses use
`Cache-Control: no-store`.

Current status errors are JSON objects such as `{ "error": "DEVICE_OFFLINE" }`:

| HTTP | Error code              | Meaning                                    |
| ---- | ----------------------- | ------------------------------------------ |
| 401  | `UNAUTHORIZED`          | Missing/invalid token or wrong token role  |
| 503  | `MOCK_NOT_CONFIGURED`   | Backend mock credentials absent or invalid |
| 503  | `DEVICE_OFFLINE`        | No usable connection or connection lost    |
| 503  | `RPC_BUSY`              | Outstanding device request limit reached   |
| 504  | `RPC_TIMEOUT`           | Device did not answer in time              |
| 502  | `INVALID_DEVICE_STATUS` | Device response could not be accepted      |
| 400  | `QUERY_NOT_ALLOWED`     | This route accepts no query parameters     |

These developer-token errors are not a finished user-login protocol. Future
command acknowledgment, idempotency, timeout reconciliation, and history shapes
must be agreed with the backend chat before wiring live actions. In particular,
never automatically retry an ambiguous motion request with a new command ID.

## Coordination between chats

The frontend chat owns frontend components, styling, fixtures, UI tests, and
frontend-specific tooling, preferably under a distinct `frontend/` directory.
The backend chat owns `src/api/`, `src/transport/`, `src/durable-objects/`,
`scripts/`, device configuration, authentication enforcement, and cloud deployment.

Both chats may share this checkout. Inspect `git status` before edits and commits;
do not reset, stash, switch branches, or commit another chat's unfinished work.
Coordinate changes to shared `package.json`, lockfile, TypeScript/ESLint configs,
Wrangler config, CI, and the main handoff. Re-read shared files immediately before
editing, and keep changes additive. Do not overwrite the backend's `dev`, `build`,
or `deploy` scripts with frontend commands. A new worktree has not been requested.

Frontend work should proceed independently with fixtures. Record any API needs
as explicit proposals; do not silently implement backend routes or authentication
in the frontend chat. Coordinate production asset hosting with the backend chat
so publishing a frontend cannot replace the existing Worker.

The backend's next hardware task is to verify native Shelly outbound WSS
authentication and TLS. The mock's bearer header is not yet proven usable on
the physical firmware. The frontend does not need to resolve this transport issue.

Owner clarification: do not infer Shelly capabilities from the Node mock. UI
simulations must not promise device-side command queues, exactly-once execution,
reboot recovery, or measured gate position. Backend idempotency and authentication
can be developed independently; physical outcomes remain unknown until verified.

## Development and acceptance

The existing project uses Node 22.13+ in the 22 line or Node 24, npm, and Vitest.
`npm run check` currently verifies the backend, scripts, formatting, runtime
tests, and a deployment dry run. Extend checks deliberately for frontend code;
do not disable existing checks to make the new UI pass.

The frontend fixture workflow should need no login, secrets, hardware, or cloud
connection. For backend diagnostics only, the owner can run `npm run mock:cloud`
and `npm run mock:cloud:probe` in separate terminals. Those scripts privately
load local tokens; their credentials must not become frontend configuration.

The first handback should include a working local UI and startup command,
mobile/desktop visual checks, keyboard/focus checks, tests for meaningful status
and interaction behavior, and a short list of backend contracts still needed.
Ensure demo interactions cannot send real commands, simulated data is obvious,
and unknown gate position stays explicit in every scenario. Do not claim real
authentication, physical control, phone installability, or production hosting
until each is actually verified.

## Starter prompt for the frontend chat

> Build the smartGate frontend in the existing project at
> `/Users/isandorfi/DEV/sityu/git/smart-gate`. Read
> `smartGate-frontend-handoff.md` first. Backend development continues in another
> chat; I explicitly want frontend work to proceed in parallel. Build a
> mobile-first React/TypeScript interface using clearly labeled fixtures and
> simulated interactions. Keep all credentials out of the browser and GitHub,
> preserve the backend, and leave real motion disabled. Start implementing the
> frontend without waiting for the physical Shelly or browser authentication.
