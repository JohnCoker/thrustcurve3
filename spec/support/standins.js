'use strict';

/*
 * Local stand-ins for the services an account depends on, loaded before the site by bin/www-test
 * (and only there), so the tests can register and get email without either service.
 *
 * - reCAPTCHA accepts the answer "human" and rejects any other.
 * - SendGrid keeps each message instead of sending it. GET /mail?to=ADDRESS on this server lists those
 *   for one address, oldest first, as sent to SendGrid. It refuses an address that starts with "undeliverable.".
 *
 * DELETE /uncaught on this server lists the errors that the site did not catch, and forgets them (see uncaught.js).
 *
 * Requests to any other site are not affected.
 */

const http = require('http'),
      https = require('https'),
      Port = require('./port'),
      uncaught = require('./uncaught');

if (process.env.NODE_ENV !== 'test')
  throw new Error('the stand-ins for other sites are only for testing');

const StandInHosts = ['www.google.com', 'api.sendgrid.com'];

const messages = [];

const isTo = (message, matches) => message.personalizations.some(({ to }) => to.some(({ email }) => matches(email)));

/** What to respond for each request, or undefined to refuse it. */
const routes = {
  'POST /recaptcha/api/siteverify': (url, body) =>
    ({ success: new URLSearchParams(body).get('response') === 'human' }),
  'POST /v3/mail/send': (url, body) => {
    const message = JSON.parse(body);
    if (isTo(message, email => email.startsWith('undeliverable.')))
      return;
    messages.push(message);
    return {};
  },
  'GET /mail': url => messages.filter(message => isTo(message, email => email === url.searchParams.get('to'))),
  'DELETE /uncaught': () => uncaught.take(),
};

http.createServer((req, res) => {
  const chunks = [];
  req.on('data', chunk => chunks.push(chunk)).on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    const reply = routes[`${req.method} ${url.pathname}`]?.(url, Buffer.concat(chunks).toString());
    res.writeHead(reply == null ? 400 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(reply ?? {}));
  });
}).listen(Port, '127.0.0.1');

const request = https.request;
https.request = function(options, ...rest) {
  if (!StandInHosts.includes(options?.hostname))
    return request.call(this, options, ...rest);
  return http.request({ ...options, protocol: 'http:', host: undefined, hostname: '127.0.0.1', port: Port, agent: undefined }, ...rest);
};
