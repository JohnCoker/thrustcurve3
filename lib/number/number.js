/*
 * Copyright 2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

function isInt(s) {
  if (s == null)
    return false;
  return /^-?[0-9]+$/.test(s);
}

function isNonNegInt(s) {
  if (s == null)
    return false;
  return /^[0-9]+$/.test(s);
}

function isPosInt(s) {
  if (s == null)
    return false;
  return /^[0-9]+$/.test(s) && parseInt(s) > 0;
}

function isNumber(s) {
  if (s == null)
    return false;
  return /^-?([0-9]+)(\.[0-9]*)?$/.test(s) || /^\.[0-9]+$/.test(s);
}

function isNonNegNumber(s) {
  if (s == null)
    return false;
  return /^([0-9]+)(\.[0-9]*)?$/.test(s) || /^\.[0-9]+$/.test(s);
}

function parseNumber(s) {
  if (typeof s === 'number')
    return s;
  return isNumber(s) ? parseFloat(s) : NaN;
}

function toFixed(n, d) {
  if (typeof n != 'number' || !Number.isFinite(n))
    return "";

  let fixed = true;
  if (typeof d != 'number') {
    d = 0;
  } else if (d < 0) {
    if (Math.abs(n) >= 1000)
      d = 0;
    else if (Math.abs(n) >= 100)
      d = 1;
    else if (Math.abs(n) >= 10)
      d = 2;
    else if (Math.abs(n) >= 1)
      d = 3;
    else
      d = 4;
    fixed = false;
  }

  const s = formatFixed(n, d);
  return fixed ? s : trimZeros(s).replace(/\.0$/, '');
}

// by number of fraction digits and grouping, reused since they are slow to create
const formatters = new Map();

function formatFixed(n, d, useGrouping = false) {
  const key = `${d} ${useGrouping}`;
  if (!formatters.has(key))
    formatters.set(key, new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping }));
  return formatters.get(key).format(n);
}

function trimZeros(s) {
  return s.replace(/^([^.]*\.[0-9])0+$/, "$1");
}

function round(n, d) {
  if (typeof n != 'number' || !Number.isFinite(n))
    return;
  return Number(formatFixed(n, d));
}

function toFracMM(m) {
  if (typeof m != 'number' || !(m > 0))
    return;
  return round(m * 1000, 2);
}

function fromFracMM(mm) {
  return round(mm / 1000, 5);
}

function toCC(m3) {
  if (typeof m3 != 'number' || !(m3 > 0))
    return;
  return round(m3 * 1000000, 1);
}

function fromCC(cc) {
  return round(cc / 1000000, 7);
}

/**
 * <p>The number module contains functions to more accurately parse numbers.
 * In particular, it fails if the value starts as a number, but has an invalid
 * format later.
 *
 * @module number
 */
module.exports = {
  /**
   * <p>Whether or not the string is a valid integer.
   * @function
   * @param {string} s string
   * @return {boolean} true if integer
   */
  isInt,

  /**
   * <p>Whether or not the string is a valid non-negative integer (&gt;= 0).
   * @function
   * @param {string} s string
   * @return {boolean} true if non-negative integer
   */
  isNonNegInt,

  /**
   * <p>Whether or not the string is a valid positive integer (&gt; 0).
   * @function
   * @param {string} s string
   * @return {boolean} true if positive integer
   */
  isPosInt,

  /**
   * <p>Whether or not the string is a valid number.
   * @function
   * @param {string} s string
   * @return {boolean} true if number
   */
  isNumber,

  /**
   * <p>Whether or not the string is a valid non-negative number (&gt;= 0.0).
   * @function
   * @param {string} s string
   * @return {boolean} true if non-negative number
   */
  isNonNegNumber,

  /**
   * <p>Parse the string if a completely valid number, otherwise return <code>NaN</code>.
   * @function
   * @param {string} s string
   * @return {number}
   */
  parseNumber,

  /**
   * <p>Format a number with the specified number of fraction digits for code.
   * @function
   * @param {number} n value
   * @param {number} d number of fraction digits
   * @return {string}
   */
  toFixed,

  /**
   * <p>Format a finite number with exactly the specified number of fraction digits.
   * @function
   * @param {number} n value
   * @param {number} d number of fraction digits
   * @param {boolean} [useGrouping] whether to separate thousands with commas
   * @return {string} formatted number
   */
  formatFixed,

  /**
   * <p>Remove trailing zeros from a formatted number, except for the first fraction digit.
   * @function
   * @param {string} s formatted number
   * @return {string} formatted number, without them
   */
  trimZeros,

  /**
   * <p>Round a number to at most the specified number of fraction digits. Halves, as the number is written in
   * decimal, round away from zero, so 1.005 to two digits is 1.01.
   * @function
   * @param {number} n value
   * @param {number} d number of fraction digits
   * @return {number} rounded value, or undefined if missing or not finite
   */
  round,

  /**
   * <p>Convert a small diameter, such as a nozzle throat or exit, from meters to millimeters, to 0.01mm.
   * @function
   * @param {number} m meters
   * @return {number} millimeters, or undefined if missing or not positive
   */
  toFracMM,

  /**
   * <p>Convert a small diameter from millimeters to meters, to 0.01mm.
   * @function
   * @param {number} mm millimeters
   * @return {number} meters
   */
  fromFracMM,

  /**
   * <p>Convert a volume, such as a hybrid's oxidizer, from cubic meters to cubic centimeters, to 0.1cc.
   * @function
   * @param {number} m3 cubic meters
   * @return {number} cubic centimeters, or undefined if missing or not positive
   */
  toCC,

  /**
   * <p>Convert a volume from cubic centimeters to cubic meters, to 0.1cc.
   * @function
   * @param {number} cc cubic centimeters
   * @return {number} cubic meters
   */
  fromCC,
};
