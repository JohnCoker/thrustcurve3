# ThrustCurve

This is a "MEHN" stack web site, hosted on Heroku with database on Atlas.
See README.md for more details. The base branch in this repo is `master`.

## Tests

Local servers can be run with `bin/www`, which connect to a full (but out of date) copy of the production DB.

Test servers can be run with `bin/www-test`, which uses a known sample database for which the API (`test:api`) and Playwright (`test:e2e`) are designed. `test:lib` does not need a server and `test:client` should work with either DB.

See `database/README.md` for more info on Mongo DBs.

- Run tests with `npm run check` (lint, type checks, unit, API and client tests) and `npm run check:web` (Playwright; add
  `-- <arguments>` to run only some). They start and stop the test server themselves. Run them exactly like that, not
  combined with other commands, so that a saved permission covers them. Full output is in `logs/check/*.log`.
- Send requests to a running local server with `npm run local -- [-i] [-H 'Name: value'] [METHOD] /path [body]`, not
  `curl`, also on its own. It reaches only `localhost:3000`, and only GET is allowed outside the API.
- Both servers listen on port 3000. The local DB is `thrustcurve` and the test DB is `test`, which helps when querying with `mongosh`.
- If port 3000 is taken, ask before starting a test server; never run one on 3001, which `bin/www-test` uses for stand-ins.
- `main.css` and `main.js` changes need a server restart (the `?v=` hash is computed at startup).
- A full `test:e2e` run skips about 800 of its 1,900 tests by design (phone-only, desktop-only, Chrome-only).
- `test:api` compares whole responses with the files in `spec/api/expected/`. To re-bless them, set `updateExpected` to true in `spec/api/api-spec.js`, run it once, set it back, and review the diff.
- `MMRSIM_API_KEY` makes design-file uploads call MMRocket Sim. `bin/www-test` clears it, since the e2e tests expect design files read locally; use `bin/www` to try uploads with the key. With the key set, `test:lib` also runs one live MMRocket Sim test (`simulate/designfiles/spec/mmrsim-live-spec.js`).

## Performance

The code in `simulate/` runs synchronously inside request handlers, and the motor guide runs hundreds of simulations per request. Keep per-motor work cheap.

## Requested Features

If we implement something, check TODO.md to see if it's listed and remove it as part of the work (or narrow it to what's left).
