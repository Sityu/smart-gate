# smartGate

Backend-first gate control for a Shelly 1 Gen3 and BFT ALPHA. The initial software
foundation uses TypeScript, Hono, Cloudflare Workers, and a SQLite-backed Durable
Object. Recurring cloud cost must stay at 0 HUF on verified Free plans.

## Current scope

M1 provides a public `GET /health` endpoint and the project tooling. The
`GateConnection` Durable Object is registered with a SQLite migration but has no
device behavior yet. No gate status, WebSocket, or motion routes are exposed.
Health reports the API process, not device connectivity or physical gate state.

The GitHub repository is public by the owner's subsequent decision. The original
[handoff](smartGate-MVP-handoff.md) preserves the planning context; its initial
private-repository requirement and "not started" status predate this setup.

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

## Checks

```bash
npm run check
```

This runs TypeScript, ESLint, Prettier, Vitest, and a Wrangler deployment dry run.
The dry run produces `dist/` without uploading anything. `npm run format` applies
formatting; `npm run test:watch` runs tests while editing.

GitHub CI runs these checks on pushes to `main` and pull requests. Dependencies
are pinned with a lockfile. A scoped npm override raises Miniflare's `ws` dependency
to 8.23.0 to address [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).
Remove the override once upstream includes a patched version.

## Deployment setup still required

M1 is complete only after GitHub CI passes and `/health` is reachable on a real
deployment. Cloudflare account access, the account's Free plan, quota/billing
settings, and deployment credentials have not been verified. This configuration
does not select a billing plan or prevent charges on an already paid account.

1. Verify the target account is on Workers Free and review its current
   [limits](https://developers.cloudflare.com/workers/platform/limits/) and
   [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
   Stay on Free; do not enable paid upgrades or overages.
2. Authenticate locally with `npx wrangler login`, then inspect the selected
   account using `npx wrangler whoami`. Keep credentials out of Git and chat.
3. Run `npm run check`, then `npm run deploy`. Wrangler prints the deployment URL.
4. Fetch that URL's `/health` endpoint and verify the response above.

For GitHub deployment, create a `production` environment, add a scoped
`CLOUDFLARE_API_TOKEN` environment secret for the target account, and a
`CLOUDFLARE_ACCOUNT_ID` environment variable. Use Cloudflare's Workers deployment
token permissions restricted to that account, not a global API key. The manual
**Deploy** workflow checks the project before deploying `main`. It does not deploy
on pushes or pull requests. Credentials are only passed to the deployment step.

The migration uses `new_sqlite_classes`, as required for the Free plan. No D1
database or other service needs provisioning. Device connectivity and user
authentication are the next milestones; see the handoff for their prerequisites.

## Layout

- `src/api/app.ts`: HTTP routes, also exercised directly by Vitest.
- `src/api/index.ts`: Worker entry point and Durable Object export.
- `src/durable-objects/GateConnection.ts`: connection object reserved for M2.
- `tests/`: API contract tests.
- `device/`: instructions for capturing the verified installed script.
- `wrangler.jsonc`: runtime configuration, binding, and SQLite migration.
- `.github/workflows/`: CI and manual deployment.
