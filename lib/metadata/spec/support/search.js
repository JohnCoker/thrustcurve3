/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const _ = require('underscore'),
      sift = require('sift').default;

const metadata = require('../..'),
      { manufacturers, propellants, motors } = require('../fixtures/search-motors.json');

// the fixture has abbreviations where the database has ids
manufacturers.forEach(m => { m._id = m.abbrev; });
motors.forEach((m, i) => Object.assign(m, { _id: i, _manufacturer: m.manufacturer, _relatedMfr: m.relatedMfr }));

const cache = metadata.summarize(motors, metadata.withLookups(manufacturers), metadata.withLookups([]));

const find = condition => motors.filter(sift(condition));

/*
 * Search the fixture's motors, of any availability, with text from the quick search box, as doSearch in
 * routes/motors.js does with the database. Returns the search as parsed, with the motors and the words
 * contradicted by those named by designation.
 */
function search(typed) {
  const parsed = metadata.ignoreUnknownWords(metadata.parseSearchText(typed, cache), cache, propellants);
  const { criteria: { manufacturer, relatedMfr, commonName, diameter, ...others }, text, size } = parsed;
  const query = {
    ...others,
    ...(manufacturer && { _manufacturer: { $in: [manufacturer].flat() } }),
    ...(relatedMfr && { _relatedMfr: relatedMfr }),
    ...(commonName && metadata.commonNameCondition(commonName, size)),
    ...(diameter && { diameter: metadata.diameterCondition(Number(diameter)) }),
    ...metadata.textCondition(text, propellants),
  };
  // the page finds nothing for text with nothing to search for
  if (_.isEmpty(query))
    return { ...parsed, motors: [], contradicted: [] };
  let result;
  metadata.preferDesignation(query, parsed, propellants, (condition, _fields, cb) => cb(find(condition)),
    (found, contradicted) => { result = { ...parsed, motors: find(found), contradicted }; });
  return result;
}

module.exports = { search };
