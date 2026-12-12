import { expect, Page } from '@playwright/test';

/** Log in as one of the test users, who all have the same password. */
export async function login(page: Page, email: string) {
  await page.goto('/mystuff/login.html');
  const loginForm = page.locator('form[name="login"]');
  await loginForm.locator('input[name="username"]').fill(email);
  await loginForm.locator('input[name="password"]').fill('secret');
  await loginForm.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), { timeout: 15000 });
  await expect(page.getByRole('button', { name: /My Stuff/ })).toBeVisible();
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
