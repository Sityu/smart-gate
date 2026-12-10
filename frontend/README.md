# smartGate frontend

A mobile-first React, TypeScript, Vite and Tailwind CSS preview for the household's
single gate. Production builds use the authenticated backend; Vite development
keeps the local fixture demo for UI work.

## Connected mode

The production build is served at `/` by the existing Worker on the same HTTPS
origin as `/auth` and `/api/v1/*`. It reads `/api/v1/me`, then
`/api/v1/gates/main/status` with the browser's HttpOnly session cookie.
The session's `activeGate` supplies device identity, permissions and capabilities;
status and command replies must match that device and its `simulated` flag. Use
**Sign in with passkey** and complete sign-in on `/auth`; successful sign-in or
passkey enrollment returns to the gate-control app. Registration accepts an optional
display name. Existing users without a name are offered **Save and continue** or
**Skip for now** after sign-in; users with a name return directly.
The header's **Sign out** button revokes the session and reloads the app. No credentials enter frontend
configuration or browser storage.

Unauthenticated or expired sessions automatically redirect to `/auth`; network
errors and denied gate permissions stay on the gate screen. The gate header has
no sign-in button; sign-in is handled on `/auth`.

The account name/email and temperature come from the backend. Device discovery selects the currently configured source; Shelly mode is read-only. **Last triggered**
uses `lastTriggeredAt` (or the newest acknowledged local full/partial-opening timestamp), with
**Unknown** when absent. It never substitutes demo identity, temperature or history.
Each control requires `read` and `control` permission plus its advertised capability.
The mock supports full opening, **On foot** partial opening and **STOP**; readers
and real Shelly mode retain disabled controls.

Full opening posts to `/api/v1/gates/main/trigger`, on-foot opening to
`/api/v1/gates/main/pedestrian`, and STOP to `/api/v1/gates/main/stop`.
Partial opening sends only `expiresAt`; its live illustration takes 9.5 seconds
to reflect the simulator's pulse sequence. Acknowledgement confirms acceptance of
that sequence, not physical gate movement. STOP interrupts it through the existing
STOP endpoint. During the completed-opening hold or after a successful pause,
the bottom button changes to **Close gate** and uses the existing STOP endpoint
to send a single closing pulse. Both opening controls stay disabled until the
illustration is closed, preventing additional opening sequences.
The standalone demo keeps its existing 3.3-second partial illustration.
Every deliberate action gets a UUID idempotency key and a 15-second dispatch
expiry. The backend returns the terminal outcome in the original POST response,
so normal commands need no result polling. A pending duplicate or restored command
is queried once per second while visible, without overlapping reads.
Both opening controls stay disabled during opening, the 44-second hold, pauses,
and closing. The bottom button says **STOP** while moving and **Close gate**
during the open or paused countdown. It requires fresh online status, control
permission and the STOP capability. Closing also waits for pending opening and
STOP requests to finish. While opening or closing, STOP pauses the illustration
and starts a fresh 44-second countdown; **Close gate** closes immediately from
that position. Once **Close gate** is pressed, all three controls stay disabled
until the closing illustration finishes, including after request acknowledgement.
STOP remains available during automatic countdown-triggered closing.
A rejected STOP or closing request restores the previous timeline so
it can be tried again explicitly. Backend busy/relay-active rejections are never
queued or retried automatically. This UI state cannot detect motion started
with a physical remote or from another phone.

The gate animation is UI feedback, not measured motion. An ACK is displayed
as **request acknowledged**, never as physically opened or stopped. An
acknowledged full or partial opening updates **Last triggered**; STOP does not.

Pending request metadata (user ID, key, original body and known command result)
is kept in tab-scoped sessionStorage until a terminal result. It contains no
session cookie or credential. A page reload resumes GET lookups when the command
ID is known. Stored requests are tied to the user and source device. Discovery
changes cancel in-flight lookups and reset the illustration; saved requests for
another device are never replayed. Legacy requests without a source are mock-only. A lost POST response shows **Check opening request** or **Check STOP
request**; this explicit action reuses the original key and unchanged expiry/body.
There is no automatic POST replay, offline queue, or new-key retry. If the browser
cannot store the original request before dispatch, it does not send the command.

Closing through the bottom control is labeled as a closing request throughout
sending, acknowledgement, failure and explicit recovery, including after reload.
This display context does not change the backend request or its idempotency key.
The local demo uses the same opening/closing wording.

The opening/closing label and countdown sit above the gate illustration.
Command feedback sits between the gate illustration and the opening controls,
in a reserved two-line space that keeps the buttons stationary:
a blue spinner for sending,
waiting for device acknowledgement, or an explicit result check; a green check
for acknowledgement; red for failure; and amber when the outcome is unknown.
Acknowledgements clear after four seconds, while failures and unknown outcomes
remain visible until another command replaces them. Background status updates
do not hide command outcomes. Acknowledgement confirms the request, not the
physical gate position. The healthy idle state has no extra message.
The regular local demo also shows sending and acknowledgement when either opening
control or STOP is pressed. It acknowledges after one second and clears the
message four seconds later, entirely from local timers without API requests.

Reads have a 10-second timeout, never overlap, normally refresh every 30
seconds, pause while hidden, and back off failures to 60 then 120 seconds.
Each refresh revalidates session discovery before status, including while the
page remains visible. A mismatched status source clears old telemetry and triggers
one immediate rediscovery; persistent mismatches back off. A mismatched command
reply also refreshes discovery without resending the command. User or device
changes reset the illustration and abort old history reads. Saved requests stay
bound to their original user and device, including when returning to mock mode.
Returning to the app (visibility, focus, or a cached back/forward navigation) or
regaining a connection immediately rechecks both session and device, bypassing
the polling delay. Leaving the app cancels unfinished status/session reads, and
late responses cannot overwrite a newer check. Duplicate resume events are
coalesced, but even a quick app switch requires a new check. Controls wait for
that fresh read while the status indicator shows **Checking device…**.
401/403 stop polling; sign-in requires navigating through `/auth`. Observations
become stale after 45 seconds. Failed reads never keep the online dot green;
retained temperatures are marked **Last known**. Unmounting aborts pending reads.

From the repository root, `npm run build` builds frontend and authentication
assets and dry-runs Worker packaging. `npm run dev` serves the combined build
locally; production passkeys and sessions are tied to the configured HTTPS
origin, so local runtime tests use synthetic sessions. `npm run deploy` deploys
both API and frontend assets. It preserves `/auth`, `/health`, `/api/*`, and
`/devices/*` as Worker routes. No service worker or offline command queue is added.

## Details access

Live temperature, Wi-Fi signal, last-opening metadata and history require the
`details` permission in `activeGate.permissions`. Missing permission hides these
fields and prevents history/openings requests; online status and permitted gate
commands remain available. Nullable temperature and Wi-Fi readings are accepted.
The local demo continues to show its sample details.

Revocation clears the history view and aborts pending history reads. A history
403 hides all details immediately, including when an older status request is
still in flight. A later successful discovery can restore access after a grant.
Command feedback and recovery of the current user's own requests do not depend
on details access. The backend enforces access; see the
[details handoff](stable-api-handoff.md) for deployment and administrator steps.

## Deployment verification

Current live URL: <https://smart-gate.access-hub.workers.dev>. The account subdomain
changed on 2026-12-04; both household users need fresh passkey enrollment. See
[User invitations](../invitations.md) for the administrator steps. The verification
record below describes the earlier deployment at its original URL.

Deployed 2026-12-03 to `https://smart-gate.sandorfi-istvan.workers.dev`, version
`42982f67-8ad2-4913-823c-787174a25f4b`. The complete project check passed: 56 Node,
51 Workers and 46 frontend tests, lint, formatting, TypeScript and build checks.
Live HTTP checks returned 200 for `/`, `/auth`, `/health` and the frontend bundle;
the published JavaScript hash matches the verified local build. Session, status
and command-result APIs return 401 with `no-store` when unauthenticated.
At that deployment, authenticated phone command verification was still pending;
no browser session was bypassed or synthesized. All connected controls target
the mock gate only.

The STOP availability update was deployed as
`7e6c01eb-694e-428b-8337-12c10e3545d1` on 2026-12-03 after all 47 frontend tests,
lint, formatting, TypeScript and build checks passed. The live page returns 200
and references the updated frontend bundle.

The direct-acknowledgement update was deployed as
`d9de6285-ef05-44e1-9c4a-cccdf36d5499`, verified with 109 backend tests and 49
frontend tests. On 2026-12-03, the owner confirmed that mock controls work for
both enrolled household accounts after each received explicit control permission.
Phone acknowledgement latency after this update has not been measured.

## Run the local demo

From the repository root, using the same Node version as the backend:

```bash
npm --prefix frontend ci
npm run dev:frontend
```

Open <http://127.0.0.1:5173>. Dependencies live in `frontend/node_modules/`,
which Git ignores. The separate `frontend/package-lock.json` is tracked for
reproducible installations. Backend dependencies and commands remain separate.

For a phone on the same Wi-Fi, start the preview with LAN access:

```bash
npm --prefix frontend run dev -- --host 0.0.0.0
```

Open the Network URL printed by Vite on the phone. Keep this Mac awake and the
preview process running. The normal startup command remains localhost-only.

```bash
npm run check:frontend  # lint, formatting, UI tests, TypeScript and production build
npm run test:frontend   # UI behavior tests only
npm run build:frontend  # writes frontend/dist/, also ignored by Git
```

Run `npm run check` for both the backend's original checks and the frontend checks.
CI installs both packages. Inside `frontend/`, `npm run dev`, `npm test` and
`npm run test:watch` are also available. The root `dev`, `build` and `deploy`
commands build and serve the combined frontend and backend.

## Explore the local demo

- All interactions and temperature readings use local fixtures.
- The dark interface places the smaller **On foot** button (partial opening) on
  the left and the larger **By car** button (full opening) on the
  right, with **STOP** underneath. Controls sit near the top, with tighter spacing
  and smaller heights on short screens. Content remains scrollable when needed
  for larger text or unusually small viewports.
- By car uses a side-profile car with turning wheels, subtle suspension movement
  and moving road markings during its demo. On foot alternates the two feet
  independently. Blue highlights the active button and its progress. Reduced-motion preferences
  disable animations.
- Both buttons work after the simulated status loads. These are browser timers,
  not device commands; they never claim physical motion. Full opening takes
  28 seconds and the 22% partial opening takes 3.3 seconds, followed by a
  44-second hold. Full closing takes 28 seconds; partial closing scales with the distance. Repeated taps are
  ignored during movement, while keyboard focus stays on the pressed button.
  The bottom **Close gate** control closes immediately during the hold; both open normally again
  once the illustration closes.
- **STOP** remains available throughout the cycle while the device has a fresh
  online observation. During movement it pauses the illustration and immediately
  changes to **Close gate**, with a new 44-second countdown before closing
  from that position. After opening is complete, **Close gate** during
  the 44-second hold starts closing immediately. This preview never sends hardware commands or
  claims that the real gate stopped.
- Developer scenarios are available through URLs, without extra screen controls:
  `/?scenario=loading`, `stale`, `offline`, `unauthorized`, `busy`, `timeout` or
  `failure` as the parameter value. Omit the parameter or use `fresh` for the
  normal preview. Reloading or leaving the page cancels running local demos.
- Observations become stale after 60 seconds. This is a conservative preview
  policy, not a backend guarantee. The normal preview renews its local sample
  observation every 30 seconds to stay online while reviewing the design; no
  network requests are made. The stale scenario always yields old data; remove
  the scenario parameter to simulate recovery. Opening history is independent
  and does not change when the sample status refreshes.
- Device connectivity and service availability are separate. A successful read
  only establishes connectivity at that observation, never physical gate position.
- Device connection is a small dot in the top-left header, beside the opening history icon: green
  for a fresh online observation, red for confirmed offline, and amber for
  checking, stale or unknown status. A tooltip and screen-reader
  text retain the detailed state, including offline, stale, unknown and checking.
  The last observation remains available to screen readers. Device temperature
  appears inline beside the opening time with a thermometer icon, including on mobile.
  Service errors remain below the controls; healthy service status is hidden.
- The opening history icon and date appear in the top-left header, opposite the user account.
  **Last opened** remains available as a tooltip and screen-reader label.
  The preview supplies a sample
  timestamp from two hours before page load through the optional `App`
  `lastOpenedAt` presentation input. Missing or invalid dates show **Unknown**.
  A demo completion or online observation never changes this time. Supplied
  timestamps show relative time (for example **5 minutes ago**). Tap the time to
  reveal the Hungarian date and 24-hour time in the browser's time zone.
- Device temperature comes from that same local sample observation.
  Stale/offline readings are marked last known; missing readings
  show unavailable. This is the Shelly's internal temperature, not outdoor weather.
- The top-right account label shows the sample user **Alex Morgan** in the demo.
  The optional `App` user prop accepts a display name, falling back to email.
  The account area is hidden when no user is supplied. This is a presentation input for
  the demo only. Connected mode uses the authenticated session instead.
- Opening history is fetched on tap; there is no persistent browser cache.

The gate countdown appears only above the illustration. During the open or paused
countdown, the bottom button says **Close gate**. Both opening controls remain
disabled and retain their **Partial opening** and **Full opening** accessible names.
Healthy service status is hidden while service errors remain
visible. Icons replace the former On foot and By car headings.

## Code boundaries

All gate movement, countdown and frame-update timings are defined in the
`gateTimings` constant in `src/gateTimings.ts`, shared by the animation and button
progress indicators. Live partial opening takes 9.5 seconds; the standalone demo
uses 3.3 seconds. Closing scales with the illustrated position, so a completed
22% partial opening closes in 6.16 seconds (22% of 28 seconds).

The sliding-gate illustration opens to 22% in 3.3 seconds or fully in 28 seconds,
holds for 44 seconds, then slides closed (28 seconds for the full travel). STOP
pauses movement for 44 seconds; the same button changes to **Close gate** during
the completed-opening hold or pause, and closes immediately when pressed. Both controls open normally again
once the illustration has closed. This is only an
animation: it does not report physical position or send an automatic close request.
Reduced-motion settings show static phase changes instead of sliding movement.

- `src/demo.ts`: frontend telemetry types and abortable, local fixture adapter.
- `src/gateTimings.ts`: shared gate timings and partial-opening travel fraction.
- `src/useGateDemo.ts`: observation freshness, local demo timing, cancellation
  and repeated-tap protection.
- `src/App.tsx`, `src/GateScreen.tsx` and `src/styles.css`: mode selection, responsive screen, accessible controls and
  status announcements. All icons and fonts are local/system assets.
- `src/api.ts`, `src/useLiveGate.ts` and `src/LiveApp.tsx`: authenticated API adapter, bounded status polling and connected screen.
- `src/useCommand.ts`: idempotent submissions, command lookup, explicit recovery and pending metadata.
- `src/LiveCommands.test.tsx`: full-opening/STOP requests, permission/freshness guards, ACKs, busy/unknown results and recovery.
- `src/LiveApp.test.tsx`: session, permissions, freshness, retry, cancellation and unavailable-motion checks.
- `src/App.test.tsx`: demo state and interaction tests. Tests reject fetch
  and WebSocket use so demo interactions cannot silently become network requests.

Vite does not load environment files. No device or developer tokens belong in this
project or any `VITE_*` setting. Production hosting uses Worker Static Assets and same-origin APIs.

## Backend work still needed

Authenticated mock status, full opening, STOP, and command results are connected.
See [the mock command contract](../backend-mock-commands.md). Partial opening and
physical-device control remain unavailable until the backend verifies the installed
script, cancellation behavior, and hardware acceptance requirements.

## Android and iPhone home-screen installation

Open the live HTTPS site in Chrome on Android, then use **⋮ → Add to Home screen → Install**
(the wording can vary by Chrome version). Both the gate and sign-in pages link the
same manifest, with a stable app ID, standalone display, and 192px/512px maskable
PNG icons. Launching the installed app starts at `/`; signed-out users go to `/auth`.
The app does not cache API responses or queue commands. No service worker is
registered; installation does not provide offline gate control. Installation uses
[Chrome's manifest criteria](https://web.dev/articles/install-criteria).

On iPhone, open the live site in **Safari → Share → Add to Home Screen**,
enable **Open as Web App** when offered, then tap **Add**. Both pages include
an opaque 180px Apple touch icon, an app title and standalone settings. The
default safe viewport keeps controls clear of the notch and home indicator.
See [Apple's installation guide](https://support.apple.com/guide/iphone/iphea86e5236/ios).
Passkeys use the phone's available authentication method, including Face ID,
Touch ID or its passcode. Real-device installation and authentication still need
acceptance testing on the household's phones.

The local demo stays usable independently of live integration.

Tapping the history icon/time opens a scrollable list of the latest 10 acknowledged
opening requests, newest first. Each row has a Hungarian date/time and the
opener's saved name, falling back to email. Live mode fetches
`GET /api/v1/gates/mock/openings` each time the popup opens; closing it aborts the
request. Loading, empty, timeout and retry states stay inside the popup. History
remains accessible when telemetry is offline or the header timestamp is unknown.
The endpoint uses the retained command journal (30-day cleanup on admission).
These are acknowledged app requests, not measured motion or physical-remote actions.

The local demo supplies 10 sample rows for Jamie and Alex Morgan. Live status pairs
`lastTriggeredBy` with `lastTriggeredAt`; a newly acknowledged local opening shows
the current user's name in the header hover hint immediately. Tapping outside or
pressing Escape dismisses the popup.

Opening controls use slightly larger icons without the normal Partial/Full opening
captions. They remain disabled throughout the gate cycle. The bottom button
changes from **STOP** to **Close gate** during the open or paused countdown. STOP keeps its
red background and square icon; Close gate uses inward arrows and a blue outline.
Tapping a disabled opening control shows a three-second explanation in the existing
feedback area when no command result or status message is present. Hints disappear
when the movement phase changes and never replace request progress or errors.
The final five seconds of an open or paused countdown show **Closing soon · 5s**
(counting down to 1s) in amber, without a second countdown or flashing.

The header uses larger status text and icons. A 48px hamburger-menu target sits beside
the signed-in name in the top-right corner. The menu shows the full name/email and
Sign out; tapping outside or pressing Escape closes it. Long header names truncate
on narrow screens. At 480px and below, compact spacing and 44px menu targets keep
the status and account controls on one aligned row. The menu shows the full name.
Sign out remains disabled in the local demo, which has no session.

The history shortcut highlights while pressed and stays subtly highlighted while
its popup is open. A confirmed offline device shows a red dot with **Device offline**
in the header; loading, stale and unknown states do not use that label.

### Partial opening history integration (pending backend)

Rows with an API `intent` show **Full open** (`full_open`) or **Partial open**
(`pedestrian`). Older responses without the field keep their date and opener but
show no guessed type. The local demo includes both types. The header uses the
newest acknowledged local opening of either type, excluding closing requests.

The current backend filters history and last-trigger status to full openings.
The missing partial history rows require the changes described in
[the backend history handoff](backend-opening-history-handoff.md).

### Device details popup

Clicking either the temperature or Wi-Fi icon opens the same compact header popup,
styled like opening history. It shows the fields currently supplied by the status
API: connection and service state, RSSI in dBm, temperature, firmware, relay state,
gate-position availability, device identifier, data source, observation timestamp,
and last-opening time/opener. The backend currently reports position as unknown;
the panel does not infer a physical position from the illustration.

Readings update through the existing status refresh, without an extra request on
each click. Offline or stale data is marked as last-known, and absent values stay
unavailable. The popup closes outside, on Escape, or with its close button; keyboard
dismissal returns focus to the originating icon. Existing details permission hides
both triggers and removes an open panel when revoked. Network name/IP, uptime,
voltage and other raw Shelly fields are not supplied by the current API; adding
those belongs in the backend chat.
