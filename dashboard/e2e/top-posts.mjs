import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const out = '/evidence';

const oracleWindow = '?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z';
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
    const text = await response.text();
    const body = response.headers
      .get('content-type')
      ?.includes('application/json')
      ? JSON.parse(text)
      : { message: text };
    return { status: response.status, body };
  }, path);
}
async function signOut(page) {
  await page.evaluate(async () => {
    const csrf = await (await fetch('/api/v1/auth/csrf')).json();
    const response = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { [csrf.header_name]: csrf.token },
    });
    if (!response.ok) throw new Error('Test logout failed');
  });
}
async function verifyApiOracle(page) {
  const ranking = await getApi(page, `/analytics/posts/ranking${oracleWindow}`);
  assert.equal(ranking.status, 200);
  const rows = ranking.body.data.items;
  assert.deepEqual(
    rows.map((row) => row.score),
    [6, 4, 2, 2],
  );
  assert.equal(
    rows.reduce(
      (sum, row) => sum + row.likes + row.reposts + row.replies + row.quotes,
      0,
    ),
    14,
  );
  assert(rows[2].subject_uri < rows[3].subject_uri);
  for (const [scope, label, expected] of [
    ['topic', 'tech', [6, 4]],
    ['topic', 'news', [6, 2, 2]],
    ['hashtag', 'ai', [6, 4]],
    ['hashtag', 'data', [6, 2]],
  ]) {
    const response = await getApi(
      page,
      `/analytics/posts/ranking${oracleWindow}&scope=${scope}&label=${label}`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.data.items.map((row) => row.score),
      expected,
    );
  }
  for (const suffix of [
    '&workspace_id=fake',
    '&bucket=hour',
    '&scope=topic',
    '&weight_like=1.5',
    '&weight_like=0&weight_like=1',
  ]) {
    assert.equal(
      (await getApi(page, `/analytics/posts/ranking${oracleWindow}${suffix}`))
        .status,
      400,
    );
  }
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/posts/detail${oracleWindow}&subject_uri=https%3A%2F%2Fevil.example`,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/posts/ranking${oracleWindow}&scope=topic&label=missing`,
      )
    ).status,
    404,
  );
  const empty = await getApi(
    page,
    '/analytics/posts/ranking?from=2026-11-01T03:00:00Z&to=2026-11-01T04:00:00Z',
  );
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.data.items, []);
  const zero = await getApi(
    page,
    `/analytics/posts/ranking${oracleWindow}&weight_repost=0&weight_reply=0&weight_quote=0`,
  );
  assert.deepEqual(
    zero.body.data.items.map((row) => row.score),
    [3, 1, 0, 0],
  );
  const top20 = await getApi(
    page,
    `/analytics/posts/ranking${oracleWindow}&top_n=20`,
  );
  assert.equal(top20.body.data.items.length, 4);
  return ranking.body;
}

async function waitForRelease(getRelease) {
  const deadline = Date.now() + 10_000;
  while (!getRelease()) {
    if (Date.now() > deadline)
      throw new Error('Delayed request was not intercepted');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
async function verifyCancellation(page, rankingRoute) {
  let releaseOld;
  let rankingRequests = 0;
  await page.route(rankingRoute, async (route) => {
    if (rankingRequests++ > 0) return route.continue();
    const response = await route.fetch();
    await new Promise((resolve) => {
      releaseOld = resolve;
    });
    // The application aborts this superseded request; fulfilling a canceled route may fail.
    await route.fulfill({ response }).catch(() => {});
  });
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  await waitForRelease(() => releaseOld);
  await page.getByLabel('Like weight', { exact: true }).fill('2');
  await apply(page);
  assert.deepEqual(await scores(page), [9, 7, 2, 2]);
  releaseOld();
  await page.waitForTimeout(100);
  assert.deepEqual(await scores(page), [9, 7, 2, 2]);
  await page.unroute(rankingRoute);
  await page.getByLabel('Like weight', { exact: true }).fill('1');
  await apply(page);
  const detailRoute = '**/api/v1/analytics/posts/detail?*';
  let releaseDetail;
  await page.route(detailRoute, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      releaseDetail = resolve;
    });
    await route.fulfill({ response }).catch(() => {});
  });
  await page
    .getByRole('button', { name: 'View engagement', exact: true })
    .first()
    .click();
  await waitForRelease(() => releaseDetail);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  releaseDetail();
  await page.waitForTimeout(100);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.unroute(detailRoute);
}

async function createAccount(page, workspaceName = 'Top posts preview') {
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
        password: 'Top posts implementation checks 123!',
      };
      await post('/auth/register', {
        ...credentials,
        display_name: 'Post reviewer',
      });
      const session = await post('/auth/login', credentials);
      await post('/workspace', { name: workspaceName });
      return session.user.id;
    },
    { email: `posts-${randomUUID()}@example.com`, workspaceName },
  );
}
async function scores(page) {
  return page
    .locator('.top-posts-page .post-volume-table tbody tr')
    .evaluateAll((rows) => rows.map((row) => Number(row.cells[6].textContent)));
}
async function apply(page) {
  const response = page.waitForResponse((item) =>
    item.url().includes('/analytics/posts/ranking?'),
  );
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  assert.equal((await response).status(), 200);
  await page.getByRole('table').waitFor();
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
  // Register, sign in, and create an isolated workspace in the disposable runtime.
  const user = await createAccount(page);
  await page.goto(`${baseUrl}/posts`);
  await page.getByRole('table').waitFor();
  assert.deepEqual(await scores(page), [6, 5, 2, 2]);
  const oracle = await verifyApiOracle(page);
  // Explicitly apply the two-hour oracle; it excludes the event at exactly 02:00.
  await page
    .getByLabel('From (UTC)', { exact: true })
    .fill('2026-11-01T00:00:00Z');
  await page
    .getByLabel('To (UTC, exclusive)', { exact: true })
    .fill('2026-11-01T02:00:00Z');
  await page
    .getByLabel('Display timezone', { exact: true })
    .fill('America/New_York');
  await apply(page);
  assert.deepEqual(await scores(page), [6, 4, 2, 2]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/top-posts-desktop.png`,
    fullPage: true,
  });
  const evidenceButton = page
    .getByRole('button', { name: 'View engagement', exact: true })
    .first();
  await evidenceButton.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog
    .getByText('Weighted score: 6. Self-engagement is included.', {
      exact: true,
    })
    .waitFor();
  await dialog.getByText('10/31/2026, 20:00 EDT', { exact: true }).waitFor();
  assert.match(
    await dialog
      .getByRole('link', { name: 'Open post on Bluesky', exact: true })
      .getAttribute('href'),
    /^https:\/\/bsky\.app\/profile\//,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/top-posts-detail.png`,
    fullPage: true,
  });
  await page.keyboard.press('Escape');
  assert(
    await evidenceButton.evaluate(
      (element) => element === document.activeElement,
    ),
  );
  // Reweighting changes order but preserves raw interaction counts.
  for (const [label, value] of [
    ['Like weight', '0'],
    ['Repost weight', '3'],
    ['Reply weight', '1'],
    ['Quote weight', '0'],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await apply(page);
  assert.deepEqual(await scores(page), [9, 4, 2, 2]);
  assert(
    (
      await page.locator('.post-volume-table tbody tr').first().innerText()
    ).includes('p0'),
  );
  // A scope change clears stale results and waits for an explicit Apply.
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Scope/ }),
    'One topic',
  );
  await page.locator('.top-posts-page table').waitFor({ state: 'detached' });
  await apply(page);
  assert.deepEqual(await scores(page), [9, 4]);
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Scope/ }),
    'All posts',
  );
  await apply(page);
  await page
    .getByRole('button', { name: 'View engagement', exact: true })
    .last()
    .click();
  await page
    .getByRole('dialog')
    .getByText('Post content is unavailable.', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 812 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/top-posts-mobile.png`,
    fullPage: true,
  });
  await page.goto(`${baseUrl}/posts?scope=topic&label=missing`);
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('.top-posts-page table').count(), 0);

  await page.setViewportSize({ width: 1440, height: 1000 });
  // Retry real UI fields after a server-side query rejection.
  await page.goto(`${baseUrl}/posts`);
  await page.getByRole('table').waitFor();
  await page.getByLabel('From (UTC)', { exact: true }).fill('invalid');
  const invalid = page.waitForResponse((response) =>
    response.url().includes('/posts/ranking?'),
  );
  await page
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  assert.equal((await invalid).status(), 400);
  await page.getByRole('alert').waitFor();
  const fromInput = page.getByLabel('From (UTC)', { exact: true });
  assert.equal(await fromInput.getAttribute('aria-invalid'), 'true');
  assert(
    await fromInput.evaluate((element) => element === document.activeElement),
  );
  await fromInput.fill('2026-11-01T00:00:00Z');
  await apply(page);
  // Inject UI-only failures; distinguish them from real source/permission checks below.
  const rankingRoute = '**/api/v1/analytics/posts/ranking?*';
  for (const status of [403, 503]) {
    let requests = 0;
    await page.route(rankingRoute, async (route) => {
      requests++;
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          message: `Test ${status} failure.`,
          code: 'TEST_FAILURE',
        }),
      });
    });
    await page.reload();
    await page
      .getByRole('alert')
      .getByText(`Test ${status} failure.`, { exact: true })
      .waitFor();
    await page.waitForTimeout(250);
    assert.equal(requests, 1);
    assert.equal(await page.getByRole('table').count(), 0);
    await page.unroute(rankingRoute);
    await page
      .getByRole('button', { name: 'Retry top posts', exact: true })
      .click();
    await page.getByRole('table').waitFor();
  }
  await verifyCancellation(page, rankingRoute);
  // Twenty-row layout is a synthetic response, separate from the four-subject oracle.
  const twenty = {
    ...oracle,
    data: {
      ...oracle.data,
      items: Array.from({ length: 20 }, (_, index) => ({
        ...oracle.data.items[0],
        subject_uri: `at://did:plc:longauthor/app.bsky.feed.post/long-record-${index}`,
        likes: 20 - index,
        reposts: 0,
        replies: 0,
        quotes: 0,
        score: 20 - index,
        preview: {
          ...oracle.data.items[0].preview,
          text: `Layout-only long post ${index}: ${'Long preview text '.repeat(12)}`,
        },
      })),
    },
  };
  await page.route(rankingRoute, (route) => {
    const topN = Number(
      new URL(route.request().url()).searchParams.get('top_n'),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...twenty,
        data: {
          ...twenty.data,
          top_n: topN,
          items: twenty.data.items.slice(0, topN),
        },
      }),
    });
  });
  await page.reload();
  await page.getByRole('table').waitFor();
  await chooseOption(
    page,
    page.getByRole('combobox', { name: /^Top N/ }),
    '20',
  );
  await apply(page);
  assert.equal(await page.locator('.post-volume-table tbody tr').count(), 20);
  await page.setViewportSize({ width: 375, height: 812 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/top-posts-layout20-mobile.png`,
    fullPage: true,
  });
  await page.unroute(rankingRoute);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await page.getByRole('table').waitFor();
  // Real stored permissions must redact the response, not just hide a button.
  await phase('deny-evidence', user);
  const restricted = await getApi(
    page,
    `/analytics/posts/ranking${oracleWindow}`,
  );
  assert.equal(restricted.status, 200);
  assert(
    restricted.body.data.items.every(
      (row) => row.preview === null && row.preview_status === 'restricted',
    ),
  );
  assert(!JSON.stringify(restricted.body).includes('Public discussion'));
  const subject = encodeURIComponent(oracle.data.items[0].subject_uri);
  assert.equal(
    (
      await getApi(
        page,
        `/analytics/posts/detail${oracleWindow}&subject_uri=${subject}`,
      )
    ).status,
    403,
  );
  await page.reload();
  await page.getByRole('table').waitFor();
  assert.equal(
    await page
      .getByRole('button', { name: 'View engagement', exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page.getByText('Public discussion p1', { exact: true }).count(),
    0,
  );
  await phase('deny-analytics', user);
  for (const endpoint of [
    'meta',
    'catalogue',
    `ranking${oracleWindow}`,
    `detail${oracleWindow}&subject_uri=${subject}`,
  ])
    assert.equal(
      (await getApi(page, `/analytics/posts/${endpoint}`)).status,
      403,
    );
  await page.reload();
  await page
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await phase('restore-permissions', user);
  // Real live-unavailable mode must not fetch or fabricate rankings.
  await phase('live', user);
  const meta = await getApi(page, '/analytics/posts/meta');
  assert.equal(meta.body.data.available, false);
  assert.equal(meta.body.meta.coverage.status, 'unknown');
  assert.equal(
    (await getApi(page, `/analytics/posts/ranking${oracleWindow}`)).status,
    409,
  );
  let unavailableRequests = 0;
  const countUnavailable = (request) => {
    if (request.url().includes('/posts/ranking?')) unavailableRequests++;
  };
  page.on('request', countUnavailable);
  await page.goto(`${baseUrl}/posts`);
  await page
    .getByRole('heading', {
      name: 'Top posts source is not connected',
      exact: true,
    })
    .waitFor();
  assert.equal(unavailableRequests, 0);
  assert.equal(await page.getByRole('table').count(), 0);
  page.off('request', countUnavailable);
  await phase('fixture', user);
  await phase('restart-backend', user);
  await page.reload();
  await page.getByRole('table').waitFor();
  await phase('pause-db', user);
  const outage = await page.request.get(
    `${baseUrl}/api/v1/analytics/posts/meta`,
    { timeout: 60_000 },
  );
  assert(outage.status() >= 500);
  await phase('resume-db', user);
  assert.equal(
    (await getApi(page, `/analytics/posts/ranking${oracleWindow}`)).status,
    200,
  );
  await signOut(page);
  assert.equal((await getApi(page, '/analytics/posts/meta')).status, 401);
  await page.reload();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await createAccount(page, 'Second posts account');
  await page.goto(`${baseUrl}/posts`);
  await page.getByRole('table').waitFor();
  // The header no longer shows the workspace name; check the session's own workspace directly.
  assert.equal(
    await page.evaluate(
      async () => (await (await fetch('/api/v1/workspace')).json()).name,
    ),
    'Second posts account',
  );
  assert.deepEqual(await scores(page), [6, 5, 2, 2]);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    `${out}/top-posts-browser.json`,
    JSON.stringify(
      {
        phase: 'TEST acceptance',
        result: 'PASS',
        checks: [
          'default24h 6/5/2/2',
          'explicit2h 6/4/2/2',
          'weights 9/4/2/2',
          'old post',
          'frozen topic scope',
          'detail breakdown',
          'applied timezone',
          'keyboard and focus',
          'missing preview',
          'mobile no overflow',
          'invalid URL scope',
          'API oracle scopes, empty, zero scores and no filler',
          'inline server error and focus recovery',
          'injected 403/503 retry without auth loop',
          'synthetic twenty-row mobile layout',
          'superseded ranking and closed detail cancellation',
          'real PostgreSQL evidence and analytics DENY',
          'real live unavailable mode',
          'backend restart and database recovery',
          'logout401 and second account isolation',
        ],
        errors,
      },
      null,
      2,
    ),
  );
  console.log('PASS top posts acceptance');
} catch (error) {
  const failedPage = browser.contexts()[0]?.pages()[0];
  if (failedPage) {
    await failedPage.screenshot({ path: `${out}/failure.png`, fullPage: true });
    fs.writeFileSync(
      `${out}/failure-dom.txt`,
      await failedPage.locator('body').innerText(),
    );
    fs.writeFileSync(
      `${out}/failure-controls.json`,
      JSON.stringify(
        await failedPage.locator('select').evaluateAll((elements) =>
          elements.map((element) => ({
            label: element.labels?.[0]?.textContent,
            value: element.value,
            html: element.outerHTML,
          })),
        ),
        null,
        2,
      ),
    );
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
