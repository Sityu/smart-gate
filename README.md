# smartGate

> Current production — 2026-12-04, 19:55 Europe/Budapest: backend version
> `9e93dd1e-5cd1-4e21-b94b-57868429f256` enables real full opening, STOP and pedestrian
> control for existing gate controllers. The owner verified the installed native
> script bridge. Frontend assets and secrets were preserved. The owner subsequently confirmed that the deployed application works. Earlier read-only/not-deployed notes below are historical.
> See [hardware acceptance](device/hardware-acceptance.md).

Backend-first gate control for a Shelly 1 Gen3 and BFT ALPHA. The initial software
foundation uses TypeScript, Hono, Cloudflare Workers, and a SQLite-backed Durable
Object. Recurring cloud cost must stay at 0 HUF on verified Free plans.

## Current scope

The public `GET /health` endpoint reports the API process, not device connectivity
or physical gate state. The backend now has a shared device interface, configurable
mock/Shelly connections, and stable `/api/v1/gates/main/...` routes. Mock controls
include full opening, STOP, and simulated partial opening. Real Shelly control now supports full opening, STOP and the installed pedestrian script behind a deployment setting; production remains read-only. See [connection modes and the UI integration contract](device/connection-modes.md).
Production selects the physical Shelly in read-only mode as of 2026-12-04,
version `eb148297-6e36-4f38-b5c3-1495232e17e9`. Its script export and local connection
configuration are verified. After the requested reboot, the owner confirmed
authenticated native WSS and live physical telemetry at 19:13 Europe/Budapest.
Physical controls remain disabled. See the
[hardware acceptance record](device/hardware-acceptance.md).

Use `npm run dev` with `npm run mock:local` for local mock development. The
[cloud mock instructions](device/cloud-mock.md) apply only when the deployed
backend selects mock mode. The production backend runs on Cloudflare.

The cloud mock flow was verified on 2026-12-03, including native `KVS.Get`
credential verification over headerless WSS, protected status, rejection of
incorrect credentials/duplicate devices, and stop/restart. The device adapters were
deployed in mock mode on 2026-12-04, version
`fd267d48-5d88-46fe-a8f1-8dec4da57139`, from backend commit `619bc97`. The release
passed 132 backend tests and 100 frontend tests. Live checks verified health,
authentication boundaries, and fresh telemetry through both stable and legacy
status routes. Restart the mock on the development Mac to load partial-opening
support; the UI integration contract remains in the connection-modes guide.
See the [authentication design and pending hardware checks](device/native-auth.md).

The GitHub repository is public by the owner's subsequent decision. The
[handoff](smartGate-MVP-handoff.md) records the roadmap and verified progress.
Frontend work is now authorized in a separate chat using simulated data; see
the [frontend handoff](smartGate-frontend-handoff.md). Backend development
continues independently in the original chat.

## Browser authentication

Invite-only passkey enrollment and sign-in are deployed at
[the sign-in page](https://smart-gate.access-hub.workers.dev/auth).
See [User invitations](invitations.md) for generating and sharing enrollment
links, granting control permission, and revoking access.
Registration accepts an optional display name. Existing users without a name can
add one or skip after sign-in, then return to the gate app. Sign out is available
in the gate header; the sign-in page has no Back to gate or Sign out links. Production frontend builds
connect to the same session and mock-status API; Vite development keeps the demo.
Connected controllers can use full opening and STOP against the mock; partial opening remains disabled. The owner confirmed phone enrollment, mock status,
logout and repeat passkey sign-in on 2026-12-03.

The [mock command API contract](backend-mock-commands.md) is deployed and connected to the frontend, including a dedicated `/api/v1/gates/mock/stop` endpoint.
It records actor, expiry, idempotency and uncertain outcomes without replaying
commands after reconnect. STOP and full opening use the same fixed relay pulse.

Use the private local admin CLI to create an email-bound invitation or revoke a
user. Invitations and credentials stay outside Git; no email-delivery service or
Cloudflare Access setup is needed. See the [browser contract and runbook](backend-browser-plan.md).

## Portability

Keep this project as independent of Cloudflare as practical. Cloudflare is the
initial hosting provider; moving providers should preserve gate rules, device
protocols, and public API contracts.

- Keep gate rules, command validation, authorization decisions, and data models in
  plain TypeScript without Cloudflare imports, bindings, or runtime types.
- Keep HTTP routes independent of Worker bindings. Pass application dependencies
  into the API when needed; assemble Cloudflare implementations at the Worker
  entry point.
- Isolate Durable Object storage, WebSocket lifecycle/hibernation, and any
  passkey verification and session storage in provider-specific adapters. Expose
  only the small operations the application actually needs, such as
  `GateTransport`; add interfaces alongside real behavior.
- Keep application tests runnable with Vitest without Wrangler or Cloudflare
  credentials. Test provider integrations separately in their runtime.
- Keep persisted records and device messages provider-neutral. When persistence
  is implemented, document how to export and restore essential state.

Today, `src/api/app.ts` has no direct Cloudflare dependencies. The Worker entry
point and `GateConnection` contain the platform integration. Local
serving and deployment still use Wrangler. Moving hosting will require a new
runtime adapter and replacements for any implemented Durable Object storage and
connection behavior; an alternative server is not implemented yet.

## Local development

Use Node.js 22.13 or newer in the 22 LTS line, or Node.js 24 LTS, and npm. Open this
folder directly in IntelliJ IDEA and select the installed Node interpreter.

```bash
npm ci
npm run dev
```

In another terminal:

```bash
curl -i http://127.0.0.1:8787/health
```

Expected response: HTTP 200, `Cache-Control: no-store`, and:

```json
{ "status": "ok", "service": "smart-gate", "version": "0.1.0" }
```

Local development needs no Cloudflare login or Shelly access. Wrangler binds to
loopback and keeps local runtime state in the ignored `.wrangler/` directory.
No local secrets are required yet; `.dev.vars.example` documents where future
secrets belong. `.idea/` is also ignored.

## Frontend preview

The mobile-first React frontend uses local simulated data and requires no device,
credentials or backend connection. From this folder:

```bash
npm --prefix frontend ci
npm run dev:frontend
```

Open <http://127.0.0.1:5173>. Dependencies stay in the Git-ignored
`frontend/node_modules/` directory. See the [frontend README](frontend/README.md)
for demo scenarios and connected mode. Production builds serve the frontend at
`/` on the existing Worker, using passkey sessions and read-only mock status.
Real motion remains unavailable; local demo interactions stay in the browser.

## Checks

To develop without hardware, run `npm run mock:shelly` in one terminal and
`npm run mock:probe` in another. See [device instructions](device/README.md) for
the simulated export and the later real-device backup. This mock is local;
the deployed backend continues to run on Cloudflare. No credentials are needed
for mock development, and no credentials are uploaded to GitHub.

```bash
npm --prefix frontend ci
npm run check
```

This runs TypeScript, ESLint, Prettier, Node and Workers-runtime Vitest tests,
and a Wrangler deployment dry run, followed by frontend lint, formatting, UI tests,
type checks and a production build. The Workers tests use explicit synthetic
credentials and never read `.dev.vars`. They exercise authentication, fresh
telemetry, hibernation, timeout, disconnect, and reconnect behavior.
The dry run produces `dist/` without uploading anything. `npm run format` applies
formatting; `npm run test:watch` runs tests while editing.

GitHub CI runs these checks on pushes to `main` and pull requests. Dependencies
are pinned with a lockfile. A scoped npm override raises Miniflare's `ws` dependency
to 8.23.0 to address [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).
Remove the override once upstream includes a patched version.

## Deployment

The first backend deployment was verified on 2026-12-03:

- [Live health endpoint](https://smart-gate.access-hub.workers.dev/health):
  HTTP 200, version `0.1.0`, and `Cache-Control: no-store`.
- [GitHub CI](https://github.com/Sityu/smart-gate/actions/runs/47078073343) passed
  for foundation commit `4902d6a`.
- The account dashboard showed the Free plan's 100,000-request daily allowance
  and Upgrade option. No paid plan was enabled.
- Deployment version: `2d397c64-c6cc-4834-b2d3-f26e0b4f6a0f`.
- Public device-status and trigger routes returned HTTP 404. No device was
  connected or changed.

Deployment runs locally through Wrangler OAuth. Credentials stay on the local
machine, outside the repository; do not upload them to GitHub, including GitHub
Actions secrets. GitHub Actions only runs checks and a deployment dry run.
The installed Shelly script has a verified private export. Mock runtime
tokens are generated locally in the ignored `.dev.vars` file and deployed as
Cloudflare secrets; they never go to GitHub. Billing details
could not be read through MCP with its current scopes; plan verification used
the owner's dashboard screenshot. This configuration does not select a billing
plan or prevent charges if the account is later upgraded.

For subsequent deployments:

1. Verify the target account is on Workers Free and review its current
   [limits](https://developers.cloudflare.com/workers/platform/limits/) and
   [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
   Stay on Free; do not enable paid upgrades or overages.
2. Authenticate locally with `npx wrangler login`, then inspect the selected
   account using `npx wrangler whoami`. Keep credentials out of Git and chat.
3. Run `npm run check`, then `npm run deploy`. For the first mock deployment,
   run `npm run mock:setup` and use `npm run deploy -- --secrets-file .dev.vars`.
   Existing secrets are retained on subsequent deployments. Wrangler prints the URL.
4. Fetch that URL's `/health` endpoint and verify the response above.

The migration uses `new_sqlite_classes`, as required for the Free plan. No D1
database or other service needs provisioning. Device connectivity and user
authentication are the next milestones; see the handoff for their prerequisites.

## Layout

- `src/api/app.ts`: HTTP routes, also exercised directly by Vitest.
- `src/api/index.ts`: Worker entry point and Durable Object export.
- `src/api/mock.ts`: provider-independent authentication and mock routes.
- `src/durable-objects/GateConnection.ts`: hibernating mock connection adapter.
- `src/transport/ReadonlyShellyRpc.ts`: provider-neutral read-only RPC client.
- `scripts/`: local Shelly mock, telemetry probe, and private script exporter.
- `tests/`: API, RPC correlation, disconnect, and mock export/connectivity tests.
- `device/`: mock and real-device export instructions; ignored private backups.
- `wrangler.jsonc`: runtime configuration, binding, and SQLite migration.
- `.github/workflows/`: CI checks only; deployment runs locally.
