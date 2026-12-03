# Browser integration: backend plan

Updated 2026-12-03 after reviewing
[the frontend handoff](frontend/backend-integration-handoff.md).

## Readiness

Browser integration is **not ready**. The deployed backend supports a developer
reader token and an authenticated mock device only. Native device authentication
does not authenticate a browser user. The latest mock deployment and evidence
are recorded in [device/native-auth.md](device/native-auth.md).

The next implementation slice is an authenticated, read-only browser session
and mock status. Motion remains unavailable. The frontend must keep its demo
adapter until the login flow and the following target contract are implemented
and verified. These paths and fields are a plan, not deployed promises.

## Target read-only contract

- `GET /api/v1/me`: verified user identity and gate permissions. Example:
  `{"user":{"id":"example-user","name":null,"email":"user@example.invalid"},"gates":[{"id":"mock","permissions":["read"]}]}`.
  Name/email come from verified identity claims; the user ID is the stable key.
- `GET /api/v1/gates/mock/status`: retain the existing fresh telemetry fields,
  including `simulated: true`, `online: true`, `observedAt`, finite Celsius
  `temperature`, and `gatePosition: "unknown"`. Add `lastTriggeredAt: null` until
  an actual backend command record exists. It will describe acknowledged pulse
  dispatch, never an observed physical opening. The frontend's live label must
  match that meaning. No fixture timestamp is substituted.
- Reuse the current `{"error":"CODE"}` JSON envelope and `Cache-Control:
no-store`. The browser adapter returns JSON 401 `UNAUTHORIZED` for a missing
  or expired session and 403 `FORBIDDEN` for missing gate permission.
- Preserve existing status failures: 503 `DEVICE_OFFLINE`, 503 `RPC_BUSY`,
  504 `RPC_TIMEOUT`, 502 `INVALID_DEVICE_STATUS`, and 503
  `MOCK_NOT_CONFIGURED`. Only `DEVICE_OFFLINE` establishes a disconnected device;
  other failures mean unavailable/unknown. A public health response never proves
  device connectivity. Unknown gate IDs return 404.
- A browser session and the developer reader token are separate authentication
  mechanisms. Once implemented, both must enter the same authorized status
  service; no browser code receives or forwards the reader/device credential.

Polling proposal: one request on entering the visible screen, then at most once
every 30 seconds; never overlap requests. Pause when hidden, back off failures
up to two minutes, and stop on 401/403. A view older than 45 seconds is stale,
not evidence of an online device. Verify request quotas and multi-user behavior
before finalizing these intervals; they are application policies, not Shelly
capabilities.

## Authentication and implementation order

1. Validate a zero-cost browser identity option and HTTPS hosting arrangement.
   Cloudflare Access is the existing candidate, not an already configured login
   system. Verify its worker-hostname support, API login/error behavior, logout,
   session expiry/revocation, and separation from device WSS before selecting it.
   Do not purchase a domain or enable a paid plan.
2. Record the selected login/logout entry points and exact session behavior.
   Validate identity server-side, map the verified subject to a gate allowlist,
   and deny access by default. Keep the provider adapter separate from permission
   checks. Return actual session identity; never trust a caller-supplied email.
3. Implement and test `/me` and browser-authorized mock status. Preserve existing
   device/developer flows. Cover absent/expired/invalid identity, wrong issuer
   or audience as applicable, and a valid user without gate permission.
4. Coordinate same-origin HTTPS frontend assets with the frontend chat, preserving
   API/device route precedence. Document local development origins. Before any
   future cookie-authenticated mutations, define CSRF and origin protections.
5. Verify the actual browser login, identity, authorization, fresh mock telemetry,
   stale/offline states and logout on the deployed Free setup. Publish the exact
   contract and readiness in this file before frontend integration.

## Motion and STOP boundary

Owner clarification (2026-12-03): STOP sends exactly the same Shelly command as
full opening, with the same relay pulse parameters. Both use the shared trigger
route; no separate Shelly stop RPC is required. STOP remains a separate UI action
and intent for scheduling/audit, without starting an opening animation.
The shared BFT input is state-dependent:
a pulse cannot guarantee stopping when physical motion/state is unknown. A UI
animation or RPC acknowledgement cannot resolve that uncertainty.

This slice grants only `read`; motion routes remain absent. The command mapping
is decided. Before enabling motion, verify a supported way to cancel any pending
pedestrian second pulse when STOP is requested. STOP must
not be blocked merely by a UI animation or opening cooldown, and a delayed pulse
must not fire after it and restart motion. If the hardware cannot support those
semantics, explicitly resolve the control behavior with the owner before enabling
it. Preserve STOP intent even though the Shelly command is identical to full opening.

Command IDs, idempotency retention, expiry, actor attribution, outcome queries,
concurrency and last-use records belong to the subsequent backend slice. It must
not queue motion offline or replay an ambiguous operation after reconnect.
Backend deduplication alone cannot guarantee exactly-once physical execution.
