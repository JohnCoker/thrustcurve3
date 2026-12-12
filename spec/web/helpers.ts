import { test as base, expect, Locator, Page } from '@playwright/test';

/** IDs of records in the test database. */
export const Samples = {
  G75J: '56a409280002310000000064',
  C6: '56a409280002310000000015',
  /** Fred's rocket */
  AlphaIII: '5f70ff46e645437e11edd06b',
  /** a public rocket with a 24mm mount and an 18mm adapter */
  Versatile: '5f711cc28a854d83fee8efd9',
};

/** Query for the pages that take a list of motors. */
export const G75JandC6 = `motors=${Samples.G75J}&motors=${Samples.C6}`;

/** Sites with libraries that pages need to work. */
const LibraryHosts = ['ajax.googleapis.com', 'maxcdn.bootstrapcdn.com', 'cdnjs.cloudflare.com'];

interface Library {
  contentType: string;
  body: Buffer;
}

/** Libraries by URL, fetched once for all of a worker's tests, since one slow response would fail a test. */
const libraries = new Map<string, Promise<Library>>();

async function fetchLibrary(url: string, attempts = 3): Promise<Library> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok)
      throw new Error(`${response.status} for ${url}`);
    return { contentType: response.headers.get('content-type') ?? '', body: Buffer.from(await response.arrayBuffer()) };
  } catch (error) {
    if (attempts <= 1)
      throw error;
    return fetchLibrary(url, attempts - 1);
  }
}

function library(url: string) {
  if (!libraries.has(url))
    libraries.set(url, fetchLibrary(url));
  return libraries.get(url)!;
}

/**
 * Playwright's test, which also fails if a script on any page the test visits throws an error.
 * Other than libraries, nothing is loaded from other sites, so tests are not counted by Google Analytics.
 */
export const test = base.extend<{ onlyThisSite: void; scriptErrors: void }>({
  onlyThisSite: [async ({ context }, use) => {
    await context.route(url => url.protocol.startsWith('http') && url.hostname !== 'localhost', async route => {
      const url = route.request().url();
      if (!LibraryHosts.includes(new URL(url).hostname))
        return route.abort();
      // fonts are only used if the other site allows it
      return route.fulfill({ ...await library(url), headers: { 'access-control-allow-origin': '*' } });
    });
    await use();
  }, { auto: true }],
  scriptErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${page.url()}: ${error.stack || error.message}`));
    await use();
    expect(errors, 'script errors').toEqual([]);
  }, { auto: true }],
});

/** Log in as one of the test users, who all have the same password. */
export async function login(page: Page, email: string) {
  await page.goto('/mystuff/login.html');
  const loginForm = page.locator('form[name="login"]');
  await loginForm.locator('input[name="username"]').fill(email);
  await loginForm.locator('input[name="password"]').fill('secret');
  await loginForm.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), { timeout: 15000 });
  await openMenu(page);
  await expect(page.getByRole('button', { name: /My Stuff/ })).toBeVisible();
}

/** Whether this is visible once the page has loaded, since isVisible alone does not wait. */
async function isVisibleOnLoad(locator: Locator) {
  await locator.page().waitForLoadState();
  return locator.isVisible();
}

/** Show the navigation bar's links and quick search, which are behind a button on phones. */
export async function openMenu(page: Page) {
  const toggle = page.locator('.navbar-toggle');
  if (await isVisibleOnLoad(toggle) && await toggle.getAttribute('aria-expanded') !== 'true') {
    await toggle.click();
    await expect(page.locator('#navbar.collapse.in')).toBeVisible();
  }
}

/** Follow a link to one of the motor pages, from the page or its sidebar if there, otherwise from the Motors menu. */
export async function followMotorsLink(page: Page, name: string) {
  const link = page.getByRole('link', { name }).first();
  if (!await isVisibleOnLoad(link)) {
    await openMenu(page);
    await page.getByRole('button', { name: 'Motors' }).click();
  }
  await link.click();
}

/** Wait for the comments editor on the rocket form, which loads after the page and moves what is below it. */
export async function editorReady(page: Page) {
  await page.waitForFunction('window.CKEDITOR?.instances.comments?.status === "ready"');
}

/** Open a page and let any editor on it finish loading, since leaving sooner is a script error. */
export async function openPage(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction('Object.values(window.CKEDITOR?.instances ?? {}).every(editor => editor.status === "ready")');
}

/** Run the guide for a saved rocket, ending on the summary results. Unless it is public, its owner has to be logged in. */
export async function runGuide(page: Page, rocketId: string) {
  await page.goto(`/motors/guide.html?rocket=${rocketId}`);
  await page.locator('form[name="guide"] button[type="submit"]').click();
  await page.waitForURL(/\/summary\.html/);
}

/** Check that the page does not scroll sideways, which puts part of it off a phone's screen. */
export async function expectFitsScreen(page: Page) {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content, `width of ${page.url()}`).toBeLessThanOrEqual(screen);
}

// A single stage with every measurement the guide needs. Fred's in/oz prefs show 1.00 in and 3.0 oz.
export function openRocketComplete(name: string) {
  return [
    '<openrocket version="1.10"><rocket>',
    `<name>${name}</name>`,
    '<subcomponents><stage><name>Sustainer</name>',
    '<overridemass>0.085</overridemass><overridesubcomponentsmass>true</overridesubcomponentsmass>',
    '<overridecd>0.5</overridecd><overridesubcomponentscd>true</overridesubcomponentscd>',
    '<subcomponents><bodytube><outerradius>0.0127</outerradius>',
    '<subcomponents><innertube><length>0.07</length><outerradius>0.0095</outerradius><thickness>0.0005</thickness>',
    '<motormount><overhang>0</overhang></motormount></innertube></subcomponents></bodytube>',
    '</subcomponents></stage></subcomponents></rocket>',
    '<simulations><simulation><conditions><launchrodlength>0.9144</launchrodlength></conditions></simulation></simulations>',
    '</openrocket>',
  ].join('');
}
