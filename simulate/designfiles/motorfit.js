/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

// Helpers shared by each format's withMotor(), which writes one motor into a
// design file's launch stage in place of whatever motors it named.

// The mount closest to the motor's diameter; a tie goes to the wider tube.
function chooseMount(mmts, motor) {
  if (!Array.isArray(mmts))
    return;
  const want = motor && motor.diameter > 0 ? motor.diameter : 0;
  let best;
  for (const mmt of mmts) {
    if (mmt == null)
      continue;
    if (best == null) {
      best = mmt;
      continue;
    }
    const gap = Math.abs((mmt.diameter || 0) - want);
    const bestGap = Math.abs((best.diameter || 0) - want);
    if (gap < bestGap - 1e-6 || (Math.abs(gap - bestGap) <= 1e-6 && (mmt.diameter || 0) > (best.diameter || 0)))
      best = mmt;
  }
  return best;
}

// A listed delay in seconds, or undefined for a plugged motor (or one whose
// delays are not numbers). A booster takes the zero delay when there is one;
// otherwise the first delay that is not zero.
function delaySeconds(motor, booster) {
  const delays = motor && motor.delays;
  if (typeof delays !== 'string' || /^\s*P\s*$/i.test(delays))
    return;
  const listed = (delays.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (listed.length === 0)
    return;
  if (booster && listed.includes(0))
    return 0;
  return listed.find(n => n > 0) ?? listed[0];
}

// Leading whitespace on the line where index falls, for lining up inserted elements.
function indentAt(text, index) {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  const m = /^[ \t]*/.exec(text.slice(start, index));
  return m ? m[0] : '';
}

// The line ending the file already uses.
function eol(text) {
  return /\r\n/.test(text) ? '\r\n' : '\n';
}

// A figure without the binary noise of unit conversion.
function round(n) {
  return Number(n.toPrecision(15));
}

module.exports = {
  chooseMount,
  eol,
  round,
  delaySeconds,
  indentAt,
};
