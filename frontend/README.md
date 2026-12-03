# smartGate frontend

A mobile-first React, TypeScript, Vite and Tailwind CSS preview for the household's
single gate. It runs entirely on local fixtures; no login, secrets, device or cloud
connection is required.

## Run locally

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
commands still belong to the backend.

## Explore the preview

- All interactions use local fixtures, and temperature readings are labeled
  simulated.
- The dark interface places the smaller **On foot** button (partial opening) on
  the left and the larger **Gate** button (full opening) on the
  right, with **STOP** underneath. Controls sit near the top, with tighter spacing
  and smaller heights on short screens. Content remains scrollable when needed
  for larger text or unusually small viewports.
- Gate uses a side-profile car with turning wheels, subtle suspension movement
  and moving road markings during its demo. On foot alternates the two feet
  independently. Blue highlights the active button and its progress. Reduced-motion preferences
  disable animations.
- Both buttons work after the simulated status loads. These are browser timers,
  not device commands; they never claim physical motion. The gate demo lasts
  twelve seconds and the pedestrian demo lasts eight. Repeated taps are ignored during either demo and its
  two-second cooldown, while keyboard focus stays on the pressed button.
  While active, feedback shows **Partial opening** or **Full opening** with a
  live countdown of the animation's remaining seconds.
  After it finishes, feedback asks the user to wait during the cooldown, then
  shows **Ready for another opening** when the opening buttons are available.
- **STOP** is available whenever the device has a fresh online observation,
  including while idle or cooling down. It ends any active animation, cancels
  its pending completion and immediately enables the opening controls. It also
  clears any remaining cooldown from a completed opening.
  It uses the same START action as Gate, with a separate display intent to stop
  the animation. This preview never sends hardware commands or claims that the
  real gate stopped.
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
- Device connection is a small dot in the top-left header, beside **Last opened**: green
  for a fresh online observation and red otherwise. A tooltip and screen-reader
  text retain the detailed state, including offline, stale, unknown and checking.
  The last observation remains available to screen readers; service availability
  and device temperature appear below the controls in smaller, quieter text.
- **Last opened** appears in the top-left header, opposite the user account.
  The preview supplies a sample
  timestamp from two hours before page load through the optional `App`
  `lastOpenedAt` presentation input. Missing or invalid dates show **Unknown**.
  A demo completion or online observation never changes this time. Supplied
  timestamps use Hungarian date formatting and a 24-hour clock in the browser's time zone;
  live integration will need authoritative opening history.
- Device temperature comes from that same observation and is explicitly simulated
  in this preview. Stale/offline readings are marked last known; missing readings
  show unavailable. This is the Shelly's internal temperature, not outdoor weather.
- The top-right account label shows the sample user **Alex Morgan** in the demo.
  The optional `App` user prop accepts a display name, falling back to email or
  **Not signed in** when no user is supplied. This is a presentation input for
  future session integration, not authentication or authorization; no browser
  session API exists yet.
- There is no activity panel, history API or persistent cache.

## Code boundaries

- `src/demo.ts`: frontend telemetry types and abortable, local fixture adapter.
- `src/useGateDemo.ts`: observation freshness, local demo timing, cancellation
  and repeated-tap protection.
- `src/App.tsx` and `src/styles.css`: responsive screen, accessible controls and
  status announcements. All icons and fonts are local/system assets.
- `src/App.test.tsx`: meaningful state and interaction tests. Tests reject fetch
  and WebSocket use so demo interactions cannot silently become network requests.

Vite does not load environment files. No device or developer tokens belong in this
project or any `VITE_*` setting. There is no service worker, offline command queue,
simulated sign-in, or production hosting configuration.

## Backend contracts still needed

These are integration needs, not implemented endpoints:

1. Browser session discovery, expiry and sign-in/out behavior, plus same-origin
   hosting or a verified CORS/CSRF policy. Keep developer bearer tokens server-side.
2. Authorized household gate status, observation timestamps/freshness policy and
   an agreed mapping for offline, busy, timeout and service errors.
3. Authorized START and pedestrian commands, idempotency keys, acknowledgments,
   busy/cooldown behavior and reconciliation of ambiguous outcomes. No automatic
   retry with a new command ID. STOP uses the same START request as Gate, as
   specified for this device; it is a separate button intent, not a new command.
4. Optional activity history and final production asset hosting. Publishing the
   UI must preserve the existing Worker.

Browser authentication, live motion, phone installability and production hosting
are pending. The frontend preview does not depend on them.
