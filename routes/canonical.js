/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/**
 * Name the main address of a file such as an image or document, which has no page to hold the tag,
 * so that search engines treat its other addresses as the same file.
 * @param {object} res Express response object
 * @param {string} path main address within the site, already encoded
 */
module.exports = function(res, path) {
  res.set('Link', `<https://www.thrustcurve.org${path}>; rel="canonical"`);
};
