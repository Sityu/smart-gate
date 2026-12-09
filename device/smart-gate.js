/* global Shelly, Timer, HTTPServer */
// Replacement for script 1's original pedestrian implementation. Append the v2 bridge.
let DELAY_MS = 9000;
let PULSE_SEC = 0.5;
let busy = false;
let sequence = null;

function send(response, code, body) {
  response.code = code;
  response.headers = [['Content-Type', 'application/json']];
  response.body = JSON.stringify(body);
  response.send();
}
function releaseSequence(op) {
  if (sequence !== op) return;
  sequence = null;
  busy = false;
}
function settlePulse(op, code, body) {
  if (sequence !== op) return;
  op.phase = 'settled';
  op.result = { code: code, body: body };
  // Retain the completed pulse through relay release + a 100ms margin. A STOP
  // arriving at the timer boundary shares this pulse instead of issuing another.
  op.timer = Timer.set(600, false, releaseSequence, op);
  for (let i = 0; i < op.stops.length; i++) send(op.stops[i], code, body);
  op.stops = [];
}
function finalPulseDone(result, error, message, op) {
  if (sequence !== op) return;
  if (error !== 0 || !result || result.was_on !== false) {
    settlePulse(op, 500, { error: 'PULSE_UNCERTAIN' });
    return;
  }
  settlePulse(op, 202, {
    accepted: true,
    mode: 'stop',
    pulse_sec: PULSE_SEC,
    cancelled: true,
  });
}
function checkFinalPulse(sw, error, message, op) {
  // Timer.clear alone is insufficient if this read callback is already queued.
  if (sequence !== op) return;
  if (error !== 0 || !sw) {
    settlePulse(op, 503, { error: 'STATUS_UNAVAILABLE' });
    return;
  }
  if (sw.output !== false) {
    settlePulse(op, 409, { error: 'RELAY_NOT_OFF' });
    return;
  }
  op.phase = 'final-send'; // Reserve the one pulse before asynchronous dispatch.
  Shelly.call(
    'Switch.Set',
    { id: 0, on: true, toggle_after: PULSE_SEC },
    finalPulseDone,
    op,
  );
}
function finalPulse(op) {
  if (sequence !== op) return;
  op.timer = null;
  op.phase = 'final-check';
  Shelly.call('Switch.GetStatus', { id: 0 }, checkFinalPulse, op);
}
function firstPulseDone(result, error, message, op) {
  if (sequence !== op) return;
  if (error !== 0 || !result || result.was_on !== false) {
    send(op.response, 500, { error: 'FIRST_PULSE_FAILED' });
    settlePulse(op, 500, { error: 'PULSE_UNCERTAIN' });
    return;
  }
  if (op.cancelled) {
    settlePulse(op, 409, { error: 'RELAY_NOT_OFF' });
  } else {
    op.phase = 'waiting';
    op.timer = Timer.set(DELAY_MS, false, finalPulse, op);
  }
  send(op.response, 202, {
    accepted: true,
    mode: 'pedestrian',
    delay_ms: DELAY_MS,
  });
  op.response = null;
}
function checkFirstPulse(sw, error, message, op) {
  if (sequence !== op) return;
  if (error !== 0 || !sw || sw.output !== false) {
    releaseSequence(op);
    send(op.response, error !== 0 || !sw ? 503 : 409, {
      error: error !== 0 || !sw ? 'STATUS_UNAVAILABLE' : 'RELAY_NOT_OFF',
    });
    return;
  }
  op.phase = 'first-send';
  Shelly.call(
    'Switch.Set',
    { id: 0, on: true, toggle_after: PULSE_SEC },
    firstPulseDone,
    op,
  );
}
function pedestrian(request, response) {
  if (request.method !== 'POST') {
    send(response, 405, { error: 'POST_REQUIRED' });
    return;
  }
  if (busy) {
    send(response, 409, { error: 'SCRIPT_BUSY' });
    return;
  }
  const op = {
    phase: 'first-check',
    timer: null,
    stops: [],
    response: response,
    cancelled: false,
  };
  sequence = op;
  busy = true;
  Shelly.call('Switch.GetStatus', { id: 0 }, checkFirstPulse, op);
}
function stopGate(request, response) {
  if (request.method !== 'POST') {
    send(response, 405, { error: 'POST_REQUIRED' });
    return;
  }
  const previous = sequence;
  if (previous !== null) {
    if (
      previous.phase === 'final-send' ||
      previous.phase === 'settled' ||
      (previous.phase === 'final-check' && previous.stops.length > 0)
    ) {
      if (previous.result)
        send(response, previous.result.code, previous.result.body);
      else if (previous.stops.length < 5) previous.stops.push(response);
      else send(response, 409, { error: 'SCRIPT_BUSY' });
      return;
    }
    if (previous.timer !== null) Timer.clear(previous.timer);
    if (previous.phase === 'first-send') {
      // The starting pulse is already issued. Cancel its follow-up; do not
      // manufacture a second rising edge while that first pulse is unresolved.
      previous.cancelled = true;
      send(response, 409, { error: 'RELAY_NOT_OFF' });
      return;
    }
    if (previous.response !== null)
      send(previous.response, 409, { error: 'SCRIPT_BUSY' });
  }
  // Replacing the identity invalidates both timer and RPC callbacks atomically
  // within this script turn, before any asynchronous read or relay request.
  const op = {
    phase: 'final-check',
    timer: null,
    stops: [response],
    response: null,
  };
  sequence = op;
  busy = true;
  finalPulse(op);
}
HTTPServer.registerEndpoint('pedestrian', pedestrian);
HTTPServer.registerEndpoint('stop', stopGate);
