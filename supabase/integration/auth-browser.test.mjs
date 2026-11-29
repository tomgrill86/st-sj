import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { chromium } from 'playwright';

const app = 'http://127.0.0.1:5173';
const auth = 'http://127.0.0.1:54321';
const mailpit = 'http://127.0.0.1:54324';

async function waitForPreview() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(app, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok && (await response.text()).includes('/src/auth-preview/main.jsx')) return;
    await wait(500);
  }
  assert.fail('Local Auth preview did not start');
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

test('STÆSJ registration, local email confirmation, password recovery and logout', { timeout: 90_000 }, async () => {
  await waitForPreview();
  const email = 'browser-' + randomUUID() + '@staesj.invalid';
  const password = 'Old-' + randomUUID();
  const newPassword = 'New-' + randomUUID();
  const browser = await chromium.launch();

  try {
    const context = await browser.newContext();
    await context.route('**/*', (route) =>
      [app, auth].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', (error) => console.error('Auth preview:', error.message));
    const heading = (name) => page.getByRole('heading', { name, exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });

    await page.goto(app);
    await heading('Welcome back').waitFor();
    await page.goto(app + '/reset-password?code=invalid');
    await heading('Invalid reset link').waitFor();
    assert.equal(new URL(page.url()).search, '');

    await page.goto(app + '/register');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm Password', { exact: true }).fill(password);
    await button('Create account').click();
    await heading('Verify your email').waitFor();
    await openMailLink(page, email, 'signup');
    await heading('STÆSJ testkonto').waitFor();
    await page.getByText(email, { exact: true }).waitFor();
    assert.equal(new URL(page.url()).search, '');
    await button('Logg ut').click();
    await heading('Welcome back').waitFor();
    await page.goto(app);
    await heading('Welcome back').waitFor();

    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email address').fill(email);
    await button('Send reset link').click();
    await page.getByText('If an account exists', { exact: false }).waitFor();
    await openMailLink(page, email, 'recovery');
    await heading('New password').waitFor();
    assert.equal(new URL(page.url()).search, '');

    const secondTab = await context.newPage();
    await secondTab.goto(app);
    await secondTab.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor();
    await secondTab.close();

    await page.getByLabel('New Password', { exact: true }).fill(newPassword);
    await page.getByLabel('Confirm Password', { exact: true }).fill(newPassword);
    await button('Reset password').click();
    await heading('Welcome back').waitFor();

    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button('Log in').click();
    await page.getByText('Invalid login credentials', { exact: true }).waitFor();
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await button('Log in').click();
    await heading('STÆSJ testkonto').waitFor();
    await page.reload();
    await page.getByText(email, { exact: true }).waitFor();
  } finally {
    await browser.close();
  }
});
