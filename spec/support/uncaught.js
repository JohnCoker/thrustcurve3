'use strict';

/*
 * Keeps the site running after an error that nothing caught, loaded before it by bin/www-test (and only there).
 * Such an error stops the real site. Here that would fail every later test too, hiding what else is wrong.
 *
 * The request that was being handled gets status 599 and the stack, unless it already has a response.
 * The errors are also kept for the tests to collect, since some happen after the response.
 *
 * Until the first request, an error still stops the server, since it has not started properly.
 */

const diagnostics = require('diagnostics_channel'),
      context = require('../../lib/context');

if (process.env.NODE_ENV !== 'test')
  throw new Error('the site only keeps running after an uncaught error for testing');

let uncaught = [];

function report(error) {
  const req = context.get('req');
  const stack = String(error?.stack ?? error);
  const where = req == null ? '' : `${req.method} ${req.originalUrl}: `;
  console.error(`uncaught error: ${where}${stack}`);
  uncaught.push(where + stack);
  if (req != null && !req.res.headersSent)
    req.res.status(599).type('text').send(`Uncaught error: ${stack}`);
}

const RequestStart = 'http.server.request.start';
diagnostics.subscribe(RequestStart, function start() {
  diagnostics.unsubscribe(RequestStart, start);
  // also gets rejections that are not handled
  process.on('uncaughtException', report);
});

module.exports = {
  /** Return the errors since the last call, each with the request if known. */
  take() {
    const taken = uncaught;
    uncaught = [];
    return taken;
  },
};
