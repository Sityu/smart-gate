# Mock command API and frontend handoff

Current contract: [connection modes](device/connection-modes.md) and the
[stable UI handoff](frontend/stable-api-handoff.md) supersede the original mock-only
slice below. Production is read-only Shelly. Local code now supports opt-in real
full opening and STOP; it is not deployed yet. Gate permissions are device-neutral,
and the legacy mock-control administration route is an alias for the gate grant.

Updated 2026-12-03. This extends [browser authentication](backend-browser-plan.md).
Only gate `mock` is registered. No physical Shelly is contacted. The frontend
chat owns wiring these endpoints into the screen; the connected screen currently
uses read-only status and keeps controls disabled.

## Authorization

Use the existing same-origin passkey session cookie. No device, developer-reader
or administrator credential belongs in the browser. `/api/v1/me` returns
`permissions: ["read", "control"]` for a mock controller and `["read"]` for a
reader. Enrollment and migration grant **no control permission by default**.
Read permission allows status, command lookup and household mock history.

Grant or remove mock control privately from the development Mac:

```bash
npx tsx scripts/auth-admin.ts --email recipient@example.invalid --mock-control grant
npx tsx scripts/auth-admin.ts --email recipient@example.invalid --mock-control revoke
```

The CLI uses the ignored local admin secret. Its protected backend endpoint is
`POST /api/v1/admin/mock-control` with `{ "email": "…", "enabled": true }`.
Only an existing, non-revoked enrolled user can receive the grant. Removing mock
control retains read access; the existing `auth:revoke` blocks the whole account.
Current permission is checked on each request and again before dispatch.

## Routes

| Method | Path                            | Purpose / body                                                                                                        |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/gates/mock/trigger`    | Full opening: `{ "intent": "full_open", "expiresAt": "ISO timestamp" }`                                               |
| POST   | `/api/v1/gates/mock/stop`       | STOP: `{ "expiresAt": "ISO timestamp" }`                                                                              |
| POST   | `/api/v1/gates/mock/pedestrian` | Tracked rejection: `{ "expiresAt": "ISO timestamp" }`                                                                 |
| GET    | `/api/v1/commands/:id`          | `{ "command": { … } }`, or 404                                                                                        |
| GET    | `/api/v1/gates/mock/openings`   | `{ "openings": [{ "id", "at", "intent", "by": { "name", "email" } }] }`, latest 10 acknowledged full/partial openings |
| GET    | `/api/v1/gates/mock/history`    | `{ "commands": [ … ] }`, newest 50 first                                                                              |

All POSTs require `Content-Type: application/json`, exact same-origin `Origin`,
and `Idempotency-Key: <UUID>`. Browser fetch supplies Origin automatically.
Bodies are limited to 1 KiB; unknown fields, raw RPC parameters and supplied
actor identities are rejected. There are no query parameters or CORS exceptions.
Responses use `Cache-Control: no-store`.

Create an expiry with `new Date(Date.now() + 15000).toISOString()`. It must be
canonical UTC ISO format, at most 30 seconds in the future. An already-expired
well-formed request is recorded as expired and never dispatched. This deadline
limits when the backend may **send** the pulse, not when hardware completes it.

For compatibility, the trigger route also accepts `intent: "stop"`; it has the
same behavior as the dedicated STOP route. Prefer `/stop` in new frontend code.
Do not pass an intent in the dedicated STOP or pedestrian body.

## Response and retry contract

Newly admitted online commands wait for their attempt to finish and return 200
with the terminal outcome in the original HTTP response. There is no normal-path
result polling delay. `Location: /api/v1/commands/<id>` still supports recovery
and later lookup. For example, an acknowledged request returns:

```json
{
  "duplicate": false,
  "command": {
    "id": "opaque-UUID",
    "gateId": "mock",
    "simulated": true,
    "actor": { "id": "user-UUID", "email": "recipient@example.invalid" },
    "intent": "full_open",
    "state": "acknowledged",
    "reason": null,
    "expiresAt": "2026-12-03T19:00:15.000Z",
    "createdAt": "2026-12-03T19:00:00.000Z",
    "updatedAt": "2026-12-03T19:00:01.000Z",
    "dispatchedAt": "2026-12-03T19:00:00.500Z",
    "acknowledgedAt": "2026-12-03T19:00:01.000Z",
    "physicalOutcome": "unknown"
  }
}
```

Actor identity comes from the authenticated session. History is visible to
authorized readers of this household's mock gate, including other users' IDs and
emails. It is not a public endpoint.

| State          | Meaning                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `accepted`     | Persisted, awaiting relay preflight and permission check                                       |
| `dispatching`  | Possible send recorded durably before sending the RPC                                          |
| `acknowledged` | Mock returned `was_on: false`; no physical completion claim                                    |
| `rejected`     | No pulse sent: offline, busy, relay active, revoked control, or unsupported pedestrian request |
| `expired`      | Deadline passed before send; no pulse sent                                                     |
| `failed`       | Preflight/interruption before send, or explicit device RPC error                               |
| `unknown`      | A pulse may have been sent; acknowledgement or execution continuity is uncertain               |

Use the original POST's terminal result immediately. HTTP 200 means the tracked
attempt finished, not that it succeeded: inspect `state` and `reason`. Relay
preflight and pulse acknowledgement each have a three-second timeout; the POST
also includes session checks, durable writes and network overhead. Keep the
browser's existing ten-second request timeout and uncertain-outcome recovery.
Tracking continues if the browser disconnects; a client abort never retries or
cancels a potentially dispatched pulse.

A duplicate arriving while the original is still executing returns 202 and its
current state without a second pulse. Only this recovery path needs result
lookups while `accepted` or `dispatching` (for example once per second, stop on
a terminal state, pause while hidden). A UI animation is
separate from command state. Never display `acknowledged` as physically open,
closed or stopped. The result remains queryable when the mock disconnects.

Persist one request's key **and original body** until its outcome is known.
After a lost HTTP response, an explicitly retried request must use both unchanged.
Duplicate requests return the same command, with `duplicate: true`: 202 while
pending, otherwise 200 even for a failed/rejected/unknown original. A changed
intent or expiry with the same user's key returns 409 `IDEMPOTENCY_CONFLICT`.
Keys are scoped to actor and gate. A new user action gets a new UUID. Never
automatically create a new key to retry an ambiguous operation.

| Initial response | Meaning                                                                        |
| ---------------- | ------------------------------------------------------------------------------ |
| 200              | Completed attempt; inspect the command state, including failure or uncertainty |
| 202              | Duplicate of an attempt still executing; no additional pulse                   |
| 400              | Invalid body, expiry or missing/invalid UUID key; no command created           |
| 401 / 403        | Missing session / missing permission or rejected origin; no command created    |
| 409              | Stored `COMMAND_BUSY`, or an `IDEMPOTENCY_CONFLICT` error                      |
| 410              | Stored `COMMAND_EXPIRED`                                                       |
| 413 / 415        | Body too large / JSON required; no command created                             |
| 422              | Stored `PEDESTRIAN_NOT_SUPPORTED`                                              |
| 503              | Stored `DEVICE_OFFLINE`, or configuration/storage/service failure              |

Tracked rejection responses have the same `{ command, duplicate }` envelope.
Validation/auth/service errors instead use `{ "error": "CODE" }`. Inspect the
body even when HTTP status is not 2xx. A 503 or lost response can be ambiguous if
the command was already admitted; use the original idempotency key to resolve it.
After admission, `RELAY_ACTIVE`, `CONTROL_REVOKED`, `PREFLIGHT_FAILED`,
`DEVICE_REJECTED`, `ACKNOWLEDGEMENT_UNCERTAIN`, `INTERRUPTED_BEFORE_DISPATCH`,
and `EXECUTION_INTERRUPTED` appear in the command's `reason` as applicable.
Device-supplied error messages are not returned.

## STOP and hardware limits

Full opening and STOP both send exactly:

```json
{
  "method": "Switch.Set",
  "params": { "id": 0, "on": true, "toggle_after": 0.5 }
}
```

This uses the documented native [Shelly Switch.Set API](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch/).
The mock simulates only relay output and auto-off. The physical firmware and
installation remain unverified. The BFT input is state-dependent, so this pulse
cannot guarantee stop-only behavior when actual physical state is unknown.

There is no animation-length cooldown: STOP may be requested whenever fresh
status and permission allow it. One in-flight command per gate is admitted;
STOP receives a tracked busy rejection while another command is in flight, or
`RELAY_ACTIVE` if preflight finds the relay already energized. It is **not queued**
for later execution. Do not retry it automatically. STOP does not start an
opening animation and does not update the full-opening timestamp.

Pedestrian requests are deliberately rejected before dispatch. There is no
invented script RPC, backend second-pulse timer or claimed cancellation support.
That means no delayed pedestrian pulse can fire after STOP in this slice. Keep
the pedestrian control disabled until the installed script and cancellation
semantics have been verified and a later contract enables it.

## Persistence and freshness

The existing SQLite `GateConnection` object stores the journal and serializes
admission. It persists `dispatching` before network send. An interrupted accepted
command becomes failed; an interrupted dispatching command becomes unknown.
Neither is replayed. A disconnect or timeout after dispatch also becomes unknown.
There is no offline queue, command retry loop or recurring alarm. Backend
deduplication cannot promise exactly-once physical execution.

Terminal records and their idempotency keys are retained for 30 days, cleaned
on new admission. Capacity is 10,000 retained commands per gate; exhaustion
returns `COMMAND_STORAGE_FULL` without a pulse. A previously pruned request's
unchanged expiry is already past, so it still cannot replay a pulse.

Browser status `lastTriggeredAt` is the latest **acknowledged full or partial opening request**
timestamp in retained history, otherwise null. It is not a last-opened timestamp.
STOP, failed and unknown outcomes do not update it. Physical position
remains unknown. When telemetry is unavailable, the status route still returns
its established offline/error response; history and command lookup remain usable.
Without `details` permission, last-trigger metadata remains null.
The developer-reader status response is unchanged.

## Verification

Direct-acknowledgement update deployed 2026-12-03, version
`d9de6285-ef05-44e1-9c4a-cccdf36d5499`. Opening and STOP now return their terminal
outcome on the original POST; the device WebSocket and pulse parameters are
unchanged. This removes the frontend's normal one-second polling wait and extra
result-fetch round trip. It does not claim faster physical actuation or a measured
phone response time. The owner subsequently confirmed on 2026-12-03 that mock
controls work for both enrolled household accounts after explicit control grants.
Phone acknowledgement latency after the update has not been measured.

Verification: 56 Node and 53 Workers tests passed, including delayed
acknowledgements, simultaneous duplicate requests, no second pulse, preflight
revocation/expiry and timeout/unknown results in the original response. The full
project check passed; two additional frontend compatibility tests then passed
with the complete 49-test frontend check. They verify that opening and STOP
consume the POST acknowledgement immediately and schedule no result lookup.
Only pending duplicate/recovery requests retain the 202/lookup path.

### Initial command-tracking deployment

Workers tests cover real software-signed passkey sessions, separate control
permission, same-pulse STOP, idempotency across eviction, command history and
attribution, preflight expiry/revocation, competing users, relay-active rejection,
lost/malformed acknowledgements, explicit RPC errors, recovery without replay,
origin/schema/token boundaries and migration of existing sessions. Local
WebSocket tests exercise the mock's 500 ms auto-off; transport tests reject
unrelated acknowledgement frames.

Deployed 2026-12-03, version `2869ca57-7088-46e6-827e-ff49eff521ef`.
`npm run check` passed: 56 Node tests, 51 Workers tests and 38 frontend tests,
TypeScript, lint, formatting, deployment dry run and frontend production build.
The credential scan found no local secret values in repository-visible files or
deployment artifacts. Deployment used local Wrangler authentication and retained
existing Cloudflare runtime secrets; no GitHub credentials or paid service were added.

Live checks: `/`, `/auth` and `/health` return 200. Unauthenticated session,
command lookup, history and all three control POST routes return 401 with
`no-store`; the physical home-gate STOP route returns 404. The owner's existing
enrolled account received an explicit mock-control grant through the private
CLI. The updated mock was restarted and returned fresh simulated status, with
its relay off. It remains running on the development Mac.

Status probe round trips were 9,463 ms initially and 1,521 ms on a later warm
read. These are status reads, not command-acknowledgement measurements; the
desired sub-500 ms command response has not been demonstrated.

Authenticated control behavior was verified in the Workers runtime using real
software-signed passkey sessions and a simulated device. Phone-to-cloud command
verification was pending frontend wiring at that deployment; the later owner
confirmation is recorded above. No production browser session was bypassed or
synthesized. Pedestrian and physical-device control remain disabled.

Browser status also returns `lastTriggeredBy: { name: string | null, email: string } | null`
from the same acknowledged opening as `lastTriggeredAt`. The name is resolved from
the opener's current saved profile, with the recorded email as fallback. STOP,
failed, rejected and unacknowledged commands do not change this pair. No opener is
invented when opening history is absent. This is available only through the
existing authenticated browser status route; developer-token telemetry is unchanged.

The browser-only `GET /api/v1/gates/mock/openings` endpoint returns the latest 10
retained acknowledged `full_open` and `pedestrian` commands, ordered by acknowledgement time (then
insertion order), newest first. Filtering happens before the limit, so STOP,
failed, expired and unknown outcomes cannot hide older successful requests.
`at` is the acknowledgement timestamp; `by.name` resolves the user's current saved
name, or null, and `by.email` is the actor email recorded with the command.
Each entry includes `intent` (`full_open` or `pedestrian`). The same contract applies
to `/api/v1/gates/main/openings` and the active device alias. Existing retained
pedestrian entries become visible without migration; pruned records cannot be recovered.
Session/read and `details` permission are required, queries are rejected, and responses are
`Cache-Control: no-store`. The endpoint works without device telemetry and returns
an empty list if no qualifying history exists. It does not expose physical gate
position or openings initiated by a remote control.
