/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const { AsyncLocalStorage, AsyncResource } = require('async_hooks');

const als = new AsyncLocalStorage();

function run(store, fn) {
  return als.run(store, fn);
}

function getStore() {
  return als.getStore();
}

function get(key) {
  const store = als.getStore();
  return store && store[key];
}

/**
 * Wrap Express middleware so that what follows it runs in the request's context. Middleware that reads the body
 * itself, such as for uploads, may otherwise go on from the connection's events, which are outside of it.
 */
function keep(middleware) {
  return (req, res, next) => middleware(req, res, AsyncResource.bind(next));
}

module.exports = {
  run,
  keep,
  getStore,
  get,
};
