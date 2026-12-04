# Browser authentication and read-only mock status

Updated 2026-12-03. Owner decision: invite-only enrollment and passkey sign-in,
with phone fingerprint, face recognition or device PIN as user verification.
Cloudflare Access, email PIN login and Zero Trust onboarding are not used.

The subsequent [mock command contract](backend-mock-commands.md) adds explicit
mock-control grants, full-opening and STOP endpoints, command tracking and
history. Its control and last-trigger semantics supersede the read-only slice
described in the historical verification record below. Real-device control
remains disabled in production. The local [device adapter contract](device/connection-modes.md) adds opt-in real full opening/STOP and renames permission columns to device-neutral gate names, preserving existing grants and sessions. No separate Shelly permission or passkey migration is required.

## Implementation and readiness

The backend implements invitation creation, passkey registration/authentication,
server-side sessions, logout, revocation and authorized mock telemetry. The
separate `/auth` page allows enrollment, sign-in and optional display-name setup, with a return
to the gate app after successful enrollment or sign-in; the gate-control
frontend now has a same-origin session/status adapter and static-asset hosting
configuration. Production builds use that adapter; Vite development retains the
fixture demo. Frontend deployment is tracked separately from the backend version below. On 2026-12-03, the owner
confirmed phone enrollment, reading mock status, logout and passkey sign-in again
all work. No gate motion is enabled.

SimpleWebAuthn verifies passkey responses against the configured exact origin,
RP ID, one-use challenge and user verification. The backend stores credential
public keys; private keys and biometric data remain with the authenticator.
An application cannot require fingerprint specifically: the authenticator may
use a face scan or device PIN instead. See
[SimpleWebAuthn passkeys](https://simplewebauthn.dev/docs/advanced/passkeys).

## Verification record

Deployed 2026-12-03, version `8a1954b8-fe5a-4d1f-9fe7-c4bce04e1fd1`.
The project check passed: 54 Node tests, 35 Workers tests, TypeScript, lint,
formatting and deployment dry run; the parallel frontend's 24 tests and build
also passed. The two final Workers tests additionally verify a real passkey
session reading fresh mock telemetry and revocation during enrollment/sign-in.

Live checks: `/auth` and `/health` return 200; unauthenticated `/me` and mock
status return 401; cross-origin login returns 403. The private invitation returned
registration options requiring discoverable credentials and user verification;
an invalid proof returned 401 without enrolling an account. No real user passkey
has been registered by the agent. The owner subsequently confirmed successful
phone enrollment, mock status, logout and repeat passkey sign-in on 2026-12-03.
Both household users have now enrolled, and the owner confirmed mock controls work for both after explicit control grants on 2026-12-03. No
credentials or recipient addresses are included in repository-visible files.

## Enrollment and administration

1. Run `npm run auth:setup` locally to add a separate random `AUTH_ADMIN_TOKEN`
   to the existing ignored `.dev.vars`. It does not print or overwrite credentials.
2. Deploy with `npm run deploy -- --secrets-file .dev.vars` after checks.
3. Run `npm run auth:invite -- --email recipient@example.invalid` using the real
   recipient privately. The CLI writes a mode-0600 invitation file under ignored
   `.auth/`; neither the recipient nor link is written into source control.
4. Share that link privately with the intended person. No email is sent by the
   application. Opening `/auth#invite=...` and choosing **Create passkey** enrolls
   that invitation's assigned email. The link fragment is removed immediately
   from the visible URL and is never part of the HTTP request URL.
5. Subsequent visits to `/auth` use **Sign in with passkey**. No email or password
   entry is required. Successful enrollment or sign-in returns automatically to
   the gate app, where mock status is displayed. Sign out is available in the gate header.
6. `npm run auth:revoke -- --email recipient@example.invalid` blocks the account,
   its existing sessions and pending invitations. A browser session cannot
   administer invitations or revocations.

Invitations expire after 24 hours and authorize one successful enrollment.
Reissuing a pending invitation invalidates the previous link. Existing enrolled
addresses cannot be silently re-enrolled. The email is an owner-assigned identity
label, not an independently verified email claim: possession of the privately
shared invitation authorizes enrollment. There is no automatic password/email
recovery. Lost-passkey recovery and adding extra credentials require a later,
explicitly designed admin flow; revocation is available now.

## Browser contract

All calls use the same HTTPS origin with `credentials: "same-origin"`.
Every POST requires `Content-Type: application/json` and the exact `Origin`.
Cross-origin mutations are rejected; there is no CORS allowlist or token-paste UI.

| Method | Path                            | Body / result                                                                        |
| ------ | ------------------------------- | ------------------------------------------------------------------------------------ |
| GET    | `/auth`                         | Enrollment, sign-in and optional display-name page                                   |
| POST   | `/api/v1/auth/register/options` | `{ "token": "private-invitation" }`; registration options and ceremony cookie        |
| POST   | `/api/v1/auth/register/verify`  | SimpleWebAuthn registration response with optional `name`; session cookie on success |
| POST   | `/api/v1/auth/login/options`    | `{}`; discoverable-passkey authentication options and ceremony cookie                |
| POST   | `/api/v1/auth/login/verify`     | SimpleWebAuthn authentication response; new session cookie on success                |
| POST   | `/api/v1/auth/logout`           | `{}`; revokes current server session and clears cookies                              |
| GET    | `/api/v1/me`                    | Verified session user and current gate permissions                                   |
| GET    | `/api/v1/gates/mock/status`     | Fresh simulated telemetry for a session with mock read permission                    |

Use `startRegistration({ optionsJSON })` / `startAuthentication({ optionsJSON })`
from SimpleWebAuthn's browser package. The browser handles the opaque
`__Host-smartgate_session` and `__Host-smartgate_ceremony` cookies; they are
Secure, HttpOnly, SameSite=Strict, Path=/, without a Domain attribute. No device,
developer-reader or admin token belongs in frontend code or browser storage.

Example `/me` response (synthetic identity):

```json
{
  "user": {
    "id": "opaque-user-id",
    "email": "recipient@example.invalid",
    "name": null
  },
  "gates": [{ "id": "mock", "permissions": ["read"] }]
}
```

A session with no gate permission has an empty `gates` list and receives 403
on status. Gate permission and revocation are checked on each request. Display
email when `name` is null; never substitute a sample account.

Status keeps the existing `id`, `simulated`, `online`, `firmware`, `temperature`
(Celsius), `wifiRssi`, `relayActive`, `gatePosition` and `observedAt` fields. Browser
responses additionally include `lastTriggeredAt`: the latest acknowledged mock
full-opening request in retained history, otherwise null. This does not establish
that the gate opened. See the command contract for history retention and outcomes.
Developer Bearer access remains supported on the same status route, with its
previous response shape. Device WSS authentication remains separate.

Responses are no-store JSON. Error envelope: `{ "error": "CODE" }`.

| Status    | Code / meaning                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------- |
| 400       | `INVALID_JSON`, `INVALID_REQUEST`, `INVALID_EMAIL`                                             |
| 401       | `UNAUTHORIZED` (missing/expired/revoked session), `AUTH_FAILED` (invalid proof or ceremony)    |
| 403       | `INVITATION_INVALID`, `ORIGIN_REJECTED`, `FORBIDDEN` (missing gate permission)                 |
| 409       | `ALREADY_ENROLLED` (admin invitation request)                                                  |
| 413 / 415 | `BODY_TOO_LARGE` / `JSON_REQUIRED`                                                             |
| 429       | `RATE_LIMITED` or `AUTH_BUSY`; retry later, never loop immediately                             |
| 502       | `INVALID_DEVICE_STATUS`                                                                        |
| 503       | `DEVICE_OFFLINE`, `RPC_BUSY`, `MOCK_NOT_CONFIGURED`, `AUTH_NOT_CONFIGURED`, `AUTH_UNAVAILABLE` |
| 504       | `RPC_TIMEOUT`                                                                                  |

An offline device and a backend/authentication failure are different states.
Only a fresh successful telemetry read establishes online status. Polling policy
for the eventual frontend: at most once per 30 seconds, no overlap, pause when
hidden, back off failures up to two minutes, stop on 401/403. Mark observations
older than 45 seconds stale. The verification page reads only on button click.

## Storage, expiry and deployment boundary

A SQLite-backed `HouseholdAuth` Durable Object coordinates this household's
invitations, users, public keys, challenges, hashed opaque sessions and short-lived
rate buckets. It is separate from the device connection object. Invitations,
ceremonies and sessions are stored as SHA-256 token hashes. Ceremony challenges
expire after five minutes and are consumed before verification, including failed
attempts. Sessions have an absolute 12-hour lifetime, bounded to ten per user.
Logout revokes the current session; admin revocation blocks all of that user's
sessions and later passkey logins. Expired records are cleaned during auth work;
there are no recurring alarms or paid services.

Authentication attempts are limited to 30/minute per hashed connecting IP and
120/minute for the household, with at most 100 pending ceremonies. These are
small-household limits, not a general DDoS guarantee. IPs behind the same NAT
share a bucket. No credential, invitation, raw proof or identity is logged.

Passkeys are bound to `APP_ORIGIN` and its hostname as RP ID. Production uses
`https://smart-gate.access-hub.workers.dev`; do not change domains expecting
existing passkeys to migrate automatically. Tests use synthetic identities,
real software-generated signatures and a separate test origin. There is no
production authentication bypass or test signing key.

On 2026-12-04, the account subdomain changed to `access-hub`. The two existing
accounts and their authentication records were reset through a one-time
administrative database operation; gate history was preserved. Fresh enrollment
and control grants use the existing tools described in [User invitations](invitations.md).
No recovery flow or reset API was added.

## Motion and STOP boundary

Owner clarification (2026-12-03): STOP sends exactly the same Shelly command as
full opening, with the same relay pulse parameters. The dedicated browser `/stop`
route uses that same pulse; no separate Shelly stop RPC is required. STOP remains a separate UI action
and intent for scheduling/audit, without starting an opening animation.
The shared BFT input is state-dependent:
a pulse cannot guarantee stopping when physical motion/state is unknown. A UI
animation or RPC acknowledgement cannot resolve that uncertainty.

New and existing users retain only `read` until the local administrator explicitly
grants mock control. The subsequent command slice supports full opening and STOP
against the mock. STOP has no animation cooldown but is rejected while a command
is in flight or the relay is energized; it is never queued. Pedestrian requests
are recorded and rejected until the installed script and cancellation of its
second pulse are verified. No delayed pedestrian pulse is scheduled by this backend.

The [mock command contract](backend-mock-commands.md) defines command IDs,
idempotency retention, expiry, actor attribution, outcome queries, concurrency
and last-use records. It never queues commands offline or replays an ambiguous
operation after reconnect. Backend deduplication alone cannot guarantee
exactly-once physical execution.

### Display names (2026-12-04)

Users have an optional `name` stored separately from their email. Registration
accepts `name` beside the WebAuthn proof; omitted or empty names preserve the email
fallback. Names are trimmed, normalized to NFC and limited to 80 characters without
control characters. Invalid names return `400 INVALID_NAME`.

`POST /api/v1/auth/profile` accepts `{ "name": "Éva" }` and returns the saved name.
It requires the current session, same-origin JSON, and the auth rate limit. It only
updates that user's name, never email, credentials or gate permissions. Missing or
expired sessions return 401. Existing users are offered optional name setup on their
next sign-in. `/api/v1/me` returns the persisted name or null.

An idempotent additive SQLite migration introduces `users.name`; existing users,
passkeys and sessions are preserved. Runtime tests cover upgrading an old schema,
repeated object initialization, name persistence, origin checks and expired sessions.
