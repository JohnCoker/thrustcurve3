# Web Tests

This directory contains basic sanity tests that the web application is working (running locally).
Start the server using the `bin/www-test` script (to run with a known database).

## Playwright Tests

The primary E2E tests are in `thrustcurve.spec.ts`, translated from the original Selenium IDE
project (`ThrustCurve.side`).

`smoke.spec.ts` requests every route, including forms and the API, and checks the status, final
address and content type, but not the results. It reads the list of routes from `routes/`, so adding
one fails the "every route is loaded" test until it is listed there, or excused with a reason.

Forms that save or delete things are sent by a temporary account, with its own rockets, notes and so
on from `records.ts`. These are written directly to the `test` DB on the local MongoDB server and
removed afterward.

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

**Note:** Run tests from a normal terminal (not inside Cursor's sandbox) so Chromium finds the
installed browsers in `~/Library/Caches/ms-playwright`.

**Test suites:**
- **index** – Homepage navigation, quick search from navbar
- **search** – Attribute search form, filters (manufacturer, type, impulse class, flame/smoke color)
- **guide** – Motor guide with rocket dimensions, saved rocket matching (requires test user)
- **browser** – Motor browser navigation by category, class, propellant, burn time
- **mystuff** – Add/remove a favorite motor; create and delete a rocket; in/oz display prefs (logs in as `flier.fred@gmail.com`)
- **admin** – Certification org/docs pages; set, change, and clear a propellant color (logs in as `admin.adam@gmail.com`)

**Note:** The guide test with saved rocket requires a test user `flier.fred@gmail.com` / `secret` in the
test database. The Selenium IDE project assumed this user and "Alpha III" rocket exist.

## Selenium IDE

The `.side` files are [Selenium IDE](https://www.selenium.dev/selenium-ide/) projects and can be
executed from it (as a plug-in to Chrome or Firefox).
