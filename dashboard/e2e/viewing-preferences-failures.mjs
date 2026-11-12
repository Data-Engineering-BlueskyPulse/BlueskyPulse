import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BASE_URL,
  EVIDENCE,
  createAccount,
  launchBrowser,
} from './support.mjs';

async function runScenario(browser, scenario) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const account = await createAccount(page, {
      label: 'preferences-failure',
      workspaceName: 'Preference failure checks',
    });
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
    await page.goto(`${BASE_URL}/`);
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
  await page.goto(`${BASE_URL}/`);
  await chooseGoal(page);
  await page
    .getByText(
      'The shared analytics source is not connected yet. You can still save your viewing preferences.',
    )
    .waitFor();
  await finishSetup(page);
  await page.goto(`${BASE_URL}/topics`);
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
  await page.goto(`${BASE_URL}/`);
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
  await page.goto(`${BASE_URL}/`);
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

  await page.goto(`${BASE_URL}/topics`);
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
  await page.goto(`${BASE_URL}/`);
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
  await page.goto(`${BASE_URL}/`);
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

const browser = await launchBrowser();
try {
  await runScenario(browser, checkCorruptPreferences);
  await runScenario(browser, checkUnavailableSource);
  await runScenario(browser, checkCatalogueRetry);
  await runScenario(browser, checkForbiddenCatalogue);
  await runScenario(browser, checkUnavailableStorage);
  await runScenario(browser, checkWriteFailureAcrossSessionRefresh);
  fs.writeFileSync(
    `${EVIDENCE}/preferences-failures.json`,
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
