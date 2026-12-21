# Web Tests

This directory contains basic sanity tests that the web application is working (running locally).
Start the server using the `bin/www-test` script (to run with a known database).

## Playwright Tests

The primary E2E tests are in `thrustcurve.spec.ts`, translated from the original Selenium IDE
project (`ThrustCurve.side`).

`smoke.spec.ts` requests every route, including forms and the API, and checks the status, final
address and content type, but not the results. It reads the list of routes from `routes/`, so adding
one fails the "every route is loaded" test until it is listed there, or excused with a reason.
These are plain HTTP requests, so it also opens the HTML pages among them in the browser to run their scripts.

The `failures` project repeats most of those with the database failing. It sends each request once for
each database operation the request makes, with that one failing, and expects an error page every time.
`bin/www-test` loads `spec/support/faults.js` for this, which explains the header that asks for a failure.
Each test also has to make every operation in `operationsToFail` fail, so the project cannot pass without failures.
Update that list when a page starts or stops using an operation.
This project starts after the others pass, so it does not run if any of them fail. To run it by itself, use
`npm run test:e2e:failures`.

An error that the site does not catch would stop the real site. `bin/www-test` keeps going instead, so one mistake
does not fail all the other tests. The request gets status 599 with the stack, and the run fails at the end with a
list of these errors, even if all tests passed. See `spec/support/uncaught.js`.

`markupErrors` in `markup.ts` checks a page's HTML for tags that are not closed or do not match and for repeated
IDs, which browsers make up for silently. The smoke test uses it on every page the server sends, but not on what
scripts add in the browser. One unclosed tag also reports the tags around it, so look for the innermost one.

`expectValues` in `helpers.ts` checks that the tables and read-only fields on a page have values, since a page
can load with every cell blank or a dash. The smoke test uses it on every page and lists what the sample data
does not have.

`layout.spec.ts` checks that pages fit phone and tablet screens without scrolling sideways or
cutting off text, with phones both upright and sideways (`PhoneFits`), and which
columns the main tables show at each size. List new pages with tables there.
It also checks that the home page's cards all show without scrolling at every size, and that what people come to
each page for shows on a phone's first screen, upright and sideways. To include a new page, add `data-first-screen`
to that one element in its template, such as the first field or the table's `thead`, and list the page in
`firstScreenPages`. Leave out pages that are for reading. If one fails only sideways, add the class `hidden-short`
to what can be spared above the element (see `main.css`).
Lists with a link or check box on each line are checked for room between them on touch screens, which the class
`tap-lines` adds.

`offline.spec.ts` checks what the service worker (`public/sw.js`) saves and shows without a connection.
It goes through a proxy that it can stop, since the server is shared. The service worker is blocked in other tests.

A script error on any page fails the test that visited it. This comes from the `test` in `helpers.ts`,
so import that instead of Playwright's; a smoke test checks that every spec does.
It also blocks other sites, such as Google Analytics, except for those with libraries that pages need.
Those libraries are fetched once and kept in `tmp/web-libraries`.

Forms that save or delete things are sent by a temporary account, with its own rockets, notes and so
on from `records.ts`. These are written directly to the `test` DB on the local MongoDB server and
removed afterward.

The captcha and email are replaced by local stand-ins, which `bin/www-test` loads from
`spec/support/standins.js` and which listen on port 3001. No email is sent; use `lastEmail` in
`helpers.ts` to get the link from a message.

**First-time setup:** Install browsers (one-time):
```bash
npx playwright install chromium webkit
```

**Run the tests:**
```bash
# Terminal 1: Start the server with test database
./bin/www-test

# Terminal 2: Run Playwright tests (from project root)
npm run test:e2e
```

For interactive debugging: `npm run test:e2e:ui`

To run them on Linux as CI does, with Docker running and no server needed: `npm run test:e2e:linux`.
Text there is set in other fonts than on a Mac, which can change what fits on the screen.
Arguments go to Playwright, as in `npm run test:e2e:linux -- spec/web/layout.spec.ts`.

**Note:** Run tests from a normal terminal (not inside Cursor's sandbox) so Chromium finds the
installed browsers in `~/Library/Caches/ms-playwright`.

Other tests run in four projects: `chromium` and `webkit` at desktop size, `mobile-chrome` and
`mobile-safari` as phones. To run one, use `npm run test:e2e -- --project=mobile-safari`.
The same flows should work on a phone, so use `openMenu` and `followMotorsLink` in `helpers.ts` to
navigate instead of separate tests. The admin and smoke tests do not run on phones. Projects run at the
same time, so tests that save things need separate records for each one (see `perProject`).
A test whose records would show on the pages other tests check, such as the smoke test that changes data,
is tagged `@changes-data` and runs on its own in the `changes-data` project, after the others.

**Test suites:**
- **account** – Register, verify the email address, reset a forgotten password
- **index** – Homepage navigation, quick search from navbar
- **search** – Attribute search form, filters (manufacturer, type, impulse class, flame/smoke color)
- **compare** – Remove and add motors in a comparison
- **merge** – Reorder, duplicate, remove and add motors, then merge them
- **recent** – Choose recently viewed motors to compare or merge
- **guide** – Motor guide with rocket dimensions, saved rocket matching (requires test user)
- **browser** – Motor browser navigation by category, class, propellant, burn time
- **mystuff** – Add/remove a favorite motor; create and delete a rocket; in/oz display prefs (logs in as `flier.fred@gmail.com`)
- **admin** – Certification org/docs pages; set, change, and clear a propellant color (logs in as `admin.adam@gmail.com`)

**Note:** The guide test with saved rocket requires a test user `flier.fred@gmail.com` / `secret` in the
test database. The Selenium IDE project assumed this user and "Alpha III" rocket exist.

## Selenium IDE

The `.side` files are [Selenium IDE](https://www.selenium.dev/selenium-ide/) projects and can be
executed from it (as a plug-in to Chrome or Firefox).
