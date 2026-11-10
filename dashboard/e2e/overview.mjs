import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const base = 'http://frontend';
const output = '/evidence';
async function createAccount(page, workspaceName = 'Overview preview') {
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
        password: 'Overview implementation checks 123!',
      };
      // Register an isolated user in the disposable test database.
      await post('/auth/register', {
        ...credentials,
        display_name: 'Overview reviewer',
      });
      // Login establishes the real session used by the dashboard.
      const session = await post('/auth/login', credentials);
      // Workspace creation grants the aggregate viewing context.
      await post('/workspace', { name: workspaceName });
      return session.user.id;
    },
    { email: `overview-${randomUUID()}@example.com`, workspaceName },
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
const requests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => requests.push(request.url()));
// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function ready() {
  for (const name of ['Overview topic totals', 'Overview languages'])
    await page.getByRole('table', { name, exact: true }).waitFor();
  await page
    .getByRole('list', { name: 'Overview posts', exact: true })
    .or(
      page.getByText(
        'No posts received interactions in this topic and window.',
        { exact: true },
      ),
    )
    .waitFor();
  await page
    .getByRole('table', { name: 'Overview authors', exact: true })
    .or(
      page.getByText(
        'No authors have eligible activity in this topic and window.',
        { exact: true },
      ),
    )
    .waitFor();
}
async function apply() {
  await page
    .getByRole('button', { name: 'Apply overview filters', exact: true })
    .click();
  await ready();
}
async function noOverflow() {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'Unexpected document overflow',
  );
}
try {
  fs.mkdirSync(output, { recursive: true });
  fs.rmSync(`${output}/implementation-result.json`, { force: true });
  fs.rmSync(`${output}/overview-browser.json`, { force: true });
  const user = await createAccount(page);
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await ready();
  await page.goto(`${base}/?topics=tech&topics=news`);
  await ready();
  const applied = page.getByRole('region', {
    name: 'Applied overview filters',
  });
  assert(
    (await applied.textContent()).includes('Active topic: Technology (tech).'),
  );
  const topicTable = page.getByRole('table', {
    name: 'Overview topic totals',
    exact: true,
  });
  assert(
    (
      await topicTable
        .getByRole('row')
        .filter({ hasText: 'Technology' })
        .textContent()
    ).includes('5'),
  );
  const english = page
    .getByRole('table', { name: 'Overview languages', exact: true })
    .getByRole('row')
    .filter({ hasText: 'English' });
  assert((await english.textContent()).includes('3'));
  assert(await page.getByLabel('Refresh every 60 seconds').isDisabled());
  for (const id of [
    'br1-demo-v1',
    'top-posts-demo-v1',
    'language-demo-v1',
    'authors-demo-v1',
  ])
    await page.getByText(id, { exact: true }).waitFor();
  await noOverflow();
  await page.screenshot({
    path: `${output}/overview-desktop.png`,
    fullPage: true,
  });
  // Shared scope remains applied until the user explicitly submits draft edits.
  await chooseOption(page, page.getByLabel('Active topic'), 'News');
  assert(
    (await applied.textContent()).includes('Active topic: Technology (tech).'),
  );
  await apply();
  assert((await applied.textContent()).includes('Active topic: News (news).'));
  await chooseOption(page, page.getByLabel('Active topic'), 'Technology');
  await apply();
  await page.setViewportSize({ width: 375, height: 900 });
  await noOverflow();
  await page.screenshot({
    path: `${output}/overview-mobile.png`,
    fullPage: true,
  });
  // Validate clipped-hour geometry through the existing real provider API.
  await page.getByLabel('From (UTC)').fill('2026-11-01T00:30:00Z');
  await page.getByLabel('To (UTC, exclusive)').fill('2026-11-01T01:30:00Z');
  await apply();
  await page.getByText('Inspect hourly raw values', { exact: true }).click();
  await page
    .getByRole('table', { name: 'Overview hourly values', exact: true })
    .getByText('Clipped', { exact: true })
    .first()
    .waitFor();
  await page.getByText('Inspect hourly raw values', { exact: true }).click();
  await page.getByLabel('From (UTC)').fill('2026-11-01T00:00:00Z');
  await page.getByLabel('To (UTC, exclusive)').fill('2026-11-02T00:00:00Z');
  await apply();
  // A local error and Retry must not discard or reload working peers.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/v1/analytics/posts/ranking?*', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'PREVIEW_FAILURE',
        message: 'Posts preview temporarily unavailable.',
      }),
    }),
  );
  await page
    .getByRole('button', { name: 'Apply overview filters', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .waitFor();
  await page
    .getByRole('table', { name: 'Overview authors', exact: true })
    .waitFor();
  await page
    .getByRole('table', { name: 'Overview languages', exact: true })
    .waitFor();
  await page.screenshot({
    path: `${output}/overview-local-error.png`,
    fullPage: true,
  });
  await page.unroute('**/api/v1/analytics/posts/ranking?*');
  const count = requests.filter((url) =>
    url.includes('/analytics/br1/series?'),
  ).length;
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .click();
  await page
    .getByRole('list', { name: 'Overview posts', exact: true })
    .waitFor();
  assert.equal(
    requests.filter((url) => url.includes('/analytics/br1/series?')).length,
    count,
  );
  // This is a transport-only redaction display case, not a real permission override.
  await page.route('**/api/v1/analytics/posts/meta', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.capabilities.evidence = false;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await page.route('**/api/v1/analytics/posts/ranking?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const row of body.data.items) {
      row.preview = null;
      row.preview_status = 'restricted';
    }
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await page.reload();
  await ready();
  await page.setViewportSize({ width: 375, height: 900 });
  await noOverflow();
  await page
    .getByText('Post preview is restricted.', { exact: true })
    .first()
    .waitFor();
  await page.screenshot({
    path: `${output}/overview-restricted-mobile.png`,
    fullPage: true,
  });
  await page.unroute('**/api/v1/analytics/posts/meta');
  await page.unroute('**/api/v1/analytics/posts/ranking?*');
  // Synthetic long labels/DID/text stress layout without changing runtime fixture counts.
  await page.route(
    '**/api/v1/analytics/br1/labels?kind=topic',
    async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.data.labels[0].name = 'LongObservedTopic'.repeat(30);
      await route.fulfill({ response, body: JSON.stringify(body) });
    },
  );
  await page.route('**/api/v1/analytics/authors/ranking?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.items[0].author_did = `did:web:${'long-author-'.repeat(24)}example`;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await page.route('**/api/v1/analytics/posts/ranking?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.data.items[0].preview)
      body.data.items[0].preview.text = 'LongPostContent'.repeat(100);
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await page.reload();
  await ready();
  await noOverflow();
  await page.screenshot({
    path: `${output}/overview-long-content-mobile.png`,
    fullPage: true,
  });
  await page.unrouteAll({ behavior: 'wait' });
  // A real form validation error focuses the offending time field.
  await page.getByLabel('To (UTC, exclusive)').fill('2026-11-01T00:00:00Z');
  await page
    .getByRole('button', { name: 'Apply overview filters', exact: true })
    .click();
  await page.getByRole('alert').waitFor();
  assert(
    await page
      .getByLabel('To (UTC, exclusive)')
      .evaluate((element) => element === document.activeElement),
  );
  assert(
    !requests.some((url) =>
      /\/analytics\/(br1\/(top|evidence)|posts\/detail|languages\/(series|hashtags)|authors\/series|activity-hours\/(heatmap|occurrences)|watchlists\/(series|evidence))/.test(
        url,
      ),
    ),
  );
  assert.deepEqual(errors, []);
  if (process.argv.includes('--acceptance')) await verifyAcceptance(user);
  fs.writeFileSync(
    `${output}/implementation-result.json`,
    JSON.stringify(
      {
        phase: 'IMPLEMENT preview',
        result: 'PASS',
        checks: [
          'onboarding-skip-to-real-overview',
          'four-independent-fixture-identities-and-oracles',
          'draft-vs-applied-topic-scope',
          'shared-clipped-window',
          'per-panel503-retry-does-not-reload-peers',
          'synthetic-redaction-display',
          'long-content375-no-overflow',
          'keyboard-form-error-focus',
          'no-detail-or-extra-data-requests',
          'desktop1440-mobile375',
        ],
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  fs.writeFileSync(
    `${output}/failure-layout.json`,
    JSON.stringify(
      await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        offenders: [...document.querySelectorAll('body *')]
          .filter(
            (element) =>
              element.getBoundingClientRect().right > innerWidth + 1 &&
              getComputedStyle(element).overflowX !== 'auto',
          )
          .map((element) => ({
            tag: element.tagName,
            className: element.className,
            width: Math.round(element.getBoundingClientRect().width),
            right: Math.round(element.getBoundingClientRect().right),
          }))
          .slice(0, 30),
      })),
      null,
      2,
    ),
  );
  await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  throw error;
} finally {
  await browser.close();
}

// Full acceptance adds real API/permission/runtime checks to the smaller preview.
async function phase(action, user) {
  const id = randomUUID();
  fs.writeFileSync(`${output}/phase.tmp`, JSON.stringify({ id, action, user }));
  fs.renameSync(`${output}/phase.tmp`, `${output}/phase.json`);
  const deadline = Date.now() + 120000;
  while (!fs.existsSync(`${output}/${id}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function getApi(endpoint) {
  return page.evaluate(async (path) => {
    const response = await fetch(`/api/v1/analytics/${path}`);
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      body: await response.json(),
    };
  }, endpoint);
}

function dataEndpoints(topic = 'tech') {
  const window =
    'from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z&timezone=UTC';
  return [
    `br1/series?kind=topic&labels=${topic}&bucket=hour&${window}`,
    `posts/ranking?scope=topic&label=${topic}&top_n=5&weight_like=1&weight_repost=1&weight_reply=1&weight_quote=1&${window}`,
    `languages/comparison?scope=topic&label=${topic}&langs=en&langs=unknown&${window}`,
    `authors/ranking?topic_id=${topic}&metric=interaction_count&top_n=5&${window}`,
  ];
}

async function loadOverview(query = 'topics=tech&topics=news') {
  await page.goto(`${base}/?${query}`);
  await ready();
}

async function waitUntil(predicate) {
  const deadline = Date.now() + 15000;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error('Expected asynchronous test event');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function verifyApiOracle() {
  const responses = [];
  for (const endpoint of dataEndpoints()) {
    const response = await getApi(endpoint);
    assert.equal(response.status, 200, endpoint);
    assert.equal(response.cache, 'no-store');
    responses.push(response.body);
  }
  assert.deepEqual(
    responses.map((response) => response.meta.fixture_id),
    ['br1-demo-v1', 'top-posts-demo-v1', 'language-demo-v1', 'authors-demo-v1'],
  );
  assert.equal(responses[0].data.series[0].total, 5);
  assert.deepEqual(
    responses[1].data.items.map((row) => row.score),
    [6, 5],
  );
  const english = responses[2].data.rows.find((row) => row.lang === 'en');
  assert.deepEqual(
    [
      english.new_post_count,
      english.active_post_count,
      english.interaction_count,
    ],
    [3, 4, 4],
  );
  assert.deepEqual(
    responses[3].data.items.map((row) => [
      row.author_did,
      row.new_post_count,
      row.interaction_count,
      row.distinct_engagers,
    ]),
    [
      ['did:plc:a', 2, 4, 3],
      ['did:plc:d', 0, 4, 1],
      ['did:plc:b', 1, 2, 2],
      ['did:plc:e', 1, 1, 1],
    ],
  );
  fs.writeFileSync(
    `${output}/api-oracle.json`,
    JSON.stringify(responses, null, 2),
  );
}

async function verifySelectionAndIsolation() {
  // Unsupported topics must not fall back to all-scope requests.
  let unsupportedRequests = 0;
  const observe = (request) => {
    if (/\/(posts\/ranking|languages\/comparison)\?/.test(request.url()))
      unsupportedRequests++;
  };
  page.on('request', observe);
  await page.goto(`${base}/?topics=quiet`);
  await page
    .getByRole('table', { name: 'Overview topic totals', exact: true })
    .waitFor();
  await page
    .getByText(
      'The active topic is not supported by this panel. Choose another topic.',
      { exact: true },
    )
    .first()
    .waitFor();
  assert.equal(unsupportedRequests, 0);
  page.off('request', observe);
  for (const query of [
    'topics=missing',
    'topics=tech&topics=tech',
    'topics=tech&active_topic=news',
    'topics=tech&timezone=bad',
    'topics=tech&from=2026-11-01T00:00:00Z',
    'topics=tech&workspace_id=other',
  ]) {
    await page.goto(`${base}/?${query}`);
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('table').count(), 0);
  }
  await loadOverview('topics=tech');
  await page.getByRole('checkbox', { name: 'News', exact: true }).check();
  await chooseOption(page, page.getByLabel('Active topic'), 'News');
  await apply();
  await page.goBack();
  await ready();
  assert.equal(
    await page.getByLabel('Active topic').textContent(),
    'Technology',
  );
  await page.goForward();
  await ready();
  assert.equal(await page.getByLabel('Active topic').textContent(), 'News');
  await page.reload();
  await ready();
  assert.equal(await page.getByLabel('Active topic').textContent(), 'News');

  // A slow source does not hold up sources that already have a valid context.
  let releaseSource;
  await page.route('**/api/v1/analytics/posts/meta', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      releaseSource = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto(`${base}/?topics=tech&topics=news`);
  await waitUntil(() => releaseSource);
  await page
    .getByRole('table', { name: 'Overview authors', exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole('list', { name: 'Overview posts', exact: true })
      .count(),
    0,
  );
  releaseSource();
  await ready();
  await page.unroute('**/api/v1/analytics/posts/meta');

  // Late data from an obsolete Apply cannot replace the newer News result.
  let releaseData;
  await page.route('**/api/v1/analytics/posts/ranking?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('label') !== 'tech')
      return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    for (const row of body.data.items) {
      if (row.preview) row.preview.text = 'STALE_TECH_RESULT_MUST_NOT_RENDER';
    }
    await new Promise((resolve) => {
      releaseData = resolve;
    });
    await route
      .fulfill({ response, body: JSON.stringify(body) })
      .catch(() => {});
  });
  await page
    .getByRole('button', { name: 'Apply overview filters', exact: true })
    .click();
  await waitUntil(() => releaseData);
  await chooseOption(page, page.getByLabel('Active topic'), 'News');
  await apply();
  const newsPosts = await page
    .getByRole('list', { name: 'Overview posts', exact: true })
    .textContent();
  releaseData();
  await page.unrouteAll({ behavior: 'wait' });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.equal(
    await page
      .getByText('STALE_TECH_RESULT_MUST_NOT_RENDER', { exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page
      .getByRole('list', { name: 'Overview posts', exact: true })
      .textContent(),
    newsPosts,
  );
  assert(
    (
      await page
        .getByRole('region', { name: 'Applied overview filters' })
        .textContent()
    ).includes('Active topic: News (news).'),
  );

  // Each provider's own identity/filter guards reject a wrong response locally.
  for (const [pattern, mutate, title] of [
    [
      '**/api/v1/analytics/posts/ranking?*',
      (body) => {
        body.data.weights.like = 2;
      },
      'Top posts',
    ],
    [
      '**/api/v1/analytics/languages/comparison?*',
      (body) => {
        body.data.rows[0].lang = 'zz';
      },
      'Languages',
    ],
    [
      '**/api/v1/analytics/authors/ranking?*',
      (body) => {
        body.meta.workspace_id = randomUUID();
      },
      'Authors',
    ],
    [
      '**/api/v1/analytics/posts/ranking?*',
      (body) => {
        body.meta.fixture_id = 'wrong';
      },
      'Top posts',
    ],
    [
      '**/api/v1/analytics/posts/ranking?*',
      (body) => {
        body.meta.window.to = '2026-11-01T23:00:00Z';
      },
      'Top posts',
    ],
    [
      '**/api/v1/analytics/authors/ranking?*',
      (body) => {
        body.data.top_n = 10;
      },
      'Authors',
    ],
  ]) {
    await page.route(pattern, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      mutate(body);
      await route.fulfill({ response, body: JSON.stringify(body) });
    });
    await page.reload();
    await page
      .getByRole('button', { name: `Retry ${title}`, exact: true })
      .waitFor();
    await page.unroute(pattern);
  }
  await loadOverview();
}

async function verifyAcceptance(user) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await verifyApiOracle();
  await verifySelectionAndIsolation();
  // Real PostgreSQL overrides prove aggregate access does not require workspace details.
  await phase('deny-workspace-watchlist', user);
  await page.reload();
  await ready();
  assert.equal(
    await page
      .getByRole('link', { name: 'Open Watchlist', exact: true })
      .count(),
    0,
  );
  for (const endpoint of dataEndpoints())
    assert.equal((await getApi(endpoint)).status, 200);
  await phase('restore-permissions', user);
  await phase('deny-evidence', user);
  await page.reload();
  await ready();
  await page
    .getByText('Post preview is restricted.', { exact: true })
    .first()
    .waitFor();
  const restricted = (await getApi(dataEndpoints()[1])).body.data.items;
  assert(
    restricted.every(
      (row) => row.preview === null && row.preview_status === 'restricted',
    ),
  );
  await page.screenshot({
    path: `${output}/overview-real-permission.png`,
    fullPage: true,
  });
  await phase('deny-analytics', user);
  for (const endpoint of [
    'meta',
    'posts/meta',
    'languages/meta',
    'authors/meta',
    ...dataEndpoints(),
  ])
    assert.equal((await getApi(endpoint)).status, 403);
  const beforeDeniedRoute = requests.length;
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  assert(
    !requests
      .slice(beforeDeniedRoute)
      .some((url) => url.includes('/api/v1/analytics/')),
  );
  await phase('restore-permissions', user);
  await phase('live', user);
  const beforeLive = requests.length;
  await page.reload();
  await page
    .getByText('This analytics source is not connected.', { exact: true })
    .first()
    .waitFor();
  for (const endpoint of [
    'meta',
    'posts/meta',
    'languages/meta',
    'authors/meta',
  ])
    assert.equal((await getApi(endpoint)).body.data.available, false);
  assert(
    !requests
      .slice(beforeLive)
      .some((url) =>
        /\/(br1\/series|posts\/ranking|languages\/comparison|authors\/ranking)\?/.test(
          url,
        ),
      ),
  );
  assert.equal(await page.getByRole('table').count(), 0);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await loadOverview();
  await phase('pause-db', user);
  const outage = await page.request.get(`${base}/api/v1/analytics/posts/meta`, {
    timeout: 60000,
  });
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  await loadOverview();
  await verifySyntheticRefresh();

  // Logout disposes in-flight results; a second real account gets its own context.
  await loadOverview();
  let release;
  await page.route('**/api/v1/analytics/posts/ranking?*', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      release = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page.reload();
  await waitUntil(() => release);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  release();
  await page.unrouteAll({ behavior: 'wait' });
  assert.equal(await page.getByRole('table').count(), 0);
  for (const endpoint of dataEndpoints())
    assert.equal((await getApi(endpoint)).status, 401);
  const second = await createAccount(page, 'Second Overview account');
  assert.notEqual(second, user);
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await ready();
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${output}/overview-browser.json`,
    JSON.stringify(
      {
        phase: 'TEST acceptance',
        result: 'PASS',
        pageErrors: errors,
        checks: [
          'api-oracle-four-independent-sources',
          'quiet-no-fallback',
          'strict-url-history-reload',
          'slow-source-peer-independence',
          'obsolete-apply-discarded',
          'identity-window-weights-languages-topn-guards',
          'real-workspace-watchlist-deny',
          'real-evidence-redaction',
          'real-analytics-deny-before-page-requests',
          'real-live-unavailable-no-data',
          'backend-restart-db-pause-recovery',
          'synthetic-live-refresh',
          'logout-pending-second-account',
        ],
      },
      null,
      2,
    ),
  );
}

async function verifySyntheticRefresh() {
  // Transport-only live simulation: production live sources remain unavailable.
  const counts = { topics: 0, posts: 0, languages: 0, authors: 0 };
  const windows = [];
  let failPosts = false;
  let failAll = false;
  let holdPosts = false;
  let releasePosts;
  let holdAuthors = false;
  let releaseAuthors;
  await page.clock.install({ time: new Date('2026-11-02T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-11-02T00:00:01Z'));
  await page.route('**/api/v1/analytics/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const panel = path.includes('/br1/')
      ? 'topics'
      : path.includes('/posts/')
        ? 'posts'
        : path.includes('/languages/')
          ? 'languages'
          : 'authors';
    const isData = /\/(series|ranking|comparison)$/.test(path);
    const originalWindow = {
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
      timezone: url.searchParams.get('timezone'),
    };
    if (isData) {
      counts[panel]++;
      windows.push({ panel, ...originalWindow });
      if (failAll || (panel === 'posts' && failPosts))
        return route.fulfill({
          status: 503,
          json: {
            code: 'SYNTHETIC_OFFLINE',
            message: 'Synthetic posts paused.',
          },
        });
      url.searchParams.set('from', '2026-11-01T00:00:00Z');
      url.searchParams.set('to', '2026-11-02T00:00:00Z');
    }
    const response = await route.fetch({ url: url.toString() });
    const body = await response.json();
    body.meta.source_mode = 'live';
    body.meta.fixture_id = null;
    if (body.data && 'fixture_bounds' in body.data)
      body.data.fixture_bounds = null;
    if (isData) {
      body.meta.window = { ...body.meta.window, ...originalWindow };
      if (panel === 'topics') {
        const from = Date.parse(originalWindow.from);
        const to = Date.parse(originalWindow.to);
        const first = Math.floor(from / 3600000) * 3600000;
        for (const row of body.data.series) {
          const template = row.buckets[0];
          row.buckets = Array.from(
            { length: Math.ceil((to - first) / 3600000) },
            (_, index) => {
              const start = first + index * 3600000;
              return {
                ...template,
                from: new Date(Math.max(from, start)).toISOString(),
                to: new Date(Math.min(to, start + 3600000)).toISOString(),
                count: index === 0 ? row.total : 0,
                clipped: start < from || start + 3600000 > to,
              };
            },
          );
        }
      }
      if (panel === 'posts' && holdPosts)
        await new Promise((resolve) => {
          releasePosts = resolve;
        });
      if (panel === 'authors' && holdAuthors)
        await new Promise((resolve) => {
          releaseAuthors = resolve;
        });
    }
    await route
      .fulfill({ response, body: JSON.stringify(body) })
      .catch(() => {});
  });
  async function healthyPeersReady() {
    for (const name of [
      'Overview topic totals',
      'Overview languages',
      'Overview authors',
    ])
      await page.getByRole('table', { name, exact: true }).waitFor();
  }
  async function advanceToNextTopicRequest(previousCount) {
    // Network delivery is real even while browser time is virtual. Give React
    // a task turn between clock steps so settled requests can schedule their tick.
    for (let step = 0; step < 62 && counts.topics === previousCount; step++) {
      await page.clock.runFor(1000);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(counts.topics, previousCount + 1, JSON.stringify(counts));
  }
  console.log('synthetic refresh: initial');
  await loadOverview('topics=tech&range=last24h&timezone=UTC');
  // Accelerated time would otherwise trigger the shared HTTP client's 10s timeout.
  // Extend only that transport timeout in this synthetic page, keeping the real
  // refresh timers unchanged. Real timeout/outage behavior is tested separately.
  await page.evaluate(() => {
    const nativeTimeout = window.setTimeout.bind(window);
    window.setTimeout = (handler, delay, ...args) =>
      nativeTimeout(handler, delay === 10000 ? 600000 : delay, ...args);
  });

  const toggle = page.getByLabel('Refresh every 60 seconds');
  assert.equal(await toggle.isChecked(), false);
  const initial = { ...counts };
  await page.clock.runFor(61000);
  assert.deepEqual(counts, initial, 'Unchecked refresh must not poll');
  await toggle.check();
  await page.clock.runFor(1);
  await waitUntil(() => counts.topics === initial.topics + 1);
  await ready();
  const tick = windows.slice(-4);
  assert.equal(
    new Set(
      tick.map((window) => `${window.from}:${window.to}:${window.timezone}`),
    ).size,
    1,
  );
  assert.equal(new Set(tick.map((window) => window.panel)).size, 4);

  console.log('synthetic refresh: busy');
  // A generation held beyond its deadline must settle before one overdue tick.
  holdAuthors = true;
  await page.clock.runFor(60000);
  await waitUntil(() => releaseAuthors);
  const busy = { ...counts };
  await page.clock.runFor(120000);
  assert.deepEqual(counts, busy, 'Busy generation must not overlap');
  holdAuthors = false;
  releaseAuthors();
  await page
    .getByRole('table', { name: 'Overview authors', exact: true })
    .waitFor();
  await page.clock.runFor(1);
  await waitUntil(() => counts.topics === busy.topics + 1);
  await ready();
  assert.equal(counts.authors, busy.authors + 1);

  // Manual Apply cancels a busy generation and starts a fresh deadline.
  holdAuthors = true;
  releaseAuthors = undefined;
  await page.clock.runFor(60000);
  await waitUntil(() => releaseAuthors);
  const releaseObsoleteAuthors = releaseAuthors;
  holdAuthors = false;
  await page.getByRole('checkbox', { name: 'News', exact: true }).check();
  await chooseOption(page, page.getByLabel('Active topic'), 'News');
  await apply();
  const appliedAuthors = await page
    .getByRole('table', { name: 'Overview authors', exact: true })
    .textContent();
  releaseObsoleteAuthors();
  await page.clock.runFor(1);
  assert.equal(
    await page
      .getByRole('table', { name: 'Overview authors', exact: true })
      .textContent(),
    appliedAuthors,
  );
  const manualBusy = { ...counts };
  await page.clock.runFor(59000);
  assert.deepEqual(counts, manualBusy);

  console.log('synthetic refresh: latch');
  // A failed card is latched while healthy peers continue on shared ticks.
  failPosts = true;
  await page.clock.runFor(60000);
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .waitFor();
  await healthyPeersReady();
  const paused = { ...counts };
  await advanceToNextTopicRequest(paused.topics);
  await healthyPeersReady();
  assert.equal(counts.posts, paused.posts);
  failPosts = false;
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .click();
  await ready();
  assert.equal(counts.posts, paused.posts + 1);

  console.log('synthetic refresh: retry');
  // A local Retry is also a busy request; it must block automatic generations.
  failPosts = true;
  await page.clock.runFor(60000);
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .waitFor();
  failPosts = false;
  holdPosts = true;
  await page
    .getByRole('button', { name: 'Retry Top posts', exact: true })
    .click();
  await waitUntil(() => releasePosts);
  await healthyPeersReady();
  const retryBusy = { ...counts };
  await page.clock.runFor(120000);
  assert.deepEqual(counts, retryBusy);
  holdPosts = false;
  releasePosts();
  await page
    .getByRole('list', { name: 'Overview posts', exact: true })
    .waitFor();
  await page.clock.runFor(1);
  await waitUntil(() => counts.topics === retryBusy.topics + 1);
  await ready();

  console.log('synthetic refresh: visibility');
  // Visibility pause has one catch-up and no timer burst.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await ready();
  const hidden = { ...counts };
  await page.clock.runFor(180000);
  assert.deepEqual(counts, hidden);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(1);
  await waitUntil(() => counts.topics === hidden.topics + 1);
  await ready();
  await page.screenshot({
    path: `${output}/overview-synthetic-live.png`,
    fullPage: true,
  });
  console.log('synthetic refresh: all-errors');
  // All errors leave no eligible panel/timer. Manual Apply releases the latches.
  failAll = true;
  await page.clock.runFor(60000);
  for (const title of ['Topic activity', 'Top posts', 'Languages', 'Authors'])
    await page
      .getByRole('button', { name: `Retry ${title}`, exact: true })
      .waitFor();
  const allFailed = { ...counts };
  await page.clock.runFor(180000);
  assert.deepEqual(counts, allFailed);
  assert(await toggle.isDisabled());
  failAll = false;
  await apply();
  const manual = { ...counts };
  await page.clock.runFor(59000);
  assert.deepEqual(counts, manual, 'Manual Apply resets refresh deadline');

  await page.goto(`${base}/preferences`);
  const unmounted = { ...counts };
  await page.clock.runFor(120000);
  assert.deepEqual(counts, unmounted);
  await page.unrouteAll({ behavior: 'wait' });
  await page.clock.resume();
}
