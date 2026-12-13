import { expect, Locator } from '@playwright/test';
import { expectFitsScreen, expectValues, G75JandC6, login, openPage, runGuide, Samples, test } from './helpers';

/**
 * Checks that pages fit phone and tablet screens, since a table that is too wide puts its last columns,
 * often the links and check boxes, out of sight, and that tables show the right columns at each size, all filled in.
 */

const MotorBrowser = '/motors/browser.html?class=F&burnTime=3';

const visitorPages = [
  '/',
  '/motors/search.html',
  '/motors/search.html?manufacturer=AeroTech&availability=all',
  '/motors/browser.html',
  MotorBrowser,
  '/motors/AeroTech/G75J/',
  `/motors/compare.html?${G75JandC6}`,
  `/motors/merge.html?${G75JandC6}`,
  '/motors/guide.html',
  '/motors/updates.html',
  '/motors/missingdata.html',
  '/manufacturers/Estes/motors.html',
  '/info/contribute.html',
  '/info/simulation.html',
];

const flierPages = [
  '/motors/Estes/C6/',
  '/motors/recent.html',
  '/mystuff/favorites.html',
  '/mystuff/rockets.html',
  '/mystuff/publicrockets.html',
  `/mystuff/rocket/${Samples.AlphaIII}/`,
  `/mystuff/rocket/${Samples.AlphaIII}/edit.html`,
  '/mystuff/preferences.html',
];

function testPagesFit() {
  for (const path of visitorPages) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expectFitsScreen(page);
    });
  }

  test('pages for a logged-in flier', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    for (const path of flierPages) {
      await test.step(path, async () => {
        await openPage(page, path);
        await expectFitsScreen(page);
      });
    }
  });

  test('motor guide results', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    const summary = page.url();
    for (const name of ['summary', 'complete', 'top', 'plot']) {
      await test.step(name, async () => {
        await page.goto(summary.replace('summary.html', `${name}.html`));
        await expectFitsScreen(page);
      });
    }
  });
}

test.describe('fits a phone', () => {
  test.skip(({ isMobile }) => !isMobile);
  // the narrowest phones in common use
  test.use({ viewport: { width: 360, height: 740 } });
  testPagesFit();
});

test.describe('fits a tablet', () => {
  test.skip(({ isMobile }) => isMobile);
  // the narrowest size that gets the tablet layout
  test.use({ viewport: { width: 768, height: 1024 } });
  testPagesFit();
});

/** Headings of the columns that should show at each width, with those that have no text in brackets. */
interface Columns {
  phone: string[];
  tablet: string[];
  desktop: string[];
}

/** Window widths in the middle of each of these layouts. */
const Widths: Record<keyof Columns, number> = { phone: 375, tablet: 800, desktop: 1233 };

async function expectColumns(table: Locator, columns: Columns) {
  await expect(table.locator('tbody tr')).not.toHaveCount(0);
  for (const size of Object.keys(Widths) as (keyof Columns)[]) {
    await table.page().setViewportSize({ width: Widths[size], height: 872 });
    const visible = await table.locator('thead th:visible').evaluateAll(headings => headings.map(th =>
      th.textContent!.trim() || (th.querySelector('input') ? '[select]' : '[details]')));
    expect(visible, `${size} columns`).toEqual(columns[size]);
    await expectValues(table.page());
  }
}

test.describe('columns', () => {
  // the widths are set here, so the phone projects would only repeat this
  test.skip(({ isMobile }) => isMobile);

  test('search results', async ({ page }) => {
    await page.goto('/motors/search.html?manufacturer=Estes&availability=all');
    await expectColumns(page.locator('#result-list'), {
      phone: ['Designation', 'Manufacturer', 'Diam', 'Impulse', '[select]'],
      tablet: ['Designation', 'Manufacturer', 'Type', 'Diam', 'Impulse', 'Avg Thr', 'Burn', '[select]'],
      desktop: ['Designation', 'Manufacturer', 'Type', 'Diam', 'Len', 'Impulse', 'Avg Thr', 'Max Thr', 'Burn', '[select]'],
    });
  });

  test('motor browser', async ({ page }) => {
    await page.goto(MotorBrowser);
    const larger = ['Designation', 'Manufacturer', 'Type', 'Diam', 'Impulse', 'Avg Thr', 'Burn', '[select]'];
    await expectColumns(page.locator('#motor-list'), {
      phone: ['Designation', 'Manufacturer', 'Diam', 'Impulse', '[select]'],
      tablet: larger,
      desktop: larger,
    });
  });

  test('recently viewed', async ({ page }) => {
    await page.goto('/motors/Estes/C6/');
    await page.goto('/motors/recent.html');
    await expectColumns(page.locator('#recent-list'), {
      phone: ['[select]', 'Designation', 'Manufacturer'],
      tablet: ['[select]', 'Designation', 'Manufacturer', 'Type', 'Diam', 'Burn'],
      desktop: ['[select]', 'Designation', 'Manufacturer', 'Type', 'Diam', 'Impulse', 'Avg Thr', 'Burn'],
    });
  });

  test('motor guide results', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    await expectColumns(page.locator('#result-list'), {
      phone: ['Designation', 'T:W', 'Apogee', 'Delay', '[details]'],
      tablet: ['Designation', 'T:W', 'Guide', 'Apogee', 'Delay', '[details]'],
      desktop: ['Designation', 'Manufacturer', 'T:W', 'Guide', 'Velocity', 'Accel', 'Apogee', 'Delay', '[details]'],
    });

    await page.goto(page.url().replace('summary.html', 'complete.html'));
    await expectColumns(page.locator('#result-list'), {
      phone: ['Designation', 'T:W', 'Guide', 'Apogee', 'Result', '[details]'],
      tablet: ['Designation', 'T:W', 'Guide', 'Apogee', 'Delay', 'Result', '[details]'],
      desktop: ['Designation', 'Manufacturer', 'Diam.', 'Weight', 'T:W', 'Guide', 'Apogee', 'Delay', 'Result', '[details]'],
    });
  });
});
