// Run through infra/tests/test_account_workspace_runtime.py; Chromium and DB are real.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = createRequire('/tools/package.json')('playwright');
const out = '/evidence';
const base = 'http://dashboard';
const results = [];
async function phase(action, user) {
  fs.writeFileSync(`${out}/phase.json`, JSON.stringify({ action, user }));
  const deadline = Date.now() + 60000;
  while (!fs.existsSync(`${out}/${action}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
async function api(page, path, method = 'GET', body, csrf = false) {
  return page.evaluate(
    async ({ path, method, body, csrf }) => {
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) {
        const token = await (await fetch('/api/v1/auth/csrf')).json();
        headers[token.header_name] = token.token;
      }
      const r = await fetch(`/api/v1${path}`, {
        method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, body: await r.text() };
    },
    { path, method, body, csrf },
  );
}
async function account(page, suffix) {
  const email = `accept-${Date.now()}-${suffix}@example.com`;
  const password = 'Acceptance password 🦋 123';
  await page.goto(`${base}/register`);
  await page
    .getByRole('heading', { name: 'Create account', exact: true })
    .waitFor();
  await page.getByLabel('Display name').fill(`Acceptance ${suffix}`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await page.getByRole('alert').waitFor();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Create workspace', exact: true })
    .waitFor();
  await page
    .getByLabel('Workspace name', { exact: true })
    .fill(`Workspace ${suffix}`);
  await page
    .getByRole('button', { name: 'Create workspace', exact: true })
    .click();
  await page
    .getByRole('heading', {
      name: 'What will you use BlueskyPulse for?',
      exact: true,
    })
    .waitFor();
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: /^Hello, / }).waitFor();
  assert(
    await page.evaluate(() =>
      Object.keys(localStorage).every((key) =>
        key.startsWith('blueskypulse:view:v1:'),
      ),
    ),
  );
  assert(!page.url().includes(password));
  const session = JSON.parse((await api(page, '/auth/me')).body);
  return { user: session.user.id, workspace: session.workspace.id };
}
async function settings(page) {
  await page.goto(`${base}/workspace/settings`);
  await page.getByLabel('Workspace name', { exact: true }).waitFor();
}
async function save(page, value) {
  await page.getByLabel('Description', { exact: true }).fill(value);
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/v1/workspace') &&
        r.request().method() === 'PUT' &&
        r.status() === 200,
    ),
    page.getByRole('button', { name: 'Save changes', exact: true }).click(),
  ]);
  await page
    .getByRole('button', { name: 'Save changes', exact: true })
    .waitFor();
}
(async () => {
  const browser = await chromium.launch({
    // The disposable test network has no internet; fail webfont requests fast
    // so screenshots do not wait on them. Fonts are cosmetic.
    args: [
      '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
    ],
  });
  const errors = [];
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const mobile = await browser.newContext({
    viewport: { width: 375, height: 812 },
  });
  const a = await desktop.newPage();
  const b = await mobile.newPage();
  for (const page of [a, b])
    page.on('pageerror', (e) => errors.push(e.message));
  try {
    const anonymous = await apiAfterNavigate(a);
    assert.equal(anonymous.status, 401);
    const wa = await account(a, 'A');
    const wb = await account(b, 'B');
    assert.notEqual(wa.workspace, wb.workspace);
    await settings(a);
    await settings(b);
    await save(a, 'Private data A');
    await save(b, 'Private data B');
    for (const [page, suffix] of [
      [a, 'A'],
      [b, 'B'],
    ]) {
      await page.reload();
      await page.getByLabel('Description', { exact: true }).waitFor();
      assert.equal(
        await page.getByLabel('Description', { exact: true }).inputValue(),
        `Private data ${suffix}`,
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.equal(
        (
          await api(page, '/workspace', 'PUT', {
            name: 'Forbidden',
            description: '',
          })
        ).status,
        403,
      );
      assert.equal((await api(page, '/auth/logout', 'POST')).status, 403);
    }
    assert.equal(
      (
        await api(a, '/auth/register', 'POST', {
          email: 'no-csrf@example.com',
          password: 'Never registered',
          display_name: 'Denied',
        })
      ).status,
      403,
    );
    await a.screenshot({ path: `${out}/settings-desktop.png`, fullPage: true });
    await b.screenshot({ path: `${out}/settings-mobile.png`, fullPage: true });
    await b.getByRole('button', { name: 'Open menu' }).click();
    await b.getByRole('link', { name: /Topics & hashtags/ }).click();
    await b
      .getByRole('heading', { name: 'Topics & hashtags', exact: true })
      .waitFor();
    assert.equal(
      await b
        .getByRole('button', { name: 'Open menu' })
        .getAttribute('aria-expanded'),
      'false',
    );
    await a.keyboard.press('Tab');
    assert(await a.evaluate(() => document.activeElement !== document.body));
    results.push(
      'AC01/02/06/07/11/12: real registration field errors, onboarding, settings, isolation, reload, desktop/mobile, keyboard/menu, no localStorage credentials',
    );
    // In-memory client token survives; delete only the server token to force a real 403/retry.
    await save(a, 'Prime client CSRF token');
    await phase('csrf-reset', wa.user);
    const writes = [];
    a.on('response', (r) => {
      if (
        r.url().endsWith('/api/v1/workspace') &&
        r.request().method() === 'PUT'
      )
        writes.push(r.status());
    });
    await save(a, 'CSRF refreshed');
    assert.deepEqual(writes, [403, 200]);
    results.push(
      'AC05: missing CSRF blocks writes/logout/register; stale server token causes exactly one 403 then one successful retry',
    );
    await phase('restart', wa.user);
    await a.reload();
    await a.getByLabel('Description', { exact: true }).waitFor();
    assert.equal(
      await a.getByLabel('Description', { exact: true }).inputValue(),
      'CSRF refreshed',
    );
    assert.equal((await api(b, '/auth/me')).status, 200);
    results.push(
      'AC03/04: PostgreSQL sessions survive real backend restart for both browser contexts',
    );
    await phase('db-offline', wa.user);
    await a.reload();
    await a
      .getByRole('heading', { name: 'Unable to connect', exact: true })
      .waitFor({ timeout: 25000 });
    assert.equal(
      await a.getByRole('heading', { name: 'Sign in', exact: true }).count(),
      0,
    );
    const unavailable = await api(a, '/auth/me');
    assert.equal(unavailable.status, 503);
    assert.equal(JSON.parse(unavailable.body).code, 'SERVICE_UNAVAILABLE');
    await a.screenshot({
      path: `${out}/database-unavailable.png`,
      fullPage: true,
    });
    await phase('db-online', wa.user);
    await a.getByRole('button', { name: 'Try again', exact: true }).click();
    await a
      .getByLabel('Description', { exact: true })
      .waitFor({ timeout: 25000 });
    results.push(
      'AC10/14: real DB outage shows unavailable without logout; retry restores original session',
    );
    await phase('user-role', wa.user);
    await a.reload();
    const name = a.getByLabel('Workspace name', { exact: true });
    await name.waitFor();
    assert((await name.getAttribute('readonly')) !== null);
    assert.equal(
      await a
        .getByRole('button', { name: 'Save changes', exact: true })
        .count(),
      0,
    );
    assert.equal(
      (
        await api(
          a,
          '/workspace',
          'PUT',
          { name: 'Cannot edit', description: '' },
          true,
        )
      ).status,
      403,
    );
    await a.screenshot({ path: `${out}/user-readonly.png`, fullPage: true });
    await phase('grant-update', wa.user);
    assert.equal(
      (
        await api(
          a,
          '/workspace',
          'PUT',
          { name: 'Granted update', description: 'Granted' },
          true,
        )
      ).status,
      200,
    );
    await a.reload();
    await a
      .getByRole('button', { name: 'Save changes', exact: true })
      .waitFor();
    results.push(
      'AC08/09/11: fixture USER is read-only; backend rejects direct PUT; DB grant applies on next request without new login',
    );
    await phase('expire', wa.user);
    await a.getByRole('button', { name: 'Save changes', exact: true }).click();
    await a.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(
      await a.getByText('Granted update', { exact: true }).count(),
      0,
    );
    assert.equal((await api(b, '/auth/me')).status, 200);
    await b.getByRole('button', { name: 'Sign out', exact: true }).click();
    await b.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
    assert.equal((await api(b, '/auth/me')).status, 401);
    results.push(
      'AC04/10: expired session clears private UI; independent browser session remains valid; logout invalidates it',
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      `${out}/browser-results.json`,
      JSON.stringify({ results, errors, browser: browser.version() }, null, 2),
    );
    console.log(`PASS ${results.length} browser acceptance scenarios`);
  } catch (error) {
    await a.screenshot({ path: `${out}/failure.png`, fullPage: true });
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
async function apiAfterNavigate(page) {
  await page.goto(`${base}/topics`);
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  return api(page, '/auth/me');
}
