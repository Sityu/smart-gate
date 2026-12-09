/* global Script, pedestrian, stopGate, busy, DELAY_MS, PULSE_SEC */
// Append to device/smart-gate.js in script 1. Requires the cancellation-aware implementation.
// The script owns all pulse arbitration and timing; this bridge only adapts responses.
Script.addRpcHandler('GatePedestrianStatus', function (request) {
  request.result({
    bridge: 2,
    busy: busy,
    delay_ms: DELAY_MS,
    pulse_sec: PULSE_SEC,
  });
});

function invokeGateHandler(handler, request, params) {
  if (params.id !== 1 || Object.keys(params).length !== 1) {
    request.error(-103, 'INVALID_REQUEST');
    return;
  }
  handler(
    { method: 'POST' },
    {
      code: 0,
      body: '',
      headers: [],
      send: function () {
        // Forward the script response envelope after pulse acknowledgement.
        // Preserve uncertainty for failures: acceptance does not prove completion.
        request.result({ code: this.code, body: this.body });
      },
    },
  );
}
Script.addRpcHandler('GatePedestrian', function (request, params) {
  invokeGateHandler(pedestrian, request, params);
});
Script.addRpcHandler('GateStop', function (request, params) {
  invokeGateHandler(stopGate, request, params);
});
