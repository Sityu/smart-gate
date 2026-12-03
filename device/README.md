# Shelly mock and script export

The installed smartGate script has not been exported yet. Appendix A of the
project handoff is a reconstruction, not a verified device backup.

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

Preserve local control and the device-local pedestrian timer. These tools do not
start, stop, install, or modify scripts, change configuration, or control relays.
The live backend still exposes only its health endpoint.
