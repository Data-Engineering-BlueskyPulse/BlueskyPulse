// Helpers shared by the browser acceptance scripts. They run inside the
// Playwright container: the app is reachable as http://frontend, evidence is
// written to /evidence and Playwright is installed under /tools.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/tools/package.json')('playwright');

export const BASE_URL = 'http://frontend';
export const EVIDENCE = '/evidence';

export function launchBrowser() {
  return chromium.launch({
    // The disposable test network has no internet; fail webfont requests fast
    // so screenshots do not wait on them. Fonts are cosmetic.
    args: [
      '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
    ],
  });
}

export async function assertNoOverflow(
  page,
  message = 'Unexpected document overflow',
) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    message,
  );
}

// Shared custom Select: open the trigger, then pick the option by its visible label.
export async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

// Ask analytics_runtime.py to perform a runtime phase (permission change,
// source mode, restart, database outage) and wait for its acknowledgement.
export async function phase(action, user) {
  const id = randomUUID();
  fs.writeFileSync(
    `${EVIDENCE}/phase.tmp`,
    JSON.stringify({ id, action, user }),
  );
  fs.renameSync(`${EVIDENCE}/phase.tmp`, `${EVIDENCE}/phase.json`);
  const deadline = Date.now() + 120_000;
  while (!fs.existsSync(`${EVIDENCE}/${id}.done`)) {
    if (Date.now() > deadline)
      throw new Error(`Coordinator timeout: ${action}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// GET /api/v1<path> with the page's session; body is null for non-JSON responses.
export async function getApi(page, path) {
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

// Register, sign in and create a workspace through the API in the disposable runtime.
export async function createAccount(page, { label, workspaceName }) {
  await page.goto(`${BASE_URL}/login`);
  return page.evaluate(
    async ({ email, label, workspaceName }) => {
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
      const credentials = { email, password: 'Browser acceptance checks 123!' };
      await post('/auth/register', {
        ...credentials,
        display_name: `${label} reviewer`,
      });
      const session = await post('/auth/login', credentials);
      const workspace = await post('/workspace', { name: workspaceName });
      return { userId: session.user.id, workspaceId: workspace.id, email };
    },
    { email: `${label}-${randomUUID()}@example.com`, label, workspaceName },
  );
}
