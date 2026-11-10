import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/tools/package.json')('playwright');
const browser = await chromium.launch();
const checks = [];
const errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://frontend/login');
  await page.evaluate(async (email) => {
    async function post(path, body) {
      const csrf = await (await fetch('/api/v1/auth/csrf')).json();
      const r = await fetch(`/api/v1${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [csrf.header_name]: csrf.token,
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
      return r.json();
    }
    const password = 'Scroll preview account 123!';
    await post('/auth/register', {
      email,
      password,
      display_name: 'Scroll preview',
    });
    await post('/auth/login', { email, password });
    await post('/workspace', { name: 'Scroll preview workspace' });
    for (let i = 0; i < 18; i++)
      await post('/workspace/roles', {
        name: `Preview role ${String(i + 1).padStart(2, '0')}`,
        description: 'Long-list scroll fixture',
        permissions: ['analytics.read'],
        member_ids: [],
      });
    const me = await (await fetch('/api/v1/auth/me')).json();
    localStorage.setItem(
      `blueskypulse:view:v1:${me.user.id}:${me.workspace.id}`,
      JSON.stringify({
        schema_version: 1,
        onboarding_status: 'skipped',
        goal: 'general',
        selected_analytics_topic_ids: [],
        preferred_languages: [],
        timezone: 'UTC',
      }),
    );
  }, `scroll-${randomUUID()}@example.com`);
  async function documentFixed() {
    const g = await page.evaluate(() => ({
      height: innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      scrollTop: document.scrollingElement.scrollTop,
    }));
    assert(
      g.scrollHeight <= g.height + 1,
      `Document must not scroll: ${JSON.stringify(g)}`,
    );
    assert.equal(g.scrollTop, 0);
  }
  async function fixedWhileScrolling(scroll, anchors) {
    const before = await Promise.all(anchors.map((a) => a.boundingBox()));
    await scroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(70);
    for (let i = 0; i < anchors.length; i++) {
      const after = await anchors[i].boundingBox();
      assert(Math.abs(after.y - before[i].y) < 1, 'Header/navigation moved');
    }
    await documentFixed();
  }
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 375, height: 812 },
    { width: 1024, height: 600 },
  ]) {
    await page.setViewportSize(viewport);
    for (const path of [
      '/',
      '/topics',
      '/watchlist',
      '/posts',
      '/languages',
      '/hours',
      '/authors',
      '/preferences',
    ]) {
      await page.goto(`http://frontend${path}`);
      await page.locator('.topbar').waitFor();
      await page.waitForTimeout(180);
      await documentFixed();
      const main = page.locator('#main-content');
      await fixedWhileScrolling(main, [
        page.locator('.topbar'),
        page.locator('.sidebar'),
      ]);
      const mainBox = await main.boundingBox(),
        header = await page.locator('.topbar').boundingBox();
      assert(
        mainBox.y >= header.y + header.height - 1,
        'Content covered by header',
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'Horizontal page overflow',
      );
      checks.push(
        `${viewport.width}x${viewport.height} ${path}: viewport shell and independent content scroll`,
      );
      if (path === '/' && viewport.width !== 1024)
        await page.screenshot({
          path: `/evidence/overview-${viewport.width}.png`,
        });
    }
    await page.goto('http://frontend/workspace/settings');
    await page.getByLabel('Workspace name').waitFor();
    await fixedWhileScrolling(page.locator('.settings-scroll'), [
      page.locator('.topbar'),
      page.getByRole('navigation', { name: 'Workspace settings', exact: true }),
    ]);
    await page
      .getByRole('link', { name: 'Roles & permissions', exact: true })
      .click();
    const list = page.getByRole('navigation', { name: 'Roles', exact: true });
    const details = page.getByRole('region', {
      name: 'Role details',
      exact: true,
    });
    await page
      .getByRole('heading', { name: 'Admin permissions', exact: true })
      .waitFor();
    await documentFixed();
    const tabs = page.getByRole('navigation', {
      name: 'Workspace settings',
      exact: true,
    });
    await fixedWhileScrolling(list, [page.locator('.topbar'), tabs]);
    assert(
      await list.evaluate((el) => el.scrollTop > 0),
      'Role list did not scroll',
    );
    assert.equal(
      await details.evaluate((el) => el.scrollTop),
      0,
      'Role list moved details',
    );
    await fixedWhileScrolling(details, [page.locator('.topbar'), tabs]);
    assert(
      await details.evaluate((el) => el.scrollTop > 0),
      'Permission content did not scroll',
    );
    assert.equal(
      await page.locator('#main-content').evaluate((el) => el.scrollTop),
      0,
      'Outer settings scroller appeared',
    );
    checks.push(
      `${viewport.width}x${viewport.height}: fixed settings tabs, independent role/detail scrolling`,
    );
    await details.evaluate((el) => {
      el.scrollTop = 0;
    });
    await list.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.screenshot({ path: `/evidence/roles-${viewport.width}.png` });
    await list.getByRole('button', { name: /^User\b/ }).click();
    await page
      .getByRole('heading', { name: 'User permissions', exact: true })
      .waitFor();
    await page.getByLabel('Search permissions', { exact: true }).fill('topics');
    await page.getByLabel('Search permissions', { exact: true }).fill('');
    const invite = page.getByRole('button', {
      name: 'Invite user',
      exact: true,
    });
    await invite.click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert(await invite.evaluate((el) => el === document.activeElement));
    if (viewport.width === 375) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name: 'Overview', exact: true }).click();
      await page.locator('.overview-page').waitFor();
      await documentFixed();
    }
  }
  await page.setViewportSize({ width: 375, height: 500 });
  const session = await page.evaluate(
    async () => await (await fetch('/api/v1/auth/me')).json(),
  );
  session.workspace.effective_permissions = [
    'analytics.read',
    'workspace.read',
  ];
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ json: session }),
  );
  await page.goto('http://frontend/workspace/roles');
  await page.getByRole('heading', { name: 'Access denied' }).waitFor();
  await documentFixed();
  const deniedMain = page.locator('#main-content');
  assert.equal(
    await deniedMain.evaluate((el) => getComputedStyle(el).overflowY),
    'auto',
  );
  await page
    .getByText('Contact your workspace admin for help.')
    .scrollIntoViewIfNeeded();
  await documentFixed();
  checks.push(
    '375x500 denied Roles screen retains an accessible content scroller',
  );
  await page.screenshot({ path: '/evidence/denied-mobile.png' });
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    '/evidence/scroll-layout.json',
    JSON.stringify({ result: 'PASS', checks, pageErrors: errors }, null, 2),
  );
  console.log(JSON.stringify({ result: 'PASS', checks }, null, 2));
} finally {
  await browser.close();
}
