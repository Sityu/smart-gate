# Partial-opening timing update — pending physical rollout

The owner requested 500 ms less delay between the Shelly pedestrian pulses.
The local replacement `device/smart-gate.js` now schedules the second pulse
9,000 ms after the first pulse acknowledgement, instead of 9,500 ms. Each pulse
remains 0.5 seconds. The v2 bridge reports `delay_ms: 9000`; backend validation
and simulated STOP boundary tests use the same value.

The owner reports updating the Shelly script on 2026-12-09; readiness and physical
behavior are not yet independently verified. The matching backend is **not deployed**.
Keep the currently deployed UI timing until the coordinated device and backend rollout. Then align the partial-opening animation estimate to
9 seconds. This is a visual estimate, not physical completion or position data.
No API routes, command intents, idempotency keys, permissions or response schemas
change. STOP still uses the existing endpoint and requires no extra browser pulse
or cancellation request. The separate local mock retains its existing 8-second
simulation; device selection should continue to determine its visual estimate.

See `device/hardware-acceptance.md` for the pending physical acceptance procedure.
