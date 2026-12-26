/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const strftime = require('strftime'),
      crypto = require('crypto'),
      units = require("../units"),
      context = require("../context"),
      schema = require("../../database/schema"),
      mounts = require("../mounts"),
      parsers = require('../../simulate/parsers'),
      bbcode = require("../../render/bbcode"),
      ids = require('../ids'),
      icons = require('../icons');

const placeholder = '—';

let handlebars;

const SEP_UNIT_S = units.SEP + 's';

function toFixed(n, digits) {
  if (typeof n == 'number' && Number.isFinite(n)) {
    let fmt;
    if (digits > 0)
      fmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    else
      fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
    return fmt.format(n);
  } else
    return placeholder;
}

function sameId(a, b, options) {
  if (ids.sameId(a, b)) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function updatedLater(o, options) {
  if (o == null)
    return;

  if (o.updatedAt != null && o.updatedAt.getTime() > o.createdAt.getTime() + 47 * 60 * 60 * 1000) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function hasPerm(p, options) {
  const perms = context.get('perms');

  let has = false;
  if (perms != null) {
    let need;
    if (p == 'any') {
      for (let i = 0; i < schema.PermissionInfo.length; i++) {
	need = schema.PermissionInfo[i].key;
	if (perms[need] === true)
	  has = true;
      }
    } else {
      if ((need = schema.getPermissionKey(p)) == null)
	has = false;
      else
	has = perms && perms[need] === true;
    }
  }
  if (has) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function templateRoot(options) {
  return options && options.data && options.data.root;
}

// The layout is drawn after the view file is read. That callback can lose the
// request context, so the render stamps _loggedIn on the template data.
function isLoggedIn(options) {
  const root = templateRoot(options);
  if (root && Object.hasOwn(root, '_loggedIn'))
    return !!root._loggedIn;
  const req = context.get('req');
  return !!(req && req.user);
}

function hasLogin(options) {
  if (isLoggedIn(options)) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function noLogin(options) {
  if (!isLoggedIn(options)) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function isVerified(options) {
  const req = context.get('req');
  if (req && req.user && req.user.verified) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function notVerified(options) {
  const req = context.get('req');
  if (req != null && req.user != null && !req.user.verified) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function avatar(options) {
  const root = templateRoot(options);
  let email;
  if (root && root._loggedIn)
    email = root._userEmail;
  else {
    const req = context.get('req');
    email = req && req.user && req.user.email;
  }
  let src;
  if (email) {
    const hash = crypto.createHash('md5').update(email.toLowerCase()).digest("hex");
    src = "//www.gravatar.com/avatar/" + hash + '?d=mp';
  } else {
    src = "/images/nouser.png";
  }
  return new handlebars.SafeString(`<img src="${src}">`);
}

// preferences on the template were captured with the request. Formatting can
// run after that request context is gone, so use the captured values then.
function savedPrefs(args) {
  const options = args[args.length - 1];
  const root = templateRoot(options);
  if (root && root.preferences)
    return root.preferences;
}

function formatPref(v, type, args) {
  if (typeof args[1] === 'string')
    return units.formatUnit(v, type, args[1], true);
  return units.formatPrefFromMKS(v, type, true, savedPrefs(args));
}

function formatLength(v) {
  const s = formatPref(v, 'length', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatMass(v) {
  const s = formatPref(v, 'mass', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatForce(v) {
  const s = formatPref(v, 'force', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatImpulse(v) {
  const s = formatPref(v, 'force', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s + 's';
}

function formatVelocity(v) {
  const s = formatPref(v, 'velocity', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatAcceleration(v) {
  const s = formatPref(v, 'acceleration', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatAltitude(v) {
  const s = formatPref(v, 'altitude', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatTemperature(v) {
  const s = formatPref(v, 'temperature', arguments);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

function formatMMT(v, unit) {
  const s = typeof unit === 'string' ? units.formatMMT(v, unit, true) : units.formatMMTFromMKS(v);
  if (s == null || s === '')
    return placeholder;
  else
    return s;
}

// small diameters (nozzle throats and exits) need more precision than lengths
function formatNozzle(v) {
  if (typeof v != 'number' || !Number.isFinite(v) || v <= 0)
    return placeholder;
  const unit = units.getUnitPref('length', savedPrefs(arguments));
  if (unit.label == 'in' || unit.label == 'ft')
    return units.formatUnit(units.convertUnitFromMKS(v, 'length', 'in'), 'length', 'in', 3);
  return units.formatUnit(units.convertUnitFromMKS(v, 'length', 'mm'), 'length', 'mm', 2);
}

function formatDuration(v) {
  if (typeof v == 'number' && Number.isFinite(v))
    return toFixed(v, 1) + SEP_UNIT_S;
  else
    return placeholder;
}

function formatDelay(v) {
  if (typeof v == 'number' && Number.isFinite(v))
    return v + SEP_UNIT_S;
  else
    return placeholder;
}

function formatDurationFine(v) {
  if (typeof v == 'number' && Number.isFinite(v)) {
    if (v < 0.01)
      return toFixed(v, 4) + SEP_UNIT_S;
    else if (v < 0.1)
      return toFixed(v, 3) + SEP_UNIT_S;
    else if (v < 1)
      return toFixed(v, 2) + SEP_UNIT_S;
    else
      return toFixed(v, 1) + SEP_UNIT_S;
  } else
    return placeholder;
}

function formatIsp(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v > 0)
    return toFixed(v, 0) + SEP_UNIT_S;
  else
    return placeholder;
}

function formatMassFrac(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v > 0)
    return toFixed(v, 2);
  else
    return placeholder;
}

function formatMach(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v > 0)
    return toFixed(v, 2);
  else
    return placeholder;
}

function formatPercent(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v >= 0)
    return toFixed(v * 100, 0) + '%';
  else
    return placeholder;
}

function formatCD(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v > 0)
    return toFixed(v, 2).replace(/(\.\d)0$/, '$1');
  else
    return placeholder;
}

// a rocket's length in meters, from its stored MKS value or its value and unit
function lengthMKS(target, name) {
  if (target == null)
    return;
  if (target[name + 'MKS'] > 0)
    return target[name + 'MKS'];
  if (target[name] > 0 && target[name + 'Unit'] != null)
    return units.convertUnitToMKS(target[name], 'length', target[name + 'Unit']);
}

function formatStability(rocket) {
  const cg = lengthMKS(rocket, 'cg'),
        cp = lengthMKS(rocket, 'cp'),
        diameter = lengthMKS(rocket, 'bodyDiameter');
  if (cg == null || cp == null || diameter == null)
    return placeholder;
  return formatCalibers((cp - cg) / diameter);
}

function formatCalibers(v) {
  if (typeof v != 'number' || !Number.isFinite(v))
    return placeholder;
  return toFixed(v, 2) + units.SEP + 'cal';
}

function formatInt(v) {
  if (typeof v == 'number' && Number.isFinite(v))
    return toFixed(v);
  else
    return placeholder;
}

function formatPosInt(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v > 0)
    return toFixed(v);
  else
    return placeholder;
}

const CountFormat = new Intl.NumberFormat('en-US', { style: 'decimal', maximumFractionDigits: 0 });

function formatCount(v) {
  if (typeof v == 'number' && Number.isFinite(v) && v >= 0)
    return CountFormat.format(v);
  else
    return placeholder;
}

/**
 * Format a number or date as the value a table column is sorted by, in a "data-sort" attribute.
 * Dates sort by time, since DataTables does not recognize them as formatted for display.
 * A number may be followed by its unit type and unit, to sort by the MKS value.
 * Anything else, such as a missing value, sorts as zero.
 */
function formatSort(v) {
  if (v instanceof Date && !isNaN(v))
    return v.getTime().toString();
  if (typeof v == 'number' && Number.isFinite(v)) {
    if (typeof arguments[1] == 'string' && typeof arguments[2] == 'string')
      v = units.convertUnitToMKS(v, arguments[1], arguments[2]);
    return toFixed(v, 4);
  } else
    return '0.0000';
}

function formatDate(v, fmt) {
  if (v == null)
    return placeholder;
  if (typeof v == 'number')
    v = new Date(v);
  else
    v = new Date(v.toString());

  if (fmt == null || fmt === '' || typeof fmt == 'object')
    fmt = 'long';

  if (fmt == 'short')
    fmt = '%b %e, \'%y';
  else if (fmt == 'long')
    fmt = '%B %e, %Y';
  else if (fmt == 'iso')
    fmt = '%F';

  return strftime(fmt, v).replace(/\s{2,}/g, ' ');
}

function formatType(v) {
  if (v == null || v === '')
    return placeholder;

  if (v == 'SU')
    return 'single-use';
  else
    return v;
}

function formatRatio(v) {
  if (typeof v != 'number' || isNaN(v) || v < 0.1)
    return placeholder;
  if (v < 2.9)
    return toFixed(v, 1) + ':1';
  else
    return toFixed(v) + ':1';
}

function websiteAnchor(v) {
  if (v) {
    v = String(v).valueOf();
    return v.replace(/^https?:\/+/i, '')
            .replace(/^www\./, '')
            .replace(/\/.*$/, '');
  } else
    return placeholder;
}

function downloadAnchor(v) {
  if (v) {
    v = String(v).valueOf();
    v = v.replace(/^https?:\/+/i, '').replace(/^www\./, '');
    const domain = v.replace(/\/.*$/, '');
    let file = v.replace(/^.*\//, '').replace(/[?#].*$/, '');
    if (domain && file === '' || file == domain)
      return domain;
    else if (domain === '' || /^localhost/.test(domain) || /thrustcurve.org$/.test(domain))
      return file;
    if (file.length >= 30)
      file = file.substring(0, 25) + '…';
    return domain + '/' + file;
  } else
    return placeholder;
}

function prettyName(s) {
  if (!s)
    return '?';

  if (/^1\//.test(s)) {
    s = s.replace(/^1\/2/, '½')
         .replace(/^1\/4/, '¼')
         .replace(/^1\/8/, '⅛');
  }

  return s;
}

function motorFullName(mfr, mot) {
  if (arguments[0] != null && arguments[0]._manufacturer) {
    mot = arguments[0];
    mfr = mot._manufacturer;
  }
  if (mot == null)
    return '?';

  let s = prettyName(mot.designation);

  if (mfr && mfr.abbrev)
    s = mfr.abbrev + ' ' + s;

  return s;
}

function motorDesignation(mot) {
  if (mot == null)
    return '?';
  else
    return prettyName(mot.designation);
}

function motorCommonName(mot) {
  if (mot == null)
    return '?';
  else
    return prettyName(mot.commonName);
}

function manufacturerLink(mfr) {
  if (mfr != null && mfr.abbrev)
    return '/manufacturers/' + encodeURIComponent(mfr.abbrev) + '/details.html';
  else
    return '/manufacturers/';
}

function motorLink(mfr, mot) {
  if (arguments[0] != null && arguments[0]._manufacturer) {
    mot = arguments[0];
    mfr = mot._manufacturer;
  }
  if (mfr != null && mfr.abbrev && mot != null && mot.designation)
    return '/motors/' + encodeURIComponent(mfr.abbrev) + '/' + encodeURIComponent(mot.designation) + '/';
  else
    return '/motors/search.html';
}

function simfileLink(sf) {
  if (sf == null)
    return '/simfiles/';
  if (typeof sf == 'object' && sf._id)
    return '/simfiles/' + sf._id + '/';
  else
    return '/simfiles/' + sf + '/';
}

function simfileDownloadLink(sf) {
  if (sf == null)
    return '/simfiles/';

  let base, ext = '';
  if (typeof sf == 'object' && sf._id) {
    base = '/simfiles/' + sf._id;
    const info = parsers.formatInfo(sf.format);
    if (info != null)
      ext = info.extension;
  } else {
    base = '/simfiles/' + sf;
  }
  return base + '/download/data' + ext;
}

function contributorLink(ct) {
  if (ct == null)
    return '/contributors/';
  if (typeof ct == 'object' && ct._id)
    return '/contributors/' + ct._id + '/';
  else
    return '/contributors/' + ct + '/';
}

function outboxSuffix() {
  const req = context.get('req');
  if (req && req.session && req.session.outbox && req.session.outbox.length > 0)
    return new handlebars.SafeString(' <b>(' + req.session.outbox.length + ')</b>');
  return '';
}

function canCompare(options) {
  const req = context.get('req');
  if (req && req.session && req.session.motorsViewed && req.session.motorsViewed.length > 1) {
    /* jshint validthis:true */
    return options.fn(this || module);
  }
}

function recentSuffix() {
  const req = context.get('req');
  if (req && req.session && req.session.motorsViewed && req.session.motorsViewed.length > 0)
    return new handlebars.SafeString(' <b>(' + req.session.motorsViewed.length + ')</b>');
  return '';
}

function capitalize(s) {
  if (s == null || s === '')
    return '';

  let c = '';
  const words = s.trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    if (i > 0)
      c += ' ';
    c += words[i].substring(0, 1).toUpperCase() + words[i].substring(1);
  }
  return c;
}

function formatTrend(sigma) {
  let dir, n;

  if (sigma > 0.9) {
    dir = 'up';
    n = Math.round(sigma);
  } else if (sigma < -0.9) {
    dir = 'down';
    n = Math.round(sigma);
  } else {
    dir = 'flat';
    n = 0;
  }

  if (handlebars) {
    let s = icons.svg('trend-' + dir, 'trend') + '<span class="sr-only">' + dir + '</span> ';
    if (n > 0.5)
      s += '+' + toFixed(n) + '&sigma;';
    else if (n < -0.5)
      s += '&minus;' + toFixed(Math.abs(n)) + '&sigma;';
    else
      s += '&mdash;';
    return new handlebars.SafeString(s);
  }

  return dir;
}

function formatAccuracy(value, reference, threshold) {
  if (reference == null || typeof reference != 'number' || isNaN(reference))
    return '';
  if (typeof threshold != 'number')
    threshold = 10;

  let diff, flag;
  if (value == null || typeof value != 'number' || isNaN(value)) {
    diff = placeholder;
    flag = true;
  } else {
    const delta = Math.round(100.0 * (value - reference) / reference);
    if (delta === 0)
      diff = '=';
    else {
      diff = toFixed(delta) + '%';
      if (delta < 0)
        diff = '−' + diff.substring(1);
      else
        diff = '+' + diff;
    }
    flag = Math.abs(delta) >= threshold;
  }
  if (flag && handlebars)
    return new handlebars.SafeString('<span class="inaccurate">' + diff + '</span>');
  else
    return diff;
}

function renderBBCode(text) {
  const html = bbcode.render(text);
  if (handlebars)
    return new handlebars.SafeString(html);
  else
    return html;
}

/** Bootstrap's screen sizes, smallest first. */
const ScreenSizes = ['xs', 'sm', 'md', 'lg'];

function abbreviate(full, short, from) {
  // from a template, Handlebars' options take the place of whichever arguments are left out
  if (typeof from != 'string')
    from = 'sm';
  const first = ScreenSizes.indexOf(from);
  if (first < 1)
    throw new Error(`invalid screen size "${from}" to show "${full}" from`);
  if (typeof short != 'string' || short === full)
    return full;
  const below = ScreenSizes.slice(0, first);
  const e = handlebars.escapeExpression;
  return new handlebars.SafeString(
    `<span class="${below.map(size => `hidden-${size}`).join(' ')}">${e(full)}</span>` +
    `<span class="${below.map(size => `visible-${size}-inline`).join(' ')}">${e(short)}</span>`);
}

function icon(name, options) {
  return new handlebars.SafeString(icons.svg(name, handlebars.escapeExpression(options.hash.class)));
}

function rocketTypeIcons(rocket) {
  const types = mounts.rocketTypes(rocket);
  if (types.length < 1)
    return '';
  const words = types.map(type => type.label).join(', ');
  return new handlebars.SafeString(`<small class="rocket-type" title="${words}">` +
    types.map(type => icons.svg(type.icon)).join('') + `<span class="sr-only">${words}</span></small>`);
}

function json(value) {
  if (value == null)
    value = {};
  return new handlebars.SafeString(JSON.stringify(value));
}

function isDigit(s) {
  return s >= '0' && s < '9';
}

function nameCompare(a, b) {
  // null/empty are the same
  if ((a == null || a === '') && (b == null || b === ''))
    return 0;
  if (a == null || a === '')
    return -1;
  if (b == null || b === '')
    return 1;
  a = a.toLowerCase();
  b = b.toLowerCase();
  if (a === b)
    return 0;

  // skip common prefix
  const len = Math.min(a.length, b.length);
  let i;
  for (i = 0; i < len; i++) {
    if (a[i] != b[i])
      break;
  }
  if (i >= a.length)
    return 1;
  if (i >= b.length)
    return -1;
  while (i > 0 && isDigit(a[i - 1]))
    i--;

  // compare digit sequences as entire numbers
  if (isDigit(a[i]) && isDigit(b[i])) {
    const an = parseInt(a.substring(i));
    const bn = parseInt(b.substring(i));
    return an - bn;
  }

  return a.localeCompare(b);
}

/**
 * <p>The helpers module contains site-specific Handlebars helper functions.</p>
 *
 * @module helpers
 */
module.exports = {

  /**
   * Format a number with the specified number of fraction digits for display.
   * @function
   * @param {number} n value
   * @param {number} [digits] number of fraction digits
   * @return {string} formatted number
   */
  toFixed,

  /**
   * Block helper to check whether two MongoDB IDs are the same.
   * @function
   * @param {object} a ObjectId or Model
   * @param {object} b ObjectId or Model
   * @return {boolean} true if same
   */
  sameId: sameId,

  /**
   * Block helper to check whether a model has been updated after creation.
   * @function
   * @param {object} o Model
   */
  updatedLater: updatedLater,

  /**
   * Block helper to check whether the logged-in user has the required permission.
   * @function
   * @param {string} p permission name
   */
  hasPerm: hasPerm,

  /**
   * Block helper to check whether a user is logged in.
   * @function
   */
  hasLogin,

  /**
   * Block helper to check whether no user is logged in.
   * @function
   */
  noLogin,

  /**
   * Block helper to check whether no user is verified.
   * @function
   */
  isVerified,

  /**
   * Block helper to check whether user is logged in, but not verified.
   * @function
   */
  notVerified,

  /**
   * Helper to generate an image tag for the current user's avatar.
   * @function
   */
  avatar,

  /**
   * Format a length for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatLength: formatLength,

  /**
   * Format a mass for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatMass: formatMass,

  /**
   * Format a force for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatForce: formatForce,

  /**
   * Format an impulse for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatImpulse: formatImpulse,

  /**
   * Format a velocity for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatVelocity: formatVelocity,

  /**
   * Format an acceleration for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatAcceleration: formatAcceleration,

  /**
   * Format an altitude for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatAltitude: formatAltitude,

  /**
   * Format an temperature for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatTemperature: formatTemperature,

  /**
   * Format a MMT diameter for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatMMT: formatMMT,

  /**
   * Format a nozzle diameter for display, in mm or inches with extra precision.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatNozzle: formatNozzle,

  /**
   * Format a duration for display.
   * @function
   * @param {number} v value in seconds
   * @return {string} formatted value
   */
  formatDuration: formatDuration,

  /**
   * Format a motor's delay with only the decimals it is listed with, such as "4 s" or "2.5 s".
   * @function
   * @param {number} v value in seconds
   * @return {string} formatted value
   */
  formatDelay: formatDelay,

  /**
   * Format a duration for display, with varying precision based on the value.
   * @function
   * @param {number} v value in seconds
   * @return {string} formatted value
   */
  formatDurationFine: formatDurationFine,

  /**
   * Format an ISP for display.
   * @function
   * @param {number} v value in MKS
   * @return {string} formatted value
   */
  formatIsp: formatIsp,

  /**
   * Format a mass fraction for display.
   * @function
   * @param {number} v value in (0..1)
   * @return {string} formatted value
   */
  formatMassFrac,

  /**
   * Format a Mach number for display.
   * @function
   * @param {number} v value
   * @return {string} formatted value
   */
  formatMach,

  /**
   * Format a fraction as a whole percentage for display.
   * @function
   * @param {number} v value in [0..1]
   * @return {string} formatted value
   */
  formatPercent,

  /**
   * Format a coefficient of drag for display.
   * @function
   * @param {number} v value
   * @return {string} formatted value
   */
  formatCD: formatCD,

  /**
   * Format a rocket's dry stability margin, CP less CG over body diameter,
   * in calibers; negative when the CP is forward of the CG.
   * @function
   * @param {object} rocket with cg, cp and bodyDiameter
   * @return {string} formatted value
   */
  formatStability: formatStability,

  /**
   * Format a stability margin in calibers for display.
   * @function
   * @param {number} v margin
   * @return {string} formatted value
   */
  formatCalibers: formatCalibers,

  /**
   * Format an integer value for display.
   * @function
   * @param {number} v value
   * @return {string} formatted value
   */
  formatInt: formatInt,

  /**
   * Format a positive integer value for display.
   * @function
   * @param {number} v value
   * @return {string} formatted value
   */
  formatPosInt: formatPosInt,

  /**
   * Produce a string with a representation of a number as a count.
   * @function
   * @param {number} value value to format
   * @return {string} formatted count
   */
  formatCount: formatCount,

  /**
   * Format a value for sorting, turning missing values into zero.
   * @function
   * @param {number} v numeric value
   * @return {string} fixed-precision representation
   */
  formatSort: formatSort,

  /**
   * Format a date for display.
   * @function
   * @param {number} v value in milliseconds or Date
   * @param {string} [fmt] format specifier
   * @return {string} formatted value
   */
  formatDate: formatDate,

  /**
   * Format a motor kind.
   * @function
   * @param {string} v stored value
   * @return {string} formatted value
   */
  formatType: formatType,

  /**
   * Format a ratio
   * @function
   * @param {string} v ratio value
   * @return {string} formatted value
   */
  formatRatio: formatRatio,

  /**
   * Format a full motor name, including the manufactur abbreviation.
   * @function
   * @param {object} [mfr] Manufacturer model
   * @param {object} mot Motor model
   * @return {string} manufacturer and designation
   */
  motorFullName: motorFullName,

  /**
   * Format a motor designation.
   * @function
   * @param {object} mot Motor model
   * @return {string} designation
   */
  motorDesignation: motorDesignation,

  /**
   * Format a motor common name.
   * @function
   * @param {object} mot Motor model
   * @return {string} common name
   */
  motorCommonName: motorCommonName,

  /**
   * Produce a link anchor for a URL.
   * @function
   * @param {string} v URL
   * @return {string} domain name
   */
  websiteAnchor: websiteAnchor,

  /**
   * Produce a link anchor for a download file.
   * @function
   * @param {string} v URL
   * @return {string} domain name
   */
  downloadAnchor: downloadAnchor,

  /**
   * Produce a link to the manufacturer page listing their motors.
   * @function
   * @param {object} mfr Manufacturer model
   * @return {string} link to manufacturer info page
   */
  manufacturerLink: manufacturerLink,

  /**
   * Produce a link to the motor information page for this manufacturer.
   * @function
   * @param {object} [mfr] Manufacturer model
   * @param {object} mot Motor model
   * @return {string} link to motor info page
   */
  motorLink: motorLink,

  /**
   * Produce a link to the information page for this contributor.
   * @function
   * @param {object} ct Contributor model or ID
   * @return {string} link to contributor page
   */
  contributorLink: contributorLink,

  /**
   * Produce a link to the information page for this simulator file.
   * @function
   * @param {object} sf SimFile model or ID
   * @return {string} link to simfile info page
   */
  simfileLink: simfileLink,

  /**
   * Produce a link to download this simulator file.
   * @function
   * @param {object} sf SimFile model or ID
   * @return {string} link to download simfile
   */
  simfileDownloadLink: simfileDownloadLink,

  /**
   * Produce a suffix showing how many files are in the outbox.
   * @function
   * @return {string} outbox suffix
   */
  outboxSuffix: outboxSuffix,

  /**
   * Block helper gating inner content on whether there are multiple motors recently viewed.
   * @function
   */
  canCompare: canCompare,

  /**
   * Produce a suffix showing how many files are recently viewed.
   * @function
   * @return {string} recent suffix
   */
  recentSuffix: recentSuffix,

  /**
   * Produce a string with each word starting with an upper-case letter.
   * @function
   * @param {string} s original string
   * @return {string} capitalized string
   */
  capitalize: capitalize,

  /**
   * Produce a string with representation of a trend.
   * @function
   * @param {number} sigma number of standard deviations up/down
   * @return {string} formatted string
   */
  formatTrend: formatTrend,

  /**
   * Produce a string with a representation of an accuracy delta.
   * @function
   * @param {number} value value to compare
   * @param {number} reference reference to compare against
   * @param {number} [threshold] percentage threshold to flag as error
   * @return {string} HTML
   */
  formatAccuracy: formatAccuracy,

  /**
   * Produce HTML for a BBCode note.
   * @function
   * @param {string} text BBCode content
   * @return {string} HTML
   */
  renderBBCode: renderBBCode,

  /**
   * Show text in full on larger screens and in a short form on smaller ones, where it would make a table column
   * wider, such as the heading "Manufacturer" over "AeroTech", or "single-use" in a column of "reload".
   * Both forms are in the page, so a table's filter matches either.
   * @function
   * @param {string} full text from the given size up
   * @param {string} [short] text on smaller screens; none, or the same as full, means full at every size
   * @param {string} [from] the smallest screen size for the full text: "sm" (tablets, the default), "md" or "lg"
   * @return {string} HTML with both forms, of which only one shows
   */
  abbreviate,

  /**
   * Show one of the site's own icons (see the icons module), as in {{icon "guide" class="hidden-xs"}}.
   * @function
   * @param {string} name icon name
   * @param {object} options Handlebars options, with any more CSS classes as "class"
   * @return {string} SVG element
   */
  icon,

  /**
   * Produce serialized JSON for a value.
   * @function
   * @param {object} value
   * @return {string} JSON
   */
  json,

  /**
   * Compare two names, handling numeric subsequences in numeric order and
   * alphabetic sequences in case-insensitive order.
   * @function
   * @param {string} a first string
   * @param {string} b second string
   * @return {number} relative ordering
   */
  nameCompare,

  /**
   * The launch mount of a rocket: stages[0].mmts[0], the rocket itself when
   * it has no stages, or an empty mount when its first stage has no tube.
   * @function
   * @param {object} rocket
   * @return {object} mount
   */
  launchMount: mounts.launchMount,

  /**
   * Icons to follow the name of a rocket that is staged or clustered, with the
   * words, such as "2 stages, cluster of 3", as a tooltip and for screen readers.
   * @function
   * @param {object} rocket
   * @return {SafeString|string} empty for one stage with one motor
   */
  rocketTypeIcons,

  /**
   * Separator (non-breaking space) and seconds unit.
   */
  SEP_UNIT_S,

  /**
   * Register Handlebars helpers.
   * @function
   * @param {object} hbs Handlebars instance
   */
  help: function(hbs) {
    handlebars = hbs;
    Object.keys(module.exports).forEach(function(p) {
      const v = module.exports[p];
      if (p != 'help' && typeof v == 'function')
        hbs.registerHelper(p, v);
    });
  }
};
