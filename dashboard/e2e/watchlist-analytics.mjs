import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const out = '/evidence';
const oracleWindow =
  '?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z&bucket=hour&timezone=UTC';

// Only the coordinator may change test containers or stored permissions.
// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function phase(action, user) {
  fs.writeFileSync(`${out}/phase.tmp`, JSON.stringify({ action, user }));
  fs.renameSync(`${out}/phase.tmp`, `${out}/phase.json`);
  const deadline = Date.now() + 120_000;
  while (!fs.existsSync(`${out}/${action}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function getApi(page, path) {
  return page.evaluate(async (endpoint) => {
    const response = await fetch(`/api/v1${endpoint}`);
    return { status: response.status, body: await response.json() };
  }, path);
}

async function checkOracleApi(page) {
  for (const [id, expected] of [
    ['ai', 2],
    ['data', 2],
    ['quiet', 0],
  ]) {
    const series = await getApi(
      page,
      `/analytics/watchlists/${id}/series${oracleWindow}`,
    );
    const evidence = await getApi(
      page,
      `/analytics/watchlists/${id}/evidence${oracleWindow}`,
    );
    assert.equal(series.status, 200);
    assert.equal(series.body.data.total, expected);
    assert.equal(evidence.body.data.total, expected);
    assert.equal(
      series.body.data.buckets.reduce(
        (total, bucket) => total + bucket.count,
        0,
      ),
      expected,
    );
    assert.equal(series.body.meta.fixture_id, evidence.body.meta.fixture_id);
  }
  const clippedWindow = oracleWindow
    .replace('00:00:00Z', '00:30:00Z')
    .replace('02:00:00Z', '01:30:00Z');
  const clipped = await getApi(
    page,
    `/analytics/watchlists/ai/series${clippedWindow}`,
  );
  assert.equal(clipped.body.data.total, 1);
  assert(clipped.body.data.buckets.every((bucket) => bucket.clipped));
  const evidence = await getApi(
    page,
    `/analytics/watchlists/ai/evidence${oracleWindow}`,
  );
  assert.equal(
    evidence.body.data.items[1].event_time,
    '2026-11-01T00:10:00.123456Z',
  );
  const emptyPage = await getApi(
    page,
    `/analytics/watchlists/ai/evidence${oracleWindow}&offset=20&limit=20`,
  );
  assert.deepEqual(emptyPage.body.data.items, []);
  assert.equal(emptyPage.body.data.total, 2);
  for (const suffix of [
    '&lang=en',
    '&bucket=minute',
    '&workspace_id=unknown',
    '&limit=1',
  ]) {
    const response = await getApi(
      page,
      `/analytics/watchlists/ai/evidence${oracleWindow}${suffix}`,
    );
    assert.equal(response.status, 400);
  }
  assert.equal(
    (await getApi(page, `/analytics/watchlists/missing/series${oracleWindow}`))
      .status,
    404,
  );
}

async function createAccount(page) {
  await page.goto(`${baseUrl}/login`);
  return page.evaluate(async (email) => {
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
        throw new Error(`Test account setup failed: ${response.status}`);
      return response.json();
    }
    const credentials = { email, password: 'Watchlist analytics checks 123!' };
    await post('/auth/register', {
      ...credentials,
      display_name: 'Watchlist reviewer',
    });
    const session = await post('/auth/login', credentials);
    await post('/workspace', { name: 'Watchlist analytics test' });
    return session.user.id;
  }, `watchlist-${randomUUID()}@example.com`);
}

async function applyOracleWindow(page) {
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T00:00:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-11-01T02:00:00Z');
  await page.getByLabel('Display timezone', { exact: true }).fill('UTC');
  const response = page.waitForResponse(
    (item) =>
      item.url().includes('/watchlists/ai/series?') &&
      new URL(item.url()).searchParams.get('to') === '2026-11-01T02:00:00Z',
  );
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  assert.equal((await response).status(), 200);
  await page.locator('.watchlist-metrics strong').waitFor();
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
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const user = await createAccount(page);
  await checkOracleApi(page);
  await page.goto(`${baseUrl}/watchlist?watchlist=ai`);
  await page.locator('.watchlist-metrics strong').waitFor();
  await applyOracleWindow(page);
  assert.equal(
    await page.locator('.watchlist-metrics strong').innerText(),
    '2',
  );
  await page.screenshot({
    path: `${out}/watchlist-desktop.png`,
    fullPage: true,
  });
  await page.locator('.time-bucket-bar-chart rect').first().click();
  await page
    .getByRole('dialog')
    .getByText('2 matching posts in this window', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'View data table', exact: true })
    .click();
  const firstEvidenceButton = page
    .getByRole('button', { name: 'View matching posts', exact: true })
    .first();
  await firstEvidenceButton.focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('dialog')
    .getByText('2 matching posts in this window', { exact: true })
    .waitFor();
  await page
    .getByRole('dialog')
    .getByText('Matched keywords: ai, machine learning', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  assert(
    await firstEvidenceButton.evaluate(
      (element) => element === document.activeElement,
    ),
  );
  await page
    .getByRole('button', { name: 'View matching posts', exact: true })
    .nth(1)
    .click();
  await page
    .getByRole('dialog')
    .getByText('0 matching posts in this window', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');

  await chooseOption(
    page,
    page.getByRole('combobox', { name: /Watchlist/ }),
    'Data platforms',
  );
  await page
    .locator('.watchlist-metrics strong')
    .filter({ hasText: /^2$/ })
    .waitFor();
  assert.equal(
    await page.locator('.watchlist-metrics strong').innerText(),
    '2',
  );
  await page
    .getByRole('button', { name: 'View matching posts', exact: true })
    .nth(1)
    .click();
  await page
    .getByRole('dialog')
    .getByText('Post content is unavailable.', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /Watchlist/ }),
    'Quiet watchlist',
  );
  await page
    .locator('.watchlist-metrics strong')
    .filter({ hasText: /^0$/ })
    .waitFor();
  assert.equal(
    await page.locator('.watchlist-metrics strong').innerText(),
    '0',
  );
  await page.setViewportSize({ width: 375, height: 812 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: `${out}/watchlist-mobile.png`,
    fullPage: true,
  });

  await page.goto(`${baseUrl}/watchlist?watchlist=missing`);
  await page
    .getByRole('alert')
    .getByText(
      'The selected watchlist is unavailable. Choose another watchlist.',
      { exact: true },
    )
    .waitFor();
  assert.equal(await page.locator('.watchlist-metrics').count(), 0);

  // Browser-injected failures exercise UI retry without altering real permissions.
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const status of [403, 503]) {
    const route = '**/api/v1/analytics/watchlists/ai/series?*';
    let requests = 0;
    await page.route(route, async (request) => {
      requests++;
      await request.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'TEST_FAILURE',
          message: `Test ${status} failure.`,
        }),
      });
    });
    await page.goto(`${baseUrl}/watchlist?watchlist=ai`);
    await page
      .getByRole('alert')
      .getByText(`Test ${status} failure.`, { exact: true })
      .waitFor();
    await page.waitForTimeout(300);
    assert.equal(requests, 1);
    assert.equal(await page.locator('.watchlist-metrics').count(), 0);
    await page.unroute(route);
    await page
      .getByRole('button', { name: 'Retry watchlist', exact: true })
      .click();
    await page.locator('.watchlist-metrics strong').waitFor();
  }

  // Real database overrides must affect both APIs and the capability-driven UI.
  await phase('deny-evidence', user);
  assert.equal(
    (await getApi(page, `/analytics/watchlists/ai/evidence${oracleWindow}`))
      .status,
    403,
  );
  assert.equal(
    (await getApi(page, `/analytics/watchlists/ai/series${oracleWindow}`))
      .status,
    200,
  );
  await page.reload();
  await page.locator('.watchlist-metrics strong').waitFor();
  await page
    .getByRole('button', { name: 'View data table', exact: true })
    .click();
  assert.equal(
    await page
      .getByRole('button', { name: 'View matching posts', exact: true })
      .count(),
    0,
  );
  await phase('deny-watchlists', user);
  for (const endpoint of ['meta', 'catalogue', `ai/series${oracleWindow}`]) {
    assert.equal(
      (await getApi(page, `/analytics/watchlists/${endpoint}`)).status,
      403,
    );
  }
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await phase('restore-permissions', user);

  // Source mode and recovery checks use only disposable containers.
  await phase('live', user);
  const meta = await getApi(page, '/analytics/watchlists/meta');
  assert.equal(meta.body.data.available, false);
  assert.equal(meta.body.meta.coverage.status, 'unknown');
  assert.equal(
    (await getApi(page, `/analytics/watchlists/ai/series${oracleWindow}`))
      .status,
    409,
  );
  let unavailableSeriesRequests = 0;
  const onRequest = (request) => {
    if (request.url().includes('/watchlists/ai/series?'))
      unavailableSeriesRequests++;
  };
  page.on('request', onRequest);
  await page.reload();
  await page
    .getByRole('heading', {
      name: 'Watchlist source is not connected',
      exact: true,
    })
    .waitFor();
  assert.equal(await page.locator('.watchlist-metrics').count(), 0);
  assert.equal(unavailableSeriesRequests, 0);
  page.off('request', onRequest);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await page.reload();
  await page.locator('.watchlist-metrics strong').waitFor();
  await phase('pause-db', user);
  const outage = await page.request.get(
    `${baseUrl}/api/v1/analytics/watchlists/meta`,
    { timeout: 60_000 },
  );
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  assert.equal(
    (await getApi(page, `/analytics/watchlists/ai/series${oracleWindow}`))
      .status,
    200,
  );

  // Expired sessions must return to Sign in, without stale analytics remaining.
  await page.evaluate(async () => {
    const csrf = await (await fetch('/api/v1/auth/csrf')).json();
    const response = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { [csrf.header_name]: csrf.token },
    });
    if (!response.ok) throw new Error('Logout failed');
  });
  assert.equal((await getApi(page, '/analytics/watchlists/meta')).status, 401);
  await page.reload();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(await page.locator('.watchlist-metrics').count(), 0);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${out}/watchlist-browser.json`,
    JSON.stringify(
      {
        result: 'PASS',
        checks: [
          'shared catalogue',
          'oracle counts',
          'chart/table',
          'frozen keyword evidence',
          'exclusive window and empty bucket',
          'nullable content',
          'mobile',
          'unknown URL selection',
          'API oracle consistency and clipped buckets',
          'query safety and evidence pagination',
          'chart click and keyboard dialog focus',
          'injected 403/503 retry without auth loops',
          'PostgreSQL DENY overrides',
          'real live unavailable mode',
          'backend restart preserves session',
          'database outage and recovery',
          'logout and unauthenticated access',
        ],
        errors,
      },
      null,
      2,
    ),
  );
  console.log('PASS watchlist analytics acceptance');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
