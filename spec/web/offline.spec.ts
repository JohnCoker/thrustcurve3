import { expect, Page } from '@playwright/test';
import http from 'http';
import { AddressInfo } from 'net';
import { expectFitsScreen, expectValues, guideResultsPath, login, openMenu, openPage, runGuide, Samples, test as base } from './helpers';

/**
 * Checks what the service worker (public/sw.js) keeps for when there is no connection.
 * Each test uses the site through its own proxy, which can stop answering without affecting other tests.
 */

type Connection = 'up' | 'down' | 'stalled';

class Proxy {
  connection: Connection = 'up';
  /** paths of the requests that reached the site */
  readonly paths: string[] = [];
  private held?: { pattern: RegExp; released: Promise<void> };
  private readonly server = http.createServer((req, res) => {
    if (this.connection === 'down')
      return void req.socket.destroy();
    if (this.connection === 'stalled')
      return;
    this.paths.push(req.url!);
    req.pipe(http.request({ host: 'localhost', port: 3000, path: req.url, method: req.method, headers: req.headers }, async from => {
      if (this.held?.pattern.test(req.url!))
        await this.held.released;
      res.writeHead(from.statusCode!, from.rawHeaders);
      from.pipe(res);
    }));
  });

  async start() {
    await new Promise<void>(resolve => this.server.listen(0, 'localhost', resolve));
    return `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  /** Keep back the site's responses for matching paths until the function returned is called. */
  hold(pattern: RegExp) {
    let release = () => {};
    this.held = { pattern, released: new Promise<void>(resolve => { release = resolve; }) };
    return release;
  }

  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }
}

const test = base.extend<{ site: Proxy; baseURL: string }>({
  site: async ({}, use) => {
    const proxy = new Proxy();
    await use(proxy);
    proxy.stop();
  },
  baseURL: async ({ site }, use) => use(await site.start()),
});

test.use({ serviceWorkers: 'allow' });

const G75J = '/motors/AeroTech/G75J/',
      C6 = '/motors/Estes/C6/',
      Saved = '/motors/saved.html';

/** Paths in the service worker's caches, which are filled after pages load. */
async function cachedPaths(page: Page) {
  return page.evaluate(async () => {
    const caches = await Promise.all((await window.caches.keys()).map(name => window.caches.open(name)));
    const requests = (await Promise.all(caches.map(cache => cache.keys()))).flat();
    return requests.map(request => new URL(request.url)).map(url => url.pathname + url.search);
  });
}

async function expectCached(page: Page, ...paths: string[]) {
  await expect.poll(() => cachedPaths(page)).toEqual(expect.arrayContaining(paths));
}

const offlineAlert = (page: Page) => page.locator('#offline');

test('the first page viewed is saved, with its graph', async ({ page, site }) => {
  await page.goto(G75J);
  await expectCached(page, G75J, `${G75J}thrustcurve.svg`, Saved);

  site.connection = 'down';
  await page.goto(G75J);
  await expect(page).toHaveTitle('AeroTech G75J • ThrustCurve');
  await expect(offlineAlert(page)).toContainText('this is a copy saved');
  await expect(offlineAlert(page).getByRole('link')).toHaveCount(0);
  const graph = page.locator('#thrustcurve img');
  await expect.poll(() => graph.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => document.fonts.load('14px FontAwesome').then(fonts => fonts.length))).toBe(1);

  // checked when coming back to the page, and every so often
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  site.connection = 'up';
  await comeBack();
  await expect(offlineAlert(page)).toContainText('You’re back online.');
  site.connection = 'down';
  await comeBack();
  await expect(offlineAlert(page)).toContainText('this is a copy saved');
  await expect(offlineAlert(page).getByRole('link')).toHaveCount(0);
  site.connection = 'up';
  await comeBack();
  await expect(offlineAlert(page)).toContainText('You’re back online.');
  await offlineAlert(page).getByRole('link', { name: 'Show the current page' }).click();
  await expect(page).toHaveTitle('AeroTech G75J • ThrustCurve');
  await expect(offlineAlert(page)).toHaveCount(0);
});

test('a page is saved if the service worker starts while it loads', async ({ page, site }) => {
  await page.goto('/robots.txt');
  // it is not installed until it has the saved list
  const release = site.hold(/saved\.html$/);
  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); });
  await page.route('**/main.js*', async route => {
    await page.waitForFunction(() => navigator.serviceWorker.controller != null, undefined, { polling: 50 });
    await route.continue();
  });
  await page.goto(G75J, { waitUntil: 'commit' });
  release();
  await expectCached(page, G75J, `${G75J}thrustcurve.svg`);
});

test('the start page without a connection lists the saved pages', async ({ page, site }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  for (const path of [C6, G75J]) {
    await page.goto(path);
    await expectCached(page, path);
  }

  site.connection = 'down';
  await page.goto('/');
  await expect(page).toHaveTitle('Saved Pages • ThrustCurve');
  await expect(offlineAlert(page)).toContainText('you can open the pages below');
  // most recent first
  const saved = page.locator('#saved-list').getByRole('link');
  await expect(saved).toHaveText(['AeroTech G75J', 'Estes C6']);
  await expectValues(page);
  await expectFitsScreen(page);

  await openMenu(page);
  await page.locator('.navbar-form input[name="text"]').fill('G75');
  await page.locator('.navbar-form input[name="text"]').press('Enter');
  await page.waitForURL(/search\.html/);
  await expect(offlineAlert(page)).toContainText('searching isn’t available');

  await saved.filter({ hasText: 'Estes C6' }).click();
  await expect(page).toHaveTitle('Estes C6 • ThrustCurve');

  // the way back works, but not links to anything else
  await openMenu(page);
  await page.getByRole('button', { name: 'Motors' }).click();
  const menu = page.locator('#navbar');
  await expect(menu.getByRole('link', { name: 'Attribute Search' })).toHaveClass(/disabled/);
  await expect(menu.getByRole('link', { name: 'Saved Pages' })).not.toHaveClass(/disabled/);

  await page.goto('/info/glossary.html');
  await expect(offlineAlert(page)).toContainText('that page isn’t saved');
});

test('saved pages show their kind as an icon, and sort by it', async ({ page, site }) => {
  await login(page, 'flier.fred@gmail.com');
  await page.goto(C6);
  await expectCached(page, C6);
  await runGuide(page, Samples.AlphaIII);
  await expectCached(page, new URL(page.url()).pathname);

  site.connection = 'down';
  await page.goto(Saved);
  const kinds = page.locator('#saved-list td.kind');
  await expect(kinds.first()).toHaveAttribute('title', 'guide results');
  await expect(kinds.first().locator('svg')).toBeVisible();
  await expect(kinds.last()).toHaveAttribute('title', 'motor');
  await expect(kinds.last().locator('svg')).toBeVisible();
  await expectFitsScreen(page);

  const heading = page.locator('#saved-list th.kind');
  await heading.click();
  await expect(kinds.first()).toHaveAttribute('title', 'guide results');
  await heading.click();
  await expect(kinds.first()).toHaveAttribute('title', 'motor');
});

test('all pages of guide results are saved, and cleared by logging out', async ({ page, site }) => {
  await login(page, 'flier.fred@gmail.com');
  await runGuide(page, Samples.AlphaIII);
  const summary = new URL(page.url()).pathname;
  const others = ['top', 'plot', 'complete'].map(name => guideResultsPath(page.url(), `${name}.html`));
  await expectCached(page, summary, ...others, `${guideResultsPath(page.url(), 'plot.svg')}?y=Altitude&x=Velocity`);

  site.connection = 'down';
  await page.goto(Saved);
  await page.locator('#saved-list').getByRole('link', { name: /^Alpha III/ }).click();
  await expect(page.locator('#result-list')).toBeVisible();
  await expect(page.getByRole('link', { name: 'complete results' })).not.toHaveClass(/disabled/);
  await expect(page.getByRole('link', { name: 'download a spreadsheet' })).toHaveClass(/disabled/);
  for (const path of others) {
    await page.goto(path);
    await expect(offlineAlert(page)).toContainText('this is a copy saved');
  }
  await expect(page).toHaveTitle(/Complete Results/);

  // logging out only happens if the site is reached
  await page.goto('/mystuff/logout.html');
  expect(await cachedPaths(page)).toContain(summary);
  site.connection = 'up';
  await page.goto('/mystuff/logout.html');
  await expect.poll(() => cachedPaths(page)).not.toContain(summary);
  await expectCached(page, Saved);
  site.connection = 'down';
  await page.goto('/');
  await expect(page.getByText('Nothing is saved yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: /My Stuff/, includeHidden: true })).toHaveCount(0);
});

test('the other pages of guide results that cannot be viewed are not requested', async ({ page, site }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  const summary = `/motors/guide/${'f'.repeat(24)}/summary.html`;
  expect((await page.goto(summary))!.status()).toBe(404);
  // once a page viewed later is saved, they would have been requested
  await page.goto(G75J);
  await expectCached(page, G75J);
  expect(site.paths.filter(path => path.startsWith('/motors/guide/'))).toEqual([summary]);
});

test('guide pages still loading when logging out are not saved', async ({ page, site }) => {
  await login(page, 'flier.fred@gmail.com');
  const others = /\/(top|plot|complete)\.html$/;
  const release = site.hold(others);
  await runGuide(page, Samples.AlphaIII);
  const summary = new URL(page.url()).pathname;
  await expectCached(page, summary);
  await expect.poll(() => site.paths.filter(path => others.test(path)).length).toBe(3);

  await page.goto('/mystuff/logout.html');
  await expect.poll(() => cachedPaths(page)).not.toContain(summary);
  release();
  // once a page viewed after the late ones arrive is saved, they would have been as well
  await page.goto(G75J);
  await expectCached(page, G75J, `${G75J}thrustcurve.svg`);
  expect((await cachedPaths(page)).filter(path => path.startsWith('/motors/guide/'))).toEqual([]);
});

test('logging in from a page opened directly goes to the profile', async ({ page }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  await login(page, 'flier.fred@gmail.com');
  expect(new URL(page.url()).pathname).toBe('/mystuff/profile.html');
});

test('saved guide pages are replaced when the preferences differ', async ({ page, site }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  await runGuide(page, Samples.AlphaIII);
  const summary = new URL(page.url()).pathname;
  const complete = guideResultsPath(page.url(), 'complete.html');
  await expectCached(page, summary, complete);
  const requests = () => site.paths.filter(path => path === complete).length;
  const before = requests();

  // a flier with other units than visitors have
  await login(page, 'flier.fred@gmail.com');
  await page.goto(summary);
  await expect.poll(requests).toBe(before + 1);
  const savedPreferences = (path: string) => page.evaluate(async href =>
    /\$tcprefs = (.*);/.exec(await (await caches.match(href))!.text())![1], path);
  await expect.poll(async () => await savedPreferences(complete) === await savedPreferences(summary)).toBe(true);
});

for (const form of ['register', 'resetpasswd']) {
  test(`the saved list is updated after the ${form} form`, async ({ page, site }) => {
    await page.goto('/');
    await expectCached(page, Saved);
    const requests = () => site.paths.filter(path => path === Saved).length;
    const before = requests();
    // errors are enough, since any answer to the form may have logged the user in
    await page.evaluate(action => {
      const element = Object.assign(document.createElement('form'), { method: 'post', action });
      for (const name of ['name', 'email', 'password', 't'])
        element.append(Object.assign(document.createElement('input'), { name }));
      document.body.append(element);
      element.submit();
    }, `/mystuff/${form}.html`);
    await expect.poll(requests).toBe(before + 1);
  });
}

test('links work again if a check that fails overlaps one that does not', async ({ page }) => {
  await page.goto(G75J);
  await expectCached(page, G75J, Saved);
  await page.evaluate(async () => {
    const answers: ((isReached: boolean) => void)[] = [];
    window.fetch = () => new Promise((resolve, reject) =>
      answers.push(isReached => isReached ? resolve(new Response()) : reject(new Error('no connection'))));
    for (const type of ['offline', 'online'])
      window.dispatchEvent(new Event(type));
    answers[0](false);
    await new Promise<void>(resolve => {
      new MutationObserver((_, observer) => {
        if (document.querySelector('a[aria-disabled]')) {
          observer.disconnect();
          resolve();
        }
      }).observe(document.body, { subtree: true, attributes: true });
    });
    answers[1](true);
  });
  await expect(page.locator('a[aria-disabled]')).toHaveCount(0);
  await expect(offlineAlert(page)).toHaveCount(0);
});

test('links are disabled while the device is offline', async ({ page, context }) => {
  await page.goto(G75J);
  await expectCached(page, G75J, Saved);
  const menuLinks = page.locator('#navbar a[href="/motors/search.html"]');
  await expect(menuLinks).not.toHaveClass(/disabled/);
  await context.setOffline(true);
  await expect(menuLinks).toHaveClass(/disabled/);
  await expect(menuLinks).toHaveCSS('opacity', '0.45');
  // says why, and goes away again
  const savedLink = offlineAlert(page).getByRole('link', { name: 'Show saved pages' });
  await expect(savedLink).not.toHaveClass(/disabled/);
  await context.setOffline(false);
  await expect(menuLinks).not.toHaveClass(/disabled/);
  await expect(offlineAlert(page)).toHaveCount(0);

  await context.setOffline(true);
  await savedLink.click();
  await expect(page.locator('#saved-list').getByRole('link')).toHaveText(['AeroTech G75J']);
});

test('running the guide without a connection says so', async ({ page, site }) => {
  await openPage(page, `/motors/guide.html?rocket=${Samples.Versatile}`);
  await expectCached(page, Saved);
  site.connection = 'down';
  await page.locator('form[name="guide"] button[type="submit"]').click();
  await expect(offlineAlert(page)).toContainText('that page isn’t saved');
});

test('a saved page is shown if the connection stalls', async ({ page, site }) => {
  await page.goto(G75J);
  await expectCached(page, G75J, Saved);
  site.connection = 'stalled';
  await page.goto(G75J, { waitUntil: 'domcontentloaded' });
  await expect(offlineAlert(page)).toContainText('this is a copy saved');
});

test('the oldest pages are discarded', async ({ page }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  await page.evaluate(async () => {
    const pages = await caches.open('pages');
    await Promise.all(Array.from({ length: 200 }, (_, i) => pages.put(`/motors/Test/M${i}/`, new Response('', {
      headers: { 'X-Saved': new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString() } }))));
  });
  await page.goto(C6);
  await expectCached(page, C6);
  await expect.poll(() => cachedPaths(page)).not.toContain('/motors/Test/M0/');
  expect(await cachedPaths(page)).toEqual(expect.arrayContaining([C6, '/motors/Test/M199/']));
});

test('a page is only requested once each time it is viewed', async ({ page, site }) => {
  await page.goto('/');
  await expectCached(page, Saved);
  await page.goto(G75J);
  await expectCached(page, G75J);
  // each request is recorded as a view of the motor
  expect(site.paths.filter(path => path === G75J)).toHaveLength(1);
});

test('phones are told how to install the site', async ({ page, isMobile, browserName }) => {
  await page.goto(Saved);
  const install = page.locator('#install');
  if (!isMobile) {
    await expect(install).toBeHidden();
    return;
  }
  await expect(install).toContainText('Add this site to your home screen');
  await expect(page.locator('#install-ios')).toBeVisible({ visible: browserName === 'webkit' });
  await expect(page.locator('#install-menu')).toBeVisible({ visible: browserName !== 'webkit' });
  await expect(page.locator('#install-button')).toBeHidden();
  await expectFitsScreen(page);
});

test('phones that offer to install the site have a button for it', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName === 'webkit', 'only Chrome on phones');
  await page.goto(Saved);
  // the browser decides when to make a real offer
  const offer = () => page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => { document.body.dataset.prompted = 'true'; },
    });
    window.dispatchEvent(event);
  });
  await offer();
  const button = page.getByRole('button', { name: 'Install' });
  await expect(page.locator('#install-menu')).toBeHidden();
  await button.click();
  await expect(page.locator('body')).toHaveAttribute('data-prompted', 'true');
  await expect(button).toBeHidden();

  await offer();
  await expect(button).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(page.locator('#install')).toBeHidden();
});

test('the site can be installed', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'ThrustCurve', short_name: 'ThrustCurve', start_url: '/' });
  for (const { src } of manifest.icons)
    expect((await request.get(src)).headers()['content-type'], src).toBe('image/png');
});
