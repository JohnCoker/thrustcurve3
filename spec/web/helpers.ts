import { APIRequestContext, test as base, expect, Locator, Page } from '@playwright/test';
import fs from 'fs/promises';
import path from 'path';
import standInPort from '../support/port';
import { removeAccount } from './records';

/** IDs of records in the test database. */
export const Samples = {
  G75J: '56a409280002310000000064',
  C6: '56a409280002310000000015',
  Fred: '5f70fe6be645437e11edd06a',
  /** Fred's rocket */
  AlphaIII: '5f70ff46e645437e11edd06b',
  /** a public rocket with a 24mm mount and an 18mm adapter */
  Versatile: '5f711cc28a854d83fee8efd9',
  /** Fred's rocket that is not public */
  SecretProject: '5f70fff1e645437e11edd06c',
  SimFile: '56a409280002e90000000005',
  /** Joe, who contributed all the data files */
  Contributor: '56a409280004bb0000000001',
};

/** Query for the pages that take a list of motors. */
export const G75JandC6 = `motors=${Samples.G75J}&motors=${Samples.C6}`;

/** Sites with libraries that pages need to work. */
const LibraryHosts = ['cdnjs.cloudflare.com'];

interface Library {
  contentType: string;
  body: Buffer;
}

/**
 * Where libraries are kept for other workers and later runs, one file for each URL. They do not expire, since each
 * URL has the library's version. Delete the directory to fetch them again.
 */
const libraryCache = path.join(__dirname, '../../tmp/web-libraries');

/** Libraries by URL, read once for all of a worker's tests, since one slow response would fail a test. */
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

/** Get a library from the cache directory, or fetch it and save it there. */
async function loadLibrary(url: string): Promise<Library> {
  const file = path.join(libraryCache, encodeURIComponent(url) + '.json');
  const saved = await fs.readFile(file, 'utf8').catch(() => null);
  if (saved != null) {
    const { contentType, body } = JSON.parse(saved);
    return { contentType, body: Buffer.from(body, 'base64') };
  }

  const fetched = await fetchLibrary(url);
  await fs.mkdir(libraryCache, { recursive: true });
  // renamed once complete, since other workers may be reading or saving the same one
  const partial = `${file}.${process.pid}`;
  await fs.writeFile(partial, JSON.stringify({ contentType: fetched.contentType, body: fetched.body.toString('base64') }));
  await fs.rename(partial, file);
  return fetched;
}

function library(url: string) {
  if (!libraries.has(url))
    libraries.set(url, loadLibrary(url));
  return libraries.get(url)!;
}

/**
 * Playwright's test, which also fails if a script on any page the test visits throws an error.
 * Other than libraries, nothing is loaded from other sites, so tests are not counted by Google Analytics.
 */
export const test = base.extend<{
  onlyThisSite: void;
  scriptErrors: void;
  /** Get an address to register, with this prefix and unique among the tests running at once. The account is removed after the test. */
  newEmail: (prefix: string) => Promise<string>;
}>({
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
  newEmail: async ({}, use, { project, parallelIndex }) => {
    const emails: string[] = [];
    await use(async prefix => {
      const email = `${prefix}.${project.name}.${parallelIndex}@example.com`;
      // in case an earlier run was interrupted
      await removeAccount(email);
      emails.push(email);
      return email;
    });
    await Promise.all(emails.map(removeAccount));
  },
});

/**
 * Show the extra fields of the attribute search form. On phones they start hidden behind a toggle, unless one of them
 * is set; on larger screens they are always shown.
 */
export async function showMoreOptions(page: Page) {
  const toggle = page.getByRole('button', { name: 'More options' });
  if (await toggle.isVisible())
    await toggle.click();
  await expect(page.locator('#more-options')).toBeVisible();
}

/** Log in as one of the test users, from any page. */
export async function login(page: Page, email: string) {
  await page.goto('/mystuff/login.html');
  await submitLogin(page, email);
}

/** Fill in the login page that is showing as one of the test users, who all have the same password, and go on from it. */
export async function submitLogin(page: Page, email: string) {
  const loginForm = page.locator('form[name="login"]');
  await loginForm.locator('input[name="username"]').fill(email);
  await loginForm.locator('input[name="password"]').fill('secret');
  await loginForm.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), { timeout: 15000 });
  await openMenu(page);
  await expect(page.getByRole('button', { name: /My Stuff/ })).toBeVisible();
}

/** Send the registration form. The captcha comes from another site, so this cannot be done from the page. */
export async function registerAccount(request: APIRequestContext, email: string, captcha: string, redirect = '') {
  const response = await request.post('/mystuff/register.html', { form: {
    name: 'ZZ e2e Account', email, password: 'first', password2: 'first', 'g-recaptcha-response': captcha, redirect } });
  return { path: new URL(response.url()).pathname, text: await response.text() };
}

/** The newest email the site sent to this address, which the test server keeps (see spec/support/standins.js). */
export async function lastEmail(to: string) {
  const response = await fetch(`http://127.0.0.1:${standInPort}/mail?to=${encodeURIComponent(to)}`);
  const message = (await response.json()).at(-1);
  expect(message, `email to ${to}`).toBeDefined();
  const text: string = message.content.find((part: { type: string }) => part.type === 'text/plain').value;
  const link = /https:\/\/\S+/.exec(text)?.[0];
  expect(link, 'link in the email').toBeDefined();
  const { pathname, search } = new URL(link!);
  return { subject: message.subject as string, /** where the link goes on this site */ path: pathname + search };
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

/** The path of another page or file of the same guide results as this URL, such as "top.html". */
export function guideResultsPath(url: string, file: string) {
  return new URL(file, url).pathname;
}

/**
 * The widest values of manufacturers still in production, since search shows only their motors unless asked for all:
 * a Hypertek designation, which the test database does not have and which can only break at its hyphen,
 * and the widest manufacturer abbreviation. Those of manufacturers out of production, such as "Roadrunner", are wider.
 * Fliers name their own rockets, so that one is as long as the longest they have used without a space.
 */
const WidestValues = {
  'designation': '2800CC172LFX-L570FX',
  'manufacturer': 'AeroTech',
  'rocket-name': 'ScratchBuiltTwoStageMinimumDiameter54',
};

/** The narrowest widths of the two desktop layouts, where the sidebar leaves the least room in each. */
export const DesktopWidths = [992, 1200];

/**
 * Check how many of the elements are on each line, from the top. This waits for the layout, since
 * mobile Safari can take a moment to follow a change to the size of the window.
 */
export async function expectLines(elements: Locator, lines: number[], message: string) {
  await expect.poll(() => elements.evaluateAll(all => {
    const tops = all.map(element => Math.round(element.getBoundingClientRect().top));
    return [...new Set(tops)].sort((a, b) => a - b).map(top => tops.filter(t => t === top).length);
  }), message).toEqual(lines);
}

/**
 * Check that the page does not scroll sideways, which puts part of it off a phone's screen, and that nothing runs
 * past the main column, since on a desktop it goes under the sidebar instead, or is cut off at the edge of its own element.
 * Tables are checked with the widest values in the database, which this leaves in each row that came first
 * in any order it was sorted by.
 * Sortable tables are also checked sorted by each column that shows, since the sorted column is wider for its arrow,
 * and the arrow has to show, before or after the title, without making the headings taller. Each is left sorted as it was.
 * In every table, each heading's title has to line up with its column's values, on the side they are aligned to,
 * since a title set in from its values looks out of place (centered columns, and those of icons and check boxes, are not checked).
 */
export async function expectFitsScreen(page: Page) {
  const { content, screen, over, cutOff, arrows, misaligned } = await page.evaluate(widest => {
    const fillWidest = () => {
      for (const row of document.querySelectorAll('table > tbody > tr:first-child')) {
        for (const [column, value] of Object.entries(widest)) {
          const cell = row.querySelector(`td.${column}`);
          if (cell)
            (cell.querySelector('a') ?? cell).textContent = value;
        }
      }
    };
    const isShown = (element: Element) => element.getClientRects().length > 0;
    const describe = (element: Element) =>
      element.id ? `#${element.id}` : element.tagName.toLowerCase() + [...element.classList].map(c => `.${c}`).join('');
    // the horizontal extent of what an element shows, other than its pseudo-elements, such as a sort arrow
    const textExtent = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
      return rects.length > 0 ? { left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)) } : null;
    };
    const main = document.querySelector('.main');
    const over: Record<string, number> = {};
    const cutOff: Record<string, number> = {};
    const arrows: Record<string, string> = {};
    const misaligned: Record<string, number> = {};
    if (main) {
      const column = main.getBoundingClientRect().right;
      const content = column - parseFloat(getComputedStyle(main).paddingRight);
      // content that an element between it and the column cuts off at its edge does not show, but is in "cutOff" instead
      const isClipped = (element: Element) => {
        for (let parent = element.parentElement; parent && parent !== main; parent = parent.parentElement) {
          if (getComputedStyle(parent).overflowX !== 'visible')
            return true;
        }
        return false;
      };
      const addOverflow = (order: string) => {
        const outside = new Set<Element>();
        for (const element of main.querySelectorAll('*')) {
          // grid rows reach into the column's padding, but tables are within rows and should stay out of it
          const past = Math.round(element.getBoundingClientRect().right - (element.matches('table') ? content : column));
          if (past > 0 && !isClipped(element)) {
            outside.add(element);
            // only the outermost, since what is inside goes with it
            if (!outside.has(element.parentElement!))
              over[describe(element) + order] = past;
          }
        }
      };
      const addCutOff = (order: string) => {
        // not inside the note editor, which is not ours
        for (const element of main.querySelectorAll<HTMLElement>(':not(.cke, .cke *)')) {
          const past = element.scrollWidth - element.clientWidth;
          // text for screen readers only is in elements a pixel wide
          if (past > 1 && element.clientWidth > 1 && ['hidden', 'clip'].includes(getComputedStyle(element).overflowX) && element.innerText?.trim())
            cutOff[`${describe(element)} ${element.innerText.trim()}${order}`] = past;
        }
      };
      // pixels by which each title is set in from the edge its values line up on
      const addMisaligned = (order: string) => {
        for (const table of main.querySelectorAll<HTMLTableElement>('table')) {
          const headings = table.tHead?.rows[table.tHead.rows.length - 1]?.cells;
          if (!headings || !isShown(table))
            continue;
          // rows such as "no matching motors" span the table
          const rows = [...table.tBodies].flatMap(body => [...body.rows]).filter(row => isShown(row) && row.cells.length === headings.length);
          [...headings].forEach((heading, index) => {
            const title = isShown(heading) && heading.colSpan === 1 ? textExtent(heading) : null;
            const cells = rows.map(row => row.cells[index]).filter(isShown);
            if (!title || cells.length === 0)
              return;
            const align = getComputedStyle(cells[0]).textAlign;
            const side = ['right', 'end'].includes(align) ? 'right' : ['left', 'start'].includes(align) ? 'left' : null;
            const values = cells.map(textExtent).filter(extent => extent != null);
            if (!side || values.length === 0)
              return;
            const inset = side === 'right'
              ? Math.max(...values.map(value => value.right)) - title.right
              : title.left - Math.min(...values.map(value => value.left));
            if (Math.abs(inset) > 1)
              misaligned[`${describe(table)} ${heading.innerText.trim()}${order}`] = Math.round(inset);
          });
        }
      };
      const checkLayout = (order = '') => {
        fillWidest();
        addOverflow(order);
        addCutOff(order);
        addMisaligned(order);
      };
      checkLayout();

      // the heading as it would be without the arrow, to compare its height
      const noArrow = document.createElement('style');
      noArrow.textContent = `
        table.no-sort-arrow.dataTable.table > thead > tr > th { padding-right: var(--cell-pad-x) !important; }
        table.no-sort-arrow.dataTable.table > thead > tr > th:before,
        table.no-sort-arrow.dataTable.table > thead > tr > th:after { display: none !important; }`;
      document.head.append(noArrow);
      const jQuery = (window as any).jQuery;
      for (const table of main.querySelectorAll<HTMLTableElement>('table.dataTable')) {
        if (!isShown(table))
          continue;
        const api = jQuery(table).DataTable();
        const original = api.order();
        table.querySelectorAll<HTMLElement>('thead > tr > th').forEach((heading, index) => {
          if (!heading.classList.contains('sorting') || !isShown(heading))
            return;
          api.order([index, 'asc']).draw(false);
          const order = ` sorted by ${heading.innerText.trim() || `column ${index + 1}`}`;
          checkLayout(order);
          const isArrow = (pseudo: string) => {
            const style = getComputedStyle(heading, pseudo);
            return style.display !== 'none' && !['none', 'normal'].includes(style.content) && parseFloat(style.opacity) > 0;
          };
          if (!isArrow('::before') && !isArrow('::after')) {
            arrows[`#${table.id}${order}`] = 'no arrow';
          } else {
            const height = table.tHead!.offsetHeight;
            table.classList.add('no-sort-arrow');
            const without = table.tHead!.offsetHeight;
            table.classList.remove('no-sort-arrow');
            if (height > without)
              arrows[`#${table.id}${order}`] = `headings ${height - without}px taller`;
          }
        });
        api.order(original).draw(false);
      }
      noArrow.remove();
      fillWidest();
    }
    return {
      content: document.documentElement.scrollWidth,
      screen: document.documentElement.clientWidth,
      over,
      cutOff,
      arrows,
      misaligned,
    };
  }, WidestValues);
  // soft, so that a test of many pages reports each one that does not fit
  expect.soft(content, `width of ${page.url()}`).toBeLessThanOrEqual(screen);
  expect.soft(over, `pixels past the main column of ${page.url()}`).toEqual({});
  expect.soft(cutOff, `pixels of text cut off in ${page.url()}`).toEqual({});
  expect.soft(arrows, `sort arrows of ${page.url()}`).toEqual({});
  expect.soft(misaligned, `pixels by which titles are set in from their values in ${page.url()}`).toEqual({});
}

/**
 * Check that what the page shows has values: that every row of its tables fills each column that shows at this screen
 * size, and that the read-only fields are filled. Numeric columns, which have the class "number", need a digit.
 * Values that are missing may show as a dash or question mark, so other cells need a letter or digit,
 * and motors a class.
 * A table with no rows passes.
 *
 * @param optional what may be missing: "#table-id Heading" for a column, or a field's label
 */
export async function expectValues(page: Page, optional: string[] = []) {
  const missing = await page.evaluate(() => {
    const isShown = (element: Element) => element.getClientRects().length > 0;
    const textOf = (element: Element) => (element as HTMLElement).innerText.trim();
    const isFilled = (element: Element, heading = '') => {
      const text = textOf(element);
      if (element.matches('.number'))
        return /\d/.test(text);
      // with or without the manufacturer, such as "AeroTech HP-G75M" or "½A6"
      if (/^(Designation|Motor)$/.test(heading))
        return /[A-O]\d/.test(text);
      if (text === '')
        return element.querySelector('input, button, img, svg, .fa, .bar') != null;
      return /\w/.test(text) && !/\b(undefined|null|NaN|Invalid date)\b|\[object /.test(text);
    };

    const cells = [...document.querySelectorAll('table[id], table.table')].filter(isShown).flatMap(table => {
      const name = table.id ? `#${table.id}` : 'table';
      const headings = [...table.querySelectorAll('thead tr:last-child > *')].filter(isShown).map(textOf);
      return [...table.querySelectorAll('tbody > tr')].filter(isShown).flatMap(row => {
        const shown = [...row.children].filter(isShown);
        if (headings.length > 0 && shown.length !== headings.length)
          return [`${name} has ${shown.length} of ${headings.length} columns`];
        // links may depend on the user
        return shown.flatMap((cell, i) => isFilled(cell, headings[i]) || cell.matches('.action') ? []
          : [`${name} ${headings.length > 0 ? headings[i] : `column ${i + 1}`}`]);
      });
    });
    const fields = [...document.querySelectorAll('p.form-control-static')]
      .filter(field => isShown(field) && !isFilled(field))
      .map(field => field.closest('.form-group')?.querySelector('label')?.textContent?.trim() ?? 'field');
    return [...new Set([...cells, ...fields])];
  });
  expect.soft(missing.filter(name => !optional.includes(name)), `missing values in ${page.url()}`).toEqual([]);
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
