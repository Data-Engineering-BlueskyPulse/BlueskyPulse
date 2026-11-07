import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const evidenceDirectory = '/evidence';
const password = 'Viewing preferences password 123!';

async function createWorkspaceAccount(page, name) {
  const email = `preferences-${name}-${Date.now()}@example.com`;
  await page.goto(`${baseUrl}/register`);
  await page.getByLabel('Display name', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await signIn(page, email);
  await page
    .getByLabel('Workspace name', { exact: true })
    .fill(`${name} workspace`);
  await page
    .getByRole('button', { name: 'Create workspace', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Viewing preferences', exact: true })
    .waitFor();
  return email;
}

async function signIn(page, email) {
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signOut(page) {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // First account: select a shared topic and personal display preferences.
  const firstEmail = await createWorkspaceAccount(page, 'Research');
  await page.getByLabel('News', { exact: true }).check();
  await page
    .getByRole('combobox', { name: /Viewing goal/ })
    .selectOption('research');
  await page
    .getByLabel('Preferred content languages', { exact: true })
    .fill('vi, ja');
  await page.getByLabel('Display timezone', { exact: true }).fill('UTC');
  await page.screenshot({
    path: `${evidenceDirectory}/preferences-desktop.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: `${evidenceDirectory}/preferences-mobile.png`,
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'Save preferences', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();

  // topic activity: saved selection changes query defaults without adding a language filter.
  const seriesResponse = page.waitForResponse((response) =>
    response.url().includes('/br1/series?'),
  );
  await page.goto(`${baseUrl}/topics`);
  const seriesUrl = new URL((await seriesResponse).url());
  assert.deepEqual(seriesUrl.searchParams.getAll('labels'), ['news']);
  assert.equal(seriesUrl.searchParams.get('timezone'), 'UTC');
  assert(!seriesUrl.searchParams.has('lang'));
  await page.locator('.topic-metrics strong').waitFor();
  await page.reload();
  await page.locator('.topic-metrics strong').waitFor();

  // Second account in the same browser must start with its own defaults.
  await signOut(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await createWorkspaceAccount(page, 'Community');
  await page.getByLabel('News', { exact: true }).waitFor();
  assert(!(await page.getByLabel('News', { exact: true }).isChecked()));
  assert.equal(
    await page.getByLabel('Display timezone', { exact: true }).inputValue(),
    'Asia/Ho_Chi_Minh',
  );
  await page.getByRole('button', { name: 'Skip for now', exact: true }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await signOut(page);

  // Returning to the first account restores its preferences, not the second account's.
  await signIn(page, firstEmail);
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page.goto(`${baseUrl}/preferences`);
  await page.getByLabel('News', { exact: true }).waitFor();
  assert(await page.getByLabel('News', { exact: true }).isChecked());
  assert.equal(
    await page.getByLabel('Display timezone', { exact: true }).inputValue(),
    'UTC',
  );
  assert.equal(
    await page
      .getByLabel('Preferred content languages', { exact: true })
      .inputValue(),
    'vi, ja',
  );
  await page
    .getByRole('button', { name: 'Save preferences', exact: true })
    .click();
  await page
    .getByRole('status')
    .getByText('Preferences saved.', { exact: true })
    .waitFor();
  await page
    .getByLabel('Display timezone', { exact: true })
    .fill('Europe/London');
  assert.equal(
    await page.getByText('Preferences saved.', { exact: true }).count(),
    0,
  );
  await page.getByLabel('Display timezone', { exact: true }).fill('UTC');
  const storedPreferences = await page.evaluate(() =>
    Object.entries(localStorage),
  );
  assert.equal(storedPreferences.length, 2);
  assert(
    storedPreferences.every(
      ([key, value]) =>
        key.startsWith('blueskypulse:view:v1:') &&
        JSON.parse(value).schema_version === 1,
    ),
  );
  assert.deepEqual(pageErrors, []);

  fs.writeFileSync(
    `${evidenceDirectory}/preferences-browser.json`,
    JSON.stringify(
      {
        result: 'PASS',
        checks: [
          'onboarding',
          'shared catalogue',
          'save/skip',
          'topic activity query defaults',
          'reload',
          'account isolation',
          'saved feedback clears after unsaved edits',
          'mobile layout',
        ],
        pageErrors,
      },
      null,
      2,
    ),
  );
  console.log('PASS viewing preferences browser acceptance');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
