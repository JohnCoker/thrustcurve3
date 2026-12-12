/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/*
 * IDs reach us in several forms: hex strings (from requests), ObjectIds, Mongoose
 * documents (populated references) and plain or lean objects with an _id. None of the
 * obvious comparisons work across all of them:
 *  - ObjectIds are objects, so == compares references and two copies never match;
 *  - a Mongoose document's _id is a getter on its prototype, not an own property;
 *  - toString() on a document prints the whole document, not its ID;
 *  - toString() on any object without an ID gives "[object Object]", which matches
 *    every other such object.
 */

// The hex string of an ID, or undefined if the value has none.
function idString(v) {
  if (v != null && typeof v == 'object' && typeof v.toHexString != 'function')
    v = v._id;
  if (typeof v == 'string')
    return v;
  if (v != null && typeof v == 'object' && typeof v.toHexString == 'function')
    return v.toHexString();
}

function sameId(a, b) {
  const ai = idString(a);
  return ai != null && ai === idString(b);
}

/**
 * <p>The ids module compares database IDs in whatever form they arrive.</p>
 *
 * @module ids
 */
module.exports = {
  /**
   * The ID of a value as a hex string: a string as is, an ObjectId, or the _id of a
   * document (Mongoose, lean or plain).
   * @function
   * @param {*} v ID or document
   * @return {string} hex string, or undefined if there is no ID
   */
  idString,

  /**
   * Whether two values have the same ID, in any of the forms idString accepts.
   * Values without an ID never match, not even each other.
   * @function
   * @param {*} a ID or document
   * @param {*} b ID or document
   * @return {boolean}
   */
  sameId,
};
