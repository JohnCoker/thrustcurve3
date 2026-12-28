/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const prefs = require('../lib/prefs');

/**
 * Produce a new object with the default and custom locals merged.
 * The page's canonical address is the one requested without its query, unless custom has a path.
 * A page served at several addresses, or whose query selects what it is about, must give its main one,
 * so that search engines treat them as the same page. An empty path is for a page with no canonical address.
 * @param {object} [req] Express request object
 * @param {object} defaults object with defaults for a set of routes
 * @param {object} custom object with custom locals for a single route
 * @return {object} merged object
 */
module.exports = function(req, defaults, custom) {
  const merged = {};

  // Express also serves these with a slash after them
  merged.path = req.path.replace(/\.html\/+$/, '.html');

  if (custom == null)
    custom = {};
  else if (typeof custom == 'string')
    custom = { title: custom };

  if (req.user)
    merged.username = req.user.name;


  if (defaults != null) {
    for (const p in defaults) {
      if (Object.hasOwn(defaults, p) && !Object.hasOwn(custom, p))
        merged[p] = defaults[p];
    }
  }

  for (const p in custom) {
    if (Object.hasOwn(custom, p) && custom[p] != null)
      merged[p] = sanitize(custom[p]);
  }

  // user preferences
  merged.preferences = prefs.all();

  return merged;
};

/**
 * Make plain objects out of Mongoose models to send to the template engine
 * and clip out methods and private state for security.
 */
function sanitize(o) {
  if (o != null && typeof o === 'object' && !o._sanitized) {
    if (Array.isArray(o)) {
      const a = [];
      Object.defineProperty(a, '_sanitized', { value: true });
      o.forEach(e => a.push(sanitize(e)));
      return a;
    } else if (o.constructor && o.constructor.name === 'model') {
      const s = {};
      Object.defineProperty(s, '_sanitized', { value: true });
      for (const p in o) {
        const v = o[p];
        if (/^\$/.test(p) || p === 'db' || p === 'opts' || p === 'conn' || p === 'schema' || p === 'collection')
          continue;
        if (typeof v !== 'function')
          s[p] = sanitize(v);
      }
      return s;
    }
  }
  return o;
}
