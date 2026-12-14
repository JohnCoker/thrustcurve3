import { expect, Locator } from '@playwright/test';
import { DesktopWidths, expectFitsScreen, expectValues, G75JandC6, login, openPage, runGuide, Samples, test } from './helpers';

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
  '/motors/guiderockets.html',
  '/motors/updates.html',
  '/motors/missingdata.html',
  '/motors/saved.html',
  '/manufacturers/Estes/motors.html',
  '/info/contribute.html',
  '/info/simulation.html',
];

const flierPages = [
  '/motors/Estes/C6/',
  '/motors/AeroTech/G75J/',
  // with two motors viewed, which adds the link to compare them
  '/',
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

// the narrowest phones in common use, the narrowest of most others, which show columns marked "hidden-narrow",
// and the narrowest tablet layout, which phones turned sideways get, since phones lay text out wider than desktops
for (const width of [360, 390, 768]) {
  test.describe(`fits a phone ${width} wide`, () => {
    test.skip(({ isMobile }) => !isMobile);
    test.use({ viewport: { width, height: 400 } });
    testPagesFit();
  });
}

// the narrowest sizes of the tablet layout and of the desktop layout, where the sidebar takes a third of the width
for (const width of [768, ...DesktopWidths]) {
  test.describe(`fits ${width} wide`, () => {
    test.skip(({ isMobile }) => isMobile);
    test.use({ viewport: { width, height: 1024 } });
    testPagesFit();
  });
}

/** Headings of the columns that should show at each width, as they read at that width, with those that have no text in brackets. */
interface Columns {
  phone: string[];
  /** phones of 390px and up, which have room for one more column */
  widePhone: string[];
  tablet: string[];
  /** the narrower desktop layout, where the sidebar leaves less room than a tablet has */
  smallDesktop: string[];
  desktop: string[];
}

/** Window widths in the middle of each of these layouts. */
const Widths: Record<keyof Columns, number> = { phone: 375, widePhone: 412, tablet: 800, smallDesktop: 1050, desktop: 1233 };

async function expectColumns(table: Locator, columns: Columns) {
  await expect(table.locator('tbody tr')).not.toHaveCount(0);
  for (const size of Object.keys(Widths) as (keyof Columns)[]) {
    await table.page().setViewportSize({ width: Widths[size], height: 872 });
    const visible = await table.locator('thead th:visible').evaluateAll(headings => headings.map(th =>
      (th as HTMLElement).innerText.trim() || (th.querySelector('input') ? '[select]' : '[details]')));
    expect(visible, `${size} columns`).toEqual(columns[size]);
    await expectValues(table.page());
  }
}

test.describe('columns', () => {
  // the widths are set here, so the phone projects would only repeat this
  test.skip(({ isMobile }) => isMobile);

  test('search results', async ({ page }) => {
    await page.goto('/motors/search.html?manufacturer=Estes&availability=all');
    const larger = ['Designation', 'Manufacturer', 'Type', 'Diam', 'Len', 'Impulse', 'Avg Thr', 'Max Thr', 'Burn', '[select]'];
    await expectColumns(page.locator('#result-list'), {
      phone: ['Motor', 'Mfr', 'Type', 'Diam', 'Imp', '[select]'],
      widePhone: ['Motor', 'Mfr', 'Type', 'Diam', 'Imp', 'Burn', '[select]'],
      tablet: larger,
      smallDesktop: larger,
      desktop: larger,
    });
  });

  test('motor browser', async ({ page }) => {
    await page.goto(MotorBrowser);
    const larger = ['Designation', 'Manufacturer', 'Type', 'Diam', 'Impulse', 'Avg Thr', 'Burn', '[select]'];
    await expectColumns(page.locator('#motor-list'), {
      phone: ['Motor', 'Mfr', 'Type', 'Diam', 'Imp', '[select]'],
      widePhone: ['Motor', 'Mfr', 'Type', 'Diam', 'Imp', 'Burn', '[select]'],
      tablet: larger,
      smallDesktop: larger,
      desktop: larger,
    });
  });

  test('recently viewed', async ({ page }) => {
    await page.goto('/motors/Estes/C6/');
    await page.goto('/motors/recent.html');
    const larger = ['[select]', 'Designation', 'Manufacturer', 'Type', 'Diam', 'Impulse', 'Avg Thr', 'Burn'];
    await expectColumns(page.locator('#recent-list'), {
      phone: ['[select]', 'Motor', 'Mfr', 'Type', 'Diam', 'Imp'],
      widePhone: ['[select]', 'Motor', 'Mfr', 'Type', 'Diam', 'Imp', 'Burn'],
      tablet: larger,
      smallDesktop: larger,
      desktop: larger,
    });
  });

  test('my rockets', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await page.goto('/mystuff/rockets.html');
    const tablet = ['Name', 'Body Diam', 'Weight', 'MMT Diam', 'MMT Len', 'CD', 'Guide'];
    const smallDesktop = [...tablet.slice(0, -1), 'Guide Len', 'Updated'];
    await expectColumns(page.locator('#rocket-list'), {
      phone: ['Name', 'Body', 'Weight', 'MMT', 'Len'],
      widePhone: ['Name', 'Body', 'Weight', 'MMT', 'Len'],
      tablet,
      smallDesktop,
      desktop: [...smallDesktop, 'Public'],
    });
  });

  test('motor guide results', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    // the whole table fits in a phone turned sideways
    const larger = ['Designation', 'Manufacturer', 'T:W', 'Guide', 'Velocity', 'Accel', 'Apogee', 'Delay', '[details]'];
    await expectColumns(page.locator('#result-list'), {
      phone: ['Motor', 'T:W', 'Guide', 'Vel', 'Apogee', 'Delay', '[details]'],
      widePhone: ['Motor', 'T:W', 'Guide', 'Vel', 'Apogee', 'Delay', '[details]'],
      tablet: larger,
      smallDesktop: larger,
      desktop: larger,
    });

    await page.goto(page.url().replace('summary.html', 'complete.html'));
    const complete = ['Designation', 'Manufacturer', 'Diam.', 'Weight', 'T:W', 'Guide', 'Apogee', 'Delay', 'Result', '[details]'];
    await expectColumns(page.locator('#result-list'), {
      phone: ['Motor', 'T:W', 'Guide', 'Apogee', 'Delay', 'Result', '[details]'],
      widePhone: ['Motor', 'T:W', 'Guide', 'Apogee', 'Delay', 'Result', '[details]'],
      tablet: complete,
      smallDesktop: complete,
      desktop: complete,
    });
  });
});
