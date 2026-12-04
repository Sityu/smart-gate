# Device authentication using native Shelly RPC

This is our authentication design built from documented Shelly operations. It is
not a built-in Shelly authentication protocol. Its first physical connection and
live status read were confirmed on 2026-12-04. The implementation uses no custom WebSocket headers, custom
script handlers, JavaScript cryptography, or device-side command queue.

## Connection flow

1. The device opens its native outbound WebSocket to the configured backend over
   WSS, with certificate validation enabled. The URL contains no credential.
2. The backend accepts a provisional socket. It is not yet a trusted device and
   cannot provide telemetry to API callers.
3. The backend sends one native RPC request with a unique request ID and source:

   ```json
   {
     "id": "unique-request-id",
     "src": "unique-backend-source",
     "method": "KVS.Get",
     "params": { "key": "smartgate_auth" }
   }
   ```

4. The device returns its previously provisioned random credential in
   `result.value`. The backend checks request ID, source device ID, destination,
   and credential. The expected credential is never sent to the provisional peer.
5. Only a verified socket becomes the active connection. Normal status reads use
   the existing read-only RPC client, which cannot call `KVS.Get` or `KVS.Set`.

Shelly documents persistent KVS storage and the `KVS.Get` result with `value`
and `etag`. Its current documentation warns that keys containing dots are not
supported on affected firmware, hence the underscore in `smartgate_auth`. The
64-character hex credential fits the documented 253-character value limit.
[KVS reference](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/KVS/)

The native outbound connection supports RPC, and `ssl_ca: "ca.pem"` selects the
built-in CA bundle. Whether that bundle trusts the deployed endpoint must be
tested on the actual device. Do not disable certificate validation to make this
work. [Outbound WebSocket reference](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Ws/)

## Security boundary

This is bearer-credential verification over server-authenticated TLS, not a
cryptographic challenge-response protocol. Unique RPC IDs correlate replies;
they do not prevent impersonation by someone who has obtained the credential.
The raw credential travels inside the TLS connection and must never be logged.

KVS is ordinary persistent storage, not a hardware secret vault. Other principals
with RPC access may be able to read it. Before provisioning the real device,
review local authentication and every enabled RPC channel, including MQTT.
Shelly's local Digest authentication explicitly excludes outbound WebSocket and
MQTT. [Authentication reference](https://shelly-api-docs.shelly.cloud/gen2/General/Authentication/)

For the current mock, `.dev.vars` supplies `MOCK_DEVICE_TOKEN`; the mock exposes
that value only for the exact `KVS.Get` authentication key over its configured
cloud connection. `MOCK_READER_TOKEN` remains a separate HTTP bearer credential.
Neither value belongs in GitHub or browser code. Real-device provisioning uses
the separate local `device:connect` command described in [README.md](README.md).
Adding that command does not mean it has been run on the physical device.

## Backend limits and recovery

- At most two provisional authentications run concurrently per mock gate;
  additional attempts receive HTTP 429.
- Verification times out after three seconds. Missing/wrong credentials or an
  authenticated duplicate close with WebSocket code 1008. They do not displace
  an existing verified connection.
- Unverified sockets never make status appear online. No status RPC is sent on
  them. Unsolicited notifications cannot authenticate a device.
- Verified identity is stored in the socket attachment for hibernation. In-flight
  credential checks are transient; an interrupted check must start on a fresh
  connection. Restored sockets without a verification record are closed.
- Authentication happens on connection. For rotation, explicitly stop the old
  connection, update credentials on both ends, and reconnect; a local file edit
  or a backend redeploy alone is not proof of revocation.

These are backend policies, not claims about Shelly concurrency, reconnection
timing, or reliability. An unauthenticated public upgrade can consume resources;
the pending limits bound verification work but are not general DDoS protection.

## Hardware acceptance still required

Verified with the mock on 2026-12-03, deployed version
`aac527ea-13cd-4530-a914-954c230ae8a7`: headerless WSS authentication, fresh status
(HTTP 200), incorrect credential and duplicate verified device rejection (close
1008), and offline status after stopping the mock (HTTP 503). Restarting the mock
restored fresh telemetry. The initial successful status round trip was 2,116 ms;
this is one development measurement, not a latency guarantee.

The local check passed 54 Node tests and 18 Workers-runtime tests, including
authentication timeout, provisional connection limits, hibernation, and closing
restored sockets without a verification record. These are mock/backend results.

When the Shelly is available, first export its installed script and settings.
Then verify KVS availability, provision a separate real-device credential locally
without printing it, check certificate validation, confirm the native RPC frames
and notifications, and test reconnect and reboot behavior. Use a dedicated real
device route and expected ID. The backend now supports a separately selected
read-only Shelly adapter. Production switched to it on 2026-12-04 after local
credential and WSS configuration succeeded. After the requested device restart,
the owner supplied a successful authenticated live telemetry response at 19:13
Europe/Budapest. Repeated reconnect and physical command checks remain open. See the
[hardware record](hardware-acceptance.md) for deployment evidence and outstanding
acceptance checks.

The physical script and relay settings remain unchanged. This design does not
provide persistent command deduplication, exactly-once physical execution, or
recovery of an interrupted pedestrian sequence. Those claims must not be inferred
from storing a credential in KVS.
