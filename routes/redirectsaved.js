/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/**
 * Redirect to a page that depends on changes just made to the session, which is saved first.
 * Browsers follow a redirect before the response has ended, which is when the session would be saved otherwise,
 * so the next page might not see the changes.
 * @param {object} req request object
 * @param {object} res response object
 * @param {function} next called with an error if the session cannot be saved
 * @param {number} status redirect status
 * @param {string} page path to go to
 */
module.exports = function(req, res, next, status, page) {
  req.session.save(err => err ? next(err) : res.redirect(status, page));
};
