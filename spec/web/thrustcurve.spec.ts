import { expect, APIRequestContext, Page } from '@playwright/test';
import { editorReady, expectLines, expectValues, followMotorsLink, G75JandC6, guideResultsPath, lastEmail, login, openRocketComplete, registerAccount, runGuide, Samples, showMoreOptions, submitLogin, test } from './helpers';
import { addRocket, ignoreManufacturers, isDesignHeld } from './records';

/**
 * E2E tests for ThrustCurve, translated from Selenium IDE (ThrustCurve.side).
 * Start the server with `bin/www-test` before running: npm run test:e2e
 */

/*
 * Tests that modify data run concurrently in each browser project,
 * so each project needs its own records to avoid colliding.
 */
function perProject<T>(byProject: Record<string, T>): T {
  const value = byProject[test.info().project.name];
  if (value === undefined)
    throw new Error(`no test data for project ${test.info().project.name}`);
  return value;
}

/** A name for a temporary record that no other browser project uses. */
function projectName(what: string) {
  return `ZZ e2e ${what} ${test.info().project.name}`;
}

/** Name of an OpenRocket file for a temporary rocket. */
function designFileName(rocketName: string) {
  return `${rocketName.toLowerCase().replaceAll(' ', '-')}.ork`;
}

test.describe('account', () => {
  test('logging in or signing up goes on to the page that needed it', async ({ page, newEmail }) => {
    const redirect = page.locator('input[name="redirect"]');
    const newRocket = '/mystuff/rocket/new/edit.html';
    await page.goto(newRocket);
    await expect(page).toHaveURL(/login\.html/);
    await expect(redirect).toHaveValue(newRocket);

    await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
    await expect(page).toHaveURL(/register\.html/);
    await expect(redirect).toHaveValue(newRocket);

    // not once they have gone elsewhere
    await page.goto('/motors/popular.html');
    await page.goto('/mystuff/register.html');
    await expect(redirect).toHaveCount(0);

    const email = await newEmail('zz.e2e.redirect');
    expect((await registerAccount(page.request, email, 'human', newRocket)).path).toBe(newRocket);
  });

  test('logging in or signing up from the motor guide comes back to it', async ({ page, newEmail }) => {
    const guide = '/motors/guide.html';
    const redirect = page.locator('input[name="redirect"]');
    const startLogin = async () => {
      await page.goto(guide);
      await page.getByRole('link', { name: 'Log In or Sign Up' }).click();
      await expect(page).toHaveURL(/login\.html/);
      await expect(redirect).toHaveValue(new RegExp(`${guide}$`));
    };

    // someone with rockets can choose one
    await startLogin();
    await submitLogin(page, 'flier.fred@gmail.com');
    await expect(page).toHaveURL(new RegExp(`${guide}$`));
    await expect(page.locator('select[name="rocket"]')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create a Rocket' })).toHaveCount(0);
    await page.goto('/mystuff/logout.html');

    // someone new can create one
    await startLogin();
    await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
    await expect(page).toHaveURL(/register\.html/);
    const email = await newEmail('zz.e2e.guide');
    expect((await registerAccount(page.request, email, 'human', await redirect.inputValue())).path).toBe(guide);
    await page.goto(guide);
    await expect(page.getByRole('link', { name: 'Create a Rocket' })).toBeVisible();
    await expect(page.locator('form[name="guide"]')).toBeHidden();
    await page.getByRole('button', { name: 'enter one without saving it' }).click();
    await expect(page.locator('form[name="guide"]')).toBeVisible();
  });

  test('register, verify the email address and reset the password', async ({ page, newEmail }) => {
    const email = await newEmail('zz.e2e');
    const { request } = page;
    const register = (answer: string) => registerAccount(request, email, answer);
    const postNote = async () => {
      const response = await request.post(`/notes/motor/${Samples.C6}/add.html`, {
        form: { subject: 'ZZ e2e', content: 'not saved', preview: 'true' } });
      return new URL(response.url()).pathname;
    };

    expect((await register('robot')).text).toContain('Please solve the captcha.');
    // registering also logs in
    expect((await register('human')).path).toBe('/mystuff/profile.html');
    expect((await register('human')).text).toContain('Email address already registered.');

    // only a verified account can post notes
    expect(await postNote()).toBe('/mystuff/profile.html');
    await page.goto('/mystuff/verify.html?t=wrong');
    await expect(page.getByText('Email verification link expired.')).toBeVisible();
    await expect(page.getByText(`Email sent to ${email}`)).toBeVisible();
    const verification = await lastEmail(email);
    expect(verification.subject).toBe('ThrustCurve.org email verification');
    await page.goto(verification.path);
    await expect(page).toHaveURL(/\/mystuff\/profile\.html$/);
    expect(await postNote()).toBe(`/notes/motor/${Samples.C6}/add.html`);

    await page.goto('/mystuff/logout.html');
    await page.goto('/mystuff/forgotpasswd.html');
    const forgot = page.locator('form[name="forgot"]');
    await forgot.locator('input[name="username"]').fill(email);
    await forgot.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByText(`Email sent to ${email}`)).toBeVisible();
    const reset = await lastEmail(email);
    expect(reset.subject).toBe('ThrustCurve.org password reset');
    await page.goto(reset.path);
    await page.locator('input[name="password"]').fill('secret');
    await page.locator('input[name="password2"]').fill('secret');
    await page.locator('input[name="password2"]').press('Enter');
    await expect(page).toHaveURL(/\/mystuff\/profile\.html$/);

    // the link works only once, and the new password replaced the old
    await page.goto('/mystuff/logout.html');
    await page.goto(reset.path);
    await expect(page.getByText('Password reset link expired.')).toBeVisible();
    await login(page, email);
  });

  test('email that cannot be sent gives an error page', async ({ page, newEmail }) => {
    const email = await newEmail('undeliverable');
    await registerAccount(page.request, email, 'human');
    for (const response of [await page.request.get('/mystuff/verify.html'),
                            await page.request.post('/mystuff/forgotpasswd.html', { form: { username: email } })]) {
      expect(response.status()).toBe(500);
      expect(await response.text()).toContain('Email Error');
    }
  });
});

test.describe('index', () => {
  test('homepage navigation and quick search', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Rocket Motor Data • ThrustCurve/);
    await expect(page.locator('a.navbar-brand')).toBeVisible();

    await page.getByRole('link', { name: 'thrustcurve.org' }).click();
    await expect(page).toHaveTitle(/Rocket Motor Data • ThrustCurve/);

    await page.getByRole('link', { name: 'Search Motors' }).click();
    await expect(page).toHaveTitle(/Attribute Search • ThrustCurve/);

    await followMotorsLink(page, 'Match a Rocket');
    await expect(page).toHaveTitle(/Motor Guide • ThrustCurve/);

    await followMotorsLink(page, 'Browse by Type');
    await expect(page).toHaveTitle(/Motor Browser • ThrustCurve/);

    // in the title bar on phones too, without opening the menu
    await page.locator('input[name="text"]').fill('G80');
    await page.locator('input[name="text"]').press('Enter');

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.getByRole('link', { name: 'G80T' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'G80' }).first()).toBeVisible();

    await page.getByRole('link', { name: 'thrustcurve.org' }).click();
    await expect(page).toHaveTitle(/Rocket Motor Data • ThrustCurve/);
  });
});

test.describe('search', () => {
  test('fractional common names, and names that are not one', async ({ page }) => {
    for (const query of ['commonName=1/2A6', 'commonName=1/2A6-2', 'name=1/2A6', 'text=1/2A6-2']) {
      await page.goto(`/motors/search.html?${query}`);
      await expect(page).toHaveURL(/\/motors\/Estes\/1%2F2A6\/$/);
    }
    for (const query of ['commonName=foo', 'name=foo']) {
      await page.goto(`/motors/search.html?${query}`);
      await expect(page.getByText('No motors matched the search criteria.')).toBeVisible();
    }
  });

  test('designation, manufacturer alias or case in the quick search text', async ({ page }) => {
    for (const text of ['F62T', 'f62t-14a', 'DMS F62T-14A']) {
      await page.goto(`/motors/search.html?text=${encodeURIComponent(text)}`);
      await expect(page).toHaveURL(/\/motors\/AeroTech\/F62T\/$/);
    }
    await page.goto('/motors/search.html?text=at%20k550');
    await expect(page).toHaveURL(/\/motors\/AeroTech\/K550W\/$/);
    for (const text of ['e D12', 'estes d-12', 'Estes D 12-5']) {
      await page.goto(`/motors/search.html?text=${encodeURIComponent(text)}`);
      await expect(page).toHaveURL(/\/motors\/Estes\/D12\/$/);
    }
    // a case, "RMS-29/60"
    await page.goto('/motors/search.html?text=rms-29-60');
    await expect(page.getByRole('link', { name: 'F37W' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'F62T' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'G25W' })).toHaveCount(0);
    await page.goto('/motors/search.html?text=F62XX-14A');
    await expect(page.getByText('No motors matched the search criteria.')).toBeVisible();
  });

  test('flame color in the quick search text', async ({ page }) => {
    // Super Thunder, which has a blue flame
    await page.goto('/motors/search.html?text=h550%20blue&availability=all');
    await expect(page).toHaveURL(/\/motors\/AeroTech\/HP-H550ST\/$/);
    for (const text of ['h550 red', 'h550 blue thunder']) {
      await page.goto(`/motors/search.html?text=${encodeURIComponent(text)}&availability=all`);
      await expect(page.getByText('No motors matched the search criteria.')).toBeVisible();
    }
  });

  test('misspelled manufacturer in the quick search text', async ({ page }) => {
    await page.goto('/motors/search.html?text=AreoTech&availability=all');
    await expect(page.locator('.search-correction')).toHaveText('Searched for AeroTech instead of “AreoTech”.');
    const manufacturers = page.locator('#result-list tbody td.manufacturer');
    await expect(manufacturers.first()).toHaveText('AeroTech');
    expect(new Set(await manufacturers.allTextContents())).toEqual(new Set(['AeroTech']));
    await page.goto('/motors/search.html?text=aerotech&availability=all');
    await expect(page.locator('.search-correction')).toHaveCount(0);
  });

  test('several manufacturers in the quick search text', async ({ page }) => {
    await page.goto('/motors/search.html?text=Estes%20by%20AeroTech&availability=all');
    await expect(page.locator('.search-ignored')).toHaveCount(0);
    const manufacturers = page.locator('#result-list tbody td.manufacturer');
    await expect(manufacturers.filter({ hasText: 'Estes' }).first()).toBeVisible();
    await page.goto('/motors/search.html?text=Estes%20AeroTech%20K550');
    await expect(page).toHaveURL(/\/motors\/AeroTech\/K550W\/$/);
  });

  test('out-of-production motors in the quick search', async ({ page }) => {
    const rows = page.locator('#result-list tbody tr'), unavailable = page.locator('#result-list tbody tr.unavailable');
    const hidden = page.locator('.search-hidden');
    await page.goto('/');
    await page.locator('input[name="text"]').fill('I300');
    await page.locator('input[name="text"]').press('Enter');
    // not straight to the only one available, since there is another
    await expect(hidden).toContainText('1 out-of-production motor not shown.');
    await expect(rows).toHaveCount(1);
    await expect(unavailable).toHaveCount(0);

    await hidden.getByRole('link', { name: 'Show all' }).click();
    await expect(rows).toHaveCount(2);
    await expect(unavailable).toHaveCount(1);
    await expect(hidden).toHaveCount(0);

    // where none are available
    await page.goto('/motors/search.html?text=kosdon%20I300');
    await expect(page).toHaveURL(/\/motors\/Kosdon\/I300F\/$/);
    await page.goto('/motors/search.html?text=kosdon');
    await expect(unavailable.first()).toBeVisible();
    await expect(hidden).toHaveCount(0);
    // unless only those available were asked for
    await page.goto('/motors/search.html?text=kosdon&availability=available');
    await expect(page.getByText('No motors matched the search criteria.')).toBeVisible();
  });

  test('unknown word in the quick search text', async ({ page }) => {
    await page.goto('/motors/search.html?text=G80%20motor&availability=all');
    await expect(page.locator('.search-ignored')).toHaveText('Ignored “motor”.');
    await expect(page.getByRole('link', { name: 'G80T' }).first()).toBeVisible();
    // one motor, but shown in the results since it does not have the color
    await page.goto('/motors/search.html?text=F62T%20yellow&availability=all');
    await expect(page.locator('.search-ignored')).toHaveText('Ignored “yellow”.');
    await expect(page.getByRole('link', { name: 'F62T' }).first()).toBeVisible();
    // nothing else to search for
    for (const text of ['motor', '???', '"']) {
      await page.goto(`/motors/search.html?text=${encodeURIComponent(text)}&availability=all`);
      await expect(page.getByText('No motors matched the search criteria.')).toBeVisible();
    }
    await expect(page.locator('.search-ignored')).toHaveCount(0);
  });

  test('class and number that may be a thrust or diameter in the quick search text', async ({ page }) => {
    await page.goto('/motors/search.html?text=f%2024&availability=all');
    // an F24, and a 24mm F with another thrust
    await expect(page.getByRole('link', { name: 'F24W' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'F39T' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'F62T' })).toHaveCount(0);
  });

  test('search form and Estes manufacturer filter', async ({ page, isMobile }) => {
    await page.goto('/motors/search.html');
    await expect(page).toHaveTitle(/Attribute Search • ThrustCurve/);

    const searchForm = page.locator('form[name="edit"]');
    await expect(searchForm.locator('select[name="manufacturer"]')).toBeVisible();
    await expect(searchForm.locator('input[name="designation"]')).toBeVisible();
    await expect(searchForm.locator('input[name="commonName"]')).toBeVisible();
    await expect(searchForm.locator('select[name="type"]')).toBeVisible();
    await expect(searchForm.locator('select[name="impulseClass"]')).toBeVisible();
    await expect(searchForm.locator('select[name="diameter"]').first()).toBeVisible();
    // phones show the less-used fields only after a toggle
    const propellant = searchForm.locator('select[name="propellantInfo"]');
    await expect(propellant).toBeVisible({ visible: !isMobile });
    await showMoreOptions(page);
    await expect(propellant).toBeVisible();
    await expect(searchForm.locator('.availability input[value="available"]')).toBeChecked();
    await expect(searchForm.locator('button[type="submit"]')).toBeVisible();

    await searchForm.locator('select[name="manufacturer"]').selectOption({ label: 'Estes Industries' });
    await expect(searchForm.locator('select[name="manufacturer"]')).toHaveValue('Estes');

    await searchForm.locator('button[type="submit"]').click();
    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list_info')).toBeVisible();
    await expectValues(page);

    await page.getByRole('link', { name: 'A10' }).click();
    await expect(page).toHaveTitle(/Estes A10 • ThrustCurve/);
    await expect(page.locator('.img > img')).toBeVisible();
  });

  test('search results have the right values in the preferred units', async ({ page, isMobile }) => {
    const cells = page.locator('#result-list tbody tr', { has: page.getByRole('link', { name: 'C6', exact: true }) }).locator('td');
    const openResults = () => page.goto('/motors/search.html?manufacturer=Estes&availability=all');
    // as shown, since the type is abbreviated on smaller screens
    const type = isMobile ? 'SU' : 'single-use';

    await openResults();
    await expect(cells).toHaveText(['C6', 'Estes', type, '18 mm', '70 mm', '8.8 Ns', '4.7 N', '14.1 N', '1.9 s', ''], { useInnerText: true });

    // Fred prefers inches for lengths, but motor diameters are always in millimeters
    await login(page, 'flier.fred@gmail.com');
    await openResults();
    await expect(cells).toHaveText(['C6', 'Estes', type, '18 mm', '2.76 in', '8.8 Ns', '4.7 N', '14.1 N', '1.9 s', ''], { useInnerText: true });
  });

  test('search by type and impulse class with compare', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await searchForm.locator('select[name="type"]').selectOption({ label: 'single-use' });
    await searchForm.locator('select[name="impulseClass"]').selectOption({ label: 'C' });
    await searchForm.locator('button[type="submit"]').click();
    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expectValues(page);

    await page.locator('#select-all').check();
    await page.locator('#compare').click();

    await expect(page.getByRole('link', { name: 'C11', exact: true })).toHaveText('C11');
    await expectValues(page);
  });

  test('search by manufacturer and flame color', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    await searchForm.locator('select[name="manufacturer"]').selectOption({ label: 'AeroTech' });
    await searchForm.locator('select[name="flameColor"]').selectOption({ label: 'green' });
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list_info')).toContainText(/11 entries/);
    // some of these have no maximum thrust
    await expectValues(page, ['#result-list Max Thr']);
    await expect(page.getByRole('link', { name: 'G76G' })).toBeVisible();
  });

  test('search by smoke color', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    await searchForm.locator('select[name="manufacturer"]').selectOption({ label: 'AeroTech' });
    await searchForm.locator('select[name="flameColor"]').selectOption({ label: '(all)' });
    await searchForm.locator('select[name="smokeColor"]').selectOption({ label: 'black' });
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list_info')).toContainText(/20 entries/);
    await expectValues(page);
    await expect(page.locator('.odd').first().locator('td').first()).toHaveText('E11J');
  });

  test('search by maximum length', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    await searchForm.locator('input[name="length"]').nth(1).fill('45');
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list tbody tr')).toHaveCount(4);

    // links with a single length, such as from a rocket, also mean the maximum
    await page.goto('/motors/search.html?length=45');
    await expect(page.locator('#result-list tbody tr')).toHaveCount(4);
  });

  test('search by minimum length', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    const from = searchForm.locator('input[name="length"]').first();
    const to = searchForm.locator('input[name="length"]').nth(1);
    await searchForm.locator('select[name="manufacturer"]').selectOption('Estes');
    await searchForm.locator('input[name="availability"][value="all"]').check();
    await from.fill('100');
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list tbody tr')).toHaveCount(4);
    const lengths = await page.locator('#result-list tbody td:nth-child(5)').evaluateAll(cells =>
      cells.map(td => Number(td.getAttribute('data-sort'))));
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(0.099);

    // a search that finds nothing shows what was entered in the same fields
    await page.goto('/motors/search.html?manufacturer=Estes&length=9000&length=');
    await expect(from).toBeVisible();
    await expect(from).toHaveValue('9000');
    await expect(to).toHaveValue('');
    await page.goto('/motors/search.html?manufacturer=Estes&length=&length=11');
    await expect(from).toHaveValue('');
    await expect(to).toHaveValue('11');

    // Clear always goes back to an empty form
    await searchForm.getByRole('link', { name: 'Clear' }).click();
    await expect(page).toHaveURL(/\/motors\/search\.html$/);
    await expect(to).toHaveValue('');
    await expect(searchForm.locator('select[name="manufacturer"]')).toHaveValue('');
  });

  test('search by length range', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    await searchForm.locator('input[name="length"]').first().fill('300');
    await searchForm.locator('input[name="length"]').nth(1).fill('400');
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page.locator('#result-list_info')).toContainText(/of 35 entries/);
  });

  test('search by minimum burn time', async ({ page }) => {
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    const from = searchForm.locator('input[name="burnTime"]').first();
    const to = searchForm.locator('input[name="burnTime"]').nth(1);
    await from.fill('4');
    await searchForm.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    const burnCells = page.locator('#result-list tbody td:nth-child(9)');
    await expect(burnCells.nth(1)).toBeAttached();
    const times = await burnCells.evaluateAll(cells => cells.map(td => Number(td.getAttribute('data-sort'))));
    expect(Math.min(...times)).toBeGreaterThanOrEqual(3.96);

    // a search that finds nothing shows either end of a numeric range again in its own field
    await page.goto('/motors/search.html?burnTime=999&burnTime=');
    await expect(from).toHaveValue('999');
    await expect(to).toHaveValue('');
    await page.goto('/motors/search.html?avgThrust=&avgThrust=0.01');
    await expect(searchForm.locator('input[name="avgThrust"]').first()).toHaveValue('');
    await expect(searchForm.locator('input[name="avgThrust"]').nth(1)).toHaveValue('0.01');
  });

  test('search in the preferred units', async ({ page }) => {
    // Fred prefers inches for lengths, but newtons for force
    await login(page, 'flier.fred@gmail.com');
    await page.goto('/motors/search.html');
    const searchForm = page.locator('form[name="edit"]');
    await showMoreOptions(page);
    const from = searchForm.locator('input[name="length"]').first();
    const to = searchForm.locator('input[name="length"]').nth(1);
    await expect(searchForm.locator('label[for="length"]').first()).toHaveText('Length (in)');
    await expect(searchForm.locator('label[for="avgThrust"]').first()).toHaveText('Avg. Thrust (N)');

    // 1.77 inches is the same as the 45 mm of searching by maximum length
    await to.fill('1.77');
    await searchForm.locator('button[type="submit"]').click();
    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
    await expect(page).toHaveURL(/lengthUnit=in/);
    await expect(page.locator('#result-list tbody tr')).toHaveCount(4);

    // a link without units means millimeters, shown again in inches
    await page.goto('/motors/search.html?manufacturer=Estes&length=9000&length=');
    await expect(from).toHaveValue('354.331');
    await expect(to).toHaveValue('');

    // a link with other units is shown again in newtons
    await page.goto('/motors/search.html?avgThrust=&avgThrust=0.01&forceUnit=lbf');
    await expect(searchForm.locator('input[name="avgThrust"]').nth(1)).toHaveValue('0.0444822');
  });

  test('choose motors on every page of the results', async ({ page }) => {
    await page.goto('/motors/search.html?length=300&length=400');
    const all = page.locator('#select-all');
    const chosen = page.locator('span.chosen');
    const firstBox = page.locator('#result-list tbody input').first();
    const filter = page.locator('#result-list_filter input');
    await expect(chosen).toHaveText('none');
    await all.check();
    await expect(chosen).toHaveText('35');

    await page.locator('.dataTables_paginate').getByRole('link', { name: '2', exact: true }).click();
    await expect(firstBox).toBeChecked();
    await firstBox.uncheck();
    await expect(all).toBeChecked({ indeterminate: true });
    await expect(chosen).toHaveText('34');

    // when motors are only chosen on another page, all chooses the rest before it chooses none
    await all.click();
    await expect(chosen).toHaveText('35');
    await all.click();
    await expect(chosen).toHaveText('none');
    await expect(all).not.toBeChecked();
    await expect(all).toHaveJSProperty('indeterminate', false);
    await firstBox.check();
    await page.locator('.dataTables_paginate').getByRole('link', { name: '1', exact: true }).click();
    await expect(firstBox).not.toBeChecked();
    await expect(all).toBeChecked({ indeterminate: true });
    await all.click();
    await expect(chosen).toHaveText('35');

    // with a filter, all is only the motors that match
    await filter.fill('reload');
    await expect(page.locator('#result-list_info')).toContainText('of 28 entries');
    await expect(all).toBeChecked();
    await all.uncheck();
    await expect(chosen).toHaveText('7');
    await filter.fill('');
    await expect(all).toBeChecked({ indeterminate: true });

    await all.click();
    await expect(chosen).toHaveText('35');
    await page.locator('#compare').click();
    await expect(page).toHaveTitle(/Compare Motors • ThrustCurve/);
    await expect(page.locator('#motor-details tbody tr')).toHaveCount(35);
    await expect(page.locator('svg#thrustCurve')).toBeVisible();

    await page.goto('/motors/search.html?length=300&length=400');
    await all.check();
    await page.locator('#merge').click();
    await expect(page).toHaveTitle(/Merge Motors • ThrustCurve/);
    await expect(page.locator('form[name="merge"] tbody tr')).toHaveCount(35);
  });

  test('choosing too few or too many motors to compare', async ({ page }) => {
    const alerts: string[] = [];
    page.on('dialog', dialog => {
      alerts.push(dialog.message());
      return dialog.accept();
    });
    await page.goto('/motors/search.html?manufacturer=AeroTech&availability=all');
    await page.locator('#compare').click();
    await page.locator('#select-all').check();
    await page.locator('#compare').click();
    expect(alerts).toEqual([
      'Choose two or more motors from the list above.',
      expect.stringMatching(/^Choose at most 100 motors \(\d+ are chosen\)\.$/),
    ]);
    await expect(page).toHaveTitle(/Search Results • ThrustCurve/);
  });
});

/** Add a motor to the list on the compare or merge page. */
async function addMotor(page: Page, manufacturer: string, designation: string) {
  await page.getByRole('button', { name: 'Add Motor' }).click();
  const dialog = page.locator('#select-motor');
  await dialog.locator('select[name="manufacturer"]').selectOption(manufacturer);
  await dialog.locator('input[name="designation"]').fill(designation);
  await expect(dialog.locator('.spinner')).toBeHidden();
  await dialog.getByRole('button', { name: 'Select' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('compare', () => {
  test('choose the motors to start with', async ({ page }) => {
    await page.goto('/motors/compare.html');
    await expect(page).toHaveTitle(/Compare Motors • ThrustCurve/);
    const form = page.locator('form[name="compare"]');
    const rows = form.locator('tbody tr');
    const compare = form.getByRole('button', { name: 'Compare Motors' });
    await expect(compare).toBeDisabled();

    await addMotor(page, 'Estes', 'C6');
    await expect(rows).toHaveCount(1);
    await expect(compare).toBeDisabled();

    const added = rows.filter({ hasText: 'F25W' });
    await addMotor(page, 'AeroTech', 'F25W');
    await expect(added.locator('td')).toHaveCount(await form.locator('thead th').count());
    await expect(compare).toBeEnabled();
    await added.locator('a.delete').click();
    await expect(rows).toHaveCount(1);
    await expect(compare).toBeDisabled();

    await addMotor(page, 'AeroTech', 'F25W');
    await compare.click();
    await expect(page.locator('#motor-details tbody tr')).toHaveCount(2);
  });

  test('add and remove motors from the details', async ({ page }) => {
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const names = page.locator('#motor-details tbody td:first-child');
    await expect(names).toHaveText(['C6', 'G75J']);
    // the motors are only listed once
    await expect(page.locator('form[name="compare"]')).toHaveCount(0);

    await addMotor(page, 'AeroTech', 'F25W');
    await expect(names).toHaveText(['C6', 'F25W', 'G75J']);
    await expect(page.locator('#impulseAvgThrust g.motor-point')).toHaveCount(3);

    await page.locator('#select-all').check();
    await page.locator('#motor-details tbody tr', { hasText: 'F25W' }).locator('input').uncheck();
    await page.locator('#compare').click();
    await expect(names).toHaveText(['C6', 'G75J']);
  });
});

test.describe('merge', () => {
  test('action icons are on one line, or in pairs on the narrowest phones', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'only phones are short of room');
    await page.goto(`/motors/merge.html?${G75JandC6}`);
    const icons = page.locator('.row-actions').first().locator('a');
    await expect(icons).toHaveCount(4);
    // icons on each line; 412 is a Pixel 8a
    for (const [width, lines] of [[412, [4]], [320, [2, 2]]] as [number, number[]][]) {
      await page.setViewportSize({ width, height: 800 });
      await expectLines(icons, lines, `icons on each line ${width} wide`);
    }
  });

  test('reorder, duplicate, remove and add motors', async ({ page }) => {
    await page.goto(`/motors/merge.html?${G75JandC6}`);
    await expect(page).toHaveTitle(/Merge Motors • ThrustCurve/);
    const form = page.locator('form[name="merge"]');
    const rows = form.locator('tbody tr');
    const names = rows.locator('td:first-child');
    const action = (row: number, name: string) => rows.nth(row).locator(`a.${name}`);
    await expect(names).toHaveText(['G75J', 'C6']);
    await expect(action(0, 'move-up')).toHaveClass(/disabled/);
    await expect(action(1, 'move-down')).toHaveClass(/disabled/);

    await action(1, 'move-up').click();
    await expect(names).toHaveText(['C6', 'G75J']);
    await action(0, 'move-down').click();
    await expect(names).toHaveText(['G75J', 'C6']);

    await action(1, 'duplicate').click();
    await expect(names).toHaveText(['G75J', 'C6', 'C6']);
    await action(0, 'delete').click();
    await action(0, 'delete').click();
    await expect(names).toHaveText(['C6']);
    await expect(action(0, 'delete')).toHaveClass(/disabled/);

    await addMotor(page, 'AeroTech', 'F25W');
    await expect(names).toHaveText(['C6', 'F25W']);
    await action(1, 'move-up').click();
    await rows.nth(1).locator('.count input').fill('2');
    await rows.nth(1).locator('.offset input').fill('1.5');
    await form.getByRole('button', { name: 'Merge Motors' }).click();

    // what was entered is merged and still in the form, in the same order
    await expect(page.getByRole('heading', { name: 'Merged Motor', exact: true })).toBeVisible();
    await expect(names).toHaveText(['F25W', 'C6']);
    await expect(rows.nth(1).locator('.count input')).toHaveValue('2');
    await expect(rows.nth(1).locator('.offset input')).toHaveValue('1.5');
    await expect(page.locator('.curve')).toBeVisible();
  });
});

/** View the details of motors, then open the recently viewed page. */
async function viewMotors(page: Page, ...motors: string[]) {
  for (const motor of motors)
    await page.goto(`/motors/${motor}/`);
  await page.goto('/motors/recent.html');
}

test.describe('printing', () => {
  for (const path of ['/motors/search.html?impulseClass=G', `/motors/compare.html?${G75JandC6}`, '/motors/recent.html']) {
    test(`leaves out the check boxes on ${path}`, async ({ page }) => {
      await viewMotors(page, 'Estes/C6', 'AeroTech/G75J');
      await page.goto(path);
      const boxes = page.locator('table.dataTable input[type="checkbox"]');
      await expect(boxes.first()).toBeVisible();
      await page.emulateMedia({ media: 'print' });
      await expect(boxes.filter({ visible: true })).toHaveCount(0);
      await expect(page.locator('table.dataTable tbody td').filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator('#compare:visible, #merge:visible, #add-motor:visible')).toHaveCount(0);
    });
  }
});

test.describe('compare legend', () => {
  test('names the curves in their colors and picks them out', async ({ page, isMobile }) => {
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const names = page.locator('#thrustCurveLegend a');
    // in the order the curves end
    await expect(names).toHaveText(['Estes C6', 'AeroTech G75J']);
    for (const name of await names.all()) {
      const id = (await name.getAttribute('id'))!.replace('legend-', '');
      const color = await page.locator(`#thrustCurve .motor-curve-${id} polyline`).last().getAttribute('stroke');
      await expect(name.locator('line')).toHaveAttribute('stroke', color!);
    }

    const popover = page.locator('.popover');
    if (isMobile)
      await names.first().tap();
    else
      await names.first().hover();
    await expect(popover.locator('.popover-title')).toHaveText('Estes C6');
    await expect(popover).toBeInViewport({ ratio: 0.99 });
    await expect(names.first()).toHaveCSS('opacity', '1');
    await expect(names.last()).toHaveCSS('opacity', '0.35');
    // not on paper
    await page.emulateMedia({ media: 'print' });
    await expect(popover).toBeHidden();
    await expect(names.last()).toHaveCSS('opacity', '1');
    await page.emulateMedia({ media: 'screen' });
    if (isMobile)
      await popover.getByRole('link', { name: 'Motor page' }).tap();
    else
      await names.first().click();
    await expect(page).toHaveTitle(/Estes C6/);
  });

  test('nothing moves as the graphs load', async ({ page }) => {
    // hold the graphs back until the page without them has been measured
    let release = () => {};
    const held = new Promise<void>(resolve => release = resolve);
    const requested: string[] = [];
    await page.route('**/compare-*.svg*', async route => {
      requested.push(new URL(route.request().url()).pathname);
      await held;
      await route.continue();
    });
    await page.goto(`/motors/compare.html?${G75JandC6}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#thrustCurveLegend a')).toHaveCount(2);
    await expect(page.locator('#motor-details_wrapper')).toBeVisible();
    const tops = () => page.locator('h2, #thrustCurveLegend, #motor-details').evaluateAll(all =>
      all.map(e => Math.round(e.getBoundingClientRect().top + window.scrollY)));
    const before = await tops();
    release();
    await expect(page.locator('svg.replaced-svg')).toHaveCount(3);
    expect(await tops()).toEqual(before);
    // each only once, not also as an image
    expect(requested.toSorted()).toEqual(['/motors/compare-impulseAvgThrust.svg', '/motors/compare-impulseBurnTime.svg',
      '/motors/compare-thrustCurve.svg']);
  });

  test('graphs that cannot be put in the page are shown as images', async ({ page }) => {
    await page.route('**/compare-*.svg*', route =>
      route.request().resourceType() === 'image' ? route.continue() : route.abort());
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const graph = page.locator('img#thrustCurve');
    await expect(graph).toBeVisible();
    await expect.poll(() => graph.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test('the popover fits where the legend is near the bottom of the window', async ({ page, isMobile }) => {
    test.skip(isMobile, 'phones have no pointer to hover with');
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    // the names have no popovers until the graph has loaded, and the mouse only moves once
    await expect(page.locator('svg#thrustCurve')).toBeVisible();
    const name = page.locator('#thrustCurveLegend a').first();
    await name.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().bottom - window.innerHeight + 80));
    await name.hover();
    await expect(page.locator('.popover')).toBeInViewport({ ratio: 0.99 });
  });

  test('is below the graph on paper, where headings are in one form', async ({ page }) => {
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const legend = page.locator('#thrustCurveLegend');
    await expect(legend.locator('a')).toHaveCount(2);
    // once it has replaced the picture, which cannot be measured as that happens
    const graph = page.locator('svg#thrustCurve');
    await expect(graph).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    for (const width of [720, 816, 1233]) {
      await page.setViewportSize({ width, height: 960 });
      const { y, height } = (await graph.boundingBox())!;
      expect((await legend.boundingBox())!.y).toBeGreaterThanOrEqual(y + height);
      const heading = page.locator('#motor-details thead th').first();
      await expect(heading).toHaveText('Designation', { useInnerText: true });
      await expect(page.locator('#motor-details tbody td:nth-child(3)').first()).toHaveText(/^\S+$/, { useInnerText: true });
    }
  });
});

test.describe('compare popover', () => {
  test('has a hint, except on paper', async ({ page, isMobile }) => {
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const hint = page.locator('.graph-hint');
    await expect(hint).toHaveText(`${isMobile ? 'Tap' : 'Point at'} one on a graph for details.`, { useInnerText: true });
    await page.emulateMedia({ media: 'print' });
    await expect(hint).toBeHidden();
  });

  test('opens with a tap', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'needs a touch screen');
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const popover = page.locator('.popover');
    const labels = page.locator('#impulseAvgThrust g.motor-point text');
    await expect(labels).toHaveCount(2);
    const dimmed = page.locator('.motor-point[style*="opacity: 0.35"]');

    await labels.first().tap();
    await expect(popover.locator('th')).toHaveText(['Diameter:', 'Tot Impulse:', 'Avg Thrust:', 'Max Thrust:', 'Burn Time:']);
    await expect(popover).toBeInViewport({ ratio: 0.99 });
    await expect(dimmed).toHaveCount(2);
    const title = await popover.locator('.popover-title').innerText();

    // another motor's takes its place
    await labels.last().tap();
    await expect(popover).toHaveCount(1);
    await expect(popover.locator('.popover-title')).not.toHaveText(title);
    await expect(popover).toBeInViewport({ ratio: 0.99 });

    // stays open for a tap inside, but not outside
    await popover.locator('.popover-title').tap();
    await expect(popover).toHaveCount(1);
    await page.getByRole('heading', { name: 'Avg Thrust vs Impulse' }).tap();
    await expect(popover).toHaveCount(0);
    await expect(dimmed).toHaveCount(0);

    // a second tap on the same motor closes it
    await labels.first().tap();
    await expect(popover).toHaveCount(1);
    await labels.first().tap();
    await expect(popover).toHaveCount(0);

    // the names on the thrust curves work too
    await page.locator('#thrustCurve g.motor-curve text').first().tap();
    await expect(popover).toBeInViewport({ ratio: 0.99 });
    await popover.getByRole('link', { name: 'Motor page' }).tap();
    await expect(page).toHaveURL(/\/motors\/[^/]+\/[^/]+\/$/);
  });

  test('a tap opens the nearest motor within reach', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'needs a touch screen');
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const popover = page.locator('.popover');

    // below a point, on nothing that is drawn for it
    const point = page.locator('#impulseAvgThrust g.motor-point').first();
    await point.scrollIntoViewIfNeeded();
    const circle = (await point.locator('circle').first().boundingBox())!;
    const x = circle.x + circle.width / 2, bottom = circle.y + circle.height;
    await page.touchscreen.tap(x, bottom + 15);
    await expect(popover).toHaveCount(1);
    // again closes it, as does a tap on the graph that is out of reach of any motor
    await page.touchscreen.tap(x, bottom + 15);
    await expect(popover).toHaveCount(0);
    await page.touchscreen.tap(x, bottom + 15);
    await expect(popover).toHaveCount(1);
    const graph = (await page.locator('#impulseAvgThrust').boundingBox())!;
    await page.touchscreen.tap(graph.x + 4, graph.y + 4);
    await expect(popover).toHaveCount(0);

    // beside the line of each thrust curve, a few pixels off the middle of its longest segment
    for (const curve of await page.locator('#thrustCurve g.motor-curve:has(polyline)').all()) {
      await curve.scrollIntoViewIfNeeded();
      const beside = await curve.locator('polyline').last().evaluate((line: SVGPolylineElement) => {
        const points = Array.from(line.points, p => p.matrixTransform(line.getScreenCTM()!));
        const [a, b] = points.slice(1).map((p, i) => [points[i], p])
          .sort(([a, b], [c, d]) => Math.hypot(d.x - c.x, d.y - c.y) - Math.hypot(b.x - a.x, b.y - a.y))[0];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        return { x: (a.x + b.x) / 2 + 6 * (b.y - a.y) / length, y: (a.y + b.y) / 2 - 6 * (b.x - a.x) / length };
      });
      await page.touchscreen.tap(beside.x, beside.y);
      const id = (await curve.getAttribute('id'))!.replace(/^.*-/, '');
      await expect(popover).toHaveCount(1);
      await expect(page.locator(`.motor-point-${id}`).first()).toHaveCSS('opacity', '1');
      await expect(page.locator(`.motor-point:not(.motor-point-${id})`).first()).toHaveCSS('opacity', '0.35');
      await page.getByRole('heading', { level: 1 }).tap();
      await expect(popover).toHaveCount(0);
    }
  });

  test('the mouse opens the nearest motor in a thinner band', async ({ page, isMobile }) => {
    test.skip(isMobile, 'phones have no pointer to hover with');
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const popover = page.locator('.popover');
    const point = page.locator('#impulseAvgThrust g.motor-point').first();
    await point.scrollIntoViewIfNeeded();
    const circle = (await point.locator('circle').first().boundingBox())!;
    const x = circle.x + circle.width / 2, bottom = circle.y + circle.height;

    // out of reach, though a tap would not be
    await page.mouse.move(x, bottom + 18);
    await page.waitForTimeout(200);
    await expect(popover).toHaveCount(0);
    await page.mouse.move(x, bottom + 7);
    await expect(popover).toHaveCount(1);
    await expect(popover.locator('small')).toHaveText('click point for motor page');
    await page.mouse.move(x, bottom + 18);
    await expect(popover).toHaveCount(0);

    // a click there goes to the same motor
    await page.mouse.move(x, bottom + 7);
    const name = await popover.locator('.popover-title').innerText();
    await page.mouse.click(x, bottom + 7);
    await expect(page).toHaveTitle(new RegExp(name));
    await expect(page).toHaveURL(/\/motors\/[^/]+\/[^/]+\/$/);
  });

  test('fits on a phone turned sideways', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'needs a touch screen');
    await page.setViewportSize({ width: 863, height: 360 });
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const label = page.locator('#impulseAvgThrust g.motor-point text').first();
    await expect(label).toBeVisible();
    // the middle of the window has the least room above and below
    await label.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().top - window.innerHeight / 2));
    await label.tap();
    await expect(page.locator('.popover')).toBeInViewport({ ratio: 0.99 });
  });

  test('is next to the motor on a scrolled page', async ({ page, isMobile }) => {
    test.skip(isMobile, 'phones have no pointer to hover with');
    await page.setViewportSize({ width: 1233, height: 600 });
    await page.goto(`/motors/compare.html?${G75JandC6}`);
    const point = page.locator('#impulseAvgThrust g.motor-point').first();
    await expect(point).toBeVisible();
    // the middle of the window, clear of the bars at the top and bottom, so nothing limits where the popover goes
    await point.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().top - window.innerHeight / 2));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    // what is drawn for the motor, since the middle of the group can be empty
    await point.locator('> *').first().hover();
    const popover = page.locator('.popover');
    await expect(popover).toBeVisible();
    const middle = async (locator: typeof point) => {
      const box = (await locator.boundingBox())!;
      return box.y + box.height / 2;
    };
    expect(Math.abs(await middle(popover) - await middle(point))).toBeLessThan(20);
  });
});

test.describe('updates', () => {
  test('motors are sorted by date, newest first', async ({ page }) => {
    await page.goto('/motors/updates.html');
    const updated = await page.locator('#motors tbody td:last-child').allInnerTexts();
    const dates = updated.map(text => Date.parse(text));
    expect(new Set(dates).size, 'different dates').toBeGreaterThan(1);
    expect(dates).toEqual(dates.toSorted((a, b) => b - a));
  });
});

test.describe('recent', () => {
  test('compare and merge recently viewed motors', async ({ page }) => {
    await viewMotors(page, 'Estes/C6', 'AeroTech/F25W', 'AeroTech/G75J');
    await expect(page).toHaveTitle(/Recent[^•]* • ThrustCurve/);
    const list = page.locator('#recent-list');
    const all = list.locator('thead input[type="checkbox"]');
    const select = (designation: string) =>
      list.locator('tbody tr', { hasText: designation }).locator('input[name="motors"]');
    const compare = page.getByRole('button', { name: /^Compare( Selected Motors)?$/ });
    const merge = page.getByRole('button', { name: /^Merge( Selected Motors)?$/ });
    await expect(list.locator('tbody tr')).toHaveCount(3);
    // on one line, even on upright phones
    expect((await merge.boundingBox())!.y).toBe((await compare.boundingBox())!.y);
    await expect(compare).toBeDisabled();
    await expect(merge).toBeDisabled();

    await all.check();
    await expect(list.locator('tbody input:checked')).toHaveCount(3);
    await select('G75J').uncheck();
    await expect(all).not.toBeChecked();
    await select('F25W').uncheck();
    await expect(compare).toBeDisabled();
    await expect(merge).toBeEnabled();

    await select('F25W').check();
    await compare.click();
    await expect(page).toHaveTitle(/Compare Motors • ThrustCurve/);
    await expect(page.locator('#motor-details tbody tr')).toHaveCount(2);

    await page.goto('/motors/recent.html');
    await select('C6').check();
    await select('F25W').check();
    await merge.click();
    await expect(page).toHaveTitle(/Merge Motors • ThrustCurve/);
    await expect(page.locator('form[name="merge"] tbody tr')).toHaveCount(2);
  });

  test('choose recently viewed motors by class', async ({ page }) => {
    await viewMotors(page, 'Estes/C6', 'AeroTech/F12J', 'AeroTech/F22J', 'AeroTech/F25W');
    const rows = page.locator('#recent-list tbody tr');
    await rows.filter({ hasText: 'C6' }).locator('input').check();
    await page.getByRole('link', { name: 'F motors (3)' }).click();
    await expect(page.locator('#recent-list tbody input:checked')).toHaveCount(3);
    await expect(rows.filter({ hasText: 'C6' }).locator('input')).not.toBeChecked();
    await expect(page.locator('#recent-list thead input')).toBeChecked({ indeterminate: true });
    await expect(page.getByRole('button', { name: /^Compare( Selected Motors)?$/ })).toBeEnabled();
  });
});

test.describe('guide', () => {
  test('motor guide with rocket dimensions', async ({ page }) => {
    await page.goto('/mystuff/logout.html');
    await expect(page).toHaveTitle(/Rocket Motor Data • ThrustCurve/);

    await page.getByRole('link', { name: 'Match a Rocket' }).first().click();
    const guideForm = page.locator('form[name="guide"]');
    await guideForm.locator('input[name="bodyDiameter"]').fill('1');
    await guideForm.locator('select[name="bodyDiameterUnit"]').selectOption({ label: 'inches' });
    await guideForm.locator('input[name="weight"]').fill('3');
    await guideForm.locator('select[name="weightUnit"]').selectOption({ label: 'ounces' });
    await guideForm.locator('select[name="mmtDiameter"]').selectOption('24');
    await guideForm.locator('input[name="mmtLength"]').fill('80');
    await guideForm.locator('input[name="guideLength"]').fill('1');
    await guideForm.locator('select[name="guideLengthUnit"]').selectOption('meters');
    // without checking delays, enough motors work for the table to have a search box
    const conditions = page.locator('.more-toggle a');
    if (await conditions.isVisible())
      await conditions.click();
    await guideForm.locator('input[name="maxDeployVel"]').fill('');
    await guideForm.locator('button[type="submit"]').click();

    await expect(page.locator('.main > p').first()).toContainText(/motors fit[\s\S]*the rocket/);
    await expect(page.getByRole('link', { name: 'C11', exact: true })).toHaveText('C11');
    await expect(page.locator('.odd').first().locator('.manufacturer')).toHaveText('Estes');
    await expect(page.locator('.odd').first()).toContainText('10:1');
    await expectValues(page);

    await page.locator('.odd').first().locator('.fa').click();
    await expect(page.locator('.form-group').nth(2).locator('.form-control-static')).toContainText('good');
    await expect(page.getByRole('link', { name: 'Estes C11' })).toHaveText('Estes C11');
    await expect(page.locator('.form-group').nth(1).locator('.form-control-static')).toContainText('24 mm MMT');
    await expectValues(page);

    await page.getByRole('link', { name: 'complete results' }).click();
    await expect(page).toHaveTitle(/Motor Guide Complete Results • ThrustCurve/);
    await expect(page.getByText('slow off guide').first()).toBeVisible();
    await expectValues(page);

    await page.getByRole('link', { name: 'summary results' }).click();
    await page.locator('#result-list_filter input').fill('F24');
    await expect(page.getByRole('link', { name: 'F24W', exact: true })).toHaveText('F24W');
    await expect(page.locator('.odd').locator('.manufacturer')).toContainText('AeroTech');
    await expect(page.locator('#result-list_info')).toContainText(/filtered from/);

    // F24W has a newer RASP file and an older RockSim file with different apogees;
    // the guide must fly the newest
    await page.locator('.odd').first().locator('.fa').click();
    await expect(page).toHaveTitle(/Motor Guide Run Details • ThrustCurve/);
    await expect(page.locator('.form-group').filter({ hasText: 'Max. Altitude' }).locator('.form-control-static'))
      .toHaveText('1,120 m');
    await page.goBack();

    await page.locator('#result-list_filter input').fill(' \n');
    await expect(page.getByRole('link', { name: 'E20W', exact: true })).toHaveText('E20W');
  });

  test('summary is sorted by altitude, with or without a diameter column', async ({ page }) => {
    for (const { adapter, columns } of [{ adapter: true, columns: 1 }, { adapter: false, columns: 0 }]) {
      await page.goto(`/motors/guide.html?rocket=${Samples.Versatile}`);
      await page.locator('input[name="adapters"][value="0"]').setChecked(adapter);
      await page.locator('form[name="guide"] button[type="submit"]').click();
      await expect(page.locator('#result-list tbody tr').nth(1)).toBeVisible();
      await expect(page.locator('#result-list th', { hasText: 'Diam.' })).toHaveCount(columns);
      await expect(page.locator('#result-list th', { hasText: 'Apogee' })).toHaveClass(/sorting_asc/);
      await expectValues(page);
    }
  });

  test('saved rockets come before the one-time form', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await page.goto('/motors/guide.html');
    const oneTime = page.locator('form[name="guide"]');
    await expect(oneTime).toBeHidden();
    await page.getByRole('button', { name: 'enter one without saving it' }).click();
    await expect(oneTime).toBeVisible();

    const saved = page.locator('form[name="my-rockets"]');
    await saved.locator('select[name="rocket"]').selectOption(Samples.Versatile);
    await saved.getByText('Limit to favorite motors').click();
    await saved.getByRole('button', { name: 'More Options' }).click();
    await expect(page.locator('h1')).toHaveText('Versatile');
    await expect(page.locator('input[name="favoriteMotors"]')).toBeChecked();
    await expect(page.locator('input[name="allMotors"]')).not.toBeChecked();
  });

  test('contributor pages show only public rockets', async ({ page }) => {
    const fred = `/contributors/${Samples.Fred}`;
    await page.goto(`${fred}/rockets/${Samples.AlphaIII}`);
    await expect(page.locator('h1')).toHaveText('Alpha III');
    await page.goto(`${fred}/rockets/${Samples.SecretProject}`);
    await expect(page).toHaveURL(/\/contributors\/$/);
    await page.goto(`${fred}/`);
    await expect(page.locator('.main')).toContainText('Alpha III');
    await expect(page.locator('.main')).not.toContainText('Secret Project');
  });

  test('only their owner can run private rockets', async ({ page, newEmail }) => {
    const expectRun = async (who: string, runs: boolean) => {
      for (const choices of ['', 'default']) {
        const response = await page.request.post('/motors/guide.html', { form: { rocket: Samples.SecretProject, choices } });
        expect(new URL(response.url()).pathname, `${who}, choices "${choices}"`)
          .toMatch(runs ? /\/summary\.html$/ : /^\/motors\/guide\.html$/);
        expect((await response.text()).includes('Secret Project'), `${who} sees its name`).toBe(runs);
      }
    };
    await expectRun('a visitor', false);
    // registering also logs in
    await registerAccount(page.request, await newEmail('zz.e2e.private'), 'human');
    await expectRun('another user', false);
    await page.goto('/mystuff/logout.html');
    await login(page, 'flier.fred@gmail.com');
    await expectRun('its owner', true);
  });

  test('submitting a saved rocket leaves out ignored manufacturers that are out of production', async ({ page, newEmail }) => {
    const email = await newEmail('zz.e2e.oop');
    await registerAccount(page.request, email, 'human');
    // long enough for motors by Kosdon, which is out of production, and some that are not
    const rocket = await addRocket(email, 29, 250);
    /** Manufacturers in the links to motors, since the table only shows some rows at a time. */
    const manufacturers = async () => {
      const response = await page.request.post('/motors/guide.html', { form: { rocket, choices: 'default', allMotors: 'on' } });
      const html = await (await page.request.get(guideResultsPath(response.url(), 'complete.html'))).text();
      return [...html.matchAll(/<td class="designation"><a href="\/motors\/([^/]+)\//g)].map(match => match[1]);
    };
    expect(await manufacturers()).toContain('Kosdon');
    await ignoreManufacturers(email, ['Kosdon']);
    const others = await manufacturers();
    expect(others).toContain('AeroTech');
    expect(others).not.toContain('Kosdon');
  });

  test('the launch conditions start out valid in every velocity unit', async ({ page, newEmail }) => {
    await registerAccount(page.request, await newEmail('zz.e2e.velocity'), 'human');
    for (const [velocityUnit, stable, deploy] of [['m/s', '15', '20'], ['kph', '54', '72'], ['ft/s', '50', '65'], ['mph', '34', '45']]) {
      const saved = await page.request.post('/mystuff/preferences.html', { form: { velocityUnit, tablePageLen: '50' } });
      expect(saved.ok()).toBe(true);
      await page.goto('/motors/guide.html');
      for (const [name, value] of [['stableVel', stable], ['maxDeployVel', deploy]]) {
        const input = page.locator(`input[name="${name}"]`);
        await expect(input, `${name} in ${velocityUnit}`).toHaveValue(value);
        expect(await input.evaluate((field: HTMLInputElement) => field.validationMessage), `${name} in ${velocityUnit}`).toBe('');
      }
    }
  });

  test('delays are checked unless the rocket has electronic deployment', async ({ page, newEmail }) => {
    const email = await newEmail('zz.e2e.deploy');
    await registerAccount(page.request, email, 'human');
    // big enough for motors that are only sold plugged
    const rocket = await addRocket(email, 38, 300);
    const delayHeading = page.locator('#result-list th', { hasText: 'Delay' });
    const csvOf = async () => (await page.request.get(guideResultsPath(page.url(), 'spreadsheet.csv'))).text();
    const maxVelocity = page.locator('input[name="maxDeployVel"]');

    await page.goto(`/motors/guide.html?rocket=${rocket}`);
    await expect(maxVelocity).toHaveValue('20');
    await runGuide(page, rocket);
    await expect(delayHeading).toHaveCount(1);
    expect(await csvOf()).toContain('no ejection charge');
    expect((await csvOf()).split('\n')[0]).toMatch(/"Optimal Delay .*,"Delay .*,"Deploy /);

    // zero is not the same as blank, whether or not the browser checks it
    const zero = await page.request.post('/motors/guide.html', { form: { rocket, adapters: '-', maxDeployVel: '0', maxDeployVelUnit: 'm/s' } });
    expect(await zero.text()).toContain('Max deploy velocity must be more than zero');

    // the results lead to the setting
    await page.locator('.deploy-failed a').click();
    const setting = page.locator('input[name="electronicDeployment"]');
    await expect(setting).not.toBeChecked();
    await setting.check();
    await submitRocket(page);
    await expect(page.locator('.form-group', { hasText: 'Deployment' })).toContainText('electronic');

    await page.goto(`/motors/guide.html?rocket=${rocket}`);
    await expect(maxVelocity).toHaveValue('');
    await runGuide(page, rocket);
    await expect(page.locator('.deploy-failed')).toHaveCount(0);
    // the optimal delay is still there for a backup charge
    const optimal = page.locator('#result-list tbody td', { hasText: /^\d+\.\d\ss \(opt\)$/ });
    await expect(delayHeading).toHaveCount(1);
    await expect(optimal.first()).toBeVisible();
    await expectValues(page);
    const csv = await csvOf();
    expect(csv).not.toContain('ejec');
    expect(csv.split('\n')[0]).toMatch(/Optimal Delay/);
    expect(csv.split('\n')[0]).not.toMatch(/"Delay|"Deploy/);
    const details = (await page.locator('#result-list td.action a').first().getAttribute('href'))!;
    await page.goto(guideResultsPath(page.url(), 'complete.html'));
    await expect(optimal.first()).toBeVisible();
    await page.goto(details);
    await expect(page.locator('.form-group', { hasText: 'Optimal Delay' })).toContainText(/\d+\.\d\ss/);
    await expect(page.locator('label', { hasText: /^Delay$/ })).toHaveCount(0);

    // checking them anyway does not suggest the setting it already has
    const checked = await page.request.post('/motors/guide.html', { form: { rocket, adapters: '-', maxDeployVel: '20', maxDeployVelUnit: 'm/s' } });
    await page.goto(checked.url());
    await expect(page.locator('.deploy-failed')).toContainText('leave Max Deploy Velocity blank');
    await expect(page.locator('.deploy-failed a')).toHaveCount(0);

    // it can be turned off again
    await page.goto(`/mystuff/rocket/${rocket}/edit.html`);
    await expect(setting).toBeChecked();
    await setting.uncheck();
    await submitRocket(page);
    await expect(page.locator('.form-group', { hasText: 'Deployment' })).toHaveCount(0);
  });

  test.describe('submitting a saved rocket is the same as its options page without changes', () => {
    /** The motors in the summary results that are showing, with all their values. */
    const resultRows = async (page: Page) => {
      await page.waitForURL(/\/summary\.html/);
      const id = page.url().split('/').at(-2)!;
      const html = await (await page.request.get(page.url())).text();
      const rows = /<tbody>[^]*?<\/tbody>/.exec(html)?.[0].replaceAll(id, '');
      expect(rows).toContain('<tr');
      return rows!;
    };

    test('with an adapter', async ({ page }) => {
      await login(page, 'flier.fred@gmail.com');
      await page.goto('/motors/guide.html');
      const saved = page.locator('form[name="my-rockets"]');
      await saved.locator('select[name="rocket"]').selectOption(Samples.Versatile);
      await saved.getByRole('button', { name: 'Submit' }).click();
      const submitted = await resultRows(page);
      await runGuide(page, Samples.Versatile);
      expect(submitted).toBe(await resultRows(page));
    });

    test('with a manufacturer ignored', async ({ page, newEmail }) => {
      // an account of its own, since other tests use the preferences of the others
      await registerAccount(page.request, await newEmail('zz.e2e.ignore'), 'human');
      const submit = async () => {
        const response = await page.request.post('/motors/guide.html', { form: { rocket: Samples.AlphaIII, choices: 'default' } });
        await page.goto(response.url());
        return resultRows(page);
      };
      expect(await submit()).toContain('Estes');

      const form = new URLSearchParams([['chooseManufacturers', 'AeroTech'], ...['SU', 'reload', 'hybrid'].map(type => ['chooseTypes', type])]);
      // as a string, since "form" does not take repeated names
      const saved = await page.request.post('/mystuff/preferences.html',
        { data: form.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      expect(saved.url()).toContain('result=saved');
      const submitted = await submit();
      expect(submitted).not.toContain('Estes');
      await runGuide(page, Samples.AlphaIII);
      expect(submitted).toBe(await resultRows(page));
    });

    test('with everything that fits ignored', async ({ page, newEmail }) => {
      const email = await newEmail('zz.e2e.ignoreall');
      await registerAccount(page.request, email, 'human');
      await ignoreManufacturers(email, ['AeroTech', 'Estes']);
      const response = await page.request.post('/motors/guide.html', { form: { rocket: Samples.AlphaIII, choices: 'default' } });
      await page.goto(response.url());
      const submitted = await resultRows(page);
      expect(submitted).toContain('Estes');
      await runGuide(page, Samples.AlphaIII);
      expect(submitted).toBe(await resultRows(page));
    });
  });

  test('guide with saved rocket (requires test user)', async ({ page, isMobile }) => {
    await page.goto('/mystuff/logout.html');
    await expect(page).toHaveTitle(/Rocket Motor Data • ThrustCurve/);

    await page.getByRole('link', { name: 'Match a Rocket' }).first().click();
    const guideForm = page.locator('form[name="guide"]');
    await guideForm.locator('input[name="bodyDiameter"]').fill('1');
    await guideForm.locator('select[name="bodyDiameterUnit"]').selectOption({ label: 'inches' });
    await guideForm.locator('input[name="weight"]').fill('3');
    await guideForm.locator('select[name="weightUnit"]').selectOption({ label: 'ounces' });
    await guideForm.locator('select[name="mmtDiameter"]').selectOption('24');
    await guideForm.locator('input[name="mmtLength"]').fill('80');
    await guideForm.locator('input[name="guideLength"]').fill('1');
    await guideForm.locator('select[name="guideLengthUnit"]').selectOption('meters');
    await guideForm.locator('button[type="submit"]').click();

    await expect(page.getByRole('link', { name: 'complete results' }).first()).toBeVisible();

    await login(page, 'flier.fred@gmail.com');
    await page.getByRole('button', { name: /My Stuff/ }).click();
    await page.getByRole('link', { name: 'Rockets', exact: true }).click();
    await expect(page).toHaveTitle(/My Rockets • ThrustCurve/);
    await expect(page.getByRole('link', { name: 'Alpha III' })).toHaveText('Alpha III');
    await expectValues(page);

    await page.getByRole('link', { name: 'Alpha III' }).click();
    await expect(page).toHaveTitle(/Alpha III • ThrustCurve/);
    await page.getByRole('link', { name: 'Match Rocket' }).click();
    await page.locator('button[type="submit"]').click();

    await expect(page).toHaveTitle(/Motor Guide Results • ThrustCurve/);
    await expect(page.locator('.main')).toContainText(/motors fit[\s\S]*Alpha III/);
    await expect(page.getByRole('link', { name: 'C6', exact: true })).toHaveText('C6');
    await expect(page.locator('#result-list tr').filter({ has: page.getByRole('link', { name: 'C6', exact: true }) }).locator('.manufacturer')).toHaveText('Estes');

    await page.getByRole('link', { name: 'C6', exact: true }).click();
    await expect(page).toHaveTitle(/Estes C6 • ThrustCurve/);
    await expect(page.getByRole('link', { name: 'Estes Industries' })).toHaveText('Estes Industries');
    await expect(page.locator('.form-group').nth(1).locator('.form-control-static')).toHaveText('C6');

    await page.goBack();
    await expect(page).toHaveTitle(/Motor Guide Results • ThrustCurve/);

    await page.getByRole('link', { name: 'complete results' }).click();
    await expect(page).toHaveTitle(/Motor Guide Complete Results • ThrustCurve/);
    await expect(page.getByRole('link', { name: 'Alpha III' }).first()).toHaveText('Alpha III');

    await page.locator('select[name="result-list_length"]').selectOption({ label: 'all' });
    await expect(page.locator('#result-list_info')).toContainText(/12 of 12 entries/);
    await expectValues(page);

    await page.getByRole('link', { name: 'D21T', exact: true }).click();
    await expect(page).toHaveTitle(/AeroTech D21T • ThrustCurve/);
    await page.goBack();

    await page.getByRole('link', { name: 'summary results' }).click();
    await expect(page.getByRole('link', { name: 'most extreme motors' })).toBeVisible();
    await page.getByRole('link', { name: 'most extreme motors' }).click();
    await expect(page).toHaveTitle(/Motor Guide Top Motors • ThrustCurve/);
    await expect(page.getByText(/most extreme results/)).toBeVisible();

    await page.getByRole('link', { name: 'summary results' }).click();
    await page.getByRole('link', { name: 'compare them on a plot' }).click();
    await expect(page).toHaveTitle(/Motor Guide Motor Plot • ThrustCurve/);
    await expect(page.locator('.chart a').first()).toBeVisible();

    await expect(page.locator('.graph-hint'))
      .toHaveText(`${isMobile ? 'Tap' : 'Point at'} a motor for its results.`, { useInnerText: true });

    // the last one is by the right edge, so its popover goes on the left; phones have no pointer to hover with
    const popover = page.locator('.popover');
    for (const point of [page.locator('svg.chart a').first(), page.locator('svg.chart a').last()]) {
      if (isMobile)
        await point.locator('text').tap();
      else
        await point.locator('text').hover();
      await expect(popover.locator('.popover-title')).toHaveText(/^(Estes|AeroTech) \S+$/);
      await expect(popover.locator('th')).toHaveText(['Altitude:', 'Velocity:', 'Acceleration:', 'Impulse:',
        'Apogee Time:', 'Thrust:Weight:', 'Guide Velocity:', 'Burn Time:', 'Coast Time:']);
      await expect(popover.locator('td').first()).toHaveText(/\d\s(ft|m)$/);
      await expect(popover).toBeInViewport({ ratio: 0.99 });
      if (isMobile)
        await page.getByRole('heading', { level: 1 }).tap();
      else
        await page.mouse.move(0, 0);
      await expect(popover).toHaveCount(0);
    }

    const legends = page.locator('svg.chart > text', { hasText: /^(Altitude|Velocity|Burn Time)/ });
    // in the user's units
    await expect(legends).toHaveText([/^Velocity \((ft\/s|mph)\)$/, 'Altitude (ft)']);
    await page.getByLabel('Horizontal (X)').selectOption('Burn Time');
    await expect(legends).toHaveText(['Burn Time (s)', 'Altitude (ft)']);
    await page.getByRole('button', { name: 'swap axes' }).click();
    await expect(legends).toHaveText(['Altitude (ft)', 'Burn Time (s)']);
    await expect(page.getByLabel('Vertical (Y)')).toHaveValue('Burn Time');
    await expect(page.getByLabel('Horizontal (X)')).toHaveValue('Altitude');
    // a new plot has popovers too
    const newPoint = page.locator('svg.chart a text').first();
    if (isMobile) {
      await newPoint.tap();
      await expect(popover.locator('th')).toHaveCount(9);
      await popover.getByRole('link', { name: 'Run details' }).tap();
    } else {
      await newPoint.hover();
      await expect(popover.locator('th')).toHaveCount(9);
      await page.mouse.move(0, 0);
      // beside the point, not on it
      const circle = (await page.locator('svg.chart a').first().locator('circle').first().boundingBox())!;
      await page.mouse.move(circle.x + circle.width / 2, circle.y - 5);
      await expect(popover.locator('th')).toHaveCount(9);
      await page.mouse.click(circle.x + circle.width / 2, circle.y - 5);
    }
    await expect(page).toHaveTitle(/Motor Guide Run Details • ThrustCurve/);
    await expect(page.locator('div[role="form"] a[href*="/motors/"]')).toBeVisible();
  });
});

test.describe('browser', () => {
  test('motor browser navigation', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Browse by Type' }).first().click();
    await expect(page).toHaveTitle(/Motor Browser • ThrustCurve/);

    await page.getByRole('link', { name: 'Mid Power' }).click();
    await expect(page).toHaveTitle(/Motor Browser • ThrustCurve/);
    await expect(page.locator('.trail .current')).toContainText(/mid-power/);

    const lists = page.locator('.lists');
    await expect(lists.getByRole('link', { name: 'E', exact: true })).toHaveText('E');
    await expect(lists.getByRole('link', { name: 'F', exact: true })).toHaveText('F');
    await expect(lists.getByRole('link', { name: 'G', exact: true })).toHaveText('G');

    await lists.getByRole('link', { name: 'F', exact: true }).click();
    await expect(page.locator('.trail .current')).toContainText(/F class/);

    await expect(page.getByRole('link', { name: '24mm' }).or(page.getByRole('link', { name: '24 mm' })).first()).toBeVisible();
    await expect(page.getByRole('link', { name: '29mm' }).or(page.getByRole('link', { name: '29 mm' })).first()).toBeVisible();
    await expect(page.getByRole('link', { name: '32mm' }).or(page.getByRole('link', { name: '32 mm' })).first()).toBeVisible();

    await lists.getByRole('link', { name: 'Blackjack', exact: true }).click();
    await expect(page.locator('.trail .current')).toContainText('Blackjack');

    await expect(page.getByRole('link', { name: 'F12J' })).toHaveText('F12J');
    await expect(page.getByRole('link', { name: 'F22J' })).toHaveText('F22J');
    await expect(page.getByRole('link', { name: 'F16-RCJ' })).toHaveText('F16-RCJ');
    await expect(page.locator('#motor-list .odd').first().locator('td').nth(1)).toHaveText('AeroTech');
    await expectValues(page);

    await page.getByRole('link', { name: 'F22J' }).click();
    await expect(page).toHaveTitle(/AeroTech F22J • ThrustCurve/);
    await page.goBack();

    await page.locator('a[href*="burnTime=6"]').click();
    await expect(page.locator('.trail .current')).toContainText(/6\s*s burn time/);

    await page.getByRole('link', { name: 'F class' }).click();
    await expect(page.locator('.trail .current')).toContainText(/F class/);

    await page.locator('a[href*="burnTime=3"]').click();
    await expect(page.locator('.trail .current')).toContainText(/3\s*s burn time/);
    await expect(page.getByRole('heading', { name: 'Matching Motors' })).toHaveText('Matching Motors');
    await expect(page.getByRole('link', { name: 'F25W' })).toHaveText('F25W');
    await expectValues(page);

    await page.getByRole('link', { name: 'F25W' }).click();
    await expect(page).toHaveTitle(/AeroTech F25W • ThrustCurve/);
    await page.goBack();

    await page.locator('#select-all').check();
    await page.locator('#compare').click();
    await expect(page).toHaveTitle(/Compare Motors • ThrustCurve/);
    await expect(page.locator('.main > p').first()).toContainText(/You selected 5\s+F impulse\s+motors\s+for comparison/);

    await page.goBack();
    await expect(page).toHaveTitle(/Motor Browser • ThrustCurve/);
    await expect(page.locator('.trail .current')).toContainText(/3\s*s burn time/);
  });

  test('select all chooses every motor and keeps the sort order', async ({ page }) => {
    // more motors than fit on one page of other tables
    await page.goto('/motors/browser.html?class=E');
    const rows = page.locator('#motor-list tbody tr');
    const count = await rows.count();
    expect(count).toBeGreaterThan(10);

    const diameter = page.locator('#motor-list th', { hasText: 'Diam' });
    await diameter.click();
    await expect(diameter).toHaveClass(/sorting_asc/);
    await page.locator('#select-all').check();
    await expect(diameter).toHaveClass(/sorting_asc/);

    await page.locator('#compare').click();
    await expect(page).toHaveTitle(/Compare Motors • ThrustCurve/);
    await expect(page.locator('#motor-details tbody tr')).toHaveCount(count);
  });
});

async function expectDesignDownload(page: Page, fileName: string) {
  const href = await page.getByRole('link', { name: fileName }).getAttribute('href');
  const response = await page.request.get(href!);
  expect(response.ok()).toBeTruthy();
  expect(response.headers()['content-disposition']).toContain(fileName);
  expect(await response.text()).toContain('<openrocket');
}

// The OpenRocket sample that states no dry weight. The mount is a two-motor cluster.
function openRocketPartial(name: string) {
  return [
    '<openrocket version="1.10"><rocket>',
    `<name>${name}</name>`,
    '<subcomponents><stage><name>Sustainer</name><subcomponents>',
    '<nosecone><finish>normal</finish><aftradius>0.0124</aftradius></nosecone>',
    '<bodytube><outerradius>0.0124</outerradius>',
    '<subcomponents><innertube><length>0.07</length><outerradius>0.0095</outerradius><thickness>0.0005</thickness>',
    '<clusterconfiguration>double</clusterconfiguration>',
    '<motormount><overhang>0.003</overhang></motormount>',
    '</innertube></subcomponents></bodytube>',
    '</subcomponents></stage></subcomponents></rocket>',
    '<simulations><simulation><conditions><launchrodlength>0.9144</launchrodlength></conditions></simulation></simulations>',
    '</openrocket>',
  ].join('');
}

// a rocket's own page, where saving a rocket lands (not its edit page)
const RocketPage = /\/mystuff\/rocket\/[0-9a-f]{24}\/(\?.*)?$/;

function labeledValue(page: Page, label: string) {
  return page.locator('.form-group', { has: page.locator('label', { hasText: new RegExp(`^${label}$`) }) })
             .locator('.form-control-static');
}

/**
 * Submit the rocket form once its comments editor has loaded. The editor is taller than the field it
 * replaces, so it moves the button down, and a click sent just before that misses.
 */
async function submitRocket(page: Page) {
  await editorReady(page);
  await page.locator('form[name="edit-rocket"] button[type="submit"]').click();
}

/** Delete the rocket whose page is open, and check that it is no longer listed. */
async function deleteRocket(page: Page, name: string) {
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('link', { name: 'delete it entirely' }).click();
  // also waits for the whole page, since the rocket is not listed in part of one either
  await page.waitForURL(/\/mystuff\/rockets\.html\?result=deleted/);
  await expect(page).toHaveTitle(/My Rockets • ThrustCurve/);
  await expect(page.getByRole('link', { name })).toHaveCount(0);
}

test.describe('mystuff', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
  });

  test('add and remove favorite motor', async ({ page }) => {
    const { path, designation } = perProject({
      chromium: { path: '/motors/Estes/C6/', designation: 'C6' },
      webkit: { path: '/motors/AeroTech/F25W/', designation: 'F25W' },
      'mobile-chrome': { path: '/motors/AeroTech/I161W/', designation: 'I161W' },
      'mobile-safari': { path: '/motors/AeroTech/J350W/', designation: 'J350W' },
    });
    const favorites = page.locator('#favorite-list');
    try {
      await page.goto(path);
      await page.locator('a.favorite[title="add favorite"]').click();
      await expect(page).toHaveTitle(/Favorite Motors • ThrustCurve/);
      await expect(favorites.getByRole('link', { name: designation, exact: true })).toBeVisible();

      await Promise.all([
        page.waitForResponse(/\/mystuff\/removefavorite\.html/),
        favorites.locator('tr', { has: page.getByRole('link', { name: designation, exact: true }) })
                 .locator('a.favorite[title="remove favorite"]').click(),
      ]);
      // the link returns to this same page, so load it again to be sure this is not the old one, or only part of the new one
      await page.goto('/mystuff/favorites.html');
      await expect(page).toHaveTitle(/Favorite Motors • ThrustCurve/);
      await expect(favorites.getByRole('link', { name: designation, exact: true })).toHaveCount(0);
    } finally {
      await page.goto(path);
      const remove = page.locator('a.favorite[title="remove favorite"]');
      if (await remove.count() > 0)
        await remove.click();
    }
  });

  test('motor details use saved in/oz preferences', async ({ page }) => {
    // Fred has defaultUnits in/oz in the test DB. Site defaults are mm/g.
    await page.goto('/mystuff/logout.html');
    await page.goto('/motors/Estes/C6/');
    await expect(labeledValue(page, 'Diameter')).toHaveText(/18\s*mm/);
    await expect(labeledValue(page, 'Length')).toHaveText(/70\s*mm/);
    await expect(labeledValue(page, 'Prop. Weight')).toHaveText(/11\s*g/);

    await login(page, 'flier.fred@gmail.com');

    await page.goto('/mystuff/preferences.html');
    await expect(page).toHaveTitle(/Preferences • ThrustCurve/);
    const prefs = page.locator('form[name="prefs"]');
    await expect(prefs.locator('select[name="defaultUnits"]')).toHaveValue('in/oz');
    await expect(prefs.locator('select[name="lengthUnit"]')).toHaveValue('in');
    await expect(prefs.locator('select[name="massUnit"]')).toHaveValue('oz');
    await expect(prefs.locator('select[name="volumeUnit"]')).toHaveValue('in³');

    await page.goto('/motors/Estes/C6/');
    await expect(labeledValue(page, 'Diameter')).toHaveText(/18\s*mm/);
    await expect(labeledValue(page, 'Length')).toHaveText(/2\.76\s*in/);
    await expect(labeledValue(page, 'Prop. Weight')).toHaveText(/0\.38\s*oz/);

    await page.goto('/mystuff/rocket/new/edit.html');
    const form = page.locator('form[name="edit-rocket"]');
    await expect(form.locator('select[name="bodyDiameterUnit"]')).toHaveValue('in');
    await expect(form.locator('select[name="weightUnit"]')).toHaveValue('oz');
  });

  test('delete account page explains what is kept', async ({ page }) => {
    await page.goto('/mystuff/profile.html');
    await page.getByRole('link', { name: 'delete this account' }).click();
    await expect(page).toHaveTitle(/Delete Account • ThrustCurve/);
    await expect(page.getByText('Deleted User', { exact: true })).toBeVisible();
    await expect(page.getByText(/rockets will be deleted/)).toBeVisible();
    await expect(page.locator('form[name="delete"] input[name="password"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete My Account' })).toBeVisible();
  });

  test('create and delete rocket', async ({ page }) => {
    const name = projectName('rocket');
    let rocketUrl: string | undefined;
    try {
      await page.goto('/mystuff/rocket/new/edit.html');
      await expect(page).toHaveTitle(/Add Rocket • ThrustCurve/);
      const form = page.locator('form[name="edit-rocket"]');
      await form.locator('input[name="name"]').fill(name);
      await form.locator('input[name="public"]').uncheck();
      await form.locator('input[name="bodyDiameter"]').fill('1');
      await form.locator('select[name="bodyDiameterUnit"]').selectOption('in');
      await form.locator('input[name="weight"]').fill('3');
      await form.locator('select[name="weightUnit"]').selectOption('oz');
      await form.locator('select[name="mmtDiameter"]').selectOption('24');
      await form.locator('input[name="mmtLength"]').fill('80');
      await form.locator('select[name="mmtLengthUnit"]').selectOption('mm');
      await form.locator('input[name="bodyLength"]').fill('30');
      await form.locator('select[name="bodyLengthUnit"]').selectOption('in');
      await form.locator('input[name="cg"]').fill('20');
      await form.locator('select[name="cgUnit"]').selectOption('in');
      await form.locator('input[name="cp"]').fill('20.5');
      await form.locator('select[name="cpUnit"]').selectOption('in');
      await submitRocket(page);

      await expect(page).toHaveTitle(new RegExp(`${name} • ThrustCurve`));
      rocketUrl = page.url();
      // CP half an inch behind the CG on a 1 in body, and the guide can check stability
      await expect(page.locator('.form-group', { hasText: 'Stability (dry)' })).toContainText('0.50');
      await expect(page.locator('.stability-missing')).toHaveCount(0);

      // any motor leaves it less than a caliber stable, so the guide fails them all as unstable
      await page.getByRole('link', { name: 'Match Rocket' }).click();
      await page.locator('button[type="submit"]').click();
      await expect(page).toHaveTitle(/Motor Guide Results • ThrustCurve/);
      await page.getByRole('link', { name: 'complete results' }).click();
      await expect(page).toHaveTitle(/Motor Guide Complete Results • ThrustCurve/);
      await expect(page.locator('#result-list tbody tr').first()).toContainText('unstable');
      await expect(page.locator('#result-list tbody td', { hasText: /^good$/ })).toHaveCount(0);
      await page.goto(rocketUrl);

      // CG and CP are optional; clearing the CP drops the margin and asks for it
      await page.getByRole('link', { name: 'Edit this rocket' }).click();
      await expect(form.locator('input[name="cg"]')).toHaveValue('20');
      await form.locator('input[name="cp"]').fill('');
      await submitRocket(page);
      await expect(page).toHaveTitle(new RegExp(`${name} • ThrustCurve`));
      await expect(page.locator('.form-group', { hasText: 'CG (dry)' })).toBeVisible();
      await expect(page.locator('.form-group', { hasText: 'Stability (dry)' })).toHaveCount(0);
      await expect(page.locator('.stability-missing')).toContainText('Enter its CP');

      await deleteRocket(page, name);
      rocketUrl = undefined;
    } finally {
      if (rocketUrl)
        await page.goto(rocketUrl.replace(/\/?$/, '/delete.html'));
    }
  });

  test('copy rocket keeps its adapters', async ({ page }) => {
    const name = projectName('copy');
    let rocketUrl: string | undefined;
    try {
      // Versatile is a public rocket with a 24mm mount and an 18mm adapter
      await page.goto(`/mystuff/rocket/${Samples.Versatile}/copy.html`);
      await expect(page).toHaveTitle(/Copy Rocket • ThrustCurve/);
      const form = page.locator('form[name="edit-rocket"]');
      await form.locator('input[name="name"]').fill(name);
      await form.locator('input[name="public"]').uncheck();
      await submitRocket(page);

      await expect(page).toHaveTitle(new RegExp(`${name} • ThrustCurve`));
      rocketUrl = page.url();
      await expect(labeledValue(page, 'MMT Diameter')).toHaveText(/24\s*mm/);
      await expect(labeledValue(page, 'Adapters')).toHaveText(/18\s*mm/);

      await deleteRocket(page, name);
      rocketUrl = undefined;
    } finally {
      if (rocketUrl)
        await page.goto(new URL('delete.html', rocketUrl).toString());
    }
  });

  test('staged and clustered rockets have icons after their names', async ({ page }) => {
    await page.goto('/mystuff/rockets.html');
    const nameOf = (name: string) => page.locator('#rocket-list td.rocket-name', { has: page.getByRole('link', { name }) });
    await expect(nameOf('Secret Project').locator('.rocket-type')).toHaveAttribute('title', 'cluster of 3');
    await expect(nameOf('Secret Project').locator('svg')).toBeVisible();
    await expect(nameOf('Estes Cobra').locator('.rocket-type')).toHaveAttribute('title', 'cluster of 3');
    await expect(nameOf('Commanche 3').locator('.rocket-type')).toHaveAttribute('title', '3 stages');
    await expect(nameOf('Alpha III').locator('svg')).toHaveCount(0);

    await nameOf('Commanche 3').getByRole('link').click();
    await expect(page.locator('h1 svg')).toBeVisible();
    await expect(page.locator('h1')).toContainText('3 stages');
    await expect(page.locator('.alert-warning')).toContainText('This rocket is multi-stage, and');
  });

  test('a complete design file fills the form, saves, and keeps later mount edits', async ({ page }) => {
    const name = projectName('complete');
    const fileName = designFileName(name);
    let rocketUrl: string | undefined;
    try {
      await page.goto('/mystuff/rockets.html');
      await Promise.all([
        page.waitForResponse((response) =>
          response.url().includes('/mystuff/rockets.html') && response.request().method() === 'POST'),
        page.locator('#design-file').setInputFiles({
          name: fileName,
          mimeType: 'application/xml',
          buffer: Buffer.from(openRocketComplete(name)),
        }),
      ]);

      await expect(page).toHaveTitle(/Add Rocket • ThrustCurve/);
      await expect(page.locator('.alert-info')).toContainText(`Values were loaded from ${fileName}`);
      await expect(page.locator('.alert-info', { hasText: 'did not include' })).toHaveCount(0);
      await expect(page.locator('#design-file')).toBeHidden();
      const form = page.locator('form[name="edit-rocket"]');
      await expect(form.locator('input[name="name"]')).toHaveValue(name);
      await submitRocket(page);
      await page.waitForURL(RocketPage);

      await expect(page).toHaveTitle(new RegExp(`${name} • ThrustCurve`));
      rocketUrl = page.url();
      await expect(page.locator('.alert-warning')).toHaveCount(0);
      await expect(labeledValue(page, 'Body Diameter')).toHaveText(/1\.00\s*in/);
      await expect(labeledValue(page, 'Dry Weight')).toHaveText(/3\.0\s*oz/);
      await expect(labeledValue(page, 'Cluster')).toHaveText('single');
      await expect(page.getByRole('link', { name: fileName })).toBeVisible();
      await expectDesignDownload(page, fileName);

      // the mount came from the file's stages; an edit must survive the save
      await page.goto(rocketUrl.replace(/\/?(?:\?.*)?$/, '/edit.html'));
      await expect(page).toHaveTitle(/Edit Rocket • ThrustCurve/);
      await form.locator('input[name="mmtLength"]').fill('3');
      await form.locator('select[name="mmtLengthUnit"]').selectOption('in');
      await submitRocket(page);
      await expect(page).toHaveURL(/\?result=saved/);
      await expect(labeledValue(page, 'Max Motor Len')).toHaveText(/^3\.0*\s*in/);

      await deleteRocket(page, name);
      rocketUrl = undefined;
    } finally {
      if (rocketUrl)
        await page.goto(rocketUrl.replace(/\/?(?:\?.*)?$/, '/delete.html'));
    }
  });

  test('a design file missing dry weight asks for it, then saves', async ({ page }) => {
    // bin/www-test clears MMRSIM_API_KEY, so MMRocket Sim does not fill in the dry weight
    const name = projectName('partial');
    const fileName = designFileName(name);
    let rocketUrl: string | undefined;
    try {
      await page.goto('/mystuff/rockets.html');
      await Promise.all([
        page.waitForResponse((response) =>
          response.url().includes('/mystuff/rockets.html') && response.request().method() === 'POST'),
        page.locator('#design-file').setInputFiles({
          name: fileName,
          mimeType: 'application/xml',
          buffer: Buffer.from(openRocketPartial(name)),
        }),
      ]);

      await expect(page).toHaveTitle(/Add Rocket • ThrustCurve/);
      await expect(page.locator('.alert-info'))
        .toContainText('The design file did not include the dry weight. Enter it to save the rocket.');
      await expect(page.locator('p.form-control-static', { hasText: fileName })).toBeVisible();
      const form = page.locator('form[name="edit-rocket"]');
      await expect(form.locator('input[name="name"]')).toHaveValue(name);
      await expect(form.locator('input[name="weight"]')).toHaveValue('');
      const token = await form.locator('input[name="designImport"]').inputValue();
      expect(await isDesignHeld(token)).toBe(true);
      await form.locator('input[name="weight"]').fill('4');
      await submitRocket(page);
      await page.waitForURL(RocketPage);
      // the site does not wait for this before it responds
      await expect.poll(() => isDesignHeld(token), 'design file still held').toBe(false);

      await expect(page).toHaveTitle(new RegExp(`${name} • ThrustCurve`));
      rocketUrl = page.url();
      await expect(labeledValue(page, 'Dry Weight')).toHaveText(/4\.0\s*oz/);
      await expect(labeledValue(page, 'Cluster')).toHaveText('2');
      await expect(page.getByRole('link', { name: fileName })).toBeVisible();
      await expectDesignDownload(page, fileName);

      await deleteRocket(page, name);
      rocketUrl = undefined;
    } finally {
      if (rocketUrl)
        await page.goto(rocketUrl.replace(/\/?(?:\?.*)?$/, '/delete.html'));
    }
  });
});

test.describe('simfiles', () => {
  // Tests run in parallel, so each test in each browser has its own motor, or one
  // would count the other's file. None is 24mm, so the guide test's search does
  // not pick up these files.
  const motorFor = (which: 'warnings' | 'errors' | 'measured') => perProject({
    chromium: { warnings: '/motors/AeroTech/H123W/', errors: '/motors/AeroTech/H128W/', measured: '/motors/AeroTech/J275W/' },
    webkit: { warnings: '/motors/AeroTech/G61W/', errors: '/motors/AeroTech/H180W/', measured: '/motors/AeroTech/J90W/' },
    'mobile-chrome': { warnings: '/motors/AeroTech/I200W/', errors: '/motors/AeroTech/I211W/', measured: '/motors/AeroTech/J415W/' },
    'mobile-safari': { warnings: '/motors/AeroTech/I284W/', errors: '/motors/AeroTech/I285R/', measured: '/motors/AeroTech/J180T/' },
  })[which];
  const header = 'H123W 38 152 6-10 0.1 0.2 AT\n';
  const clean = header + '0.1 150\n1.0 120\n1.2 0';
  // out of order is a warning: the file is usable and can be fixed later
  const outOfOrder = header + '0.5 150\n0.4 140\n1.2 0';
  const outOfOrderWarning = 'Warning: time "0.4" at line 3 not after previous point';
  // a negative thrust is an error: the file cannot be used
  const badThrust = header + '0.1 -5\n1.2 0';
  const badThrustError = 'invalid thrust "-5" at line 2; expected Newtons';

  test.beforeEach(async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
  });

  async function fileCount(page: Page, motorUrl: string) {
    await page.goto(motorUrl);
    return page.locator('#simfile-list tbody tr').count();
  }

  async function contribute(page: Page, motorUrl: string, data: string, measuredDate = '') {
    await page.goto(motorUrl);
    await page.getByRole('link', { name: 'contribute it' }).click();
    await expect(page).toHaveTitle(/Contribute Data File • ThrustCurve/);
    const form = page.locator('form[name="edit-simfile"]');
    await form.locator('select[name="format"]').selectOption('RASP');
    await form.locator('select[name="dataSource"]').selectOption('user');
    await form.locator('textarea[name="data"]').fill(data);
    await form.locator('input[name="measuredDate"]').fill(measuredDate);
    await form.locator('button[type="submit"]').click();
  }

  async function saveData(page: Page, id: string, data: string) {
    await page.goto(`/simfiles/${id}/edit.html`);
    await page.locator('form[name="edit-simfile"] textarea[name="data"]').fill(data);
    await page.locator('form[name="edit-simfile"] button[type="submit"]').click();
  }

  function idFrom(url: string) {
    const m = /\/simfiles\/([0-9a-f]{24})\//.exec(url);
    expect(m).not.toBeNull();
    return m![1];
  }

  test('a data file with only warnings saves and shows them', async ({ page }) => {
    const motorUrl = motorFor('warnings');
    const before = await fileCount(page, motorUrl);
    let id: string | undefined;
    try {
      await contribute(page, motorUrl, outOfOrder);
      await page.waitForURL(/\/simfiles\/[0-9a-f]+\/edit\.html\?result=created/);
      id = idFrom(page.url());
      await expect(page.locator('.alert-success')).toContainText('New data file created');
      await expect(page.locator('ol.alert-warning li')).toHaveText([outOfOrderWarning]);
      await expect(page.locator('.alert-danger')).toHaveCount(0);

      await page.goto(`/simfiles/${id}/`);
      await expect(page.getByText('File is usable, but has some problems')).toBeVisible();
      await expect(page.getByText(outOfOrderWarning)).toBeVisible();
      expect(await fileCount(page, motorUrl)).toBe(before + 1);

      // fixing the order clears the warning
      await saveData(page, id, clean);
      await page.waitForURL(/result=saved/);
      await expect(page.locator('ol.alert-warning')).toHaveCount(0);
    } finally {
      if (id)
        await page.goto(`/simfiles/${id}/delete.html`);
    }
    expect(await fileCount(page, motorUrl)).toBe(before);
  });

  test('the measured date is optional, and the API returns it', async ({ page }) => {
    const motorUrl = motorFor('measured');
    const before = await fileCount(page, motorUrl);
    let id: string | undefined;
    try {
      await contribute(page, motorUrl, clean);
      await page.waitForURL(/result=created/);
      id = idFrom(page.url());

      const motorId = await page.locator('input[name="motorId"]').inputValue();
      const measured = page.locator('input[name="measuredDate"]');
      const apiFile = async () => {
        const response = await page.request.get(`/api/v1/download.json?motorId=${motorId}`);
        return (await response.json()).results.find((file: { simfileId: string }) => file.simfileId === id);
      };
      const save = async (date: string, result: string) => {
        await page.goto(`/simfiles/${id}/edit.html`);
        await measured.fill(date);
        await page.locator('form[name="edit-simfile"] button[type="submit"]').click();
        await page.waitForURL(new RegExp(`result=${result}`));
        await expect(measured).toHaveValue(date);
      };
      await expect(measured).toHaveValue('');
      expect((await apiFile()).uploadDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(await apiFile()).not.toHaveProperty('measuredDate');

      await save('2020-01-31', 'saved');
      await save('2020-01-31', 'unchanged');
      expect((await apiFile()).measuredDate).toBe('2020-01-31');
      const xml = await page.request.get(`/api/v1/download.xml?motor-id=${motorId}`);
      expect(await xml.text()).toContain('<measured-date>2020-01-31</measured-date>');
      await page.goto(`/simfiles/${id}/`);
      await expect(page.getByText('January 31, 2020')).toBeVisible();

      // posted, since WebKit finds a date input invalid once a script clears it, though not when typing does
      const cleared = await page.request.post(`/simfiles/${id}/edit.html`, { form: { measuredDate: '' } });
      expect(cleared.url()).toContain('result=saved');
      expect(await apiFile()).not.toHaveProperty('measuredDate');
    } finally {
      if (id)
        await page.goto(`/simfiles/${id}/delete.html`);
    }
    expect(await fileCount(page, motorUrl)).toBe(before);
  });

  test('a data file with errors is not saved, new or edited', async ({ page }) => {
    const motorUrl = motorFor('errors');
    const before = await fileCount(page, motorUrl);

    // a new file is refused and the form keeps what was entered
    await contribute(page, motorUrl, badThrust, '2020-01-31');
    await expect(page).toHaveTitle(/Contribute Data File • ThrustCurve/);
    await expect(page.locator('.alert-danger').first()).toContainText('Invalid simulator data; the file was not saved.');
    await expect(page.locator('ol.alert-danger li')).toHaveText([badThrustError]);
    await expect(page.locator('p.id')).toHaveCount(0);
    const form = page.locator('form[name="edit-simfile"]');
    await expect(form.locator('select[name="format"]')).toHaveValue('RASP');
    await expect(form.locator('textarea[name="data"]')).toHaveValue(badThrust);
    await expect(form.locator('input[name="measuredDate"]')).toHaveValue('2020-01-31');
    expect(await fileCount(page, motorUrl)).toBe(before);

    // an existing file keeps its data when an edit has errors
    let id: string | undefined;
    try {
      await contribute(page, motorUrl, clean);
      await page.waitForURL(/result=created/);
      id = idFrom(page.url());
      await expect(page.locator('ol.alert-warning, ol.alert-danger')).toHaveCount(0);

      await saveData(page, id, badThrust);
      await expect(page).toHaveTitle(/Edit Data File • ThrustCurve/);
      await expect(page.locator('.alert-danger').first()).toContainText('Invalid simulator data');
      await expect(page.locator('.alert-danger').first().getByRole('link', { name: 'view entry' }))
        .toHaveAttribute('href', `/simfiles/${id}/`);
      await expect(page.locator('ol.alert-danger li')).toHaveText([badThrustError]);

      await page.goto(`/simfiles/${id}/edit.html`);
      await expect(page.locator('form[name="edit-simfile"] textarea[name="data"]')).toHaveValue(clean);

      // while an edit with only warnings is saved
      await saveData(page, id, outOfOrder);
      await page.waitForURL(/result=saved/);
      await expect(page.locator('ol.alert-warning li')).toHaveText([outOfOrderWarning]);
    } finally {
      if (id)
        await page.goto(`/simfiles/${id}/delete.html`);
    }
    expect(await fileCount(page, motorUrl)).toBe(before);
  });
});

test.describe('admin', () => {
  test.skip(({ isMobile }) => isMobile, 'the Admin menu is only on larger screens');

  test.beforeEach(async ({ page }) => {
    await login(page, 'admin.adam@gmail.com');
  });

  test('delete account lookup rejects an unknown email', async ({ page }) => {
    await page.goto('/admin/contributors/delete.html');
    await expect(page).toHaveTitle(/Delete Account • ThrustCurve/);
    await page.locator('form[name="lookup"] input[name="email"]').fill('nobody-e2e@example.com');
    await page.getByRole('button', { name: 'Look Up' }).click();
    await expect(page.getByText('No account with that email address.')).toBeVisible();
  });

  test('certification org and docs pages', async ({ page }) => {
    await page.goto('/admin/certorgs/');
    await expect(page).toHaveTitle(/Certification Organizations • ThrustCurve/);
    await page.locator('#certorg-list').getByRole('link').first().click();
    await expect(page).toHaveTitle(/Edit Certification Org • ThrustCurve/);
    await expect(page.locator('.form-group', { has: page.locator('label[for="motors"]') })
                     .locator('.form-control-static')).toHaveText(/^\d[\d,]*$/);

    await page.goto('/admin/certdocs/');
    await expect(page).toHaveTitle(/Certification Docs • ThrustCurve/);
  });

  test('certification org is found by the ID in the URL alone', async ({ page }) => {
    await page.goto('/admin/certorgs/');
    await page.locator('#certorg-list').getByRole('link').first().click();
    const url = page.url();
    await page.locator('form[name="edit-certorg"] input[name="id"]').evaluate(input => input.remove());
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(url + '?result=unchanged');
    await expect(page.getByText('No changes to save.')).toBeVisible();
  });

  test('set, change and clear propellant colors', async ({ page }) => {
    // these propellants have no stored info, so clearing restores the original state
    const { mfr, propellant } = perProject({
      chromium: { mfr: 'Estes', propellant: 'composite' },
      webkit: { mfr: 'AeroTech', propellant: 'White Thunder' },
    });
    const row = () => page.locator('tr.entry')
      .filter({ has: page.locator('td').first().getByText(mfr, { exact: true }) })
      .filter({ has: page.getByRole('link', { name: propellant, exact: true }) });
    const flame = () => row().locator('input[name="flameColor"]');
    const save = () => row().locator('button[type="submit"]');

    try {
      await page.goto('/admin/propellants/');
      await expect(flame()).toHaveValue('');

      await flame().fill('e2e-red');
      await save().click();
      await expect(flame()).toHaveValue('e2e-red');

      await flame().fill('e2e-blue');
      await save().click();
      await expect(flame()).toHaveValue('e2e-blue');

      await flame().fill('');
      await save().click();
      await expect(flame()).toHaveValue('');
    } finally {
      await page.request.post('/admin/propellants/', { form: { manufacturer: mfr, name: propellant } });
    }
  });

  test('set and clear motor nozzle info', async ({ page }) => {
    // these motors have no nozzle info, so clearing restores the original state
    const designation = perProject({ chromium: 'D10W', webkit: 'E20W' });
    const detailsUrl = `/motors/AeroTech/${designation}/`;
    const editUrl = detailsUrl + 'edit.html';
    const form = page.locator('form[name="edit-motor"]');
    const detail = (label: string) => page.locator('.form-group', { has: page.locator('label', { hasText: label }) })
                                          .locator('.form-control-static');

    await page.goto(editUrl);
    const id = await form.locator('input[name="_id"]').inputValue();
    try {
      await expect(form.locator('input[name="nozzleType"]')).toHaveValue('');
      await expect(form.locator('input[name="nozzleThroatDiameter"]')).toHaveValue('');
      await expect(form.locator('input[name="nozzleExitDiameter"]')).toHaveValue('');
      await page.goto(detailsUrl);
      await expect(page.getByText('Nozzle Throat')).toHaveCount(0);
      await expect(page.getByText('Nozzle Exit')).toHaveCount(0);

      await page.goto(editUrl);
      await form.locator('input[name="nozzleType"]').fill('Medusa: center + 2 outer open');
      await form.locator('input[name="nozzleThroatDiameter"]').fill('2.54');
      await form.locator('input[name="nozzleExitDiameter"]').fill('4.78');
      await form.getByRole('button', { name: 'Submit' }).click();
      await page.waitForURL(/result=saved/);
      await expect(form.locator('input[name="nozzleThroatDiameter"]')).toHaveValue('2.54');
      await expect(form.locator('input[name="nozzleExitDiameter"]')).toHaveValue('4.78');

      await page.goto(detailsUrl);
      await expect(detail('Nozzle Type')).toHaveText('Medusa: center + 2 outer open');
      await expect(detail('Nozzle Throat')).toHaveText('2.54 mm');
      await expect(detail('Nozzle Exit')).toHaveText('4.78 mm');

      const search = await page.request.get(`/api/v1/search.json?manufacturer=AeroTech&designation=${designation}`);
      expect((await search.json()).results[0])
        .toMatchObject({ nozzleInfo: 'Medusa: center + 2 outer open', nozzleThroatDiameter: 2.54, nozzleExitDiameter: 4.78 });
      const legacy = await page.request.post('/servlets/search', {
        headers: { 'Content-Type': 'text/xml' },
        data: `<search-request><manufacturer>AeroTech</manufacturer><designation>${designation}</designation></search-request>`,
      });
      const legacyText = await legacy.text();
      expect(legacyText).toContain(`<designation>${designation}</designation>`);
      expect(legacyText).not.toContain('nozzle');

      await page.goto(editUrl);
      await form.locator('input[name="nozzleType"]').fill('');
      await form.locator('input[name="nozzleThroatDiameter"]').fill('');
      await form.locator('input[name="nozzleExitDiameter"]').fill('');
      await form.getByRole('button', { name: 'Submit' }).click();
      await page.waitForURL(/result=saved/);
      await page.goto(detailsUrl);
      await expect(page.getByText('Nozzle Type')).toHaveCount(0);
      await expect(page.getByText('Nozzle Throat')).toHaveCount(0);
      await expect(page.getByText('Nozzle Exit')).toHaveCount(0);
    } finally {
      await page.request.post(editUrl, { form: { _id: id, nozzleType: '', nozzleThroatDiameter: '', nozzleExitDiameter: '' } });
    }
  });

  test('a motor with unrounded values can be edited', async ({ page }) => {
    // the burn time was calculated, so it is stored as 2.66666666666667
    await page.goto('/motors/AeroTech/E15W/edit.html');
    const form = page.locator('form[name="edit-motor"]');
    await expect(form.locator('input[name="burnTime"]')).toHaveValue('2.667');
    await form.locator('input[name="burnTime"]').fill('2.66666666666667');
    expect(await form.evaluate((f: HTMLFormElement) => f.checkValidity())).toBe(true);
  });

  test('set and clear motor burnout weight and oxidizer volume', async ({ page }) => {
    // these motors have neither, so clearing restores the original state
    const designation = perProject({ chromium: 'D21T', webkit: 'E30T' });
    const detailsUrl = `/motors/AeroTech/${designation}/`;
    const editUrl = detailsUrl + 'edit.html';
    const form = page.locator('form[name="edit-motor"]');
    const burnout = form.locator('input[name="burnoutWeight"]'), oxidizer = form.locator('input[name="oxidizerVolume"]');
    const search = (type: string) => page.request.get(`/api/v1/search.${type}?manufacturer=AeroTech&designation=${designation}`);

    await page.goto(editUrl);
    const id = await form.locator('input[name="_id"]').inputValue();
    try {
      await expect(burnout).toHaveValue('');
      await expect(oxidizer).toHaveValue('');
      await page.goto(detailsUrl);
      await expect(page.getByText('Burnout Weight')).toHaveCount(0);
      await expect(page.getByText('Oxidizer Volume')).toHaveCount(0);

      await page.goto(editUrl);
      await burnout.fill('12.3449');
      await oxidizer.fill('185');
      await form.getByRole('button', { name: 'Submit' }).click();
      await page.waitForURL(/result=saved/);
      await expect(burnout).toHaveValue('12.34');
      await expect(oxidizer).toHaveValue('185');

      await page.goto(detailsUrl);
      await expect(labeledValue(page, 'Burnout Weight')).toHaveText(/^12\s*g$/);
      await expect(labeledValue(page, 'Oxidizer Volume')).toHaveText(/^185\s*cc$/);

      expect((await (await search('json')).json()).results[0]).toMatchObject({ burnoutWeightG: 12.34, oxidizerVolumeCC: 185 });
      const xml = await (await search('xml')).text();
      expect(xml).toContain('<burnout-weight-g>12.34</burnout-weight-g>');
      expect(xml).toContain('<oxidizer-volume-cc>185</oxidizer-volume-cc>');
      const legacy = await page.request.post('/servlets/search', {
        headers: { 'Content-Type': 'text/xml' },
        data: `<search-request><manufacturer>AeroTech</manufacturer><designation>${designation}</designation></search-request>`,
      });
      const legacyText = await legacy.text();
      expect(legacyText).toContain(`<designation>${designation}</designation>`);
      expect(legacyText).not.toMatch(/burnout|oxidizer/);

      await page.goto(editUrl);
      await burnout.fill('');
      await oxidizer.fill('');
      await form.getByRole('button', { name: 'Submit' }).click();
      await page.waitForURL(/result=saved/);
      await page.goto(detailsUrl);
      await expect(page.getByText('Burnout Weight')).toHaveCount(0);
      await expect(page.getByText('Oxidizer Volume')).toHaveCount(0);
    } finally {
      await page.request.post(editUrl, { form: { _id: id, burnoutWeight: '', oxidizerVolume: '' } });
    }
  });
});
