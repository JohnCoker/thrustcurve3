'use strict';

/*
 * Makes database operations fail on request, loaded before the site by bin/www-test (and only there).
 *
 * A request with the header "x-fail-query: N" has its Nth database operation fail without reaching the
 * database. The response then has the header "x-failed-query" with the model and operation that failed.
 * When there is no such header, the request made fewer than N operations and ran as usual.
 *
 * Counts what goes through Mongoose while handling a request, but not loading the session or user.
 */

const Module = require('module'),
      { AsyncResource } = require('async_hooks'),
      { Readable } = require('stream'),
      context = require('../../lib/context');

if (process.env.NODE_ENV !== 'test')
  throw new Error('database operations are only made to fail for testing');

const remaining = new WeakMap();

/**
 * Whether the current request asks for a failure. Other requests are left alone, so they still show whether the
 * site itself keeps the context.
 */
const isCounted = () => context.get('req')?.headers['x-fail-query'] != null;

/** Count an operation for the current request, returning an error if it is the one to fail. */
function failure(model, operation) {
  const req = context.get('req');
  const nth = Number(req?.headers['x-fail-query']);
  if (!(nth > 0))
    return;
  const left = (remaining.get(req) ?? nth) - 1;
  remaining.set(req, left);
  if (left !== 0)
    return;
  if (!req.res.headersSent)
    req.res.setHeader('x-failed-query', `${model}.${operation}`);
  return new Error('Injected database failure');
}

/** Replace a method that takes a callback or returns a promise. */
function canFail(owner, method, describe) {
  const original = owner[method];
  owner[method] = function(...args) {
    if (!isCounted())
      return original.apply(this, args);
    const error = failure(...describe(this));
    const i = args.findLastIndex(arg => typeof arg === 'function');
    // callbacks from the driver's connections do not keep the request's context
    if (i >= 0)
      args[i] = AsyncResource.bind(args[i]);
    if (error == null)
      return original.apply(this, args);
    if (i < 0)
      return Promise.reject(error);
    setImmediate(args[i], error);
  };
}

/** Have a cursor's listeners keep the request's context, as canFail does for callbacks. */
function keepContext(cursor) {
  const { on } = cursor;
  cursor.on = (event, listener) => on.call(cursor, event, AsyncResource.bind(listener));
  return cursor;
}

function install({ Query, Aggregate, Model }) {
  canFail(Query.prototype, 'exec', query => [query.model.modelName, query.op]);
  canFail(Aggregate.prototype, 'exec', aggregate => [aggregate._model?.modelName, 'aggregate']);
  ['save', 'deleteOne'].forEach(method =>
    canFail(Model.prototype, method, doc => [doc.constructor.modelName, method]));
  ['insertMany', 'populate'].forEach(method =>
    canFail(Model, method, model => [model.modelName, method]));

  const { cursor } = Query.prototype;
  Query.prototype.cursor = function(...args) {
    if (!isCounted())
      return cursor.apply(this, args);
    const error = failure(this.model.modelName, 'cursor');
    return error == null ? keepContext(cursor.apply(this, args)) : new Readable({ read() { this.destroy(error); } });
  };
}

const load = Module._load;
Module._load = function(request, ...rest) {
  const loaded = load.call(this, request, ...rest);
  if (request === 'mongoose') {
    Module._load = load;
    install(loaded);
  }
  return loaded;
};
