/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const DAY = 24 * 60 * 60;
const WEEK = 'public, max-age=' + (7 * DAY);
const MONTH = 'public, max-age=' + (30 * DAY);

module.exports = {
  // permanent redirects
  '301': WEEK,
  // sitemap.xml and llms-full.txt
  sitemap: WEEK,
  // the service worker, checked each time
  serviceWorker: 'no-cache',
  // files in public/, and the OpenAPI spec
  public: MONTH,
  public_ms: 30 * DAY * 1000,
};
