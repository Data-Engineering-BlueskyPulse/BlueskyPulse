import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = createRequire('/tools/package.json')('playwright');
const out = '/evidence';
// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function phase(action, user) {
  fs.writeFileSync(`${out}/phase.json`, JSON.stringify({ action, user }));
  const deadline = Date.now() + 60000;
  while (!fs.existsSync(`${out}/${action}.done`)) {
    if (Date.now() > deadline) throw new Error('Coordinator timeout');
    await new Promise((r) => setTimeout(r, 100));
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('http://dashboard/login');
    const user = await page.evaluate(async () => {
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
        email: `topic-activity-${Date.now()}@example.com`,
        password: 'topic activity demo password 123',
      };
      await post('/auth/register', {
        ...credentials,
        display_name: 'topic activity Demo',
      });
      const session = await post('/auth/login', credentials);
      await post('/workspace', { name: 'Topic workspace' });
      return session.user.id;
    });
    await page.goto('http://dashboard/topics');
    await page
      .getByRole('heading', {
        name: 'What will you use BlueskyPulse for?',
        exact: true,
      })
      .waitFor();
    await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
    await page.locator('.topic-metrics strong').waitFor();
    assert.equal(await page.locator('.topic-metrics strong').innerText(), '5');
    assert(
      await page
        .getByText(/Demo data · Shared analytics catalogue/)
        .isVisible(),
    );
    const timezone = page.getByLabel('Display timezone');
    await timezone.fill('UTC+07:00');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('alert').waitFor();
    await timezone.fill('Asia/Ho_Chi_Minh');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await page.locator('.topic-metrics strong').waitFor();
    await page.screenshot({
      path: `${out}/topic-activity-desktop.png`,
      fullPage: true,
    });
    await page.getByRole('button', { name: 'View data table' }).click();
    await page
      .getByRole('button', { name: 'View posts', exact: true })
      .first()
      .click();
    await page
      .getByRole('dialog')
      .getByText('3 posts in this window')
      .waitFor();
    await page.screenshot({
      path: `${out}/topic-activity-evidence.png`,
      fullPage: true,
    });
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await chooseOption(page, page.getByLabel('Label type'), 'Hashtag');
    await page.getByLabel('#alpha', { exact: true }).waitFor();
    await page.getByLabel('#alpha', { exact: true }).uncheck();
    await page.getByLabel('#beta', { exact: true }).check();
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await page.locator('.topic-metrics strong').waitFor();
    assert.equal(await page.locator('.topic-metrics strong').innerText(), '4');
    await page.setViewportSize({ width: 375, height: 812 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: `${out}/topic-activity-mobile.png`,
      fullPage: true,
    });
    await phase('live', user);
    await page.reload();
    await page
      .getByRole('heading', { name: 'No data source connected', exact: true })
      .waitFor();
    assert.equal(await page.locator('.topic-metrics').count(), 0);
    await phase('fixture', user);
    await page.reload();
    await page.locator('.topic-metrics strong').waitFor();
    await phase('deny-evidence', user);
    await page.reload();
    await page.locator('.topic-metrics strong').waitFor();
    await page.getByRole('button', { name: 'View data table' }).click();
    assert.equal(
      await page
        .getByRole('button', { name: 'View posts', exact: true })
        .count(),
      0,
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      `${out}/browser.json`,
      JSON.stringify(
        {
          stage: 'implement preview, not final acceptance',
          scenarios: [
            'fixture oracle',
            'table/evidence/Escape',
            'tracking selection',
            'mobile overflow',
            'live unavailable',
            'session after mode restart',
            'evidence denied',
          ],
          errors,
          browser: browser.version(),
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS topic activity preview fixture/live/evidence/mobile/permissions',
    );
  } catch (e) {
    console.error(e);
    await page.screenshot({ path: `${out}/failure.png`, fullPage: true });
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
