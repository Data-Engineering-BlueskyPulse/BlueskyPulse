import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const base = 'http://frontend';
const output = '/evidence';
async function createAccount(page, workspaceName = 'Activity hours preview') {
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
        display_name: 'Hours reviewer',
      });
      // Login establishes the real session used by the dashboard.
      const session = await post('/auth/login', credentials);
      // Workspace creation grants the aggregate viewing context.
      await post('/workspace', { name: workspaceName });
      return session.user.id;
    },
    { email: `hours-${randomUUID()}@example.com`, workspaceName },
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
// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function apply() {
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page
    .getByRole('table', { name: 'Top observed slots', exact: true })
    .waitFor();
}
async function noOverflow() {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'Unexpected document overflow',
  );
}
const heatmapRoute = '**/api/v1/analytics/activity-hours/heatmap?*';
const occurrenceRoute = '**/api/v1/analytics/activity-hours/occurrences?*';
const apiBase = '/api/v1/analytics/activity-hours/';
function parameters(overrides = {}) {
  const values = {
    kind: 'topic',
    value: 'tech',
    from: '2026-10-05T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    timezone: 'UTC',
    ...overrides,
  };
  if (values.kind === 'all') delete values.value;
  return new URLSearchParams(values).toString();
}
async function getApi(endpoint) {
  return page.evaluate(async (path) => {
    const response = await fetch(`/api/v1/analytics/activity-hours/${path}`);
    return {
      status: response.status,
      body: response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : null,
      cache: response.headers.get('cache-control'),
    };
  }, endpoint);
}
async function getHeatmap(overrides = {}) {
  const response = await getApi(`heatmap?${parameters(overrides)}`);
  assert.equal(response.status, 200);
  assert.equal(response.cache, 'no-store');
  return response.body;
}
async function phase(action, user) {
  fs.writeFileSync(`${output}/phase.tmp`, JSON.stringify({ action, user }));
  fs.renameSync(`${output}/phase.tmp`, `${output}/phase.json`);
  const deadline = Date.now() + 120000;
  while (!fs.existsSync(`${output}/${action}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
function cell(data, weekday, hour) {
  return data.cells.find(
    (item) => item.weekday === weekday && item.hour === hour,
  );
}
function assertGapSummary(response) {
  const { coverage } = response.data;
  let previous = -Infinity;
  let excludedHours = 0;
  for (const gap of response.meta.coverage.gaps) {
    const from = Date.parse(gap.from),
      to = Date.parse(gap.to);
    assert(from >= previous && to > from);
    assert(['partial', 'unknown', 'outside_tracking'].includes(gap.status));
    assert.equal(typeof gap.reason, 'string');
    excludedHours += (to - from) / 3600000;
    previous = to;
  }
  assert.equal(
    excludedHours,
    coverage.partial_hours +
      coverage.unknown_hours +
      coverage.outside_tracking_hours,
  );
}
async function verifyApiOracle() {
  for (const endpoint of ['meta', 'catalogue']) {
    const response = await getApi(endpoint);
    assert.equal(response.status, 200);
    assert.equal(response.body.meta.window, null);
    assert.deepEqual(response.body.meta.coverage, {
      status: 'unknown',
      gaps: [],
    });
  }
  const tech = await getHeatmap();
  assert.equal(tech.meta.fixture_id, 'activity-hours-demo-v1');
  assert.deepEqual(tech.data.coverage, {
    covered_hours: 667,
    partial_hours: 1,
    unknown_hours: 4,
    outside_tracking_hours: 0,
    requested_hours: 672,
  });
  assert.equal(tech.data.cells.length, 168);
  const monday = cell(tech.data, 1, 20);
  assert.deepEqual(monday.totals, {
    new_post_count: 20,
    interaction_count: 60,
  });
  assert.equal(monday.covered_occurrences, 3);
  assert.equal(monday.excluded_occurrences, 1);
  assert.equal(monday.avg_posts_per_occurrence, 6.666667);
  assert.equal(monday.avg_interactions_per_occurrence, 20);
  assert.equal(cell(tech.data, 1, 21).totals.new_post_count, null);
  assert.equal(cell(tech.data, 1, 0).totals.new_post_count, 0);
  assertGapSummary(tech);
  assert.equal(tech.meta.coverage.gaps.length, 5);
  for (const metric of ['new_post_count', 'interaction_count']) {
    const result = await getHeatmap({ metric, top_n: '5' });
    assert.deepEqual(
      result.data.top.map((row) => [row.weekday, row.hour]),
      [
        [1, 20],
        [2, 10],
        [1, 0],
        [1, 1],
        [1, 2],
      ],
    );
  }
  const all = await getHeatmap({ kind: 'all' });
  const en = await getHeatmap({ kind: 'language', value: 'en' });
  const unknownLanguage = await getHeatmap({
    kind: 'language',
    value: 'unknown',
  });
  assert.deepEqual(cell(all.data, 1, 20).totals, {
    new_post_count: 520,
    interaction_count: 960,
  });
  for (let index = 0; index < 168; index++) {
    for (const metric of ['new_post_count', 'interaction_count'])
      assert.equal(
        all.data.cells[index].totals[metric],
        en.data.cells[index].totals[metric] +
          unknownLanguage.data.cells[index].totals[metric],
      );
  }
  const ai = await getHeatmap({ kind: 'hashtag', value: 'ai' });
  assert.equal(ai.data.coverage.covered_hours, 336);
  assert.equal(ai.data.coverage.outside_tracking_hours, 336);
  assert.equal(cell(ai.data, 1, 20).avg_interactions_per_occurrence, 30);
  assert.equal(ai.meta.coverage.gaps.length, 1);
  assertGapSummary(ai);
  const quiet = await getHeatmap({ value: 'quiet' });
  assert.equal(quiet.data.coverage.covered_hours, 668);
  assert.equal(quiet.data.ranking_available, true);
  assert(quiet.data.top.every((row) => row.avg_posts_per_occurrence === 0));
  assert(!quiet.data.top.some((row) => row.hour === 21 && row.weekday === 1));
  const unobserved = await getHeatmap({ value: 'unobserved' });
  assert.equal(unobserved.data.reason, 'COVERAGE_UNKNOWN');
  assert.deepEqual(unobserved.data.top, []);
  assert(
    unobserved.data.cells.every(
      (row) =>
        row.totals.new_post_count === null &&
        row.avg_posts_per_occurrence === null,
    ),
  );
  const short = await getHeatmap({ to: '2026-10-12T00:00:00Z' });
  assert.equal(short.data.coverage.covered_hours, 167);
  assert.equal(short.data.reason, 'INSUFFICIENT_COVERAGE');
  assert.deepEqual(short.data.top, []);
  assert(
    short.data.cells.every((row) => row.avg_posts_per_occurrence === null),
  );
  const shortAll = await getHeatmap({
    kind: 'all',
    to: '2026-10-12T00:00:00Z',
  });
  assert.equal(shortAll.data.coverage.covered_hours, 168);
  assert.equal(shortAll.data.ranking_available, true);
  const shifted = await getHeatmap({ timezone: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(cell(shifted.data, 2, 3).totals, monday.totals);
  const detail = await getApi(`occurrences?${parameters()}&weekday=1&hour=20`);
  assert.equal(detail.status, 200);
  assert.equal(detail.cache, 'no-store');
  assert.deepEqual(detail.body.data.cell, monday);
  assert.equal(detail.body.data.items.length, 4);
  for (const metric of ['new_post_count', 'interaction_count'])
    assert.equal(
      detail.body.data.items
        .filter((item) => item.status === 'complete')
        .reduce((sum, item) => sum + item[metric], 0),
      monday.totals[metric],
    );
  assert.equal(detail.body.data.items[3].new_post_count, null);
  const dst = await getApi(
    `occurrences?${parameters({ timezone: 'America/New_York' })}&weekday=7&hour=1`,
  );
  assert.equal(dst.status, 200);
  assert.equal(dst.body.data.items.length, 5);
  assert.deepEqual(
    dst.body.data.items.slice(-2).map((item) => item.utc_offset),
    ['-04:00', '-05:00'],
  );
  assert.equal(new Set(dst.body.data.items.map((item) => item.from)).size, 5);
  for (const endpoint of [
    'meta?kind=all',
    'catalogue?source=fixture',
    `heatmap?${parameters()}&kind=all`,
    `heatmap?${parameters()}&workspace_id=wrong`,
    `heatmap?${parameters({ kind: 'all' })}&value=tech`,
    `heatmap?${parameters({ timezone: 'Asia/Kolkata' })}`,
    `heatmap?${parameters({ from: '2026-10-05T00:30:00Z' })}`,
    `heatmap?${parameters({ to: '2026-10-11T23:00:00Z' })}`,
    `heatmap?${parameters({ top_n: '20' })}`,
    `occurrences?${parameters()}&weekday=1&hour=24`,
    `occurrences?${parameters()}&weekday=1&hour=20&metric=new_post_count`,
  ])
    assert.equal((await getApi(endpoint)).status, 400, endpoint);
  assert.equal(
    (await getApi(`heatmap?${parameters({ value: 'missing' })}`)).status,
    404,
  );
  for (const endpoint of [
    `heatmap?${parameters({ to: '2026-11-03T00:00:00Z' })}`,
    `occurrences?${parameters({ to: '2026-11-03T00:00:00Z' })}&weekday=1&hour=20`,
  ]) {
    const response = await getApi(endpoint);
    assert.equal(response.status, 400);
    assert.equal(response.body.code, 'FIXTURE_WINDOW_OUT_OF_RANGE');
    assert.deepEqual(Object.keys(response.body.field_errors), ['to']);
  }
  fs.writeFileSync(
    `${output}/api-oracle.json`,
    JSON.stringify(
      {
        result: 'PASS',
        tech,
        all,
        en,
        ai,
        quiet,
        unobserved,
        short,
        shortAll,
        detail: detail.body,
        dst: dst.body,
      },
      null,
      2,
    ),
  );
}
async function loadTech() {
  await page.goto(`${base}/hours?kind=topic&value=tech`);
  await page
    .getByRole('table', { name: 'Top observed slots', exact: true })
    .waitFor();
  await chooseOption(page, page.getByLabel('Display timezone'), 'UTC');
  await apply();
}
async function waitForRelease(getRelease) {
  const deadline = Date.now() + 10000;
  while (!getRelease()) {
    if (Date.now() > deadline)
      throw new Error('Delayed request was not intercepted');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
async function verifyAsyncAndRetry() {
  for (const status of [403, 503]) {
    let requests = 0;
    await page.route(heatmapRoute, async (route) => {
      requests++;
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'TEST_FAILURE',
          message: `Activity test ${status} failure.`,
        }),
      });
    });
    await page.reload();
    await page
      .getByRole('alert')
      .getByText(`Activity test ${status} failure.`, { exact: true })
      .waitFor();
    await page.waitForTimeout(200);
    assert.equal(requests, 1);
    assert.equal(await page.getByRole('table').count(), 0);
    await page.unroute(heatmapRoute);
    await page
      .getByRole('button', { name: 'Retry activity hours', exact: true })
      .click();
    await page
      .getByRole('table', { name: 'Top observed slots', exact: true })
      .waitFor();
  }
  let release;
  let intercepted = 0;
  await page.route(heatmapRoute, async (route) => {
    if (intercepted++ > 0) return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.data.metric = 'interaction_count';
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
  await apply();
  release();
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole('alert').count(), 0);
  await page.unroute(heatmapRoute);
  for (const cancel of ['close', 'apply']) {
    let releaseDetail;
    await page.route(occurrenceRoute, async (route) => {
      const response = await route.fetch();
      await new Promise((resolve) => {
        releaseDetail = resolve;
      });
      await route.fulfill({ response }).catch(() => {});
    });
    await page.getByRole('button', { name: /^Monday 20:00:/ }).click();
    await waitForRelease(() => releaseDetail);
    if (cancel === 'close')
      await page
        .getByRole('button', { name: 'Close occurrences', exact: true })
        .click();
    else {
      // Simulate an applied context change; native modal background is inert to real clicks.
      await page
        .getByRole('button', { name: 'Apply filters', exact: true })
        .evaluate((button) => button.click());
    }
    releaseDetail();
    await page.waitForTimeout(150);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.unroute(occurrenceRoute);
    await page
      .getByRole('table', { name: 'Top observed slots', exact: true })
      .waitFor();
  }
  await page.route(occurrenceRoute, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.cell.totals.new_post_count = 999;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  await page.getByRole('button', { name: /^Monday 20:00:/ }).click();
  await page.getByRole('dialog').getByRole('alert').waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('table').count(), 0);
  await page.keyboard.press('Escape');
  await page.unroute(occurrenceRoute);
  await apply();
}
async function verifyRouteAndLayout() {
  await page.getByLabel('From (UTC)').fill('2026-10-12T00:00:00Z');
  await chooseOption(page, page.getByLabel('Scope value'), 'Quiet topic');
  assert.equal(await page.getByRole('table').count(), 0);
  assert.equal(
    await page.getByLabel('From (UTC)').inputValue(),
    '2026-10-12T00:00:00Z',
  );
  await apply();
  await page.goBack();
  await chooseOption(page, page.getByLabel('Scope value'), 'Technology');
  assert.equal(
    await page.getByLabel('From (UTC)').inputValue(),
    '2026-10-12T00:00:00Z',
  );
  await apply();
  await page.reload();
  await page
    .getByRole('table', { name: 'Top observed slots', exact: true })
    .waitFor();
  assert.equal(
    await page.getByLabel('From (UTC)').inputValue(),
    '2026-10-05T00:00:00Z',
  );
  for (const query of [
    'kind=topic&value=missing',
    'kind=all&kind=all',
    'kind=all&source=fixture',
  ]) {
    await page.goto(`${base}/hours?${query}`);
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('table').count(), 0);
  }
  // Long catalogue names are a synthetic layout case, never runtime fixture counts.
  await page.route(
    '**/api/v1/analytics/activity-hours/catalogue',
    async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.data.topics[0].name =
        'An unusually long observed topic label '.repeat(8);
      await route.fulfill({ response, body: JSON.stringify(body) });
    },
  );
  await loadTech();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await noOverflow();
  await page.screenshot({
    path: `${output}/hours-long-label-desktop.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await noOverflow();
  await page
    .getByText('Inspect all 168 activity cells', { exact: true })
    .click();
  const raw = page.getByRole('table', { name: 'Activity cells', exact: true });
  assert.equal(await raw.getByRole('row').count(), 169);
  await raw.getByRole('row').nth(1).scrollIntoViewIfNeeded();
  await noOverflow();
  await page.screenshot({ path: `${output}/hours-raw-mobile.png` });
  await page
    .getByText('Inspect all 168 activity cells', { exact: true })
    .click();
  await page.screenshot({
    path: `${output}/hours-long-label-mobile.png`,
    fullPage: true,
  });
  await page.unroute('**/api/v1/analytics/activity-hours/catalogue');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadTech();
  await chooseOption(
    page,
    page.getByLabel('Display timezone'),
    'America/New_York',
  );
  await apply();
  await page.getByRole('button', { name: /^Sunday 01:00:/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('table', { name: 'Hour occurrences', exact: true })
    .waitFor();
  assert.equal(await dialog.getByRole('row').count(), 6);
  assert((await dialog.textContent()).includes('-04:00'));
  assert((await dialog.textContent()).includes('-05:00'));
  await page.screenshot({ path: `${output}/hours-dst-occurrences.png` });
  await page.keyboard.press('Escape');
}
async function verifyAcceptance(user) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await verifyApiOracle();
  await loadTech();
  await verifyAsyncAndRetry();
  await verifyRouteAndLayout();
  await phase('deny-evidence', user);
  assert.equal((await getApi(`heatmap?${parameters()}`)).status, 200);
  assert.equal(
    (await getApi(`occurrences?${parameters()}&weekday=1&hour=20`)).status,
    200,
  );
  await phase('deny-analytics', user);
  for (const endpoint of [
    'meta?invalid=1',
    'catalogue',
    `heatmap?${parameters()}`,
    'occurrences?invalid=1',
  ])
    assert.equal((await getApi(endpoint)).status, 403);
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await phase('restore-permissions', user);
  await phase('live', user);
  const metadata = await getApi('meta');
  assert.equal(metadata.body.data.available, false);
  assert.equal(metadata.body.data.defaults, null);
  assert.deepEqual(metadata.body.meta.coverage, {
    status: 'unknown',
    gaps: [],
  });
  for (const endpoint of [
    'catalogue',
    `heatmap?${parameters()}`,
    `occurrences?${parameters()}&weekday=1&hour=20`,
  ])
    assert.equal((await getApi(endpoint)).status, 409);
  let dataRequests = 0;
  const observe = (request) => {
    if (/\/activity-hours\/(heatmap|occurrences)\?/.test(request.url()))
      dataRequests++;
  };
  page.on('request', observe);
  await page.goto(`${base}/hours`);
  await page
    .getByRole('heading', { name: 'Activity coverage source is not connected' })
    .waitFor();
  assert.equal(dataRequests, 0);
  assert.equal(await page.getByRole('table').count(), 0);
  page.off('request', observe);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await loadTech();
  await phase('pause-db', user);
  const outage = await page.request.get(`${base}${apiBase}meta`, {
    timeout: 60000,
  });
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  assert.equal((await getApi(`heatmap?${parameters()}`)).status, 200);
  let release;
  await page.route(heatmapRoute, async (route) => {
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
  await page.unroute(heatmapRoute);
  assert.equal(await page.getByRole('table').count(), 0);
  for (const endpoint of [
    'meta',
    'catalogue',
    `heatmap?${parameters()}`,
    `occurrences?${parameters()}&weekday=1&hour=20`,
  ])
    assert.equal((await getApi(endpoint)).status, 401);
  const second = await createAccount(page, 'Second hours account');
  assert.notEqual(second, user);
  await loadTech();
  // The header no longer shows the workspace name; check the session's own workspace directly.
  assert.equal(
    await page.evaluate(
      async () => (await (await fetch('/api/v1/workspace')).json()).name,
    ),
    'Second hours account',
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/activity-hours-browser.json`,
    JSON.stringify(
      {
        phase: 'TEST acceptance',
        result: 'PASS',
        checks: [
          '28day-all-scope-oracles',
          'complete-null-zero-pending-tracking',
          '167-vs168-covered-hour-gate',
          'exact-ranked-cells-both-metrics',
          'typed-coalesced-gaps',
          'detail-sum-denominator-and-DST-UTC-identity',
          'strict-queries-bounds-and400-focus',
          'stable403-503-retry',
          'delayed-matrix-detail-close-Apply-logout',
          'response-count-mismatch',
          'scope-URL-draft-and-reload',
          'synthetic-long-label-and168raw-mobile',
          'real-USER-permission-overrides',
          'live-no-data-requests-or-fakezero',
          'backend-restart-and-database-proxy-recovery',
          'anonymous401-and-second-account',
        ],
        errors,
      },
      null,
      2,
    ),
  );
}

try {
  fs.mkdirSync(output, { recursive: true });
  fs.rmSync(`${output}/implementation-result.json`, { force: true });
  const user = await createAccount(page);
  await page.goto(`${base}/hours?kind=topic&value=tech`);
  await page
    .getByRole('table', { name: 'Top observed slots', exact: true })
    .waitFor();
  await page.getByText(/667 complete hours of 672/).waitFor();
  await chooseOption(page, page.getByLabel('Display timezone'), 'UTC');
  await apply();
  await noOverflow();
  await page.screenshot({
    path: `${output}/hours-desktop.png`,
    fullPage: true,
  });
  // Keyboard opening and explicit native-dialog focus restoration.
  const selected = page.getByRole('button', { name: /^Monday 20:00: 6.67;/ });
  await selected.focus();
  await selected.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('table', { name: 'Hour occurrences', exact: true })
    .waitFor();
  await dialog.getByText('PENDING_ENRICHMENT', { exact: true }).waitFor();
  assert.equal(await dialog.getByRole('row').count(), 5);
  await page.screenshot({ path: `${output}/hours-occurrences-desktop.png` });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert(
    await selected.evaluate((element) => element === document.activeElement),
  );
  // Raw values remain available through the complete cell table.
  await page
    .getByText('Inspect all 168 activity cells', { exact: true })
    .click();
  assert.equal(
    await page
      .getByRole('table', { name: 'Activity cells', exact: true })
      .getByRole('row')
      .count(),
    169,
  );
  await page
    .getByText('Inspect all 168 activity cells', { exact: true })
    .click();
  // Draft metric changes do not relabel applied results until Apply.
  await chooseOption(page, page.getByLabel('Activity metric'), 'Interactions');
  assert(
    (await page.locator('.hours-summary').innerText()).includes(
      'New posts per complete occurrence',
    ),
  );
  await apply();
  await page.setViewportSize({ width: 375, height: 900 });
  await noOverflow();
  await page.screenshot({ path: `${output}/hours-mobile.png`, fullPage: true });
  await page.getByRole('button', { name: /^Monday 20:00: 20;/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('table', { name: 'Hour occurrences', exact: true })
    .waitFor();
  await noOverflow();
  await page.screenshot({ path: `${output}/hours-occurrences-mobile.png` });
  await page
    .getByRole('button', { name: 'Close occurrences', exact: true })
    .click();
  // Unobserved coverage is distinct from covered inactivity.
  await chooseOption(page, page.getByLabel('Scope value'), 'Unobserved topic');
  assert.equal(
    await page
      .getByRole('table', { name: 'Top observed slots', exact: true })
      .count(),
    0,
  );
  await apply();
  await page.getByText(/Coverage is unknown/).waitFor();
  assert.equal(
    await page
      .getByRole('table', { name: 'Top observed slots', exact: true })
      .getByRole('row')
      .count(),
    1,
  );
  // Real field validation links the error and focuses the out-of-range bound.
  await page.getByLabel('To (UTC, exclusive)').fill('2026-11-03T00:00:00Z');
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('[aria-invalid="true"]').count(), 1);
  assert(
    await page
      .getByLabel('To (UTC, exclusive)')
      .evaluate((element) => element === document.activeElement),
  );
  if (process.argv.includes('--acceptance')) await verifyAcceptance(user);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/implementation-result.json`,
    JSON.stringify(
      {
        phase: 'IMPLEMENT preview',
        result: 'PASS',
        checks: [
          'tech667-coverage',
          '28day-default',
          'metric-draft-apply',
          'keyboard-native-dialog-focus',
          'pending-excluded-occurrences',
          '168-raw-cells',
          'unknown-null-no-ranking',
          '400-only-invalid-field-focus',
          'desktop1440-mobile375-no-document-overflow',
        ],
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  throw error;
} finally {
  await browser.close();
}
