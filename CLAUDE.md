# ThrustCurve

This is a "MEHN" stack web site, hosted on Heroku. See README.md for more details.

## Tests

Local servers can be run with `bin/www`, which connect to a full (but out of date) copy of the production DB.

Test servers can be run with `bin/www-test`, which uses a known sample database for which the API (`test:api`) and Playwright (`test:e2e`) are designed. `test:lib` does not need a server and `test:client` should work with either DB.

See `database/README.md` for more info on Mongo DBs.

- Both servers listen on port 3000. The local DB is `thrustcurve` and the test DB is `test`, which helps when querying with `mongosh`.
- `test:api` compares whole responses with the files in `spec/api/expected/`. To re-bless them, set `updateExpected` to true in `spec/api/api-spec.js`, run it once, set it back, and review the diff.
- `MMRSIM_API_KEY` makes design-file uploads call MMRocket Sim. The e2e test that needs it unset skips itself when it is set.

## Performance

The code in `simulate/` runs synchronously inside request handlers, and the motor guide runs hundreds of simulations per request. Keep per-motor work cheap.
