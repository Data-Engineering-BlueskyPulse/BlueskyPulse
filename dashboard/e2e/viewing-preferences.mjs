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
    .getByRole('heading', { name: setupHeading, exact: true })
    .waitFor();
  return email;
}

const setupHeading = 'What will you use BlueskyPulse for?';
const overviewHeading = (page) =>
  page.getByRole('heading', { level: 1, name: /^Hello, / });
const next = (page) =>
  page.getByRole('button', { name: 'Continue', exact: true }).click();
async function noOverflow(page) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'Unexpected horizontal overflow',
  );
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

const browser = await chromium.launch({
  // The disposable test network has no internet; fail webfont requests fast
  // so screenshots do not wait on them. Fonts are cosmetic.
  args: [
    '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // First account: complete the four-step setup with a goal, topic and display choices.
  const firstEmail = await createWorkspaceAccount(page, 'Research');
  const continueButton = page.getByRole('button', {
    name: 'Continue',
    exact: true,
  });
  assert(await continueButton.isDisabled());
  await page.getByRole('button', { name: /^Research/ }).click();
  await page.screenshot({
    path: `${evidenceDirectory}/setup-goal-desktop.png`,
    fullPage: true,
  });
  await next(page);
  await page.getByRole('button', { name: 'News', exact: true }).click();
  await page.getByText('Selected 1/5', { exact: true }).waitFor();
  await page.screenshot({
    path: `${evidenceDirectory}/setup-topics-desktop.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  assert.equal(
    await page
      .getByRole('button', { name: /^Research/ })
      .getAttribute('aria-pressed'),
    'true',
  );
  await next(page);
  await page.getByText('Selected 1/5', { exact: true }).waitFor();
  await next(page);
  await page.getByRole('button', { name: 'Vietnamese', exact: true }).click();
  await page.getByRole('button', { name: 'French', exact: true }).click();
  await page.getByRole('button', { name: 'UTC', exact: true }).click();
  await page.screenshot({
    path: `${evidenceDirectory}/setup-display-desktop.png`,
    fullPage: true,
  });
  await next(page);
  await page
    .getByRole('heading', { name: 'Review your setup', exact: true })
    .waitFor();
  assert.equal(
    await page.evaluate(() => Object.keys(localStorage).length),
    0,
    'Setup must not write before Finish',
  );
  await page.screenshot({
    path: `${evidenceDirectory}/setup-review-desktop.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await noOverflow(page);
  await page.screenshot({
    path: `${evidenceDirectory}/setup-review-mobile.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Edit topics' }).click();
  await page.screenshot({
    path: `${evidenceDirectory}/setup-topics-mobile.png`,
    fullPage: true,
  });
  await noOverflow(page);
  await next(page);
  await next(page);
  await page
    .getByRole('button', { name: 'Create dashboard', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Viewing preferences saved', exact: true })
    .waitFor();
  await page.screenshot({
    path: `${evidenceDirectory}/setup-saved-mobile.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('link', { name: 'Open Overview', exact: true }).click();
  await overviewHeading(page).waitFor();
  assert(
    (
      await page
        .getByRole('region', { name: 'Applied overview filters' })
        .textContent()
    ).includes('Ordered for Research'),
  );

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
  assert.equal(
    await page
      .getByRole('button', { name: /^Research/ })
      .getAttribute('aria-pressed'),
    'false',
  );
  await page.getByRole('button', { name: /^General exploration/ }).click();
  await next(page);
  await page.getByRole('button', { name: 'News', exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole('button', { name: 'News', exact: true })
      .getAttribute('aria-pressed'),
    'false',
  );
  await next(page);
  assert.equal(
    await page
      .getByRole('button', { name: 'Asia/Ho_Chi_Minh (default)', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await overviewHeading(page).waitFor();
  await signOut(page);

  // Returning to the first account restores its preferences, not the second account's.
  await signIn(page, firstEmail);
  await overviewHeading(page).waitFor();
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
    'vi, fr',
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
          'four-step setup with Back/Edit and no write before Finish',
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
