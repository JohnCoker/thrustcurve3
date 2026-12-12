# npm audit review

Reviewed 2026-12-12 against the installed lockfile.
`npm audit` reported 20 vulnerabilities (10 moderate, 1 high, 9 critical).
Those roll up to the advisories below.
Each one needs an input this server does not take, so they are recorded here as non-issues, except for those under "Open".

Libraries in `public/javascripts` and those loaded from other sites are not in `package.json`, so `npm audit` does not cover them.

The `GHSA-` ids in this file are the allowlist.

* `.npmrc` sets `audit=false`, so `npm install` does not print them. `npm audit` still reports the full set, which is how the next batch shows up.
* GitHub has no allowlist file. `sh .github/scripts/dismiss-audit-allowlist.sh` closes open Dependabot alerts whose id is listed here. It uses the logged-in `gh` account. A GitHub Actions token cannot dismiss alerts.

Look again if a package in a section is upgraded, or if a route starts passing request data into the API that section names. Add any new non-issue here, then run the dismiss script.

## Open

These are not dismissed. They are named by CVE only, since the script dismisses any `GHSA-` id in this file.

* CVE-2026-126837 (critical), `mongodb` before 7.8.0, including the 3.7.4 driver that mongoose 5.13.23 uses.
  Someone who controls the DNS responses the server gets can redirect its database traffic, if `MONGODB_URI` is a `mongodb+srv://` address.
  A `mongodb://` address that lists the hosts is not affected. The other fix is a driver that needs a newer Mongoose.

## mongoose 5.13.23

Search builds a new query from named fields (`searchQuery` in `lib/api/api1.js`, `doSearch` in `routes/motors.js`).
`populate()` is called with a fixed path such as `'_motor'` or `'_manufacturer'`.
Updates are literal objects (`{ approved: true }`) or one schema field assigned after `.trim()`.
`sanitizeFilter` is absent from Mongoose 5. The `$where` populate bug starts in 6.0.
`countDocuments` is called with a filter built in code (`impulseClass`, `_motor`, `_certOrg` after an id check, a contributor id, or the `searchQuery` result), not with a request body.
`sanitizeProjection` is not used, and `select()` is only called with literal strings.
The names of fields set on documents and used in queries come from lists in code, or are checked to be the schema's own paths, not taken from request keys.
There are no discriminators. The only virtual is `isAvailable`.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2025-23061 | [GHSA-vg7j-7cwx-8wgw](https://github.com/advisories/GHSA-vg7j-7cwx-8wgw) | Nested `$where` inside `populate({ match })` |
| CVE-2026-42334 | [GHSA-wpg9-53fq-2r8h](https://github.com/advisories/GHSA-wpg9-53fq-2r8h) | `$nor` bypass of `sanitizeFilter` when a raw request body is the query |
| CVE-2026-73562 | [GHSA-664h-wqgq-64gw](https://github.com/advisories/GHSA-664h-wqgq-64gw) | User-controlled update document with a `__proto__` dotted path |
| CVE-2026-125120 | [GHSA-pcrw-h46h-c93h](https://github.com/advisories/GHSA-pcrw-h46h-c93h) | `countDocuments` skipping `sanitizeFilter` |
| CVE-2026-125116 | [GHSA-wr5m-5jph-8m96](https://github.com/advisories/GHSA-wr5m-5jph-8m96) | User-controlled discriminator key |
| CVE-2026-125117 | [GHSA-8332-j7wj-wjw4](https://github.com/advisories/GHSA-8332-j7wj-wjw4) | User-controlled field names saved to or set on a document |
| CVE-2026-125118 | [GHSA-6972-9mcm-vhwj](https://github.com/advisories/GHSA-6972-9mcm-vhwj) | User-controlled name passed to `Schema.virtual` |
| CVE-2026-142595 | [GHSA-25v4-hrwm-qj9f](https://github.com/advisories/GHSA-25v4-hrwm-qj9f) | `sanitizeFilter` bypass when a raw request body is the query |
| CVE-2026-142597 | [GHSA-5554-xpxf-j3jr](https://github.com/advisories/GHSA-5554-xpxf-j3jr) | User-controlled projection relying on `sanitizeProjection` |

## handlebars 4.5.3 and minimist 0.0.10

`exphbs` compiles the files in `views/`.
The app does not call `Handlebars.compile` on request data, and it does not set `compat: true`.
`minimist` is required only by `node_modules/handlebars/bin/handlebars` (through `optimist`). The server does not run that CLI.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2021-23369 | [GHSA-f2jv-r9rf-7988](https://github.com/advisories/GHSA-f2jv-r9rf-7988) | Compiling an untrusted template |
| CVE-2021-23383 | [GHSA-765h-qjxv-5f44](https://github.com/advisories/GHSA-765h-qjxv-5f44) | Compiling an untrusted template |
| CVE-2026-33938 | [GHSA-3mfm-83xf-c92r](https://github.com/advisories/GHSA-3mfm-83xf-c92r) | AST type confusion while compiling a template |
| CVE-2026-33937 | [GHSA-2w6w-674q-4c4q](https://github.com/advisories/GHSA-2w6w-674q-4c4q) | AST type confusion while compiling a template |
| CVE-2026-33916 | [GHSA-2qvq-rjwj-gvw9](https://github.com/advisories/GHSA-2qvq-rjwj-gvw9) | Partial name taken from the template or context |
| — | [GHSA-442j-39wm-28r2](https://github.com/advisories/GHSA-442j-39wm-28r2) | `container.lookup` when compiled with `compat: true` |
| CVE-2026-33940 | [GHSA-xhpv-hc6g-r9c6](https://github.com/advisories/GHSA-xhpv-hc6g-r9c6) | Object passed as a dynamic partial |
| CVE-2026-33939 | [GHSA-9cx6-37pm-9jff](https://github.com/advisories/GHSA-9cx6-37pm-9jff) | Malformed decorator syntax at compile time |
| CVE-2026-33941 | [GHSA-xjpj-3mr7-gcpf](https://github.com/advisories/GHSA-xjpj-3mr7-gcpf) | Handlebars CLI precompiler |
| CVE-2026-106444 | [GHSA-xw65-4hp5-5hc7](https://github.com/advisories/GHSA-xw65-4hp5-5hc7) | Unsafe inline embedding of precompiled templates |
| CVE-2026-106446 | [GHSA-8r5x-fm3f-whwj](https://github.com/advisories/GHSA-8r5x-fm3f-whwj) | AST type confusion in `compile` |
| CVE-2026-106445 | [GHSA-p8wg-vrv2-v86f](https://github.com/advisories/GHSA-p8wg-vrv2-v86f) | Own-property check bypass while compiling |
| CVE-2020-7598 | [GHSA-vh95-rmgr-6w4m](https://github.com/advisories/GHSA-vh95-rmgr-6w4m) | `minimist` parsing attacker-controlled argv |
| CVE-2021-44906 | [GHSA-xvch-5gv4-984h](https://github.com/advisories/GHSA-xvch-5gv4-984h) | `minimist` parsing attacker-controlled argv |

## deepmerge 4.3.1 (`@sendgrid/mail` 8.1.6)

`routes/mystuff.js` sends two messages: password reset and email verification.
Each call is an object literal (`to`, `from`, `subject`, `text`, `html`).
`deepmerge` runs only when SendGrid is given `dynamicTemplateData`, which these calls omit.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2026-93753 | [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) | `deepmerge` of an attacker-supplied source object |

## bson 1.0.9 and mongodb 2.2.36 (connect-mongo 1.3.2)

This pair is the session store only.
Mongoose resolves its own `mongodb` 3.7.4 and `bson` 1.1.6.
Session fields are the passport user, a bot flag, and outbox ids.
Collection names are chosen by connect-mongo, not by the request.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2019-2391 | [GHSA-4jwp-vfvf-657p](https://github.com/advisories/GHSA-4jwp-vfvf-657p) | Crafted JSON passed through this bson serializer |
| CVE-2020-7610 | [GHSA-v8w9-2789-6hhr](https://github.com/advisories/GHSA-v8w9-2789-6hhr) | Object with a fake `_bsontype` passed to this bson serializer |
| — | [GHSA-mh5c-679w-hh4r](https://github.com/advisories/GHSA-mh5c-679w-hh4r) | Invalid collection name when the database does not exist (driver before 3.1.13) |

## mongodb 6.22.0

Only `database/util/designbackfill.js` uses this copy, and it does not log in with OIDC.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2026-126835 | [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) | OIDC callback combined with `ENVIRONMENT` from an untrusted connection string |

## glob 7.2.3 and 13.0.7, minimatch 10.2.6

`exphbs` finds partials and helpers with fixed patterns and no `ignore` option.
`yamljs` uses `glob` only in its command line tools, which the server does not run.
The other copies are for tests (`jasmine`, and `c8` through `test-exclude`), with patterns from this repository.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2026-137196 | [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | Attacker-supplied `ignore` pattern |
| CVE-2026-144291 | [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | Absolute `ignore` pattern with braces in the root path |
| CVE-2026-118764 | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | Attacker-supplied glob pattern |
| CVE-2026-140006 | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | Untrusted text passed through `minimatch.escape()` |

## jszip 2.4.0 (xlsx-style 0.8.13)

`render/spreadsheet` calls `xlsx.write` to build a workbook.
Certification uploads are stored as file bytes and are not unzipped.
The outbox builds archives with the direct `jszip` dependency, which is 3.10.2 and outside these ranges.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2021-23413 | [GHSA-jg8v-48h5-wgxg](https://github.com/advisories/GHSA-jg8v-48h5-wgxg) | Zip entry named `__proto__` (or another prototype key) |
| CVE-2022-48285 | [GHSA-36fh-84j7-cv5h](https://github.com/advisories/GHSA-36fh-84j7-cv5h) | `loadAsync` of a crafted zip |

## uuid 9.0.1 (mongodb-memory-server, devDependency)

Used to start MongoDB for tests. The production server does not depend on it.
The bug is a missing bounds check when the caller passes a short buffer to `v3`, `v5`, or `v6`.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2026-41907 | [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) | Caller-supplied `buf` and `offset` on uuid v3/v5/v6 |

## Alerts that were only on GitHub

These were open Dependabot alerts and were not in the root `npm audit` report.
They come from the standalone manifests under `database/`, which pin older packages than the site.

### mongoose 4.10.8

`database/schema`, `database/ranking`, `database/migrate`, `database/accesslog`, and `database/util` declare mongoose 4.10.8.
The running site resolves the root mongoose 5.13.23.
None of these tools call `Schema.path` with request data.
`sanitizeFilter` is absent here too, and these tools do not serve `countDocuments` from a request.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2022-2564 | [GHSA-f825-f98c-gj3g](https://github.com/advisories/GHSA-f825-f98c-gj3g) | Prototype pollution via `Schema.path` |
| CVE-2026-125120 | [GHSA-pcrw-h46h-c93h](https://github.com/advisories/GHSA-pcrw-h46h-c93h) | `countDocuments` skipping `sanitizeFilter` |

### lodash 4.17.20

A transitive dependency of `database/migrate` and `database/accesslog`.
No source file requires lodash or calls `_.template`.

| CVE | Advisory | Trigger |
| --- | --- | --- |
| CVE-2021-23337 | [GHSA-35jh-r3h4-6jhm](https://github.com/advisories/GHSA-35jh-r3h4-6jhm) | Command injection in `_.template` |
