/* global Script, pedestrian, busy, DELAY_MS, PULSE_SEC */
// Append to the reviewed script 1. Do not replace its pedestrian implementation.
// This bridge adds no relay command or timer and keeps the existing HTTP endpoint.
Script.addRpcHandler('GatePedestrianStatus', function (request) {
  request.result({
    bridge: 1,
    busy: busy,
    delay_ms: DELAY_MS,
    pulse_sec: PULSE_SEC,
  });
});

Script.addRpcHandler('GatePedestrian', function (request, params) {
  if (params.id !== 1 || Object.keys(params).length !== 1) {
    request.error(-103, 'INVALID_REQUEST');
    return;
  }
  pedestrian(
    { method: 'POST' },
    {
      code: 0,
      body: '',
      headers: [],
      send: function () {
        // Forward the existing response envelope after the first pulse callback.
        // Preserve uncertainty for failures: acceptance does not prove completion.
        request.result({ code: this.code, body: this.body });
      },
    },
  );
});
