import { expect, Locator, Page } from '@playwright/test';
import { DesktopWidths, expectFitsScreen, expectValues, G75JandC6, guideResultsPath, login, openPage, registerAccount, runGuide, Samples, test } from './helpers';

/**
 * Checks that pages fit phone and tablet screens, since a table that is too wide puts its last columns,
 * often the links and check boxes, out of sight, and that tables show the right columns at each size, all filled in.
 * Also checks that what each page is for shows on a phone without scrolling down.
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
  `/motors/merge.html?submit=true&${G75JandC6}`,
  '/motors/guide.html',
  `/motors/guide.html?rocket=${Samples.AlphaIII}`,
  '/motors/guiderockets.html',
  '/motors/guiderockets.html?name=Versatile',
  '/motors/updates.html',
  '/motors/missingdata.html',
  '/motors/saved.html',
  '/manufacturers/Estes/motors.html',
  `/contributors/${Samples.Contributor}/`,
  `/simfiles/${Samples.SimFile}/`,
  '/outbox/',
  // goes on to the outbox with the file in it
  `/outbox/add/${Samples.SimFile}/`,
  '/outbox/filesets/',
  '/mystuff/forgotpasswd.html',
  '/mystuff/deleted.html',
  ...['api', 'apidemo', 'background', 'certification', 'contribute', 'glossary', 'motorstats', 'privacy', 'raspformat',
    'simulation', 'simulators', 'tctracer'].map(name => `/info/${name}.html`),
];

const flierPages = [
  '/motors/Estes/C6/',
  '/motors/AeroTech/G75J/',
  // with two motors viewed, which adds the link to compare them
  '/',
  '/motors/recent.html',
  '/motors/guide.html',
  '/mystuff/favorites.html',
  '/mystuff/rockets.html',
  '/mystuff/publicrockets.html',
  '/mystuff/publicrockets.html?name=Versatile',
  `/mystuff/rocket/${Samples.AlphaIII}/`,
  `/mystuff/rocket/${Samples.AlphaIII}/edit.html`,
  '/mystuff/preferences.html',
  '/mystuff/profile.html',
  '/mystuff/delete.html',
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

  test('motor guide for a flier without rockets', async ({ page, newEmail, isMobile }) => {
    await registerAccount(page.request, await newEmail('zz.e2e.fit'), 'human');
    await page.goto('/motors/guide.html');
    await expect(page.getByRole('link', { name: 'Create a Rocket' })).toBeVisible();
    await expectFitsScreen(page);
    await page.getByRole('button', { name: 'enter one without saving it' }).click();
    await expect(page.locator('#one-time.in')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Scroll for more' })).toBeVisible({ visible: isMobile });
    await expectFitsScreen(page);
  });

  test('motor guide results', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    for (const name of ['summary', 'complete', 'top', 'plot']) {
      await test.step(name, async () => {
        await page.goto(guideResultsPath(page.url(), `${name}.html`));
        await expectFitsScreen(page);
      });
    }
  });
}

/** The narrowest widths of each layout that phones get, which they lay text out wider in than desktops do. */
const PhoneFits = {
  // the narrowest phones in common use, and of most others, which show columns marked "hidden-narrow"
  upright: { height: 640, widths: [360, 390] },
  // short enough for the rules for phones turned sideways, in the phone, tablet and desktop layouts
  sideways: { height: 400, widths: [600, 768, 992] },
};
for (const [turned, { height, widths }] of Object.entries(PhoneFits)) {
  for (const width of widths) {
    test.describe(`fits a phone ${turned}, ${width} wide`, () => {
      test.skip(({ isMobile }) => !isMobile);
      test.use({ viewport: { width, height } });
      testPagesFit();
    });
  }
}

// the narrowest sizes of the tablet layout and of the desktop layout, where the sidebar takes a third of the width
for (const width of [768, ...DesktopWidths]) {
  test.describe(`fits ${width} wide`, () => {
    test.skip(({ isMobile }) => isMobile);
    test.use({ viewport: { width, height: 1024 } });
    testPagesFit();
  });
}

/**
 * Check that everything matching the selector shows without scrolling, above the bar that desktop layouts have
 * across the bottom of the window and the buttons that long forms have there on phones.
 */
async function expectOnFirstScreen(page: Page, selector: string) {
  const controls = page.locator(selector);
  await expect(controls).not.toHaveCount(0);
  for (const control of await controls.all()) {
    const { width, height } = page.viewportSize()!;
    const where = `on the ${width} by ${height} first screen of ${page.url()}`;
    // soft, so that a test of many pages or sizes reports each one that does not fit
    await expect.soft(control, where).toBeInViewport({ ratio: 1, timeout: 2000 });
    const { bottom, limit } = await control.evaluate(element => {
      const bars = [document.querySelector('.navbar-fixed-bottom'), element.closest('form')?.querySelector('.form-actions')]
        .filter(bar => bar != null && bar.getClientRects().length > 0 && !bar.contains(element));
      return { bottom: element.getBoundingClientRect().bottom, limit: Math.min(...bars.map(bar => bar!.getBoundingClientRect().top)) };
    });
    expect.soft(bottom, `bottom, above the bar or buttons, ${where}`).toBeLessThanOrEqual(limit);
  }
}

/**
 * Sizes of phones, as the room that the browser's own bars leave for the page on the shortest phones of each kind.
 * Sideways, they get the phone, tablet and desktop layouts, depending on the phone and whether the site is installed.
 */
const PhoneScreens = {
  'small phone': { width: 360, height: 640 },
  'typical phone': { width: 390, height: 650 },
  'large phone': { width: 440, height: 763 },
  'small phone sideways': { width: 756, height: 308 },
  'typical iPhone sideways': { width: 726, height: 340 },
  'typical Android sideways': { width: 863, height: 360 },
  'large phone sideways': { width: 945, height: 396 },
  'large phone sideways, installed': { width: 997, height: 448 },
};

const LargerScreens = {
  'tablet': { width: 768, height: 1024 },
  'small desktop': { width: 992, height: 872 },
  'desktop': { width: 1233, height: 872 },
};

test.describe('home page cards are on the first screen', () => {
  for (const [screens, forPhones] of [[PhoneScreens, true], [LargerScreens, false]] as const) {
    for (const [name, viewport] of Object.entries(screens)) {
      test.describe(`${name}, ${viewport.width} by ${viewport.height}`, () => {
        test.skip(({ isMobile }) => isMobile !== forPhones);
        test.use({ viewport });
        test('all four', async ({ page }) => {
          await page.goto('/');
          await expect(page.locator('.features .thumbnail')).toHaveCount(4);
          await expectOnFirstScreen(page, '.features .thumbnail');
          await expectFitsScreen(page);
        });
      });
    }
  }
});

test.describe('home page on a small laptop', () => {
  test.skip(({ isMobile }) => isMobile);
  // what the browser's own bars leave of a 1366 by 768 screen
  test.use({ viewport: { width: 1366, height: 630 } });
  // the bar across the bottom may cover the end of the text below the buttons
  test('all four buttons are on the first screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.features .btn')).toHaveCount(4);
    await expectOnFirstScreen(page, '.features .btn');
  });
});

/**
 * Pages that people come to in order to do or look up something, instead of to read. Each has what they came for marked
 * "data-first-screen" in its template, which has to show on a phone without scrolling, upright or sideways.
 */
const firstScreenPages = [
  '/',
  '/motors/search.html',
  '/motors/search.html?manufacturer=Estes&availability=all',
  '/motors/browser.html',
  MotorBrowser,
  '/motors/guide.html',
  '/motors/popular.html',
  '/motors/updates.html',
  '/motors/missingdata.html',
  '/motors/AeroTech/G75J/',
  '/manufacturers/',
  '/manufacturers/Estes/motors.html',
  `/outbox/add/${Samples.SimFile}/`,
  '/mystuff/login.html',
  '/mystuff/register.html',
  '/mystuff/forgotpasswd.html',
];

const firstScreenFlierPages = [
  '/motors/AeroTech/G75J/',
  // with a motor viewed
  '/motors/recent.html',
  '/motors/guide.html',
  '/mystuff/favorites.html',
  '/mystuff/rockets.html',
  `/mystuff/rocket/${Samples.AlphaIII}/`,
  `/mystuff/rocket/${Samples.AlphaIII}/edit.html`,
  '/mystuff/rocket/new/edit.html',
  '/mystuff/preferences.html',
  '/mystuff/profile.html',
];

/** Check that what is marked in the page's template shows without scrolling on the shortest phones. */
async function expectMarkedOnFirstScreen(page: Page) {
  for (const name of ['small phone', 'small phone sideways', 'typical iPhone sideways', 'typical Android sideways'] as const) {
    await test.step(name, async () => {
      await page.setViewportSize(PhoneScreens[name]);
      await expectOnFirstScreen(page, '[data-first-screen]');
    });
  }
}

test.describe('what is marked shows on the first screen of a phone', () => {
  test.skip(({ isMobile }) => !isMobile);

  for (const path of firstScreenPages) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expectMarkedOnFirstScreen(page);
    });
  }

  test('pages for a logged-in flier', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    for (const path of firstScreenFlierPages) {
      await test.step(path, async () => {
        await openPage(page, path);
        await expectMarkedOnFirstScreen(page);
      });
    }
  });

  test('motor guide for a flier without rockets', async ({ page, newEmail }) => {
    await registerAccount(page.request, await newEmail('zz.e2e.first'), 'human');
    await page.goto('/motors/guide.html');
    await expectMarkedOnFirstScreen(page);
  });

  test('motor guide results', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    for (const name of ['summary', 'top', 'plot']) {
      await test.step(name, async () => {
        await page.goto(guideResultsPath(page.url(), `${name}.html`));
        await expectMarkedOnFirstScreen(page);
      });
    }
  });
});

test.describe('long forms say that there are more fields', () => {
  const paths = ['/motors/search.html', '/motors/guide.html', `/motors/guide.html?rocket=${Samples.AlphaIII}`];

  for (const path of paths) {
    test(`on phones, until the last one shows: ${path}`, async ({ page, isMobile }) => {
      test.skip(!isMobile);
      await page.goto(path);
      const more = page.getByRole('button', { name: 'Scroll for more' });
      const options = page.locator('.more-toggle a');
      // which depends on whether the extra ones are folded
      const last = page.locator('form:has(.form-actions) .form-group:not(.form-actions):visible').last();
      for (const name of ['small phone', 'small phone sideways', 'typical Android sideways'] as const) {
        await test.step(name, async () => {
          await page.setViewportSize(PhoneScreens[name]);
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect(more).toBeInViewport({ ratio: 1 });
          // each click shows more of the form, and the last one the end of it
          await expect(async () => {
            if (await more.isVisible())
              await more.click({ timeout: 1000 });
            await expect(more).toBeHidden({ timeout: 500 });
          }).toPass();
          await expect(last).toBeInViewport({ ratio: 1 });
          const buttons = (await page.locator('.form-actions').boundingBox())!;
          const { y, height } = (await last.boundingBox())!;
          expect(y + height, 'end of the last field, above the buttons').toBeLessThanOrEqual(buttons.y + 1);

          // the extra options, which only some sizes hide, go above the last field
          if (await options.isVisible()) {
            await options.click();
            await expect(page.locator('#more-options.in')).toBeVisible();
            await expect(more).toBeVisible();
            await options.click();
            await expect(page.locator('#more-options')).toBeHidden();
            await expect(more).toBeHidden();
          }
        });
      }
    });
  }

  test('not on larger screens, where the buttons are below them', async ({ page, isMobile }) => {
    test.skip(isMobile);
    for (const path of paths) {
      await page.goto(path);
      for (const viewport of Object.values(LargerScreens)) {
        await page.setViewportSize(viewport);
        await expect(page.locator('.more-below')).toBeHidden();
      }
    }
  });

  test('the optional sections of the motor guide are folded only on upright phones', async ({ page, isMobile }) => {
    await page.goto('/motors/guide.html');
    const toggle = page.locator('.more-toggle a');
    const conditions = page.getByRole('group', { name: 'Launch Conditions' });
    for (const { width, height } of Object.values(isMobile ? PhoneScreens : LargerScreens)) {
      await page.setViewportSize({ width, height });
      await expect(toggle).toBeVisible({ visible: width < 600 });
      await expect(conditions).toBeVisible({ visible: width >= 600 });
    }
    if (isMobile) {
      await page.setViewportSize(PhoneScreens['small phone']);
      await toggle.click();
      await expect(conditions).toBeVisible();
    }
  });
});

test.describe('motor details below the burn time', () => {
  // the sizes are set by the test, so the phone projects would only repeat this
  test.skip(({ isMobile }) => isMobile);

  test('are behind a toggle only on upright phones, and in a second column on sideways ones', async ({ page }) => {
    await page.goto('/motors/AeroTech/G75J/');
    const toggle = page.locator('.more-toggle a');
    const burnTime = page.locator('label', { hasText: 'Burn Time' });
    const availability = page.locator('label', { hasText: 'Availability' });
    const failures = page.locator('label', { hasText: 'Failures' });
    for (const [name, viewport] of Object.entries({ ...PhoneScreens, ...LargerScreens })) {
      await test.step(name, async () => {
        await page.setViewportSize(viewport);
        const isPhone = name in PhoneScreens;
        const isUpright = viewport.height > viewport.width;
        const isFolded = isPhone && isUpright;
        await expect(burnTime).toBeVisible();
        await expect(failures).toBeVisible();
        await expect(toggle).toBeVisible({ visible: isFolded });
        await expect(availability).toBeVisible({ visible: !isFolded });
        if (!isFolded) {
          const [first, last] = await Promise.all([page.locator('label', { hasText: 'Designation' }).first(), availability]
            // where the text is, since WebKit gives the wrong boxes for elements in columns
            .map(label => label.evaluate(element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const { left, right } = range.getBoundingClientRect();
              return { left, right };
            })));
          const isBeside = last.left > first.right;
          expect(isBeside, 'in a second column').toBe(isPhone);
        }
        await expectFitsScreen(page);
      });
    }

    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize(PhoneScreens['small phone']);
    await expect(availability, 'printed').toBeVisible();
    await expect(toggle, 'printed').toBeHidden();

    await page.emulateMedia({ media: 'screen' });
    await expect(toggle).toHaveText('More details', { useInnerText: true });
    await toggle.click();
    await expect(availability).toBeVisible();
    await expect(toggle).toHaveText('Fewer details', { useInnerText: true });
    // clicks are ignored until it is all the way open
    await expect(page.locator('#more-details.in')).toBeVisible();
    await toggle.click();
    await expect(availability).toBeHidden();
  });
});

/**
 * Check that a page's four histograms show only at sizes where they are beside its facts, and on paper.
 * @param onShort whether that includes the largest phones turned sideways, which get the desktop layout
 */
async function expectHistogramsBeside(page: Page, onShort: boolean) {
  const histograms = page.locator('img.compare');
  await expect(histograms).toHaveCount(4);
  for (const viewport of [...Object.values(PhoneScreens), ...Object.values(LargerScreens)]) {
    await page.setViewportSize(viewport);
    await expect(histograms.filter({ visible: true }), `${viewport.width} by ${viewport.height}`)
      .toHaveCount(viewport.width >= DesktopWidths[0] && (onShort || viewport.height > 500) ? 4 : 0);
  }
  await page.emulateMedia({ media: 'print' });
  await expect(histograms.filter({ visible: true }), 'printed').toHaveCount(4);
}

test.describe('histograms show only beside the facts', () => {
  // the sizes are set by the check, so the phone projects would only repeat this
  test.skip(({ isMobile }) => isMobile);

  test('motor details', async ({ page }) => {
    await page.goto('/motors/AeroTech/G75J/');
    await expectHistogramsBeside(page, false);
    // the thrust curve is not one of them
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize(PhoneScreens['small phone']);
    await expect(page.locator('#thrustcurve img')).toBeVisible();
  });

  test('motor guide simulation details', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    await page.locator('#result-list a[href*="/details/"]').first().click();
    await page.waitForURL(/\/details\//);
    await expectHistogramsBeside(page, true);
  });
});

test('motor browser shows long case names in full', async ({ page, isMobile }) => {
  await page.goto('/motors/browser.html?1class=G');
  // one of the longest of motors in production, which the test database does not have
  await page.locator('.lists > div', { has: page.getByText('Case', { exact: true }) }).locator('li a').first()
    .evaluate(link => { link.textContent = '38 16 M PVC (140CC)'; });
  for (const viewport of Object.values(isMobile ? PhoneScreens : LargerScreens)) {
    await page.setViewportSize(viewport);
    await expectFitsScreen(page);
  }
});

test.describe('lines with a link or check box', () => {
  /** The least that fingers need between targets, by the accessibility guidelines (WCAG 2.5.8). */
  const TapHeight = 24;

  async function expectLineHeights(page: Page, isTouch: boolean) {
    const lines = page.locator('ul.checkboxes > li, .tap-lines tr, .tap-lines > :is(div, li)');
    await expect(lines).not.toHaveCount(0);
    const shortest = Math.min(...await lines.evaluateAll(all =>
      all.map(line => line.getBoundingClientRect().height).filter(height => height > 0)));
    if (isTouch)
      expect(shortest, `shortest line of ${page.url()}`).toBeGreaterThanOrEqual(TapHeight);
    else
      expect(shortest, `shortest line of ${page.url()}`).toBeLessThan(TapHeight);
  }

  test('are far enough apart for fingers, but dense on a desktop', async ({ page, isMobile }) => {
    await login(page, 'flier.fred@gmail.com');
    for (const path of ['/motors/browser.html?1class=G', '/motors/guide.html', `/motors/guide.html?rocket=${Samples.AlphaIII}`]) {
      await openPage(page, path);
      await expectLineHeights(page, isMobile);
    }
    await runGuide(page, Samples.AlphaIII);
    await page.goto(guideResultsPath(page.url(), 'top.html'));
    await expectLineHeights(page, isMobile);
    for (const path of [`/outbox/add/${Samples.SimFile}/`, '/mystuff/profile.html', '/info/api.html', '/info/simulators.html']) {
      await page.goto(path);
      await expectLineHeights(page, isMobile);
    }
  });

  /** Check on each phone that the centers of these links are far enough apart, in every direction, and the page fits. */
  async function expectLinksApart(page: Page, selector: string) {
    await expect(page.locator(selector)).not.toHaveCount(0);
    for (const viewport of Object.values(PhoneScreens)) {
      await page.setViewportSize(viewport);
      const close = await page.locator(selector).evaluateAll((links, least) => {
        const centers = links.map(link => {
          const { left, right, top, bottom } = link.getBoundingClientRect();
          return { name: link.textContent!.trim() || link.className, x: (left + right) / 2, y: (top + bottom) / 2 };
        });
        return centers.flatMap((a, i) => centers.slice(i + 1)
          .filter(b => Math.hypot(a.x - b.x, a.y - b.y) < least).map(b => `${a.name} and ${b.name}`));
      }, TapHeight);
      expect.soft(close, `links too close together ${viewport.width} wide`).toEqual([]);
      await expectFitsScreen(page);
    }
  }

  test('motor browser categories are far enough apart for fingers', async ({ page, isMobile }) => {
    test.skip(!isMobile);
    await page.goto('/motors/browser.html');
    await expectLinksApart(page, '.column-title a, .column-links a');
  });

  test('icons for the motors to merge are far enough apart for fingers', async ({ page, isMobile }) => {
    test.skip(!isMobile);
    await page.goto(`/motors/merge.html?${G75JandC6}`);
    await expectLinksApart(page, '.row-actions a');
  });

  test('the words beside check boxes work them', async ({ page }) => {
    const expectLabeled = async (path: string) => {
      await openPage(page, path);
      const boxes = page.locator('.main input[type="checkbox"]');
      await expect(boxes).not.toHaveCount(0);
      expect(await boxes.evaluateAll(all => (all as HTMLInputElement[])
        .filter(box => ![...box.labels!].some(label => label.textContent!.trim())).map(box => box.name)),
        `check boxes without words on ${path}`).toEqual([]);
    };
    await expectLabeled('/mystuff/register.html');
    await login(page, 'flier.fred@gmail.com');
    for (const path of ['/mystuff/profile.html', `/mystuff/rocket/${Samples.AlphaIII}/edit.html`, '/motors/guide.html',
      `/motors/guide.html?rocket=${Samples.AlphaIII}`])
      await expectLabeled(path);
    await page.getByText('Limit to favorite motors').click();
    await expect(page.locator('[name="favoriteMotors"]')).toBeChecked();
  });
});

test('the API demo still fits after the phone is turned upright', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.setViewportSize(PhoneScreens['small phone sideways']);
  await page.goto('/info/apidemo.html');
  const chart = page.locator('#chart canvas');
  await expect(chart).toBeVisible();
  const { width } = PhoneScreens['small phone'];
  await page.setViewportSize(PhoneScreens['small phone']);
  // it is drawn again once the page has its new size
  await expect.poll(async () => (await chart.boundingBox())!.width).toBeLessThan(width);
  await expectFitsScreen(page);
});

test('the simulation graph buttons stay on one line', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.goto('/info/simulation.html');
  for (const viewport of Object.values(PhoneScreens)) {
    await page.setViewportSize(viewport);
    const tops = await page.locator('#analysis-tabbar a').evaluateAll(all => all.map(button => button.getBoundingClientRect().top));
    expect(new Set(tops).size, `lines of buttons ${viewport.width} wide`).toBe(1);
  }
});

test.describe('pairs are side by side on sideways phones', () => {
  test.skip(({ isMobile }) => !isMobile);

  for (const path of [`/motors/compare.html?${G75JandC6}`, `/motors/merge.html?submit=true&${G75JandC6}`,
    '/info/motorstats.html', '/info/tctracer.html']) {
    test(path, async ({ page }) => {
      await page.goto(path);
      const pair = page.locator('.half-short');
      await expect(pair).toHaveCount(2);
      for (const { width, height } of Object.values(PhoneScreens)) {
        await page.setViewportSize({ width, height });
        const tops = await pair.evaluateAll(all => new Set(all.map(half => Math.round(half.getBoundingClientRect().top))).size);
        expect(tops, `rows ${width} wide`).toBe(width < 600 ? 2 : 1);
      }
    });
  }
});

test('motor guide choices are side by side except on upright phones', async ({ page, isMobile }) => {
  // has adapters, so all four lists
  await page.goto(`/motors/guide.html?rocket=${Samples.Versatile}`);
  const lists = page.locator('form[name="guide"] .row:has(ul.checkboxes) > div');
  await expect(lists).toHaveCount(4);
  for (const viewport of Object.values(isMobile ? PhoneScreens : LargerScreens)) {
    await page.setViewportSize(viewport);
    const rows = await lists.evaluateAll(all => new Set(all.map(list => Math.round(list.getBoundingClientRect().top))).size);
    expect(rows, `rows of lists ${viewport.width} wide`).toBe(viewport.width < 600 ? 4 : 1);
    await expectFitsScreen(page);
  }
});

/** Check that each picture and chart that shows is no taller than the screen, so that all of it can be seen at once, and not distorted. */
async function expectPicturesFit(page: Page) {
  await page.waitForLoadState('load');
  // found and measured at once, since the page's scripts may be replacing pictures with charts
  const { pictures, tall, stretched } = await page.evaluate(() => {
    const shown = [...document.querySelectorAll('.main :is(img, svg)')].filter(picture => picture.getClientRects().length > 0);
    return {
      pictures: shown.length,
      tall: shown.map(picture => Math.round(picture.getBoundingClientRect().height)).filter(height => height > window.innerHeight),
      // how much wider than tall a square in each chart is
      stretched: shown.filter(picture => picture instanceof SVGSVGElement).map(chart => chart.getScreenCTM()!)
        .map(({ a, d }) => a / d).filter(ratio => Math.abs(ratio - 1) > 0.02),
    };
  });
  expect(pictures, `pictures on ${page.url()}`).toBeGreaterThan(0);
  expect(tall, `heights of pictures taller than the screen on ${page.url()}`).toEqual([]);
  expect(stretched, `proportions of distorted charts on ${page.url()}`).toEqual([]);
}

test.describe('charts fit on the screen of a phone turned sideways', () => {
  test.skip(({ isMobile }) => !isMobile);
  test.use({ viewport: PhoneScreens['small phone sideways'] });

  for (const path of ['/motors/AeroTech/G75J/', `/motors/compare.html?${G75JandC6}`, `/motors/merge.html?submit=true&${G75JandC6}`, '/info/motorstats.html']) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expectPicturesFit(page);
    });
  }

  test('motor guide plot', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await runGuide(page, Samples.AlphaIII);
    await page.goto(guideResultsPath(page.url(), 'plot.html'));
    // once it has replaced the picture
    await expect(page.locator('svg.chart')).toBeVisible();
    await expectPicturesFit(page);
  });
});

test.describe('facts are beside their labels on a phone upright', () => {
  test.skip(({ isMobile }) => !isMobile);
  test.use({ viewport: PhoneScreens['small phone'] });

  for (const path of ['/motors/AeroTech/G75J/', '/manufacturers/Estes/details.html']) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expectLabelsBeside(page);
      await expectFitsScreen(page);
    });
  }

  test('rocket', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await page.goto(`/mystuff/rocket/${Samples.AlphaIII}/`);
    await expectLabelsBeside(page);
  });
});

/** Check that each label that shows is on the same line as its field or value, and before it. */
async function expectLabelsBeside(page: Page) {
  const { labels, apart } = await page.locator('.form-horizontal .form-group > .control-label:first-child').evaluateAll(all => {
    const pairs = all.map(label => ({ label, field: label.nextElementSibling }))
      .filter(({ label, field }) => field && [label, field].every(element => element.getClientRects().length > 0));
    // where the content is, since WebKit gives the wrong boxes for elements in columns
    const contentBox = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element.querySelector('.form-control-static') ?? element);
      return range.getBoundingClientRect();
    };
    const isBeside = (label: DOMRect, field: DOMRect) => label.right <= field.left + 1 && label.top < field.bottom && field.top < label.bottom;
    return {
      labels: pairs.length,
      apart: pairs.filter(({ label, field }) => !isBeside(contentBox(label), contentBox(field!)))
        .map(({ label }) => label.textContent!.trim()),
    };
  });
  expect(labels, 'labels that show').toBeGreaterThan(0);
  expect(apart, 'labels not beside their fields').toEqual([]);
}

test.describe('labels are beside their fields on a phone turned sideways', () => {
  test.skip(({ isMobile }) => !isMobile);
  test.use({ viewport: PhoneScreens['typical iPhone sideways'] });

  for (const path of ['/motors/search.html', '/motors/guide.html', '/motors/Estes/C6/', '/mystuff/login.html', '/mystuff/register.html']) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expectLabelsBeside(page);
    });
  }

  test('pages for a logged-in flier', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    for (const path of [`/mystuff/rocket/${Samples.AlphaIII}/`, `/mystuff/rocket/${Samples.AlphaIII}/edit.html`, '/mystuff/preferences.html', '/mystuff/profile.html']) {
      await test.step(path, async () => {
        await openPage(page, path);
        await expectLabelsBeside(page);
      });
    }
  });
});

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

test.describe('links within a page show the heading they go to', () => {
  // the sizes are set here, so the phone projects would only repeat this
  test.skip(({ isMobile }) => isMobile);

  for (const [name, viewport] of Object.entries({ ...PhoneScreens, ...LargerScreens })) {
    test(name, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/info/simulators.html');
      await page.locator('.main').getByRole('link', { name: 'OpenRocket', exact: true }).click();
      const heading = page.getByRole('heading', { name: 'OpenRocket', exact: true });
      await expect(heading).toBeInViewport({ ratio: 1 });
      // the title bar covers the top of the page, except on sideways phones, where it scrolls away
      const barBottom = await page.locator('.navbar-fixed-top').evaluate(bar => Math.max(0, bar.getBoundingClientRect().bottom));
      const { y } = (await heading.boundingBox())!;
      expect(y, 'top of the heading, below the title bar').toBeGreaterThanOrEqual(barBottom);
      expect(y, 'top of the heading, near the title bar').toBeLessThan(barBottom + 50);
    });
  }
});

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

  test('public rockets', async ({ page }) => {
    await page.goto('/motors/guide.html');
    const larger = ['Name', 'Body Diam', 'Weight', 'MMT Diam', 'MMT Len', 'Owner'];
    await expectColumns(page.locator('#public-rockets'), {
      phone: ['Name', 'Body', 'Weight', 'MMT', 'Len'],
      widePhone: ['Name', 'Body', 'Weight', 'MMT', 'Len'],
      tablet: larger,
      smallDesktop: larger,
      desktop: larger,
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

    await page.goto(guideResultsPath(page.url(), 'complete.html'));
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
