# Partial-opening timing update — backend deployed, physical acceptance pending

The owner requested 500 ms less delay between the Shelly pedestrian pulses.
The local replacement `device/smart-gate.js` now schedules the second pulse
9,000 ms after the first pulse acknowledgement, instead of 9,500 ms. Each pulse
remains 0.5 seconds. The v2 bridge reports `delay_ms: 9000`; backend validation
and simulated STOP boundary tests use the same value.

The owner installed the complete script and supplied bridge 2 readiness with
`busy:false`, `delay_ms:9000`, and `pulse_sec:0.5`. Backend commit `6b5f391` is
now deployed as `a6bf5f88-655c-4741-9d3a-9b97d64116ed` (2026-12-09), preserving the
published frontend. The UI chat can now align the partial-opening estimate to
9 seconds. Physical gate acceptance remains pending; no motion was triggered.
This is a visual estimate, not physical completion or position data.
No API routes, command intents, idempotency keys, permissions or response schemas
change. STOP still uses the existing endpoint and requires no extra browser pulse
or cancellation request. The separate local mock retains its existing 8-second
simulation; device selection should continue to determine its visual estimate.

See `device/hardware-acceptance.md` for the pending physical acceptance procedure.
