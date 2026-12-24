/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/** Whether a motor is only sold plugged, with no ejection charge. */
function isPlugged(motor) {
  return /^\s*P\s*$/i.test(motor?.delays ?? '');
}

/** The numbers in a motor's delays, in seconds as listed; empty when it is plugged or they are letters ("S,M,L"). */
function listedDelays(motor) {
  return (String(motor?.delays ?? '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/**
 * The delays a motor can be flown with, in seconds. That includes zero, which is meant for boosters but can suit
 * a rocket so heavy that it hardly coasts, and not plugged ("P"), which is no delay at all.
 * Empty when they are not known, which includes a range ("6-14") since its steps are not listed.
 */
function flightDelays(motor) {
  return /\d\s*-\s*\d/.test(motor?.delays ?? '') ? [] : listedDelays(motor);
}

module.exports = {
  isPlugged,
  listedDelays,
  flightDelays,
};
