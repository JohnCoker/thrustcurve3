/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const redirectSaved = require('./redirectsaved');

/**
 * Send the user to log in, or to another page they need first, and remember this page to come back to.
 * @param {object} req request object
 * @param {object} res response object
 * @param {function} next called with an error if the session cannot be saved
 * @param {string} [page] path to go to, the login page by default
 */
module.exports = function(req, res, next, page = '/mystuff/login.html') {
  req.session.loginRedirect = req.originalUrl;
  redirectSaved(req, res, next, 302, page);
};
