# smartGate — MVP project handoff

**Status:** Local gate control was reported working; the Shelly is now disconnected. M1 backend is deployed. M2 native-RPC credential verification and cloud connectivity are verified with a mock; real-device export and native outbound WSS remain pending. Invite-only passkey authentication is deployed and phone-verified. Mock-only full-opening and dedicated STOP endpoints, durable command tracking/history and explicit control grants are deployed in version `d9de6285-ef05-44e1-9c4a-cccdf36d5499`; see [the command contract](backend-mock-commands.md). Pedestrian requests are tracked but rejected until script/cancellation capabilities are verified. All 109 backend tests and 49 frontend tests pass. The owner confirmed phone-to-cloud mock opening acknowledgement but reported roughly three seconds of delay. Commands now return the terminal outcome in the original HTTP response, removing normal-path polling; both enrolled household accounts now have owner-confirmed working mock controls. Post-update phone latency has not been measured. The last verified GitHub CI run covers the earlier foundation. Deployment runs locally; no credentials may be uploaded to GitHub.\
**Roadmap date:** 2026-12-04\
**Next task:** Verify phone acknowledgement latency after the direct-response update; frontend controls are connected in the separate chat. Resume M2 with real-device export and native WSS feasibility when the Shelly is reconnected; use the cloud mock meanwhile.\
**Primary delivery target:** M3 — secure remote control through our own backend API, before any React frontend.

## 1. Project vision and priorities

**2026-12-04 domain update:** The live app is now
<https://smart-gate.access-hub.workers.dev>, deployed in version
`06b48b90-476d-4948-97fd-867b529abf9c`. Both household accounts were reset for fresh
passkey enrollment, preserving gate history and device credentials. See
[User invitations](invitations.md) for re-enrollment and control grants. Historical
deployment records below retain their original URLs. The migration check passed
56 Node tests, 58 Workers tests, and 85 frontend tests, plus type, formatting, lint,
and build checks. Live checks verified the new passkey hostname and rejection of
the old origin.

smartGate is a retrofit smart gate control system for an existing BFT motorized gate. The first release is for one household: the owner and his wife should each be able to operate the gate from their phones, including over mobile internet. Longer term, the project may become a commercial installation service for multiple customers, but the first MVP must not be a full SaaS platform.

### User preferences and constraints

- Backend-first, API-first development. A working remote API callable with curl is the first useful software release. Do not start with the UI.
- **0 HUF recurring infrastructure cost** for the household MVP. Use free plans and fail closed at quota exhaustion rather than enabling paid overages. Existing hardware/electricity and potential future purchases are not included in this target.
- Fast operation and fast development. Aim for typical remote command acknowledgement below 500 ms; measure, do not assume.
- One repository, as little infrastructure and operational complexity as possible. Avoid an additional home server, VPN client, public home IP or router port forwarding if possible.
- Never upload credentials to GitHub, including GitHub Actions secrets. Deploy locally with Wrangler; GitHub Actions runs checks and deployment dry runs only.
- TypeScript preferred. The owner has Java/Scala and Go experience, knows React, uses a Mac, and is comfortable with curl and IntelliJ IDEA. Use IntelliJ IDEA Free or another free IDE.
- Invitation-only access, initially for two users. No public registration, custom password database or email delivery system in the first version.
- Passkey-based login (device fingerprint, face recognition or PIN) is desirable. Per-command biometric verification is a later enhancement, not an MVP requirement.
- The user prefers not to add a physical gate-position sensor in the first MVP. This is a feature-scope decision, not a safety exemption: operation without direct visibility is not validated, especially for the timed pedestrian mode.
- Preserve the original remotes and local gate control even if the cloud or internet is unavailable.

## 2. Current hardware and verified local behavior

| Item | Current state |
|---|---|
| Gate controller | BFT ALPHA, older sliding gate motor |
| Active smart relay | Shelly 1 Gen3, model `S3SW-001X16EU` |
| Firmware | `2.2.0`, build `20261109-150519/2.2.0-g7968dca`; beta `2.2.2-beta1` was offered and deliberately skipped |
| Device ID | `shelly1g3-d885ac029654` |
| LAN IP | `192.168.1.207` (current DHCP address; reservation not confirmed) |
| Wi-Fi | `FunkyTown`, previously measured -67 dBm |
| Local authentication | Enabled, user `admin`, HTTP Digest SHA-256; password is not included in this handoff |
| Internal temperature | Previously around 24–25 °C |
| Gate control | Standard START pulse; actual opening and closing confirmed |
| Pedestrian mode | Local script, two relay pulses with an 8-second delay; tested successfully |
| Original remotes | BFT MITTO and copied KB1301; work, but radio range drops when the Shelly is powered |
| Cloud connectivity | Not yet configured/validated for the Gen3 |

An earlier Shelly Plus Uni experiment is obsolete for the current implementation. The BFT had a power fault during that experiment, but the owner subsequently confirmed that the gate worked again. Do not use the Plus Uni IP, firmware, or wiring for the current device.

### Existing installation (reported working, not a certified wiring instruction)

The reported installation uses the BFT mains supply (BFT terminals 1/N and 2/L) for the Shelly N/L and a potential-free I/O contact across BFT START terminals 7/8. No link between Shelly L and I. The BFT 13/14 auxiliary supply is 24 V AC and is **not** a supported direct supply for the Shelly 1 Gen3. The physical installation, mains isolation, enclosure, separation of wiring and gate safety functions still need professional validation; do not make further live wiring changes. The initial local functional tests are not proof of electrical or mechanical safety.

### Known radio interference issue

The owner observed that the remotes work from a distance when the Shelly is unpowered, but only close to the motor when it is powered. The Shelly API remains responsive. The existing antenna is a short wire under the motor cover and its connection is reportedly secure. Bluetooth was observed inactive; its RPC access was discussed for disabling, but the final config is not confirmed. The interference mechanism has not been isolated (power-supply emissions, radiated or conducted interference, antenna placement are possibilities).

A replacement external 433.92 MHz antenna has been ordered (exact model not confirmed). The next hardware task is to test reception with the external antenna temporarily placed away from the Shelly, then mount it properly if successful. The BFT antenna connections previously identified were 17 (signal) and 18 (shield); verify against the exact board/manual before installation. If range remains poor, investigate relay placement, wiring/EMC and possible warranty support. Keep the hardware issue open; it does not block read-only backend development.

## 3. Working local APIs — preserve these

These commands were tested successfully on the actual device. Run from the home LAN; curl prompts for the Shelly password. Never commit or embed that password in the web frontend.

### Standard control (open / stop / close)

```bash
curl --digest -u admin \
  'http://192.168.1.207/rpc/Switch.Set?id=0&on=true'
```

This produces one nominal 500 ms pulse. BFT START is a state-dependent trigger, not an absolute OPEN command. The relays' state does not establish the gate's position.

### Pedestrian control

```bash
curl --digest -u admin -X POST -d '{}' \
  'http://192.168.1.207/script/1/pedestrian'
```

Observed successful response format (delay subsequently changed to 8000 and owner confirmed that it worked):

```json
{"accepted":true,"mode":"pedestrian","delay_ms":8000}
```

The first pulse starts motion; the second is issued approximately eight seconds later by the device-local timer. The second START pulse was observed to stop an opening gate. Test only from fully closed with direct visibility and a clear travel path. A remote control, another direct RPC, obstacle, restart or power failure may invalidate the assumed state; the second pulse can have an unexpected effect or be missed. Do not implement unattended timed operation as though it were a true pedestrian input. The BFT's native pedestrian input is a potential later alternative, subject to board verification.

### Read-only diagnostics

```bash
curl -s 'http://192.168.1.207/rpc/Shelly.GetDeviceInfo'
curl --digest -u admin 'http://192.168.1.207/rpc/Shelly.GetStatus'
curl --digest -u admin 'http://192.168.1.207/rpc/Switch.GetStatus?id=0'
curl --digest -u admin 'http://192.168.1.207/rpc/Switch.GetConfig?id=0'
curl --digest -u admin 'http://192.168.1.207/rpc/Script.List'
curl --digest -u admin 'http://192.168.1.207/rpc/Script.GetStatus?id=1'
curl --digest -u admin 'http://192.168.1.207/rpc/Ws.GetConfig'
curl --digest -u admin 'http://192.168.1.207/rpc/Ws.GetStatus'
```

The last two WebSocket diagnostics were proposed but their results have not been supplied yet. Read-only status requests do not move the gate.

### Relay configuration — verified after firmware upgrade

```json
{
  "id": 0,
  "name": "GateTrigger",
  "in_mode": "detached",
  "in_locked": false,
  "initial_state": "off",
  "auto_on": false,
  "auto_off": true,
  "auto_off_delay": 0.50,
  "power_restore_delay_enable": false
}
```

Observed `Switch.GetStatus` responses showed `output:false`, `source:"timer"` following commands, and a working relay activation counter. Startup OFF was observed, but a full safety test of the installed Gen3, including physical behavior during boot/power loss, is still outstanding.

### Script state

- Name: `smartGate`, script ID `1` on this device.
- The working version uses `Shelly.call("Switch.GetStatus", ...)`, `Shelly.call("Switch.Set", ...)`, `Timer.set()` and `HTTPServer.registerEndpoint("pedestrian", ...)`.
- The script has a local `busy` guard and differentiates errors (`SCRIPT_BUSY`, `RELAY_NOT_OFF`, `STATUS_UNAVAILABLE`, `FIRST_PULSE_FAILED`). It rechecks relay state before the second pulse.
- The first implementation returned an ambiguous `Busy` error; the revised callback-based version worked. Exact root cause was not established. An attempted POST-based `Script.Eval` diagnostic returned `Bad Request`; do not assume that request format works.
- The user confirmed the revised 8-second script works. Script auto-start was proposed but has not been confirmed. Check `Script.List` for `enable` and `running`. Do not restart or stop the script while a timed operation is pending.
- Retrieve and version the exact installed script in M1/M2, rather than relying solely on the reconstruction in Appendix A.

## 4. Selected architecture (provisional until connectivity POC)

```text
Owner / wife (curl first; React PWA later)
                  |
             HTTPS + user auth
                  |
       Cloudflare Worker + Hono REST API
                  |
      Gate Durable Object (one for home)
      WebSocket routing + SQLite command log
                  |
           authenticated outbound WSS
                  |
        Shelly 1 Gen3 + smartGate script
                  |
               BFT ALPHA
```

The device initiates and maintains the WSS connection; it is not exposed directly to the internet. Cloudflare Durable Objects can retain WebSocket connections during idle hibernation and provide SQLite storage. The Worker serves the API and eventually the static frontend. Keep user identity/authentication separate from device authentication, and keep the device route outside interactive login protection.

| Layer | Planned technology |
|---|---|
| Language | TypeScript; device-side Shelly JavaScript |
| Backend | Hono on Cloudflare Workers Free |
| Device transport | Native Shelly outbound WebSocket / RPC, subject to M2 proof |
| Connection state | SQLite-backed Cloudflare Durable Object, one per gate |
| Persistence | Durable Object SQLite; no separate D1 for MVP |
| User identity | Invite-only passkeys via SimpleWebAuthn; opaque server-side browser sessions |
| Frontend (M5 only) | React + Vite + Tailwind CSS, installable PWA |
| Tests | Vitest; integration tests against simulated device, then physical device |
| Source / CI | Public `Sityu/smart-gate` GitHub repository (owner decision), GitHub Actions |
| Deploy | Local Wrangler only; no GitHub credentials or deployment workflow; Cloudflare Free |

### Why this architecture was selected

- Native outbound WSS avoids an MQTT broker, polling or a continuously running conventional server; the existing connection should enable fast commands.
- Durable Objects provide a stable logical endpoint per gate, unlike unrelated stateless Worker instances. They are similar in concept to stateful actors, with persistent storage.
- The main tradeoff is Cloudflare vendor lock-in and the need to handle hibernation, disconnections, deployment interruptions and memory loss. Persist essential state and keep a small `GateTransport` boundary so we can migrate later.
- Considered alternatives: EMQX MQTT + serverless API, Shelly Cloud API, Vercel/Netlify, Render/Node, free VPS, HTTPS polling, and Tailscale/local server. MQTT remains the preferred fallback if WSS proves unreliable. Shelly Cloud would be easy for standard switching but custom pedestrian support and commercial API rights are unresolved. Polling wastes requests and adds latency; traditional free servers may sleep or impose connection limits; a home gateway adds hardware/maintenance.

### Important feasibility checks (do not skip)

Owner constraint (2026-12-03): design to the Shelly's actual capabilities. The
Node mock is a backend test tool, not a firmware emulator or evidence of hardware
support. Keep identity, permissions, history, and durable API idempotency in the
backend. Keep device logic small and based on documented APIs plus tests on the
installed firmware. Do not promise exactly-once physical execution, persistent
device deduplication, or recovery of an interrupted timed sequence without proof.
An ambiguous device outcome stays unknown; it must not trigger an automatic retry.

Current evidence boundaries:

- Native outbound WSS/RPC and CA validation are documented. Custom handshake
  headers are not exposed in the documented `Ws` configuration. The mock now
  uses a native `KVS.Get` credential read over TLS; this is our protocol built
  from documented APIs, still awaiting real-device validation. See the
  [authentication design](device/native-auth.md).
  [Outbound WebSocket reference](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Ws/)
- Custom script RPC handlers are documented, but availability and behavior on
  this device/firmware still need a small read-only proof before use.
  [Script RPC reference](https://shelly-api-docs.shelly.cloud/gen2/Scripts/APIs/RPCHandlers/)
- The device scripting runtime is a restricted JavaScript environment, not Node;
  promises and async functions are not supported. Keep device code separate from
  TypeScript/Node mock and backend code.
  [Language reference](https://shelly-api-docs.shelly.cloud/gen2/Scripts/LanguageReference/)
- The existing local relay pulse and eight-second timer were reported working;
  the installed source has not yet been exported. Do not replace these with
  cloud-timed pulses or infer reboot recovery from normal operation.
- The mock's concurrency cap and reconnect delays are our implementation choices,
  not measured Shelly limits or timing guarantees. Mock command scenarios must
  not introduce device capabilities that the production design depends on.

While hardware is unavailable, backend-only authentication and permissions can
progress independently. Device transport and command design must remain bounded
by the documented interface and explicit pending hardware checks.

1. Verify the native KVS credential-read design on firmware 2.2.0: `Ws.SetConfig` fields, trusted CA handling, `KVS.Get` framing, persistence, reconnect behavior and any application-level ping traffic. No custom handshake headers are assumed. Local Digest auth is not inherited by outbound WS. KVS is ordinary storage, so review every enabled RPC channel before provisioning. Do not treat device MAC or ID as a credential. Use a high-entropy per-device secret, validated TLS and server-side binding to the expected gate; redact secrets from logs. If a robust device-auth design cannot be implemented with native WSS, revisit MQTT TLS.
2. Verify custom `Script.addRpcHandler()` availability and exact method naming/signature/transport behavior on this device. The previously proposed `Script.GateTrigger` and `Script.GatePedestrian` names are tentative, not working deployed RPCs. Prove with a read-only custom handler before allowing relay control.
3. Owner clarification (2026-12-03): use invite-only passkey authentication, not Cloudflare Access or email PIN. Enrollment links are created for approved email addresses and shared privately. Require authenticator user verification; verify the enrollment and sign-in flow on both phones. Keep browser sessions separate from device credentials. See [browser authentication contract](backend-browser-plan.md).
4. Verify free-tier quotas and billing controls before deploying, including Workers, Durable Objects and GitHub Actions. Earlier estimates: 100,000 Worker requests/day; 100,000 DO requests/day; 13,000 GB-s DO duration/day; SQLite free storage. These are planning assumptions, not a live billing guarantee. No paid upgrades automatically.

## 5. Milestone roadmap

| ID | Milestone | Target release | Status / exit outcome |
|---|---|---|---|
| M0 | Local hardware prototype | local prototype | Functionally complete; hardware safety/antenna still open |
| M1 | Project foundation | v0.1.0 | Cloud backend live via local Wrangler deployment, CI passing; device export pending |
| M2 | Remote device connectivity | v0.2.0 | In progress: authenticated cloud mock verified; real-device WSS pending |
| **M3** | **Secure remote gate control API** | **v0.3.0** | **First usable remote backend via curl** |
| M4 | Invitation-only shared access | v0.4.0 | Both users independently authenticated |
| M5 | Mobile PWA | v0.5.0 | Both phones use the app |
| M6 | Hardening and MVP release | v1.0.0 | Validated reliability, safety and cost |
| M7 | Arrival-triggered full-opening prompt | Post-MVP; version TBD | Deferred; phone automation + existing web app, explicit confirmation |

M1 → M2 → M3 is the backend critical path. Owner update (2026-12-03): frontend work may now proceed in a separate chat using simulated data, while backend development continues in the original chat. This supersedes the earlier prohibition on React work before remote control. See [the frontend handoff](smartGate-frontend-handoff.md) for scope and coordination. Basic authentication and authorization remain mandatory before any remote motion command in M3; M4 extends this to both users and the complete invite/passkey experience. Hardware and safety checks run in parallel and gate live motion tests.

### M0 — Local hardware prototype (functionally done)

- [x] Shelly 1 Gen3 integrated with BFT ALPHA.
- [x] Firmware 2.2.0, authenticated local RPC and 500 ms relay pulse.
- [x] Standard opening and closing, local pedestrian mode at 8 seconds.
- [x] Both local API requests work.
- [ ] Confirm script auto-start and DHCP reservation.
- [ ] Install/test ordered external antenna and restore remote range with Shelly powered.
- [ ] Professional electrical, enclosure and gate safety checks; verify safety devices and existing remotes.

### M1 — Project foundation

**Goal:** reproducible local development, tests and a deployable backend.

- [x] Create `Sityu/smart-gate` GitHub repository; public by the owner's subsequent decision.
- [x] Initialize TypeScript, Hono, Wrangler and package scripts.
- [x] Configure SQLite-backed Durable Object binding and migration.
- [x] Configure Vitest, ESLint, Prettier; CI checks for typecheck/test/build.
- [x] Add `.gitignore`, sample configuration without secrets, README and device script directory.
- [ ] Capture current installed script/config read-only, reviewing exports before adding them to the public repository.
- [x] Authenticate local Wrangler with account/user read and Workers script write scopes; deploy to the account showing Free-plan limits. Credentials are stored outside the repository using the OS keychain.
- [x] Add GitHub CI for checks and deployment dry runs only. Deployment runs locally; GitHub deployment credentials are explicitly out of scope.
- [x] Expose `GET /health` returning service health/version only; no device details or public motion endpoint.

Verified 2026-12-03: [GitHub CI](https://github.com/Sityu/smart-gate/actions/runs/47078073343) passed for `4902d6a`. [Public health endpoint](https://smart-gate.sandorfi-istvan.workers.dev/health) returned HTTP 200, `Cache-Control: no-store`, and `{"status":"ok","service":"smart-gate","version":"0.1.0"}`. Deployment version: `2d397c64-c6cc-4834-b2d3-f26e0b4f6a0f`. Device-status GET and trigger POST returned HTTP 404. The owner's dashboard screenshot showed the 100,000-request daily Free allowance and Upgrade option; MCP billing-read access was unavailable. No paid plan or physical device changes were made.

**Done:** GitHub CI passes, a deployment works and `/health` is reachable externally. No physical gate movement from the cloud.

Suggested initial structure (adjust only if useful):

```text
smartgate/
  src/
    api/index.ts
    domain/
    auth/
    transport/
    durable-objects/GateConnection.ts
  device/smartGate.js
  tests/
  .github/workflows/
  wrangler.jsonc
  tsconfig.json
  package.json
  README.md
```

### M2 — Remote Shelly connectivity (read-only)

**Goal:** establish and authenticate the remote connection before adding any motion logic.

Offline groundwork (2026-12-03): the owner disconnected the Shelly and requested
a mock. `npm run mock:shelly` starts a loopback-only read-only HTTP/WebSocket
fixture; `npm run mock:probe` reads simulated telemetry. A provider-neutral RPC
client correlates replies, limits outstanding requests, times out without retries,
rejects write methods, and fails pending reads on disconnect. Notifications are
ignored until a validated notification handler is implemented. The export tool
uses Digest SHA-256 and saves private, Git-ignored snapshots. See
[device instructions](device/README.md). Local inbound mock WebSockets do not
prove native outbound WSS, device authentication, hibernation, or mobile access.
No real script was exported or device configuration changed during this work.

Cloud mock implementation: `GET /devices/mock/connect` accepts a provisional
headerless socket and verifies a dedicated mock token through native `KVS.Get`.
`GET /api/v1/gates/mock/status` authenticates a different reader
token. Only the `mock` Durable Object is routed; the physical `home` device and
all motion routes remain absent. The Mac mock opens outbound WSS and reconnects
after interruption. Socket attachments preserve identity across hibernation;
status uses fresh RPC with timeout/disconnect handling. `.dev.vars` contains
locally generated credentials, uploaded only as Cloudflare secret bindings.
See [cloud mock runbook](device/cloud-mock.md) and
[native authentication design](device/native-auth.md). Real Shelly KVS behavior,
certificate trust, custom script RPC, and mobile-network tests remain pending.

Latest verification on 2026-12-03: 54 Node tests and 18 Workers-runtime tests pass.
Version `aac527ea-13cd-4530-a914-954c230ae8a7` verified headerless WSS authentication,
fresh mock telemetry (HTTP 200, initial round trip 2,116 ms), incorrect credentials
and authenticated duplicates (close 1008), unauthorized reader access (401),
and mock stop/restart (503 then 200). The original verified connection remained
readable after rejected candidates. Local tests also cover authentication
timeouts, provisional connection limits, hibernation, and restored unverified
socket rejection. The mock was stopped afterward. No hardware was contacted.

Historical verification on 2026-12-03: 41 Node tests and 14 Workers-runtime tests passed, including
forced hibernation. Deployed version `c0d9511c-7230-49d6-a5a7-bc0bc2899667` returned
fresh mock telemetry over authenticated WSS/HTTPS (255 ms initially, 252 ms after
redeploy). Unauthorized and swapped-role credentials returned 401; duplicate
connections returned 409; a stopped mock returned 503; real-device and motion
routes returned 404. Stop/restart and a read after redeployment were verified.
The redeploy did not visibly force a reconnect, so it is not evidence of recovery
from every deployment failure mode. The test mock was stopped after verification.
Tokens are stored in the ignored owner-only `.dev.vars` and as Cloudflare secret
bindings, never in GitHub. No physical device was contacted.

- [ ] Implement device WSS endpoint and Durable Object connection registry; verify device identity and reject unauthorized/duplicate connections appropriately.
- [ ] Configure outbound WSS with certificate validation after checking actual `Ws.GetConfig`/`Ws.GetStatus`.
- [ ] Implement RPC request IDs, response correlation and timeout handling; parse status notifications safely.
- [ ] Implement a read-only RPC allowlist: `Shelly.GetDeviceInfo`, `Shelly.GetStatus`, `Switch.GetStatus`, `WiFi.GetStatus`, `Script.GetStatus`.
- [ ] Implement protected developer access to read-only gate status. No public telemetry or general RPC proxy.
- [ ] Detect disconnects/stale connections; test reconnect, hibernation and backend redeploy. Essential connection metadata must survive hibernation; socket existence alone is not proof of liveness.
- [ ] Test remote RPC latency from mobile internet, quota usage and certificate/credential rejection.
- [ ] Prove custom script RPC with a read-only method.

**Done:** read real Shelly temperature/status remotely without LAN access or Shelly Cloud, and recover from a connection interruption. If WSS fails feasibility or security checks, make an explicit transport decision (MQTT fallback) before M3.

Example planned response:

```json
{
  "id": "home",
  "online": true,
  "firmware": "2.2.0",
  "temperature": 24.2,
  "wifiRssi": -67,
  "relayActive": false,
  "gatePosition": "unknown"
}
```

### M3 — Secure remote gate control API (primary delivery)

**Goal:** call our own authenticated backend from curl over mobile internet; no frontend needed.

- [ ] Refactor device script into shared command handlers; preserve existing local HTTP API behavior. Keep the 8-second timer on-device.
- [ ] Implement custom RPC handlers with verified method names; support only narrowly scoped commands, not arbitrary RPC forwarding.
- [ ] Implement authenticated owner access, gate-scoped authorization and actor identity in the audit log **before enabling motion**. Verify identity tokens server-side (issuer, audience, signature, expiration), rather than trusting caller-supplied identity headers.
- [ ] Implement standard trigger and pedestrian REST endpoints, command IDs, expiration, durable backend idempotency, per-gate serialization and cooldown/busy handling. Separately prove any device-side expiry/deduplication behavior and its reboot limits; backend records alone cannot guarantee exactly-once physical execution. Keep interrupted or ambiguous outcomes unknown without replay.
- [ ] Prevent expired or offline-queued commands, retry/replay on reconnection, and concurrent conflicting actions. A busy flag does not protect against local remotes or raw local RPC; account for this limitation.
- [ ] Persist command lifecycle and outcomes to SQLite; acknowledge first pulse separately from completion of timed sequence. A relay acknowledgement is not proof of movement or position.
- [ ] Return explicit offline, busy, timeout/unknown, duplicate and rejected outcomes. Never blindly retry an ambiguous command; an idempotency retry with the same key returns the existing result rather than moving the gate again.
- [ ] Test with a simulated device and physically disconnected relay where feasible. Test malicious/invalid requests, authentication, expired commands, connection loss, restart and concurrent requests.
- [ ] Complete physical installation and gate safety validation before live remote testing. Live tests only with direct visibility, clear travel path and safe starting condition. Keep unattended timed pedestrian mode disabled until separately validated.
- [ ] Test real commands over mobile internet, obtain response and verify history. Measure latency.

**Done:** authenticated remote owner can operate the gate in supervised tests via the backend; results and audit records are correct. No React required. This is the first functional remote release, not approval for unattended operation.

### M4 — Invitation-only shared access

**Goal:** two independent users, no shared password and no public registration.

Verified progress (2026-12-03): the owner confirmed invitation enrollment, mock
status, logout and repeat passkey sign-in on the phone. `/api/v1/me` and mock read
permission are implemented. The second user and motion permissions remain pending.
See [browser authentication contract](backend-browser-plan.md).

- [ ] Enroll the owner and wife through private single-use invitations for their approved email addresses (do not invent their addresses).
- [ ] Verify invite-only passkey enrollment and sign-in on their phones, with required OS user verification.
- [ ] Implement `/api/v1/me`; assign owner/member roles and explicit gate grants.
- [ ] Associate every control command with authenticated user identity; check authorization on every request.
- [ ] Verify login, logout, session expiry, access revocation including existing sessions, denied users, and CSRF/origin protection for cookie-authenticated mutation requests.
- [ ] Verify CLI authenticated access remains usable and device route uses separate credentials.

Planned roles: owner has control, status, history and local-CLI access administration; member has control and status. Current browser accounts receive only mock read permission. Access management uses the private local admin CLI to create email-bound, single-use enrollment links and revoke users; share invitation links manually. In-app invitation administration and public signup are outside the MVP. Passkeys provide OS user verification (fingerprint, face or PIN); PWA cannot demand fingerprint specifically. Per-command WebAuthn step-up authentication is deferred.

**Done:** both users can independently authenticate and use the protected backend; revoked users cannot operate the gate.

### M5 — Mobile PWA

**Goal:** a two-button phone interface consuming the existing API.

- [ ] Add React + Vite + Tailwind CSS frontend to the same repository and deploy via free static hosting.
- [ ] Display device online/stale/offline status and clearly show `gatePosition: unknown` without a sensor.
- [ ] Standard button labeled for actual START behavior (open/stop/close), pedestrian button labeled partial opening / 8 seconds; enforce usage limitations on the backend, not only UI.
- [ ] Immediate interaction feedback, loading, acknowledged/unknown/error outcomes; disable repeated accidental taps. No claim that gate is physically open unless measured.
- [ ] Add basic event history and optional device temperature/RSSI.
- [ ] PWA manifest, icons, installability and mobile layout. Cache only safe app assets. Never cache, queue or replay a motion request via service worker/background sync.
- [ ] Test on both actual phones over mobile internet; login/passkey and home screen behavior.

**Done:** both phones can independently use the installed PWA in approved operating conditions.

### M6 — Hardening and MVP release

- [ ] Verify script automatic startup, relay OFF behavior and safe recovery after power loss.
- [ ] Test WSS reconnect, Wi-Fi/internet outage, hibernation, redeploy and stale connections.
- [ ] Test duplicate/expired commands, simultaneous users, local remote interaction, partial command failures and timeout/unknown result handling.
- [ ] Confirm no motion is queued/replayed after recovery and no credential is exposed in frontend/logs.
- [ ] Measure p50/p95 latency (Wi-Fi and mobile, warm and idle connection).
- [ ] Monitor free-tier usage and verify no paid billing exposure.
- [ ] Verify user revocation, original remote range and new antenna operation.
- [ ] Complete electrical and mechanical safety validation and document operating limits, recovery, rollback and installation.

**Done:** stable household MVP within validated operating conditions and zero recurring cloud cost. Unattended remote operation is not part of acceptance unless separately validated with appropriate safety safeguards.

### M7 — Arrival-triggered full-opening prompt (deferred)

**Owner decision (2026-12-04):** Record for a later milestone; no implementation now.

**Goal:** when approaching home by car, the phone prompts the user to open the gate fully, using phone automation and the existing web app. No custom native app is planned.

- [ ] Confirm phone OS and available car connection (Bluetooth, Android Auto or CarPlay); choose supported automation tools and verify their limitations.
- [ ] Detect arrival near home on the phone, combined with car connection where supported. Keep location detection on the phone; the backend does not need continuous location tracking.
- [ ] Prompt once per arrival, with a cooldown to avoid repeated prompts. Validate geofence accuracy, background operation, notification permissions and locked-phone behavior on the actual phone.
- [ ] Open the existing app from the automation. The simplest version uses the existing full-opening control; an optional arrival confirmation screen belongs in the UI chat. Do not promise forced foreground launch or opening the installed PWA instead of a browser.
- [ ] Require explicit user confirmation before sending the existing authenticated full-opening command. Merely opening a URL must never move the gate.
- [ ] Keep credentials out of automation links. Preserve passkey sign-in when the session expires and existing server-side gate-control authorization.
- [ ] Verify cancellation, denied/revoked access, device offline and repeated arrival events. Do not queue an opening for later or automatically retry an uncertain command.

**Exit outcome:** on the owner's phone, arriving by car produces a useful prompt, confirmation uses the existing control API, and ignoring or cancelling the prompt causes no gate command. Platform limitations and setup steps are documented. Backend changes are needed only if a verified integration requirement emerges.

## 6. Proposed API contract

Not yet implemented/deployed. Use JSON and versioned routes. Motion routes must be POST-only, authorized and never cached.

Owner clarification (2026-12-03): the STOP button sends exactly the same Shelly
command and relay pulse parameters as full opening, through the shared trigger
route. It remains a separate UI action and scheduling/audit intent; it must not
start an opening animation. No separate Shelly stop RPC is required. Handling a
pending pedestrian second pulse still needs verification before enabling motion.
The shared pulse's physical effect depends on the gate controller's current state.

| Method | Route | Meaning |
|---|---|---|
| GET | `/health` | Minimal public service health |
| GET | `/api/v1/me` | Current authenticated user (M4) |
| GET | `/api/v1/gates` | Gates accessible to this user |
| GET | `/api/v1/gates/home/status` | Read-only telemetry |
| POST | `/api/v1/gates/home/trigger` | One START pulse |
| POST | `/api/v1/gates/home/pedestrian` | Local timed sequence, supervised only |
| GET | `/api/v1/gates/home/history` | Authorized command log |
| GET | `/api/v1/commands/:id` | Authorized command result |

Example future curl using an authenticated user cookie jar (interactive CLI login is not yet implemented):

```bash
curl -X POST \
  -b "$COOKIE_JAR" \
  -H "Idempotency-Key: $(uuidgen)" \
  "$BASE_URL/api/v1/gates/home/trigger"
```

Use the same idempotency key if querying/retrying the same logical operation; generate a new key only for a deliberate new command. Do not expose a generic Shelly RPC pass-through to users. Authenticated device connection is a separate route/Worker. Choose the exact URI and credential scheme in M2; no secret values in this file.

### Command lifecycle

Authenticate → authorize → validate → persist command ID and deadline → dispatch only to a currently authenticated, live device → receive acknowledgement → persist outcome → return result. Device validates command ID/deadline and guards execution; for timed pedestrian mode track completion separately. Never silently resend a command if outcome is uncertain. Persist deduplication state with a bounded retention policy; design fail-closed behavior around crashes rather than claiming impossible exactly-once physical execution.

Proposed statuses: `accepted`, `acknowledged` (first pulse), `completed` (device reports sequence complete), `rejected`, `offline`, `expired`, `unknown`. Define exact schema and HTTP status mapping in M3. `completed` describes the device operation, not a confirmed physical gate position.

### Platform boundary

```ts
interface GateTransport {
  getStatus(): Promise<GateStatus>;
  execute(command: GateCommand): Promise<CommandResult>;
}
```

Keep this minimal; domain rules, auth and API contracts should not depend directly on Cloudflare runtime types. Implement a WSS/DO transport first and an MQTT transport only if needed. Avoid building extra abstractions for hypothetical future customers.

Owner clarification (2026-12-03): keep the project as Cloudflare-independent as practical. Treat Cloudflare as the initial infrastructure provider, with the following implementation rules:

- Keep gate rules, command validation, authorization decisions, data models, and public/device contracts in provider-neutral TypeScript. HTTP routes receive application dependencies rather than accessing Worker bindings directly.
- Assemble provider implementations at the Worker entry point. Keep Durable Object storage, WebSocket lifecycle/hibernation, and passkey verification and session storage inside provider-specific adapters. Translate verified identity into an application-owned model before applying authorization rules.
- Introduce only small interfaces needed by implemented behavior, starting with `GateTransport` when device operations are added. Do not build a second hosting backend or generic infrastructure framework speculatively.
- Keep application tests runnable without Wrangler or Cloudflare credentials; add runtime-specific integration tests for the adapters. Keep persisted records provider-neutral and define export/restore of essential state when persistence is implemented.
- Moving away from Cloudflare still requires replacing its connection coordination, storage, and deployment integration. SQLite-backed Durable Objects do not by themselves make those behaviors portable. Preserve command safety and deduplication semantics in any replacement.

See the README's Portability section for the current implementation boundary.

## 7. Performance, budget and acceptance targets

| Metric | Proposed target |
|---|---|
| Remote command acknowledgement p50 | <500 ms |
| Remote command acknowledgement p95 | <1 s |
| Initial command acknowledgement timeout | 3 s (unknown outcome on timeout) |
| New command expiration | 5 s; not the deadline for the already accepted 8-second sequence |
| Relay pulse | 500 ms |
| Pedestrian delay | 8 s, locally timed |
| Duplicate physical command activation | Zero observed in fault/duplicate tests; no absolute guarantee across failures |
| Cloud infrastructure | 0 HUF/month within verified free limits |

The latency target is for initial device acknowledgement, not physical completion or login time. Measure rather than promise. SQLite, WSS hibernation and static asset hosting should make free-tier use practical at this scale. Remain on free plans; quota exhaustion should make cloud control unavailable rather than create unexpected charges. The existing local API and remotes should remain available independently, subject to resolving the radio problem.

## 8. Out of scope and backlog

Public self-registration; multi-tenant SaaS; multiple-gate UI; in-app invitations; payments/subscriptions; native mobile apps; GPS automatic opening; camera/plate recognition; push notifications; custom domain; separate D1; MQTT broker unless WSS fails; elaborate admin dashboard; mandatory per-command biometrics. Physical position sensing is deferred as a feature, but safety requirements may require it or a different control method before unattended use. Do not build these now.

## 9. Official documentation starting points

These are references for the next implementation session, not a claim that all current service terms or firmware capabilities have been independently re-verified in this handoff.

- Shelly 1 Gen3: https://kb.shelly.cloud/knowledge-base/shelly-1-gen3
- Shelly Gen2+ API docs (also used by Gen3): https://shelly-api-docs.shelly.cloud/gen2/
- Cloudflare Durable Objects: https://developers.cloudflare.com/durable-objects/
- Durable Object pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- SimpleWebAuthn: https://simplewebauthn.dev/docs/packages/server/
- Hono: https://hono.dev/
- Vite: https://vite.dev/
- Vitest: https://vitest.dev/

## 10. Instructions for the new chat

The instructions below concern backend continuation. For the separately authorized
frontend chat, use [smartGate-frontend-handoff.md](smartGate-frontend-handoff.md)
and its starter prompt; frontend implementation may proceed now with fixtures.

Treat this handoff as project context. Resume from the verified progress in section 5: finish the pending M1 setup and proceed to **M2 — Remote Shelly connectivity (read-only)**. The public GitHub repository and deployed health endpoint now exist; verify their current state before changing them. Do not revisit the entire stack selection or start with frontend design unless a feasibility issue requires it. Use current official docs for changing SDKs, free-tier rules and device RPC details. Guide the owner in small, testable steps with exact terminal commands suitable for macOS. Prefer read-only tests and simulations before physical motion. Do not request or expose passwords, private tokens, or real user email addresses unnecessarily. Keep working local control intact. Update milestones only when verified.

**Suggested first user message in the new chat:**

> Continue the smartGate MVP using the attached handoff. The M1 backend is live and CI passes. Start with the pending device-script export and M2 read-only connectivity. Deploy locally with Wrangler, keep all credentials out of GitHub, and keep recurring infrastructure cost at 0 HUF. Prioritize the backend and remote API over the frontend. Verify each milestone before moving on.

## Appendix A — Last successful script, reconstructed from the conversation

The following is the revised script supplied in the previous chat, with the two requested 8-second changes applied. The user reported it worked. This is a reconstruction, not a fresh device export. Before editing, retrieve the actual installed script, compare it and commit the exact version. It is a local supervised prototype, **not** the secure cloud command implementation required in M3. It does not guard the direct local RPC, physical remote, or enforce persistent deduplication.

```javascript
let DELAY_MS = 8000;
let PULSE_SEC = 0.5;
let busy = false;

function send(response, code, body) {
  response.code = code;
  response.headers = [["Content-Type", "application/json"]];
  response.body = JSON.stringify(body);
  response.send();
}

function unlock() {
  busy = false;
}

function secondPulseDone(result, error, message) {
  if (error !== 0) {
    print("Second pulse failed:", message);
  } else {
    print("Second pulse sent");
  }
  Timer.set(600, false, unlock);
}

function checkSecondPulse(sw, error, message) {
  if (error !== 0 || !sw || sw.output !== false) {
    print("Second pulse cancelled");
    unlock();
    return;
  }
  Shelly.call("Switch.Set", {
    id: 0, on: true, toggle_after: PULSE_SEC
  }, secondPulseDone);
}

function secondPulse() {
  Shelly.call("Switch.GetStatus", {id: 0}, checkSecondPulse);
}

function firstPulseDone(result, error, message, response) {
  if (error !== 0 || !result || result.was_on !== false) {
    unlock();
    send(response, 500, {
      error: "FIRST_PULSE_FAILED", message: message
    });
    return;
  }
  Timer.set(DELAY_MS, false, secondPulse);
  send(response, 202, {
    accepted: true, mode: "pedestrian", delay_ms: DELAY_MS
  });
}

function checkFirstPulse(sw, error, message, response) {
  if (error !== 0 || !sw) {
    unlock();
    send(response, 503, {error: "STATUS_UNAVAILABLE"});
    return;
  }
  if (sw.output !== false) {
    unlock();
    send(response, 409, {error: "RELAY_NOT_OFF"});
    return;
  }
  Shelly.call("Switch.Set", {
    id: 0, on: true, toggle_after: PULSE_SEC
  }, firstPulseDone, response);
}

function pedestrian(request, response) {
  if (request.method !== "POST") {
    send(response, 405, {
      error: "POST_REQUIRED", busy: busy, delay_ms: DELAY_MS
    });
    return;
  }
  if (busy) {
    send(response, 409, {error: "SCRIPT_BUSY"});
    return;
  }
  busy = true;
  Shelly.call("Switch.GetStatus", {id: 0}, checkFirstPulse, response);
}

HTTPServer.registerEndpoint("pedestrian", pedestrian);
print("smartGate ready - 8000 ms");
```

**End of handoff.** No GitHub resources, cloud services or device settings were created/changed by preparing this file.
