/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/** Midnight (local time) this many days ago. */
function daysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Midnight on the first of the month that was a year ago. */
function yearAgo() {
  const date = daysAgo(365);
  date.setDate(1);
  return date;
}

/**
 * Delete motor guide results not updated for 60 days, and motor views older than a year, keeping whole months.
 * A failure to delete one does not stop the other.
 *
 * @param {object} db the models, GuideResult and MotorView
 * @return {Promise} settled once both are done, rejected with an AggregateError if either cannot be deleted
 */
async function removeOldRecords(db) {
  const removeBefore = (model, date) => model.deleteMany({ updatedAt: { $lt: date } }).exec();
  const results = await Promise.allSettled([
    removeBefore(db.GuideResult, daysAgo(60)),
    removeBefore(db.MotorView, yearAgo()),
  ]);
  const errors = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason);
  if (errors.length > 0)
    throw new AggregateError(errors, 'unable to delete old records');
}

/**
 * Have MongoDB remove sessions once they expire. The session store is set to leave this to the site,
 * since it would use the deprecated ensureIndex.
 *
 * @param {object} connection an open Mongoose connection
 * @return {Promise} rejected if the index cannot be created
 */
async function expireSessions(connection) {
  await connection.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
}

module.exports = {
  removeOldRecords,
  expireSessions,
};
