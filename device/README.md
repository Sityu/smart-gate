# Shelly script, mock and export tools

## Complete script for script 1

Use [smart-gate-complete.js](smart-gate-complete.js) when copying the gate script
into the Shelly. It includes both the pulse logic and the RPC bridge. Replace the
contents of script 1 with this whole file; do not append another bridge.

This file is generated from `smart-gate.js` and `pedestrian-rpc-bridge.js`:

```sh
npm run device:build
npm run device:check
```

Edit the source files and regenerate the combined file before committing. Backend
tests reject a stale generated file and simulate the combined script itself.
These commands only read/write local files and do not contact the Shelly.
See [hardware acceptance](hardware-acceptance.md) for readiness and rollout status.

The installed smartGate script was exported and verified on 2026-12-04.
Appendix A of the project handoff remains a reconstruction; the private export
is the device backup. See the [hardware record](hardware-acceptance.md).

## Work without the Shelly

Start the mock in one terminal:

```bash
npm run mock:shelly
```

In another terminal, read simulated telemetry over a real local WebSocket:

```bash
npm run mock:probe
```

The mock listens only on `127.0.0.1:8788`. The probe prints `simulated: true`,
temperature 24.2°C, Wi-Fi RSSI -67, relay off, and `gatePosition: "unknown"`.
Stop the mock with Ctrl+C. Restart it and rerun the probe to open a fresh session.
Its WebSocket is an unauthenticated local fixture; it does not demonstrate
authenticated outbound Shelly WSS or a Cloudflare connection.

Exercise the export flow against the mock:

```bash
npm run device:export -- --host http://127.0.0.1:8788 --device-id shelly1g3-mock
```

Enter `mock-only` at the hidden prompt. This is a public, fake fixture password.
The HTTP mock implements Digest SHA-256 for the export reads. It rejects write
methods and never contacts hardware. The exported script is a dummy fixture,
not the installed gate script.

## Export the real device when reconnected

On the Shelly's local network, run:

```bash
npm run device:export
```

This defaults to `http://192.168.1.207`, device `shelly1g3-d885ac029654`, and
script 1. Override these using `--host`, `--device-id`, or `--script-id` if
needed. Enter the actual admin password only at the hidden terminal prompt;
do not paste it into chat or put it in a command. The password passes to curl
through stdin, not command arguments, environment variables, or saved files.
The script requires Bash, curl with Digest SHA-256 support, and installed npm
dependencies.

The exporter checks device identity, reads the script twice using byte offsets,
and refuses mismatching snapshots. It only calls read methods and saves:

- `script.js`: exact returned script text, which may contain secrets.
- `metadata.json`: SHA-256, identity, script state, selected relay settings,
  and WebSocket enabled/connected/TLS settings. The server URL is omitted.

Each snapshot goes into `device/private-exports/snapshot-*`, ignored by Git,
ESLint, and Prettier. New directories are private (0700), and files are 0600.
Review the export for credentials and personal data before copying a reviewed
script here as `smartGate.js`; this repository is public. Do not force-add
private exports, passwords, or complete configuration to Git.

The exporter preserves local control and the device-local pedestrian timer. It
does not start, stop, install, or modify scripts, change configuration, or control
relays.

## Configure the real device connection

After exporting the device, run on its local network:

```bash
npm run device:connect
```

Both local tools accept `--host` if the router assigns a different address:

```bash
npm run device:export -- --host http://192.168.1.208
npm run device:connect -- --host http://192.168.1.208
```

Replace the example address with the Shelly's current address, including `http://`.
Without `--host`, both tools retain the default `http://192.168.1.207`. Changing
the host does not change the expected device identity; setup still verifies
`shelly1g3-d885ac029654` before configuring it. The deployed app uses the Shelly's
outbound WebSocket connection and does not depend on this local address.

Enter the admin password at the hidden prompt. Setup creates or reuses a separate `SHELLY_DEVICE_TOKEN`
in the existing ignored `.dev.vars` file, with private permissions. The password
and credential are sent to curl through stdin, never command arguments. Run only
on the trusted local network: local HTTP Digest authenticates the requests but
does not encrypt their bodies.

Reads use GET. Before each write, the helper obtains a Digest challenge using
read-only `Ws.GetConfig`, then sends one authenticated POST with a complete body.
This avoids firmware 2.2.0 rejecting curl's empty initial Digest POST with HTTP 400. An uncertain write is not automatically repeated; rerunning the setup first
checks the stored credential and connection settings.

The command checks identity, local authentication, MQTT RPC and BLE RPC settings.
It refuses an unrelated outbound WebSocket destination or a different existing
`smartgate_auth` credential. Its only device writes are that KVS credential and
the native outbound WebSocket configuration for
`wss://smart-gate.access-hub.workers.dev/devices/shelly/connect`, using `ca.pem`
certificate validation. Settings are read back before reporting success.

It prints and saves a private report under
`device/private-exports/connection-*/report.json` before setup begins, then updates
it before each device call. `status` is `running`, `failed`, or `succeeded`;
`stage`, `lastRpc`, and a sanitized `error` identify failures without logging
passwords, tokens, request parameters, or device response bodies. Only a
`succeeded` report with `configured: true` verifies completed local setup. A
`running` report may mean an interrupted attempt. Report-file creation or write
failures are reported explicitly in the terminal.

Scripts, relay configuration and device reboot are outside this command. If setup fails
partway through, keep `.dev.vars` and rerun after resolving the reported issue;
do not generate a replacement credential blindly.

This is the local half of setup. The backend must receive the same credential as
a Cloudflare secret, select `GATE_DEVICE=shelly` and the verified device ID, and be
deployed before authentication and remote telemetry can be verified. Until then,
connection attempts can be rejected by the current mock-mode backend. A local
`connected` value alone does not establish backend authentication. If the device
reports a restart requirement, review it separately; this command never reboots.
