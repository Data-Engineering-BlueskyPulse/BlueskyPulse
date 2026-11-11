import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const output = '/evidence';
const oracleWindow = '?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z';
const oracleLanguages = '&langs=en&langs=vi&langs=unknown&langs=fr';
const comparisonRoute = '**/api/v1/analytics/languages/comparison?*';
const seriesRoute = '**/api/v1/analytics/languages/series?*';
const hashtagRoute = '**/api/v1/analytics/languages/top-hashtags?*';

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
function metrics(row) {
  return [
    'new_post_count',
    'active_post_count',
    'active_authors',
    'interaction_count',
    'posts_with_response',
    'avg_interaction_per_active_post',
    'response_rate',
  ].map((field) => row[field]);
}
async function comparison(
  page,
  window = oracleWindow,
  suffix = oracleLanguages,
) {
  const result = await getApi(
    page,
    `/analytics/languages/comparison${window}${suffix}`,
  );
  assert.equal(result.status, 200);
  assert.match(result.cache ?? '', /\bno-store\b/);
  return result.body;
}
async function verifyApiOracle(page) {
  const all = await comparison(page);
  const rows = Object.fromEntries(all.data.rows.map((row) => [row.lang, row]));
  assert.deepEqual(metrics(rows.en), [2, 3, 2, 3, 2, 1, 2 / 3]);
  assert.deepEqual(metrics(rows.vi), [1, 1, 1, 2, 0, 2, 0]);
  assert.deepEqual(metrics(rows.unknown), [1, 1, 1, 1, 0, 1, 0]);
  assert.deepEqual(metrics(rows.fr), [0, 0, 0, 0, 0, null, null]);
  assert.deepEqual(all.data.unknown_share, {
    unknown_active_post_count: 1,
    all_language_active_post_count: 5,
    value: 0.2,
  });
  assert(!JSON.stringify(all.data).includes('post_uri'));
  const onlyEnglish = await comparison(page, oracleWindow, '&langs=en');
  assert.deepEqual(onlyEnglish.data.unknown_share, all.data.unknown_share);
  const day = await comparison(
    page,
    '?from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z',
  );
  assert.deepEqual(metrics(day.data.rows[0]), [3, 4, 3, 4, 2, 1, 0.5]);
  assert.equal(day.data.unknown_share.value, 1 / 6);
  for (const [label, english] of [
    ['tech', [2, 3, 2, 3, 2, 1, 2 / 3]],
    ['news', [1, 1, 1, 0, 0, 0, 0]],
  ]) {
    const topic = await comparison(
      page,
      oracleWindow,
      `${oracleLanguages}&scope=topic&label=${label}`,
    );
    assert.deepEqual(
      metrics(topic.data.rows.find((row) => row.lang === 'en')),
      english,
    );
    assert.equal(topic.data.top_hashtags, null);
    assert.equal(topic.data.top_hashtags_status, 'unsupported_for_topic');
    const tags = await getApi(
      page,
      `/analytics/languages/top-hashtags${oracleWindow}&lang=en&scope=topic&label=${label}`,
    );
    assert.equal(tags.status, 200);
    assert.equal(tags.body.data.top_hashtags, null);
    assert.equal(tags.body.data.top_hashtags_status, 'unsupported_for_topic');
  }
  for (const [lang, expected] of [
    [
      'en',
      [
        { hashtag: 'ai', active_post_count: 2 },
        { hashtag: 'data', active_post_count: 1 },
      ],
    ],
    ['vi', [{ hashtag: 'ai', active_post_count: 1 }]],
    ['unknown', []],
    ['fr', []],
  ]) {
    const tags = await getApi(
      page,
      `/analytics/languages/top-hashtags${oracleWindow}&lang=${lang}&top_n=5`,
    );
    assert.equal(tags.status, 200);
    assert.deepEqual(tags.body.data.top_hashtags, expected);
  }
  const clippedWindow = '?from=2026-11-01T00:30:00Z&to=2026-11-01T01:30:00Z';
  const clipped = await comparison(page, clippedWindow);
  assert.deepEqual(
    metrics(clipped.data.rows.find((row) => row.lang === 'en')),
    [1, 2, 1, 2, 1, 1, 0.5],
  );
  assert.equal(clipped.data.unknown_share.value, 1 / 3);
  for (const window of [oracleWindow, clippedWindow]) {
    const series = await getApi(
      page,
      `/analytics/languages/series${window}${oracleLanguages}`,
    );
    assert.equal(series.status, 200);
    const grid = series.body.data.series[0].buckets.map((bucket) => [
      bucket.from,
      bucket.to,
    ]);
    for (const language of series.body.data.series) {
      assert.deepEqual(
        language.buckets.map((bucket) => [bucket.from, bucket.to]),
        grid,
      );
      if (language.lang === 'fr')
        assert(
          language.buckets.every(
            (bucket) =>
              bucket.new_post_count === 0 && bucket.interaction_count === 0,
          ),
        );
      if (window === clippedWindow)
        assert(
          language.buckets.every(
            (bucket) => bucket.clipped && bucket.status === 'partial',
          ),
        );
    }
    assert.equal(grid.length, 2);
    assert.equal(
      grid[0][0],
      window === oracleWindow ? '2026-11-01T00:00:00Z' : '2026-11-01T00:30:00Z',
    );
    assert.equal(
      grid[1][1],
      window === oracleWindow ? '2026-11-01T02:00:00Z' : '2026-11-01T01:30:00Z',
    );
  }
  const empty = await comparison(
    page,
    '?from=2026-11-01T03:00:00Z&to=2026-11-01T04:00:00Z',
  );
  assert.equal(empty.data.unknown_share.value, null);
  assert(
    empty.data.rows.every(
      (row) => row.row_status === 'no_activity' && row.response_rate === null,
    ),
  );
  for (const suffix of [
    '&bucket=hour',
    '&metric=active_authors',
    '&workspace_id=fake',
    '&source_key=fake',
    '&langs=en',
    '&scope=all&label=tech',
    '&timezone=UTC&timezone=UTC',
  ])
    assert.equal(
      (
        await getApi(
          page,
          `/analytics/languages/comparison${oracleWindow}&langs=en${suffix}`,
        )
      ).status,
      400,
    );
  for (const suffix of ['&langs=xx', '&langs=en&scope=topic&label=missing'])
    assert.equal(
      (
        await getApi(
          page,
          `/analytics/languages/comparison${oracleWindow}${suffix}`,
        )
      ).status,
      404,
    );
  const bounds = '?from=2026-10-25T23:30:00Z&to=2026-10-26T01:00:00Z';
  for (const endpoint of [
    `comparison${bounds}&langs=en`,
    `series${bounds}&langs=en`,
    `top-hashtags${bounds}&lang=en`,
  ]) {
    const invalid = await getApi(page, `/analytics/languages/${endpoint}`);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'FIXTURE_WINDOW_OUT_OF_RANGE');
  }
  fs.writeFileSync(
    `${output}/api-oracle.json`,
    JSON.stringify({ all, day, clipped, empty }, null, 2),
  );
}
async function applyFilters(page) {
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page
    .getByRole('table', { name: 'Language metrics', exact: true })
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
async function verifyDelayedResults(page, routePattern) {
  let releaseOld;
  let intercepted = 0;
  await page.route(routePattern, async (route) => {
    if (intercepted++ > 0) return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    if (body.data.rows) body.data.rows[0].interaction_count = 999;
    else body.data.series[0].buckets[0].interaction_count = 999;
    await new Promise((resolve) => {
      releaseOld = resolve;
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
  await waitForRelease(() => releaseOld);
  await applyFilters(page);
  releaseOld();
  await page.waitForTimeout(150);
  assert(
    !(await page
      .getByRole('table', { name: 'Language metrics' })
      .textContent()
      .then((text) => text.includes('999'))),
  );
  assert(
    !(await page
      .getByRole('table', { name: 'Hourly language activity' })
      .textContent()
      .then((text) => text.includes('999'))),
  );
  await page.unroute(routePattern);
}
async function verifyUiFaults(page) {
  for (const status of [403, 503]) {
    let requests = 0;
    await page.route(comparisonRoute, async (route) => {
      requests++;
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'TEST_FAILURE',
          message: `Language test ${status} failure.`,
        }),
      });
    });
    await page.reload();
    await page
      .getByRole('alert')
      .getByText(`Language test ${status} failure.`, { exact: true })
      .waitFor();
    await page.waitForTimeout(200);
    assert.equal(requests, 1);
    assert.equal(await page.getByRole('table').count(), 0);
    await page.unroute(comparisonRoute);
    await page
      .getByRole('button', { name: 'Retry languages', exact: true })
      .click();
    await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  }
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T00:00:01Z');
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page.getByRole('alert').waitFor();
  const field = page.getByLabel('From (UTC)', { exact: true });
  assert.equal(await field.getAttribute('aria-invalid'), 'true');
  assert(await field.evaluate((element) => element === document.activeElement));
  assert(await field.getAttribute('aria-describedby'));
  await field.fill('2026-11-01T00:00:00Z');
  await applyFilters(page);
  for (const route of [comparisonRoute, seriesRoute])
    await verifyDelayedResults(page, route);
  await verifyDelayedHashtags(page, () =>
    page.getByRole('button', { name: 'Close hashtags', exact: true }).click(),
  );
  await verifyDelayedHashtags(page, () => applyFilters(page));
}
async function verifyDelayedHashtags(page, cancelPanel) {
  let releasePanel;
  await page.route(hashtagRoute, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      releasePanel = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Hashtag language' }),
    'English',
  );
  await waitForRelease(() => releasePanel);
  await cancelPanel();
  releasePanel();
  await page.waitForTimeout(150);
  assert.equal(
    await page.getByRole('table', { name: 'Top language hashtags' }).count(),
    0,
  );
  await page.unroute(hashtagRoute);
}
async function verifyLogoutCancellation(page) {
  let releaseOld;
  await page.route(comparisonRoute, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      releaseOld = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page.reload();
  await waitForRelease(() => releaseOld);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  releaseOld();
  await page.waitForTimeout(150);
  assert.equal(
    await page.getByRole('table', { name: 'Language metrics' }).count(),
    0,
  );
  await page.unroute(comparisonRoute);
}
async function verifyRuntimeAcceptance(page, user, errors) {
  await verifyApiOracle(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${baseUrl}/languages?lang=en&lang=vi&lang=unknown&lang=fr`);
  await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  await page
    .getByLabel('Display timezone', { exact: true })
    .fill('America/New_York');
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T05:30:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-11-01T07:00:00Z');
  await applyFilters(page);
  const hourly = page.getByRole('table', { name: 'Hourly language activity' });
  assert.match(await hourly.textContent(), /EDT/);
  assert.match(await hourly.textContent(), /EST/);
  assert.match(await hourly.textContent(), /Partial/);
  await page.getByRole('combobox', { name: 'Timeline metric' }).click();
  assert.equal(await page.getByRole('option').count(), 2);
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${output}/languages-dst-clipped.png`,
    fullPage: true,
  });
  // Selection edits clear the old result and must not fetch unsupported topic hashtags.
  let topicHashtagRequests = 0;
  const countHashtags = (request) => {
    if (request.url().includes('/languages/top-hashtags?'))
      topicHashtagRequests++;
  };
  page.on('request', countHashtags);
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Scope/ }),
    'One topic',
  );
  assert.equal(
    await page.getByRole('table', { name: 'Language metrics' }).count(),
    0,
  );
  assert.equal(
    await page.getByLabel('From (UTC)', { exact: true }).inputValue(),
    '2026-11-01T05:30:00Z',
  );
  await applyFilters(page);
  await page
    .getByText(/Top hashtags are unavailable for topic scope/)
    .waitFor();
  assert.equal(topicHashtagRequests, 0);
  page.off('request', countHashtags);
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Scope/ }),
    'All posts',
  );
  await applyFilters(page);
  await verifyUiFaults(page);
  // Database-backed USER overrides verify authorization independently of UI controls.
  await phase('deny-evidence', user);
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/languages/comparison${oracleWindow}${oracleLanguages}`,
      )
    ).status,
    200,
  );
  await page.reload();
  await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  await phase('deny-analytics', user);
  for (const endpoint of [
    'meta',
    'catalogue',
    `comparison${oracleWindow}${oracleLanguages}`,
    `series${oracleWindow}${oracleLanguages}`,
    `top-hashtags${oracleWindow}&lang=en`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/languages/${endpoint}`)).status,
      403,
    );
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await phase('restore-permissions', user);
  await phase('live', user);
  const meta = await getApi(page, '/analytics/languages/meta');
  assert.equal(meta.body.data.available, false);
  assert.equal(meta.body.data.defaults, null);
  assert.equal(meta.body.meta.coverage.status, 'unknown');
  for (const endpoint of [
    'catalogue',
    `comparison${oracleWindow}${oracleLanguages}`,
    `series${oracleWindow}${oracleLanguages}`,
    `top-hashtags${oracleWindow}&lang=en&scope=topic&label=tech`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/languages/${endpoint}`)).status,
      409,
    );
  let unavailableDataRequests = 0;
  const countUnavailable = (request) => {
    if (/\/languages\/(comparison|series|top-hashtags)\?/.test(request.url()))
      unavailableDataRequests++;
  };
  page.on('request', countUnavailable);
  await page.goto(`${baseUrl}/languages`);
  await page
    .getByRole('heading', { name: 'Language source is not connected' })
    .waitFor();
  assert.equal(await page.getByRole('table').count(), 0);
  assert.equal(unavailableDataRequests, 0);
  page.off('request', countUnavailable);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await page.reload();
  await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  await phase('pause-db', user);
  const outage = await page.request.get(
    `${baseUrl}/api/v1/analytics/languages/meta`,
    { timeout: 60_000 },
  );
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/languages/comparison${oracleWindow}${oracleLanguages}`,
      )
    ).status,
    200,
  );
  await verifyLogoutCancellation(page);
  for (const endpoint of [
    'meta',
    'catalogue',
    `comparison${oracleWindow}${oracleLanguages}`,
    `series${oracleWindow}${oracleLanguages}`,
    `top-hashtags${oracleWindow}&lang=en`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/languages/${endpoint}`)).status,
      401,
    );
  await page.reload();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  const secondUser = await createAccount(page, 'Second language account');
  assert.notEqual(secondUser, user);
  await page.goto(`${baseUrl}/languages`);
  await page.getByRole('table', { name: 'Language metrics' }).waitFor();
  // The header no longer shows the workspace name; check the session's own workspace directly.
  assert.equal(
    await page.evaluate(
      async () => (await (await fetch('/api/v1/workspace')).json()).name,
    ),
    'Second language account',
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/language-browser.json`,
    JSON.stringify(
      {
        phase: 'TEST acceptance',
        result: 'PASS',
        checks: [
          'all2h-and-default24h-oracles',
          'whole-window-distinct-target-authors',
          'self-and-old-target',
          'unknown-share-before-language-selection',
          'null-zero-inactive',
          'shared-clipped-grid',
          'all-topic-hashtag-contract',
          'strict-query-bounds-404',
          'DST-and-keyboard-apply',
          'stale-comparison-series-panel',
          'close-panel-and-logout-cancellation',
          '400-field-focus',
          '403-503-stable-retry',
          'real-USER-DENY',
          'evidence-DENY-aggregate-allowed',
          'live-unavailable-no-fallback',
          'backend-restart-and-db-recovery',
          '401-logout-and-second-account',
          'desktop1440-mobile375',
        ],
      },
      null,
      2,
    ),
  );
}

async function createAccount(page, workspaceName = 'Language preview') {
  await page.goto(`${baseUrl}/login`);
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
        password: 'Language implementation checks 123!',
      };
      // Register a disposable account in the isolated test database.
      await post('/auth/register', {
        ...credentials,
        display_name: 'Language reviewer',
      });
      // Login establishes the same session used by UI/API requests.
      const session = await post('/auth/login', credentials);
      // Workspace creation supplies the aggregate permission context.
      await post('/workspace', { name: workspaceName });
      return session.user.id;
    },
    { email: `languages-${randomUUID()}@example.com`, workspaceName },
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
  await page.goto(`${baseUrl}/languages?lang=en&lang=vi&lang=unknown&lang=fr`);
  const table = page.getByRole('table', {
    name: 'Language metrics',
    exact: true,
  });
  await table.waitFor();
  assert.match(await table.textContent(), /50%/);
  // Use the explicit two-hour oracle, preserving the exclusive right boundary.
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
  assert.match(await table.textContent(), /66.67%/);
  assert.match(await table.textContent(), /No activity/);
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Comparison metric' }),
    'Response rate',
  );
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Hashtag language' }),
    'English',
  );
  await page.getByRole('table', { name: 'Top language hashtags' }).waitFor();
  assert.match(
    await page
      .getByRole('table', { name: 'Top language hashtags' })
      .textContent(),
    /#ai2/,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${output}/languages-desktop.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 850 });
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    'Document must not overflow horizontally',
  );
  await page.screenshot({
    path: `${output}/languages-mobile.png`,
    fullPage: true,
  });
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Scope/ }),
    'One topic',
  );
  assert.equal(await table.count(), 0);
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await table.waitFor();
  await page
    .getByText(/Top hashtags are unavailable for topic scope/)
    .waitFor();
  assert.equal(
    await page.getByRole('table', { name: 'Top language hashtags' }).count(),
    0,
  );
  if (process.argv.includes('--acceptance'))
    await verifyRuntimeAcceptance(page, user, errors);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/implementation-result.json`,
    JSON.stringify(
      {
        status: 'passed',
        checks: [
          'default24h',
          'explicit2h-oracle',
          'inactive-null',
          'response-percent',
          'all-scope-hashtags',
          'topic-unsupported',
          'draft-apply',
          'desktop1440',
          'mobile375',
          'no-document-overflow',
          'no-browser-errors',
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
