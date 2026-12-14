/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/**
 * Set an optional date-only property of a model from the submitted form.
 * A blank value clears the property. One that is missing or not a YYYY-MM-DD date leaves it alone.
 * @param {object} req Express request object
 * @param {object} model document to update, or the plain object for a new one
 * @param {string} p property name, the same in the form and the model
 * @return {boolean} true if the property was changed
 */
module.exports = function(req, model, p) {
  if (!req.hasBodyProperty(p))
    return false;

  const s = req.body[p].trim();
  if (s === '') {
    if (model[p] == null)
      return false;
    model[p] = undefined;
    return true;
  }

  // DateOnly keeps the local day, so this must be local midnight and not UTC
  const midnight = s + 'T00:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(new Date(midnight)))
    return false;
  if (model[p] != null && model[p].toISOString() === s)
    return false;
  model[p] = midnight;
  return true;
};
