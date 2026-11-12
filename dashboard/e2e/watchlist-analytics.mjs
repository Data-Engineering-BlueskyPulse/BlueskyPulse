import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BASE_URL,
  EVIDENCE,
  assertNoOverflow,
  chooseOption,
  createAccount,
  getApi,
  launchBrowser,
  phase,
} from './support.mjs';
const oracleWindow =
  '?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z&bucket=hour&timezone=UTC';

// Only the coordinator may change test containers or stored permissions.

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

const browser = await launchBrowser();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { userId: user } = await createAccount(page, {
    label: 'watchlist',
    workspaceName: 'Watchlist analytics test',
  });
  await checkOracleApi(page);
  await page.goto(`${BASE_URL}/watchlist?watchlist=ai`);
  await page.locator('.watchlist-metrics strong').waitFor();
  await applyOracleWindow(page);
  assert.equal(
    await page.locator('.watchlist-metrics strong').innerText(),
    '2',
  );
  await page.screenshot({
    path: `${EVIDENCE}/watchlist-desktop.png`,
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
  await assertNoOverflow(page);
  await page.screenshot({
    path: `${EVIDENCE}/watchlist-mobile.png`,
    fullPage: true,
  });

  await page.goto(`${BASE_URL}/watchlist?watchlist=missing`);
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
    await page.goto(`${BASE_URL}/watchlist?watchlist=ai`);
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
    `${BASE_URL}/api/v1/analytics/watchlists/meta`,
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
    `${EVIDENCE}/watchlist-browser.json`,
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
