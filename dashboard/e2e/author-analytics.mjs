import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const base = 'http://frontend';
const output = '/evidence';
const oracleWindow =
  '?topic_id=tech&from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z';
const rankingRoute = '**/api/v1/analytics/authors/ranking?*';
const activityRoute = '**/api/v1/analytics/authors/series?*';
// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function phase(action, user) {
  fs.writeFileSync(`${output}/phase.tmp`, JSON.stringify({ action, user }));
  fs.renameSync(`${output}/phase.tmp`, `${output}/phase.json`);
  const deadline = Date.now() + 120_000;
  while (!fs.existsSync(`${output}/${action}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
async function getApi(page, path) {
  return page.evaluate(async (endpoint) => {
    const response = await fetch(`/api/v1${endpoint}`);
    const body = response.headers
      .get('content-type')
      ?.includes('application/json')
      ? await response.json()
      : null;
    return {
      status: response.status,
      body,
      cache: response.headers.get('cache-control'),
    };
  }, path);
}
function counts(row) {
  return [row.new_post_count, row.interaction_count, row.distinct_engagers];
}
async function getRanking(page, window = oracleWindow, suffix = '') {
  const result = await getApi(
    page,
    `/analytics/authors/ranking${window}${suffix}`,
  );
  assert.equal(result.status, 200);
  assert.equal(result.cache, 'no-store');
  return result.body;
}
async function verifyApiOracle(page) {
  const baseRank = await getRanking(page);
  assert.deepEqual(
    baseRank.data.items.map((row) => [row.author_did, ...counts(row)]),
    [
      ['did:plc:d', 0, 4, 1],
      ['did:plc:a', 2, 3, 2],
      ['did:plc:b', 1, 2, 2],
    ],
  );
  assert.equal(baseRank.meta.fixture_id, 'authors-demo-v1');
  assert(
    !/post_uri|actor_did|avg_|profile/.test(JSON.stringify(baseRank.data)),
  );
  for (const metric of ['new_post_count', 'distinct_engagers']) {
    const ranking = await getRanking(
      page,
      oracleWindow,
      `&metric=${metric}&top_n=5`,
    );
    assert.deepEqual(
      ranking.data.items.map((row) => row.author_did),
      ['did:plc:a', 'did:plc:b', 'did:plc:d'],
    );
  }
  const day = await getRanking(
    page,
    '?topic_id=tech&from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z',
  );
  assert.deepEqual(
    day.data.items.map((row) => [row.author_did, ...counts(row)]),
    [
      ['did:plc:a', 2, 4, 3],
      ['did:plc:d', 0, 4, 1],
      ['did:plc:b', 1, 2, 2],
      ['did:plc:e', 1, 1, 1],
    ],
  );
  const news = await getRanking(page, oracleWindow.replace('tech', 'news'));
  assert.deepEqual(
    news.data.items.map((row) => [row.author_did, ...counts(row)]),
    [
      ['did:plc:a', 1, 2, 2],
      ['did:plc:c', 1, 0, 0],
    ],
  );
  const quiet = await getRanking(page, oracleWindow.replace('tech', 'quiet'));
  assert.deepEqual(quiet.data.items, []);
  const clippedWindow =
    '?topic_id=tech&from=2026-11-01T00:30:00Z&to=2026-11-01T01:30:00Z';
  const clipped = await getRanking(page, clippedWindow);
  assert.deepEqual(
    clipped.data.items.map((row) => counts(row)),
    [[1, 3, 2]],
  );
  for (const author of ['a', 'b', 'd']) {
    const response = await getApi(
      page,
      `/analytics/authors/series${oracleWindow}&author_did=did:plc:${author}`,
    );
    assert.equal(response.status, 200);
    const source = baseRank.data.items.find(
      (row) => row.author_did === `did:plc:${author}`,
    );
    assert.deepEqual(counts(response.body.data.totals), counts(source));
    assert.equal(response.body.data.buckets.length, 2);
    assert.equal(
      response.body.data.buckets.reduce(
        (sum, bucket) => sum + bucket.new_post_count,
        0,
      ),
      source.new_post_count,
    );
    assert.equal(
      response.body.data.buckets.reduce(
        (sum, bucket) => sum + bucket.interaction_count,
        0,
      ),
      source.interaction_count,
    );
    assert(
      response.body.data.buckets.every(
        (bucket) => !('distinct_engagers' in bucket),
      ),
    );
  }
  const series = await getApi(
    page,
    `/analytics/authors/series${clippedWindow}&author_did=did:plc:a`,
  );
  assert.deepEqual(
    series.body.data.buckets.map((bucket) => [
      bucket.from,
      bucket.to,
      bucket.new_post_count,
      bucket.interaction_count,
      bucket.clipped,
    ]),
    [
      ['2026-11-01T00:30:00Z', '2026-11-01T01:00:00Z', 0, 1, true],
      ['2026-11-01T01:00:00Z', '2026-11-01T01:30:00Z', 1, 2, true],
    ],
  );
  for (const author of ['g', 'f', 'missing'])
    assert.equal(
      (
        await getApi(
          page,
          `/analytics/authors/series${oracleWindow}&author_did=did:plc:${author}`,
        )
      ).status,
      404,
    );
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/authors/series${clippedWindow}&author_did=did:plc:d`,
      )
    ).status,
    404,
  );
  const empty = await getRanking(
    page,
    '?topic_id=tech&from=2026-11-01T03:00:00Z&to=2026-11-01T04:00:00Z',
  );
  assert.deepEqual(empty.data.items, []);
  for (const suffix of [
    '&metric=average',
    '&bucket=hour',
    '&workspace_id=fake',
    '&source_key=fake',
    '&scope=all',
    '&language=en',
    '&topic_id=news',
    '&top_n=6',
    '&author_did=did:plc:a',
  ])
    assert.equal(
      (await getApi(page, `/analytics/authors/ranking${oracleWindow}${suffix}`))
        .status,
      400,
    );
  for (const suffix of ['&metric=interaction_count', '&top_n=10'])
    assert.equal(
      (
        await getApi(
          page,
          `/analytics/authors/series${oracleWindow}&author_did=did:plc:a${suffix}`,
        )
      ).status,
      400,
    );
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/authors/ranking${oracleWindow.replace('tech', 'missing')}`,
      )
    ).status,
    404,
  );
  for (const endpoint of ['ranking', 'series']) {
    const invalid = await getApi(
      page,
      `/analytics/authors/${endpoint}?topic_id=tech&from=2026-10-25T23:00:00Z&to=2026-10-26T01:00:00Z${endpoint === 'series' ? '&author_did=did:plc:a' : ''}`,
    );
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'FIXTURE_WINDOW_OUT_OF_RANGE');
    assert(invalid.body.field_errors.from);
  }
  fs.writeFileSync(
    `${output}/api-oracle.json`,
    JSON.stringify(
      { baseRank, day, news, quiet, clipped, series: series.body, empty },
      null,
      2,
    ),
  );
}
async function applyFilters(page) {
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page
    .getByRole('table', { name: 'Author rankings', exact: true })
    .waitFor();
}
async function waitForRelease(getRelease) {
  const deadline = Date.now() + 10_000;
  while (!getRelease()) {
    if (Date.now() > deadline)
      throw new Error('Delayed request was not intercepted');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
async function verifyDelayedRanking(page) {
  let release;
  let intercepted = 0;
  await page.route(rankingRoute, async (route) => {
    if (intercepted++ > 0) return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.data.items[0].interaction_count = 999;
    await new Promise((resolve) => {
      release = resolve;
    });
    await route
      .fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })
      .catch(() => {});
  });
  await page.reload();
  await waitForRelease(() => release);
  await applyFilters(page);
  release();
  await page.waitForTimeout(150);
  assert(
    !(
      await page.getByRole('table', { name: 'Author rankings' }).textContent()
    ).includes('999'),
  );
  await page.unroute(rankingRoute);
}
async function verifyDelayedActivity(page, cancel) {
  let release;
  await page.route(activityRoute, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      release = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page
    .getByRole('button', { name: 'View activity for did:plc:a', exact: true })
    .click();
  await waitForRelease(() => release);
  await cancel();
  release();
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.unroute(activityRoute);
}
async function verifyUiErrors(page) {
  for (const status of [403, 503]) {
    let requests = 0;
    await page.route(rankingRoute, async (route) => {
      requests++;
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          message: `Author test ${status} failure.`,
          code: 'TEST_FAILURE',
        }),
      });
    });
    await page.reload();
    await page
      .getByRole('alert')
      .getByText(`Author test ${status} failure.`, { exact: true })
      .waitFor();
    await page.waitForTimeout(200);
    assert.equal(requests, 1);
    assert.equal(await page.getByRole('table').count(), 0);
    await page.unroute(rankingRoute);
    await page
      .getByRole('button', { name: 'Retry authors', exact: true })
      .click();
    await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  }
  await verifyDelayedRanking(page);
  await verifyDelayedActivity(page, () =>
    page.getByRole('button', { name: 'Close activity', exact: true }).click(),
  );
  await verifyDelayedActivity(page, () =>
    page
      .getByRole('button', { name: 'Apply filters', exact: true })
      .evaluate((button) => button.click()),
  );
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  // A response from another snapshot/count total must stay an error, not replace the selected row.
  await page.route(activityRoute, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.totals.interaction_count = 999;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  await page
    .getByRole('button', { name: 'View activity for did:plc:a', exact: true })
    .click();
  await page.getByRole('dialog').getByRole('alert').waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('table').count(), 0);
  await page.keyboard.press('Escape');
  await page.unroute(activityRoute);
  await applyFilters(page);
}
async function verifyLongDidLayout(page) {
  await page.route(rankingRoute, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.items = Array.from({ length: body.data.top_n }, (_, index) => ({
      author_did: `did:web:${'long-author-segment-'.repeat(8)}${index}.example`,
      new_post_count: 20 - index,
      interaction_count: 20 - index,
      distinct_engagers: 1,
    }));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  await page.reload();
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Top N', exact: true }),
    '20',
  );
  await applyFilters(page);
  assert.equal(
    await page
      .getByRole('table', { name: 'Author rankings' })
      .locator('tbody tr')
      .count(),
    20,
  );
  for (const [width, height, suffix] of [
    [1440, 1000, 'desktop'],
    [375, 850, 'mobile'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: `${output}/authors-layout20-${suffix}.png`,
      fullPage: true,
    });
  }
  await page.unroute(rankingRoute);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
}
async function verifyLogoutCancellation(page) {
  let release;
  await page.route(rankingRoute, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      release = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page.reload();
  await waitForRelease(() => release);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  release();
  await page.waitForTimeout(150);
  assert.equal(
    await page.getByRole('table', { name: 'Author rankings' }).count(),
    0,
  );
  await page.unroute(rankingRoute);
}
async function verifyAcceptance(page, user, errors) {
  await verifyApiOracle(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${base}/authors`);
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  await verifyUiErrors(page);
  await verifyLongDidLayout(page);
  // Use a real active author over the daylight-saving transition, with a clipped first bucket.
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T00:30:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-11-01T07:00:00Z');
  await page
    .getByLabel('Display timezone', { exact: true })
    .fill('America/New_York');
  await applyFilters(page);
  await page
    .getByRole('button', { name: 'View activity for did:plc:a', exact: true })
    .click();
  const activity = page
    .getByRole('dialog')
    .getByRole('table', { name: 'Author hourly activity' });
  await activity.waitFor();
  assert.match(await activity.textContent(), /EDT/);
  assert.match(await activity.textContent(), /EST/);
  assert.match(await activity.textContent(), /Partial/);
  await page.screenshot({
    path: `${output}/authors-dst-clipped.png`,
    fullPage: false,
  });
  await page.keyboard.press('Escape');
  await phase('deny-evidence', user);
  assert.equal(
    (await getApi(page, `/analytics/authors/ranking${oracleWindow}`)).status,
    200,
  );
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/authors/series${oracleWindow}&author_did=did:plc:a`,
      )
    ).status,
    200,
  );
  await page.reload();
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  await page
    .getByRole('button', { name: 'View activity for did:plc:a', exact: true })
    .click();
  await page.getByRole('dialog').getByRole('table').waitFor();
  await page.keyboard.press('Escape');
  await phase('deny-analytics', user);
  for (const endpoint of [
    'meta',
    'catalogue',
    `ranking${oracleWindow}`,
    `series${oracleWindow}&author_did=did:plc:a`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/authors/${endpoint}`)).status,
      403,
    );
  assert.equal(
    (await getApi(page, '/analytics/authors/ranking?invalid=true')).status,
    403,
  );
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await phase('restore-permissions', user);
  await phase('live', user);
  const meta = await getApi(page, '/analytics/authors/meta');
  assert.equal(meta.body.data.available, false);
  assert.equal(meta.body.data.defaults, null);
  assert.equal(meta.body.meta.coverage.status, 'unknown');
  for (const endpoint of [
    'catalogue',
    `ranking${oracleWindow}`,
    `series${oracleWindow}&author_did=did:plc:a`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/authors/${endpoint}`)).status,
      409,
    );
  let dataRequests = 0;
  const observe = (request) => {
    if (/\/authors\/(ranking|series)\?/.test(request.url())) dataRequests++;
  };
  page.on('request', observe);
  await page.goto(`${base}/authors`);
  await page
    .getByRole('heading', { name: 'Author source is not connected' })
    .waitFor();
  assert.equal(dataRequests, 0);
  assert.equal(await page.getByRole('table').count(), 0);
  page.off('request', observe);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await page.reload();
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  await phase('pause-db', user);
  const outage = await page.request.get(
    `${base}/api/v1/analytics/authors/meta`,
    { timeout: 60_000 },
  );
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  assert.equal(
    (await getApi(page, `/analytics/authors/ranking${oracleWindow}`)).status,
    200,
  );
  await verifyLogoutCancellation(page);
  for (const endpoint of [
    'meta',
    'catalogue',
    `ranking${oracleWindow}`,
    `series${oracleWindow}&author_did=did:plc:a`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/authors/${endpoint}`)).status,
      401,
    );
  const other = await createAccount(page, 'Second author account');
  assert.notEqual(other, user);
  await page.goto(`${base}/authors`);
  await page.getByRole('table', { name: 'Author rankings' }).waitFor();
  // The header no longer shows the workspace name; check the session's own workspace directly.
  assert.equal(
    await page.evaluate(
      async () => (await (await fetch('/api/v1/workspace')).json()).name,
    ),
    'Second author account',
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/author-browser.json`,
    JSON.stringify(
      {
        phase: 'TEST acceptance',
        result: 'PASS',
        checks: [
          '2h-default24h-clipped-oracles',
          'recipient-self-create-distinct-semantics',
          'three-metric-orders',
          'empty-self-only-inactive404',
          'strict-query-bounds-errors',
          'activity-totals-and-grid',
          'stale-ranking-series-close-logout',
          'context-count-mismatch',
          'stable403-503-retry',
          'synthetic20-long-DID-layout1440-375',
          'DST-clipping-keyboard-focus',
          'real-USER-DENY-and-evidence-independent',
          'real-live-no-fallback',
          'restart-session-and-db-proxy-recovery',
          'anonymous401-and-second-account',
        ],
      },
      null,
      2,
    ),
  );
}

async function createAccount(page, workspaceName = 'Authors preview') {
  await page.goto(`${base}/login`);
  return page.evaluate(
    async ({ email, workspaceName }) => {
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
          throw new Error(`Account setup failed: ${response.status}`);
        return response.json();
      }
      const credentials = {
        email,
        password: 'Author implementation checks 123!',
      };
      // Register an isolated user in the disposable test database.
      await post('/auth/register', {
        ...credentials,
        display_name: 'Author reviewer',
      });
      // Login establishes the real session used by the dashboard.
      const session = await post('/auth/login', credentials);
      // Workspace creation grants the aggregate viewing context.
      await post('/workspace', { name: workspaceName });
      return session.user.id;
    },
    { email: `authors-${randomUUID()}@example.com`, workspaceName },
  );
}
const browser = await chromium.launch({
  // The disposable test network has no internet; fail webfont requests fast
  // so screenshots do not wait on them. Fonts are cosmetic.
  args: [
    '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  const user = await createAccount(page);
  await page.goto(`${base}/authors`);
  const table = page.getByRole('table', {
    name: 'Author rankings',
    exact: true,
  });
  await table.waitFor();
  async function authors() {
    return table.locator('tbody th').allTextContents();
  }
  assert.deepEqual(await authors(), [
    'did:plc:a',
    'did:plc:d',
    'did:plc:b',
    'did:plc:e',
  ]);
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T00:00:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-11-01T02:00:00Z');
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await table.waitFor();
  assert.deepEqual(await authors(), ['did:plc:d', 'did:plc:a', 'did:plc:b']);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${output}/authors-desktop.png`,
    fullPage: true,
  });
  const open = page.getByRole('button', {
    name: 'View activity for did:plc:d',
    exact: true,
  });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('table', { name: 'Author hourly activity' }).waitFor();
  assert.equal(
    await dialog.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    ),
    'rgb(19, 28, 45)',
  );
  assert.match(await dialog.locator('dl').textContent(), /Distinct engagers1/);
  await chooseOption(
    page,
    dialog.getByRole('combobox', { name: 'Activity metric' }),
    'Interactions received',
  );
  await page.screenshot({
    path: `${output}/authors-activity-desktop.png`,
    fullPage: false,
  });
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  assert(await open.evaluate((element) => element === document.activeElement));
  // Ranking metric is a server-side draft until Apply.
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Ranking metric' }),
    'New posts',
  );
  assert.deepEqual(await authors(), ['did:plc:d', 'did:plc:a', 'did:plc:b']);
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await table.waitFor();
  assert.deepEqual(await authors(), ['did:plc:a', 'did:plc:b', 'did:plc:d']);
  await page.setViewportSize({ width: 375, height: 850 });
  await page.evaluate(() => window.scrollTo(0, 0));
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: `${output}/authors-mobile.png`,
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'View activity for did:plc:a', exact: true })
    .click();
  await dialog.getByRole('table', { name: 'Author hourly activity' }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: `${output}/authors-activity-mobile.png`,
    fullPage: false,
  });
  await dialog.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.screenshot({
    path: `${output}/authors-activity-mobile-bottom.png`,
    fullPage: false,
  });
  await page.keyboard.press('Escape');
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Topic', exact: true }),
    'Quiet topic',
  );
  assert.equal(await table.count(), 0);
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page
    .getByText('No authors have eligible activity in this topic and window.', {
      exact: true,
    })
    .waitFor();
  assert.equal(await table.count(), 0);
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-10-25T23:00:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-10-26T01:00:00Z');
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page.getByRole('alert').waitFor();
  const fromField = page.getByLabel('From (UTC)', { exact: true });
  assert.equal(await fromField.getAttribute('aria-invalid'), 'true');
  assert(
    await fromField.evaluate((element) => element === document.activeElement),
  );
  if (process.argv.includes('--acceptance'))
    await verifyAcceptance(page, user, errors);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/implementation-result.json`,
    JSON.stringify(
      {
        result: 'PASS',
        checks: [
          'default24h-order',
          'explicit2h-order',
          'server-metric-draft-apply',
          'old-author-zero-posts',
          'self-only-excluded',
          'modal-counts',
          'keyboard-open-escape-focus',
          'navy-dialog',
          'empty-topic',
          'bounds-field-error-and-focus',
          'desktop1440-mobile375',
          'no-overflow-or-browser-errors',
        ],
      },
      null,
      2,
    ),
  );
} catch (error) {
  await page
    .screenshot({ path: `${output}/failure.png`, fullPage: true })
    .catch(() => {});
  throw error;
} finally {
  await browser.close();
}
