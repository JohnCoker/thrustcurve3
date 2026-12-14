/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/*
 * What the service worker (public/sw.js) needs from the server to work without a connection.
 * The service worker itself is a static file, since it only controls pages below its own path.
 */

const express = require('express'),
      router = express.Router(),
      locals = require('./locals.js');

const defaults = {
  // not the motors layout, which has the visitor's outbox and recent motors
  layout: 'info',
};

/*
 * /motors/saved.html
 * The pages saved on the user's device, renders with motors/saved.hbs template.
 * The list is filled in by the browser. The service worker keeps a copy to show when there is no connection.
 */
router.get('/motors/saved.html', function(req, res) {
  res.set('X-Robots-Tag', 'noindex');
  res.render('motors/saved', locals(req, defaults, {
    title: 'Saved Pages',
    path: '/motors/saved.html',
  }));
});

module.exports = router;
