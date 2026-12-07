import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { chromium } from 'playwright';

const app = 'http://127.0.0.1:5173';
const auth = 'http://127.0.0.1:54321';
const mailpit = 'http://127.0.0.1:' + (process.env.STAESJ_MAILPIT_PORT || '54324');

async function waitForMarketplaceApp() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(app, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok && (await response.text()).includes('/src/main.jsx')) return;
    await wait(500);
  }
  assert.fail('The ordinary STÆSJ app did not start');
}

async function openMailLink(page, email, type) {
  const inbox = new URL('/view/latest.html', mailpit);
  inbox.searchParams.set('query', 'to:' + email);

  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(inbox, { redirect: 'error', signal: AbortSignal.timeout(2000) });
    if (response.status !== 404) {
      assert.ok(response.ok, 'Unexpected Mailpit response');
      for (const match of (await response.text()).matchAll(/href=["']([^"']+)["']/gi)) {
        const link = new URL(match[1].replaceAll('&amp;', '&'), mailpit);
        if (link.pathname !== '/auth/v1/verify' || link.searchParams.get('type') !== type) continue;
        assert.equal(link.origin, auth, 'Email link must point to local Supabase');
        await page.goto(link.href);
        return;
      }
    }
    await wait(500);
  }
  assert.fail('Missing local email for ' + type);
}

test('ordinary STÆSJ app confirms email, recovers passwords and protects My listings', { timeout: 90_000 }, async () => {
  await waitForMarketplaceApp();
  const email = 'browser-' + randomUUID() + '@staesj.invalid';
  const password = 'Old-' + randomUUID();
  const newPassword = 'New-' + randomUUID();
  const browser = await chromium.launch();
  const unexpectedOrigins = new Set();

  try {
    const context = await browser.newContext();
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if ((url.origin === app && !url.pathname.startsWith('/api/')) || url.origin === auth) return route.continue();
      // The app stylesheet requests fonts that are unnecessary for this test.
      if (url.origin !== 'https://fonts.googleapis.com') unexpectedOrigins.add(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    const heading = (name) => page.getByRole('heading', { name, exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });

    const myListings = app + '/my-listings';
    await page.goto(myListings);
    await heading('Welcome back').waitFor();
    await page.goto(app + '/reset-password?code=invalid');
    await heading('Invalid reset link').waitFor();
    assert.equal(new URL(page.url()).search, '');

    await page.goto(app + '/auth/confirm?error=access_denied');
    await heading('Kunne ikke bekrefte e-postadressen').waitFor();
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.getByRole('link', { name: 'Til innlogging' }).getAttribute('href'), '/login');
    await page.getByRole('link', { name: 'Til registrering' }).click();
    await page.waitForURL(app + '/register');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm Password', { exact: true }).fill(password);
    await button('Create account').click();
    await heading('Verify your email').waitFor();

    await page.goto(myListings);
    await heading('Welcome back').waitFor();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button('Log in').click();
    await page.getByRole('alert').filter({ hasText: 'Bekreft e-postadressen via lenken i innboksen før du logger inn.' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');

    await openMailLink(page, email, 'signup');
    await page.waitForURL(app + '/');
    assert.equal(new URL(page.url()).search, '');
    await page.goto(myListings);
    await heading('My listings').waitFor();
    const logoutRequest = (url) => url.origin === auth && url.pathname === '/auth/v1/logout';
    const logoutResponse = Promise.withResolvers();
    let failedLogoutRequests = 0;
    await page.route(logoutRequest, async (route) => {
      failedLogoutRequests++;
      await logoutResponse.promise;
      return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Headers': '*' } });
    });
    const logoutButton = button('Logg ut');
    try {
      await Promise.all([
        page.waitForRequest((request) => request.method() === 'POST' && logoutRequest(new URL(request.url()))),
        logoutButton.click(),
      ]);
      assert.equal(await logoutButton.isDisabled(), true, 'Logout is disabled while Supabase is responding');
    } finally {
      logoutResponse.resolve();
    }
    await page.waitForURL(app + '/');
    assert.ok(failedLogoutRequests > 0, 'The local logout survived a failed server request');
    await page.unroute(logoutRequest);
    await page.goto(myListings);
    await heading('Welcome back').waitFor();

    await page.getByRole('link', { name: 'Forgot password?' }).click();
    const recoveryEmail = page.getByLabel('Email address');
    const recoveryRequest = (url) => url.origin === auth && url.pathname === '/auth/v1/recover';
    await recoveryEmail.fill(email);
    await page.route(recoveryRequest, (route) =>
      route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Headers': '*' } }));
    const failedRecoveryRequest = page.waitForResponse((response) =>
      recoveryRequest(new URL(response.url())) && response.request().method() === 'POST' && response.status() === 503);
    await button('Send reset link').click();
    await failedRecoveryRequest;
    const recoveryNotice = page.getByText('If an account exists', { exact: false });
    await recoveryNotice.waitFor();
    await page.unroute(recoveryRequest);
    await button('Prøv igjen').click();
    assert.equal(await recoveryEmail.inputValue(), email);
    await button('Send reset link').click();
    await recoveryNotice.waitFor();
    await openMailLink(page, email, 'recovery');
    await heading('New password').waitFor();
    assert.equal(new URL(page.url()).search, '');

    const secondTab = await context.newPage();
    await secondTab.goto(myListings);
    await secondTab.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor();
    await secondTab.close();

    await page.getByLabel('New Password', { exact: true }).fill(newPassword);
    const confirmation = page.getByLabel('Confirm Password', { exact: true });
    await confirmation.fill(password);
    await button('Reset password').click();
    await page.getByRole('alert').filter({ hasText: 'Passwords do not match' }).waitFor();
    await heading('New password').waitFor();
    await confirmation.fill(newPassword);
    let failedRecoveryLogouts = 0;
    await page.route(logoutRequest, (route) => {
      failedRecoveryLogouts++;
      return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Headers': '*' } });
    });
    await button('Reset password').click();
    await heading('Welcome back').waitFor();
    assert.ok(failedRecoveryLogouts > 0, 'The password reset reached a failed recovery logout request');
    assert.ok(await page.evaluate((key) => localStorage.getItem(key) === null, 'staesj-recovery:' + auth));
    await page.unroute(logoutRequest);

    const destination = myListings + '?source=auth-test';
    await page.goto(destination);
    await heading('Welcome back').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('returnTo'), '/my-listings?source=auth-test');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button('Log in').click();
    await page.getByText('Invalid login credentials', { exact: true }).waitFor();
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await button('Log in').click();
    await page.waitForURL(destination);
    await heading('My listings').waitFor();
    await page.reload();
    await heading('My listings').waitFor();
    assert.deepEqual([...unexpectedOrigins], [], 'Auth flow must not call Base44 or other unexpected services');
  } finally {
    await browser.close();
  }
});
