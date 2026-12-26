#!/usr/bin/env node
/*
 * Send one request to the server on this machine and show the response:
 *
 *   npm run local -- [-i] [-H 'Name: value']... [METHOD] /path [body]
 *
 * -i also shows the response headers. The method is GET, or POST if there is a body.
 *
 * This is safe to allow without asking, so keep it so: it reaches only localhost:3000, shows redirects instead of
 * following them, reads no files, and sends anything but GET only to the API, since forms of the site can send email.
 */
'use strict';

const { parseArgs } = require('util');

const Server = 'http://localhost:3000',
      Usage = "usage: npm run local -- [-i] [-H 'Name: value']... [METHOD] /path [body]",
      APIPath = /^\/(api|servlets)\//;

/*
 * The request described by the command line. Throws an Error if it isn't allowed.
 */
function parseRequest(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      include: { type: 'boolean', short: 'i', default: false },
      header: { type: 'string', short: 'H', multiple: true, default: [] },
    },
  });
  const hasMethod = /^[A-Z]+$/.test(positionals[0] ?? ''),
        [path, body, ...extra] = hasMethod ? positionals.slice(1) : positionals,
        method = hasMethod ? positionals[0] : body == null ? 'GET' : 'POST';
  if (!path?.startsWith('/') || extra.length > 0)
    throw new Error(Usage);

  // a path such as //example.com names another server
  const url = new URL(path, Server);
  if (url.origin !== Server)
    throw new Error(`Only ${Server} is allowed.`);
  if (method !== 'GET' && !APIPath.test(url.pathname))
    throw new Error('Only GET is allowed outside the API.');

  const headers = values.header.map(h => {
    const [, name, value] = /^([^:\s]+):\s*(.*)$/.exec(h) ?? [];
    if (name == null)
      throw new Error(`Invalid header "${h}".`);
    return [name, value];
  });
  return { url, include: values.include, init: { method, body, headers, redirect: 'manual' } };
}

async function main(args) {
  const { url, include, init } = parseRequest(args),
        response = await fetch(url, init);
  console.log(`${response.status} ${response.statusText}`);
  if (include || response.headers.has('location'))
    response.headers.forEach((value, name) => console.log(`${name}: ${value}`));
  console.log('\n' + await response.text());
}

main(process.argv.slice(2)).catch(e => {
  console.error(e.cause?.code === 'ECONNREFUSED' ? `No server is running at ${Server}.` : e.message);
  process.exitCode = 1;
});
