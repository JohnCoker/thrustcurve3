#!/usr/bin/env node
/*
 * Run the tests against a server started just for them:
 *
 *   npm run check                      lint, type checks and the unit, API and client tests, at the same time
 *   npm run check:web                  all the Playwright tests
 *   npm run check:web -- <arguments>   only some, with any arguments of "playwright test" (such as a file or -g "name")
 *
 * The server uses the sample database, which must already be loaded with database/testdb.sh. This refuses to run if
 * port 3000 is taken, and stops only what it started. Full output goes to logs/check.
 */
'use strict';

const fs = require('fs'),
      net = require('net'),
      path = require('path'),
      { spawn } = require('child_process'),
      { setTimeout: sleep } = require('timers/promises');

const Root = path.resolve(__dirname, '..'),
      LogDir = path.join(Root, 'logs/check'),
      Port = 3000,
      ReadyURL = `http://localhost:${Port}/api/v1/openapi.json`,
      StartSeconds = 60,
      FailureLines = 40;

const Checks = {
  'lint': ['npm', 'run', 'lint'],
  'lint-client': ['npm', 'run', 'lint', '--prefix', 'api'],
  'lib': ['npm', 'run', 'test:lib'],
  'client': ['npm', 'run', 'test:client'],
  'api': ['npm', 'run', 'test:api'],
};

function webChecks(args) {
  return { web: ['npx', 'playwright', 'test', '--reporter=line,html', ...args] };
}

const logFile = name => path.join(LogDir, name + '.log');

const running = new Set();

/*
 * Start a command with its output going to its log. It gets its own process group, so that stopAll also reaches
 * what it starts.
 */
function start(name, [command, ...args]) {
  const log = fs.openSync(logFile(name), 'w');
  const child = spawn(command, args, {
    cwd: Root,
    detached: true,
    stdio: ['ignore', log, log],
    // the HTML report would otherwise be served after a failure, which never ends
    env: { ...process.env, PLAYWRIGHT_HTML_OPEN: 'never' },
  });
  fs.closeSync(log);
  running.add(child);
  child.on('exit', () => running.delete(child));
  return child;
}

function stopAll() {
  running.forEach(({ pid }) => {
    try {
      process.kill(-pid);
    } catch {
      // never started or already gone
    }
  });
}

/*
 * Resolves to whether a command succeeded.
 */
function finished(child) {
  return new Promise(resolve => {
    child.on('error', () => resolve(false));
    child.on('exit', code => resolve(code === 0));
  });
}

function accepts(host) {
  return new Promise(resolve => {
    const socket = net.connect(Port, host);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });
}

async function isPortTaken() {
  return (await Promise.all(['127.0.0.1', '::1'].map(accepts))).includes(true);
}

async function isReady(server) {
  for (const end = Date.now() + StartSeconds * 1000; Date.now() < end && server.exitCode == null; await sleep(250)) {
    if (await fetch(ReadyURL).then(rsp => rsp.ok, () => false))
      return true;
  }
  return false;
}

async function run(name, command) {
  const began = Date.now(),
        passed = await finished(start(name, command));
  console.log(`${passed ? 'pass' : 'FAIL'}  ${name} (${Math.round((Date.now() - began) / 1000)}s)`);
  return { name, passed };
}

function showEnd(name) {
  const lines = fs.readFileSync(logFile(name), 'utf8').trimEnd().split('\n');
  console.log(`\n== ${path.relative(Root, logFile(name))}\n${lines.slice(-FailureLines).join('\n')}`);
}

async function main([kind, ...args]) {
  if (await isPortTaken()) {
    console.error(`Port ${Port} is in use. Stop the server that is using it first.`);
    return 2;
  }

  fs.mkdirSync(LogDir, { recursive: true });
  process.on('exit', stopAll);
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(signal => process.on(signal, () => process.exit(1)));
  const server = start('server', [path.join(Root, 'bin/www-test')]);

  if (!await isReady(server)) {
    console.error('The test server did not start.');
    showEnd('server');
    return 2;
  }

  const checks = kind === 'web' ? webChecks(args) : Checks,
        results = await Promise.all(Object.entries(checks).map(([name, command]) => run(name, command)));
  if (kind === 'web')
    showEnd('web');
  else
    results.filter(r => !r.passed).forEach(r => showEnd(r.name));
  return results.every(r => r.passed) ? 0 : 1;
}

main(process.argv.slice(2)).then(code => process.exit(code));
