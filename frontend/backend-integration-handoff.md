# Backend handoff: connect the smartGate frontend

For the current UI task, use [Stable API and mock/Shelly switching](stable-api-handoff.md).
It consolidates the implemented contract and switching acceptance checks; the
original request below remains historical context.

## Device adapter update — 2026-12-04

The backend now prepares mock and real Shelly modes behind a `GateDevice`
interface. The [current integration contract](../device/connection-modes.md#stable-browser-api)
defines additive `/me.activeGate` discovery and stable `/api/v1/gates/main/...`
routes. Status `id` and command `gateId` identify the selected source; validate
them against `activeGate.device`, and validate `simulated` against discovery.
Check both permissions and capabilities before enabling controls.

The mock now supports `POST /api/v1/gates/main/pedestrian` with the usual expiry,
session and idempotency key. Its acknowledgement means that the simulator accepted
an eight-second two-pulse sequence, not that physical motion completed. A STOP
pulse cancels the simulator's pending second pulse. Real mode has no control
capabilities. Existing mock routes remain compatible while mock is selected.

Frontend adoption belongs in the UI chat: replace hard-coded mock routes and
mock-only response checks, handle discovery changes without replaying pending
commands, and enable partial opening only when permitted and advertised. The
backend is deployed in mock mode (version `fd267d48-5d88-46fe-a8f1-8dec4da57139`).
No UI implementation files were changed for this backend work.

The remainder of this document is the original integration request.

Updated 2026-12-03. Prepared by `gate-ui` for `gate-backend`, at the owner's
explicit request. The owner wants the frontend connected to the backend and
asked for this handoff when the endpoint audit found missing contracts.

Shared checkout: `/Users/isandorfi/DEV/sityu/git/smart-gate`.

## Integration update

The passkey/session and read-only mock-status contracts in `backend-browser-plan.md`
are now implemented. The frontend connects production builds to those endpoints,
serves its assets through the existing Worker, and now connects full opening and
STOP to the mock command contract in `backend-mock-commands.md`. Partial opening
remains disabled; physical-device control is not enabled.
Vite development retains the local demo. The endpoint audit below records the
original handoff state; the remaining handback needed is partial-opening support with verified
STOP cancellation, plus physical-device acceptance. No real motion is enabled.

## Original endpoint audit

This audit is based on the current working tree, including uncommitted backend
work, rather than a fresh production probe. Sources: `src/api/app.ts`,
`src/api/index.ts`, `src/api/mock.ts`, `src/transport/readMockStatus.ts`, and
`src/durable-objects/GateConnection.ts`.

| Endpoint                        | Implemented behavior                                                    | Frontend readiness                                                |
| ------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `GET /health`                   | Public service health/version, no-store                                 | Useful for service availability only                              |
| `GET /api/v1/gates/mock/status` | Read-only mock telemetry, `MOCK_READER_TOKEN` bearer required, no-store | Not a browser-session API; never expose this token to the browser |
| `GET /devices/mock/connect`     | Device WebSocket, provisional authentication through native `KVS.Get`   | Device transport only; the browser must not connect here          |

The Worker currently selects the fixed `mock` Durable Object. There are no
browser-user/session, home-gate status, motion, history, or command-result routes.
The route names in the main project handoff's proposed API section are plans,
not implemented endpoints. Native device authentication work does not provide
browser-user authentication.

## Approved frontend behavior

The React/Vite project is in `frontend/`. The latest UI decisions supersede
older visual requirements in `smartGate-frontend-handoff.md`:

- Top left: a green/red connection dot and last-opened date/time. Top right:
  authenticated user's name, with email as the fallback.
- On foot is left, By car is right; equal heights, By car wider. Captions are
  **Partial opening** and **Full opening**.
- **STOP** is a separate button below them. The owner's latest clarification is
  that this represents **stop behavior**, not a START/STOP toggle.
- The owner previously specified that STOP uses the same underlying request as
  Gate. Treat that mapping as an implementation detail. Do not label STOP as a
  toggle, start an opening animation from it, or silently reinterpret it as an
  opening intent.
- Full opening's animation is **12 seconds**. On foot's animation is **8 seconds**;
  its two feet move independently, with no trailing footprints. These are UI
  timings, not proof of motion, device completion, or measured gate position.
- Latest owner decision: STOP is enabled only during an active opening in the
  app, with fresh online status and control permission. It is disabled while
  idle and after opening finishes or STOP is submitted. The app does not infer
  remote-started physical motion from telemetry.
- After STOP, both opening buttons become available immediately; no frontend
  cooldown follows STOP. STOP is unavailable during the normal completion cooldown.
- The owner removed the visible "Gate position unknown" sentence. Physical
  position still cannot be inferred from connectivity, relay output, or an ACK.

Currently all interactions are local demo timers; there are no frontend fetches
or hardware commands. The sample user is Alex Morgan, the sample last-opened
time is two hours before page load, and the sample status renews locally every
30 seconds. Live mode must replace these fixtures, not mix them with real data.

## Minimum browser contract needed

These are proposed route names, aligned with the main project handoff. Please
publish the final exact paths, JSON shapes, status codes, and authentication
behavior before frontend integration. Existing secure equivalents are welcome.

| Capability             | Proposed interface                                                                 | Required behavior                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session and user       | `GET /api/v1/me`, plus documented login/logout flow                                | Verified user ID, display name/email, allowed gate ID and permissions; JSON 401/403 or an explicitly documented login response                    |
| Gate status            | `GET /api/v1/gates/{gateId}/status`                                                | Authorized read; online/offline/unknown state, observation time, temperature and simulation flag; distinguish backend failure from device offline |
| Full opening           | `POST /api/v1/gates/{gateId}/trigger`                                              | Authorized gate pulse; command ID, idempotency, accepted/rejected result, expiry and device outcome tracking                                      |
| Partial opening        | `POST /api/v1/gates/{gateId}/pedestrian`                                           | Authorized device-supported timed sequence; exact supported protocol verified against Shelly capabilities                                         |
| STOP behavior          | Same Gate request mapping as specified by the owner; scheduling details to resolve | Explicit stop intent in the UI; document admission during an active sequence and cancellation of any pending timed pulse                          |
| Command reconciliation | `GET /api/v1/commands/{id}` or an equivalent documented mechanism                  | Distinguish acceptance, ACK, completion, rejection, expiry and unknown outcome; a timeout must not become success                                 |
| Last-use information   | Include in status, or `GET /api/v1/gates/{gateId}/history`                         | Server-sourced timestamp with precise event semantics; null when unknown                                                                          |

A gates-list endpoint and a complete activity-feed UI are not necessary for this
single-gate screen. An authorized gate ID from the session and last-use metadata
in status can keep the first integration small. A browser-authenticated mock
gate is a useful first end-to-end target while physical-device checks remain
pending; it must remain explicitly simulated.

## Details that need backend decisions

### Browser authentication and hosting

- Define the browser authentication provider/flow, session expiry, revocation,
  logout, and gate-scoped authorization. Use actual session identity for the user
  display and command audit records.
- Prefer serving UI and API on the same HTTPS origin. Document the development
  origin arrangement; if cross-origin access is needed, specify exact allowed
  origins and credential behavior. Define CSRF/origin protection for mutations.
- Keep `.dev.vars`, reader/device tokens and provider credentials server-side.
  Do not solve integration with a token-paste UI, `VITE_*` secret, localStorage
  token, or an unauthenticated proxy around the protected mock API.
- Preserve existing Worker/device routes when adding frontend asset hosting.
  Recurring cost must remain zero; do not buy a domain or enable paid services.
- The current LAN HTTP preview is only a development server. Android app
  installation is a separate follow-up requiring an HTTPS deployment and app
  installation metadata; it is not implemented by this handoff.

### STOP and timed partial opening

- STOP must not be rejected solely because the app's opening animation or normal
  opening cooldown is active. The backend, not a browser timer, must coordinate
  the operation and report what was accepted.
- Resolve how a manual STOP affects an outstanding pedestrian sequence. A delayed
  second pulse must not silently fire later and restart motion after STOP.
- The hardware's shared pulse is state-dependent, and the app may not know motion
  started by a remote. If stop-only semantics cannot be guaranteed from an unknown
  hardware state, document that limitation and resolve the contract before
  enabling real STOP. Do not claim a generic pulse guarantees stopping.
- If intent metadata is needed for scheduling/audit while using the shared
  request mapping, specify it explicitly. There is no requested separate
  START/STOP toggle control or invented Shelly stop RPC.
- Keep the timed pedestrian sequence on a supported device/backend mechanism;
  the frontend's 8-second animation must never schedule the second hardware pulse.

### Outcomes, timestamps and refresh

- Give each deliberate action a new command/idempotency ID. Reusing an ID must
  return the existing outcome without another physical action. Specify retention,
  duplicate handling and how STOP interacts with serialization.
- Do not queue motion offline or replay it after reconnect. Do not automatically
  retry an ambiguous mutation with a new ID. Backend records alone do not prove
  exactly-once physical execution or device reboot recovery.
- Return observation timestamps/freshness guidance, finite temperature in Celsius,
  and whether data comes from a mock. Do not substitute fixture values when a live
  read fails. Prefer a consistent no-store JSON error envelope and documented
  unauthorized, forbidden, offline, busy, timeout/unknown and service-error codes.
- "Last opened" is a UI label, not evidence that opening was observed. If the
  backend only knows the last accepted/acknowledged pulse, expose that timestamp
  under an accurate field such as `lastTriggeredAt` and state its semantics. The
  frontend can align its live label; never fabricate a physical opening time from
  a successful read or from the 12-second animation ending.
- Publish a status-refresh strategy and rate limits. Browser polling should be
  bounded, non-overlapping, paused when hidden and backed off on failure; a
  successful `/health` response must never turn the device dot green.

## Acceptance and handback

1. Provide the finalized browser API contract and authentication entry point,
   including example success/error payloads without credentials.
2. Verify an authorized browser can read mock status and its actual session user;
   unauthorized users and users without gate access are rejected.
3. Verify commands against a suitable simulator/disconnected setup, covering
   duplicates, expiry, offline, disconnect/timeout, concurrent users, STOP during
   partial opening, and no deferred replay. Separate tested backend behavior
   from unverified physical Shelly behavior.
4. Provide command-result and last-use semantics, plus the test/deployment status.
   Leave real motion gated until the existing hardware acceptance requirements
   are satisfied.
5. Record the integration contract in this checkout so `gate-ui` can replace the
   demo adapter.

The backend chat owns API, device transport, authentication and cloud deployment.
The frontend chat owns `frontend/`. Both chats share this checkout and currently
have uncommitted changes. Preserve each other's work, coordinate additive edits
to shared configuration, and do not commit another chat's unfinished files.

Latest frontend verification before this documentation-only handoff:
`npm run check:frontend` passed all 23 tests, lint, formatting, TypeScript and the
production build. No live frontend connection, real login, real gate command,
or production frontend deployment has been claimed.
