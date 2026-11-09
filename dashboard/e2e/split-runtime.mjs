import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { chromium } = createRequire('/tools/package.json')('playwright');

const baseUrl = 'http://frontend';
const evidenceDirectory = '/evidence';
const coordinatorTimeoutMs = 60_000;
const coordinatorPollIntervalMs = 100;
const databaseOutageTimeoutMs = 25_000;

// Wait for the coordinator to finish a restart or database operation.
async function phase(name) {
  fs.writeFileSync(`${evidenceDirectory}/phase`, name);

  const completionPath = `${evidenceDirectory}/${name}.done`;
  const deadline = Date.now() + coordinatorTimeoutMs;

  while (!fs.existsSync(completionPath)) {
    if (Date.now() > deadline) {
      throw new Error(`Coordinator timeout: ${name}`);
    }

    await new Promise((resolve) =>
      setTimeout(resolve, coordinatorPollIntervalMs),
    );
  }
}

(async () => {
  const browser = await chromium.launch({
    // The disposable test network has no internet; fail webfont requests fast
    // so screenshots do not wait on them. Fonts are cosmetic.
    args: [
      '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
    ],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const pageErrors = [];

  page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    const email = `split-${Date.now()}@example.com`;
    const password = 'Split runtime password 123!';
    const summaryCount = page.locator('.topic-metrics strong');

    // Register: create a unique account for this acceptance run.
    await page.goto(`${baseUrl}/register`);
    await page.getByLabel('Display name').fill('Split Runtime');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page
      .getByRole('button', { name: 'Create account', exact: true })
      .click();

    // Login: authenticate with the newly registered account.
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    // Workspace creation: complete onboarding and reach the dashboard.
    await page
      .getByLabel('Workspace name', { exact: true })
      .fill('Split workspace');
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

    // topic activity: verify the fixture count through a direct dashboard URL.
    await page.goto(`${baseUrl}/topics`);
    await summaryCount.waitFor();
    assert.equal(await summaryCount.innerText(), '5');
    await page.screenshot({
      path: `${evidenceDirectory}/desktop.png`,
      fullPage: true,
    });

    // Backend restart: the existing session must still open the dashboard.
    await phase('restart');
    await page.reload();
    await summaryCount.waitFor();

    // Database outage: show recovery controls and verify the JSON 503 response.
    await phase('db-offline');
    await page.reload();
    await page
      .getByRole('heading', { name: 'Unable to connect', exact: true })
      .waitFor({ timeout: databaseOutageTimeoutMs });

    const outageResponse = await page.evaluate(async () => {
      const response = await fetch('/api/v1/auth/me');

      return { status: response.status, body: await response.json() };
    });

    assert.equal(outageResponse.status, 503);
    assert.equal(outageResponse.body.code, 'SERVICE_UNAVAILABLE');

    // Database recovery: retry without logging in again.
    await phase('db-online');
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await summaryCount.waitFor();

    // Evidence: open source posts from the table, then close the dialog.
    await page.getByRole('button', { name: 'View data table' }).click();
    await page
      .getByRole('button', { name: 'View posts', exact: true })
      .first()
      .click();
    await page
      .getByRole('dialog')
      .getByText('3 posts in this window')
      .waitFor();
    await page.keyboard.press('Escape');

    // Mobile: check for horizontal overflow and capture the smaller viewport.
    await page.setViewportSize({ width: 375, height: 812 });
    const fitsMobileViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );

    assert(fitsMobileViewport);
    await page.screenshot({
      path: `${evidenceDirectory}/mobile.png`,
      fullPage: true,
    });

    // Logout: return to login and check static/API error responses.
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();

    const missingAssetResponse = await page.request.get(
      `${baseUrl}/assets/missing.js`,
    );
    assert.equal(missingAssetResponse.status(), 404);
    assert(!(await missingAssetResponse.text()).includes('id="root"'));

    const privateApiResponse = await page.request.get(
      `${baseUrl}/api/v1/workspace`,
    );
    assert.equal(privateApiResponse.status(), 401);
    assert((await privateApiResponse.text()).includes('UNAUTHENTICATED'));
    assert.deepEqual(pageErrors, []);

    // Persist the acceptance summary for the external coordinator.
    const acceptanceResult = {
      result: 'PASS',
      checks: [
        'register/login/workspace',
        'topic activity deep-link/evidence',
        'backend restart and proxy recovery',
        'PG outage JSON503 and session recovery',
        'mobile dark UI',
        'logout',
      ],
      errors: pageErrors,
    };

    fs.writeFileSync(
      `${evidenceDirectory}/browser.json`,
      JSON.stringify(acceptanceResult, null, 2),
    );
    console.log('PASS split runtime browser acceptance');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    // Always release the browser, including when an assertion fails.
    await browser.close();
  }
})();
