import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const password = 'Preference failure checks 123!';

async function createTestAccount(page) {
  await page.goto(`${baseUrl}/login`);
  return page.evaluate(
    async ({ password, email }) => {
      async function post(path, body) {
        const csrf = await (await fetch('/api/v1/auth/csrf')).json();
        const response = await fetch(`/api/v1${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [csrf.header_name]: csrf.token,
          },
          body: JSON.stringify(body),
        });
        if (!response.ok)
          throw new Error(`Test setup failed: ${response.status}`);
        return response.json();
      }
      await post('/auth/register', {
        email,
        password,
        display_name: 'Failure checks',
      });
      const session = await post('/auth/login', { email, password });
      const workspace = await post('/workspace', {
        name: 'Preference failure checks',
      });
      return { userId: session.user.id, workspaceId: workspace.id, email };
    },
    { password, email: `preferences-failure-${randomUUID()}@example.com` },
  );
}

async function runScenario(browser, scenario) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const account = await createTestAccount(page);
    await scenario(page, account);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const setupHeading = 'What will you use BlueskyPulse for?';
const overviewHeading = (page) =>
  page.getByRole('heading', { level: 1, name: /^Hello, / });
const next = (page) =>
  page.getByRole('button', { name: 'Continue', exact: true }).click();
async function chooseGoal(page) {
  await page
    .getByRole('heading', { name: setupHeading, exact: true })
    .waitFor();
  await page.getByRole('button', { name: /^Research/ }).click();
  await next(page);
}
async function finishSetup(page) {
  await next(page);
  await next(page);
  await page
    .getByRole('button', { name: 'Create dashboard', exact: true })
    .click();
  await page.getByRole('link', { name: 'Open Overview', exact: true }).click();
  await overviewHeading(page).waitFor();
}

async function checkCorruptPreferences(page, account) {
  const key = `blueskypulse:view:v1:${account.userId}:${account.workspaceId}`;
  for (const value of ['{', '{"schema_version":2}']) {
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key,
      value,
    });
    await page.goto(`${baseUrl}/`);
    await page
      .getByRole('heading', { name: setupHeading, exact: true })
      .waitFor();
    await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
    await overviewHeading(page).waitFor();
  }
}

async function checkUnavailableSource(page) {
  const dataRequests = [];
  page.on('request', (request) => {
    if (request.url().includes('/analytics/br1/'))
      dataRequests.push(request.url());
  });
  await page.route('**/api/v1/analytics/meta', (route) =>
    route.fulfill({
      status: 200,
      json: {
        data: {
          available: false,
          capabilities: { br1: false, evidence: false },
          defaults: null,
          fixture_bounds: null,
        },
        meta: { source_mode: 'live' },
      },
    }),
  );
  await page.goto(`${baseUrl}/`);
  await chooseGoal(page);
  await page
    .getByText(
      'The shared analytics source is not connected yet. You can still save your viewing preferences.',
    )
    .waitFor();
  await finishSetup(page);
  await page.goto(`${baseUrl}/topics`);
  await page
    .getByRole('heading', { name: 'No data source connected', exact: true })
    .waitFor();
  assert.equal(await page.locator('.topic-metrics').count(), 0);
  assert.deepEqual(dataRequests, []);
}

async function checkCatalogueRetry(page) {
  let hasFailed = false;
  await page.route('**/api/v1/analytics/meta', (route) => {
    if (hasFailed) return route.continue();
    hasFailed = true;
    return route.fulfill({
      status: 503,
      json: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The service is temporarily unavailable.',
      },
    });
  });
  await page.goto(`${baseUrl}/`);
  await chooseGoal(page);
  await page
    .getByRole('button', { name: 'Retry catalogue', exact: true })
    .click();
  await page.getByRole('button', { name: 'News', exact: true }).click();
  // Retry keeps the draft: the goal chosen before the failure is still selected.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  assert.equal(
    await page
      .getByRole('button', { name: /^Research/ })
      .getAttribute('aria-pressed'),
    'true',
  );
  await next(page);
  await page.getByText('Selected 1/5', { exact: true }).waitFor();
  await finishSetup(page);
}

async function checkForbiddenCatalogue(page) {
  let sessionReads = 0;
  let catalogueReads = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/auth/me')) sessionReads++;
  });
  await page.route('**/api/v1/analytics/meta', (route) => {
    catalogueReads++;
    return route.fulfill({
      status: 403,
      json: { code: 'FORBIDDEN', message: 'Catalogue access denied.' },
    });
  });
  await page.goto(`${baseUrl}/`);
  await chooseGoal(page);
  await page.getByRole('alert').getByText('Catalogue access denied.').waitFor();
  await page
    .getByRole('button', { name: 'Retry catalogue', exact: true })
    .click();
  await page.getByRole('alert').getByText('Catalogue access denied.').waitFor();
  assert.equal(
    catalogueReads,
    2,
    'Onboarding makes one initial read and one explicit Retry',
  );
  await finishSetup(page);
  // Overview now loads its own primary source; this is separate from onboarding Retry.
  await page
    .getByRole('button', { name: 'Retry Topic activity', exact: true })
    .waitFor();
  assert.equal(sessionReads, 1);
  assert.equal(catalogueReads, 3);

  await page.goto(`${baseUrl}/topics`);
  await page
    .getByRole('button', { name: 'Retry topic activity', exact: true })
    .waitFor();
  assert.equal(sessionReads, 2);
  assert.equal(catalogueReads, 4);
}

async function checkUnavailableStorage(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Test storage block', 'SecurityError');
      },
    });
  });
  await page.goto(`${baseUrl}/`);
  await page
    .getByRole('heading', { name: setupHeading, exact: true })
    .waitFor();
  await page
    .getByText(/Browser storage is unavailable. Your setup will last/)
    .waitFor();
  assert.equal(
    await page.getByText(/Preferences are saved for this session only/).count(),
    0,
  );
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await overviewHeading(page).waitFor();
  await page
    .getByText(/Browser storage is unavailable. Changes cannot be persisted/)
    .waitFor();
}

async function checkWriteFailureAcrossSessionRefresh(page) {
  await page.goto(`${baseUrl}/`);
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await overviewHeading(page).waitFor();
  // Simulate quota failure while existing preferences remain readable.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Test quota failure', 'QuotaExceededError');
    };
  });
  await page
    .getByRole('link', { name: 'Viewing preferences', exact: true })
    .click();
  await page.getByLabel('News', { exact: true }).check();
  await page.getByLabel('Display timezone', { exact: true }).fill('UTC');
  await page
    .getByRole('button', { name: 'Save preferences', exact: true })
    .click();
  await page
    .getByRole('status')
    .getByText(/Preferences are saved for this session only/)
    .waitFor();
  await page
    .getByLabel('Display timezone', { exact: true })
    .fill('Europe/London');
  assert.equal(
    await page.getByText(/Preferences are saved for this session only/).count(),
    0,
  );
  await page.getByLabel('Display timezone', { exact: true }).fill('UTC');
  await page
    .getByRole('link', { name: 'Workspace settings', exact: true })
    .click();
  await page
    .getByLabel('Description', { exact: true })
    .fill('Trigger a real same-account session refresh');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByLabel('Description', { exact: true }).waitFor();
  await page
    .getByRole('link', { name: 'Viewing preferences', exact: true })
    .click();
  await page.getByLabel('News', { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel('Display timezone', { exact: true }).inputValue(),
    'UTC',
  );
  assert(await page.getByLabel('News', { exact: true }).isChecked());
  await page
    .getByRole('button', { name: 'Reset to defaults', exact: true })
    .click();
  assert.equal(
    await page.getByLabel('Display timezone', { exact: true }).inputValue(),
    'Asia/Ho_Chi_Minh',
  );
  assert(!(await page.getByLabel('News', { exact: true }).isChecked()));
}

const browser = await chromium.launch({
  // The disposable test network has no internet; fail webfont requests fast
  // so screenshots do not wait on them. Fonts are cosmetic.
  args: [
    '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
  ],
});
try {
  await runScenario(browser, checkCorruptPreferences);
  await runScenario(browser, checkUnavailableSource);
  await runScenario(browser, checkCatalogueRetry);
  await runScenario(browser, checkForbiddenCatalogue);
  await runScenario(browser, checkUnavailableStorage);
  await runScenario(browser, checkWriteFailureAcrossSessionRefresh);
  fs.writeFileSync(
    '/evidence/preferences-failures.json',
    JSON.stringify(
      {
        result: 'PASS',
        checks: [
          'corrupt/unsupported storage',
          'unavailable shared source without fake metrics',
          'catalogue 503/retry preserves draft',
          'persistent catalogue/topic activity 403 remains usable without auth refresh loop',
          'write failure retains new choices across real session refresh',
          'reset with blocked storage',
          'neutral storage warning before save and after unsaved edits',
        ],
      },
      null,
      2,
    ),
  );
  console.log('PASS viewing preferences failure acceptance');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
