import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/tools/package.json')('playwright');
const baseUrl = 'http://frontend';
const evidence = '/evidence';
const password = 'Collaboration acceptance 123!';
const setupHeading = 'What will you use BlueskyPulse for?';

async function post(page, path, body) {
  return page.evaluate(
    async ({ path, body }) => {
      const csrf = await (await fetch('/api/v1/auth/csrf')).json();
      const response = await fetch(`/api/v1${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [csrf.header_name]: csrf.token,
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`Setup ${path}: ${response.status}`);
      return response.status === 204 ? null : response.json();
    },
    { path, body },
  );
}

async function register(page, label) {
  const email = `collab-${label}-${randomUUID()}@example.com`;
  await page.goto(`${baseUrl}/login`);
  await post(page, '/auth/register', {
    email,
    password,
    display_name: `Collab ${label}`,
  });
  return email;
}

async function signInThroughTheForm(page, email) {
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function createAdmin(page, label) {
  const email = await register(page, label);
  await page.goto(`${baseUrl}/login`);
  await post(page, '/auth/login', { email, password });
  await post(page, '/workspace', { name: `Collaboration ${label}` });
  return email;
}

const effectivePermissions = (page) =>
  page.evaluate(async () => {
    const me = await (await fetch('/api/v1/auth/me')).json();
    return me.workspace ? me.workspace.effective_permissions : null;
  });

async function noOverflow(page, label) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    `Horizontal overflow: ${label}`,
  );
}

async function invite(page, email, role) {
  await page.getByRole('button', { name: 'Invite user', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email', { exact: true }).fill(email);
  await dialog.locator('select[name="role"]').selectOption(role);
  await dialog
    .getByRole('button', { name: 'Create invitation', exact: true })
    .click();
  const code = (
    await dialog.getByLabel('Invitation code').textContent()
  ).trim();
  assert.match(code, /^[0-9A-Z]{6}(-[0-9A-Z]{6}){3}$/);
  return { code, dialog };
}

async function changeRole(page, email, role, confirmLabel) {
  await page
    .getByLabel(`Role for ${email}`, { exact: true })
    .selectOption(role);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: confirmLabel, exact: true }).click();
  // The dialog closes only after the request succeeded.
  await dialog.waitFor({ state: 'detached' });
}

const browser = await chromium.launch({
  // The disposable test network has no internet; fail webfont requests fast
  // so screenshots do not wait on them. Fonts are cosmetic.
  args: [
    '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND',
  ],
});
const checks = [];
const pageErrors = [];
const track = (page) =>
  page.on('pageerror', (error) => pageErrors.push(error.message));

try {
  const contexts = await Promise.all([1, 2, 3].map(() => browser.newContext()));
  const [a, b, c] = await Promise.all(contexts.map((ctx) => ctx.newPage()));
  [a, b, c].forEach(track);
  await a.setViewportSize({ width: 1440, height: 1000 });

  // Admin A invites B as a User and reads the one-time code.
  const emailA = await createAdmin(a, 'admin');
  const emailB = await register(b, 'member');
  await a.goto(`${baseUrl}/workspace/settings`);
  await a.getByRole('heading', { name: 'Members', exact: true }).waitFor();
  const { code, dialog } = await invite(a, emailB, 'USER');
  await a.screenshot({
    path: `${evidence}/collab-invite-code-desktop.png`,
    fullPage: true,
  });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await a.getByText(emailB).first().waitFor();
  checks.push('admin creates invitation and sees code once');

  // B signs in with the invited email, sees the invitation and rejects a wrong code first.
  await signInThroughTheForm(b, emailB);
  await b.getByRole('heading', { name: 'Pending invitations' }).waitFor();
  await b.getByLabel('Invitation code').fill('AAAAAA-AAAAAA-AAAAAA-AAAAAA');
  await b
    .getByRole('button', { name: 'Accept invitation', exact: true })
    .click();
  await b.getByRole('alert').getByText('not correct').waitFor();
  await b.screenshot({
    path: `${evidence}/collab-invitee-desktop.png`,
    fullPage: true,
  });
  await b.setViewportSize({ width: 375, height: 812 });
  await noOverflow(b, 'invitee mobile');
  await b.screenshot({
    path: `${evidence}/collab-invitee-mobile.png`,
    fullPage: true,
  });
  await b.setViewportSize({ width: 1440, height: 1000 });
  await b.getByLabel('Invitation code').fill(code.toLowerCase());
  await b
    .getByRole('button', { name: 'Accept invitation', exact: true })
    .click();
  await b.getByRole('heading', { name: setupHeading, exact: true }).waitFor();
  await b.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await b.getByRole('heading', { level: 1, name: /^Hello, / }).waitFor();
  assert.equal(
    await b.getByRole('button', { name: 'Invite user', exact: true }).count(),
    0,
  );
  checks.push('wrong code rejected; correct code joins and starts setup');

  // A sees B and customises B's permissions: deny evidence.
  await a.reload();
  const table = a.getByRole('table', { name: 'Workspace members' });
  await table.getByRole('rowheader', { name: new RegExp(emailB) }).waitFor();
  await a.screenshot({
    path: `${evidence}/collab-settings-desktop.png`,
    fullPage: true,
  });
  await table
    .getByRole('row')
    .filter({ hasText: emailB })
    .getByRole('link', { name: /Permissions/ })
    .click();
  const evidenceRow = a
    .locator('.permission-row')
    .filter({ hasText: 'View posts behind the numbers' });
  await evidenceRow.getByRole('button', { name: 'Deny', exact: true }).click();
  await a
    .getByRole('button', { name: 'Save permissions', exact: true })
    .click();
  await a.getByText('Permissions saved.', { exact: true }).waitFor();
  await a.screenshot({
    path: `${evidence}/collab-permissions-desktop.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 375, height: 812 });
  await noOverflow(a, 'permissions mobile');
  await a.screenshot({
    path: `${evidence}/collab-permissions-mobile.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 1440, height: 1000 });
  const bPermissions = await effectivePermissions(b);
  assert(!bPermissions.includes('evidence.read'));
  assert(bPermissions.includes('analytics.read'));
  assert(!bPermissions.includes('members.read'));
  checks.push('permission override applies to the member on the next request');

  // Role changes clear overrides; the last Admin cannot step down.
  await a.goto(`${baseUrl}/workspace/settings`);
  await changeRole(a, emailB, 'ADMIN', 'Make Admin');
  await a
    .getByRole('table', { name: 'Workspace members' })
    .getByRole('row')
    .filter({ hasText: emailB })
    .getByLabel(`Role for ${emailB}`)
    .waitFor();
  const promoted = await effectivePermissions(b);
  assert(
    promoted.includes('evidence.read') && promoted.includes('members.invite'),
  );
  await changeRole(a, emailB, 'USER', 'Make User');
  await a.getByText('Customised').waitFor({ state: 'detached' });
  await a
    .getByLabel(`Role for ${emailA}`, { exact: true })
    .selectOption('USER');
  await a.getByRole('button', { name: 'Make User', exact: true }).click();
  await a
    .getByRole('dialog')
    .getByRole('alert')
    .getByText('at least one Admin')
    .waitFor();
  await a.getByRole('button', { name: 'Cancel', exact: true }).click();
  checks.push('role change clears overrides; last Admin is protected');

  // With a second Admin, A may step down and B promotes A back.
  await changeRole(a, emailB, 'ADMIN', 'Make Admin');
  await a
    .getByLabel(`Role for ${emailA}`, { exact: true })
    .selectOption('USER');
  await a.getByRole('button', { name: 'Make User', exact: true }).click();
  await a.getByRole('heading', { name: 'Members', exact: true }).waitFor({
    state: 'detached',
  });
  await b.goto(`${baseUrl}/workspace/settings`);
  await changeRole(b, emailA, 'ADMIN', 'Make Admin');
  await a.reload();
  await a.getByRole('heading', { name: 'Members', exact: true }).waitFor();
  checks.push(
    'Admin steps down when another Admin remains and is promoted back',
  );

  // A removes B; B lands on create-workspace.
  await changeRole(a, emailB, 'USER', 'Make User');
  await a
    .getByRole('button', { name: new RegExp(`^Remove ${emailB}`) })
    .click();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove member', exact: true })
    .click();
  await a
    .getByRole('table', { name: 'Workspace members' })
    .getByRole('rowheader', { name: new RegExp(emailB) })
    .waitFor({ state: 'detached' });
  await b.goto(`${baseUrl}/`);
  await b.getByRole('heading', { name: 'Create workspace' }).waitFor();
  checks.push('removed member returns to create-workspace');

  // C declines an invitation and creates a workspace of their own.
  const emailC = await register(c, 'decliner');
  await a.getByRole('button', { name: 'Invite user', exact: true }).click();
  await a.getByRole('dialog').getByLabel('Email', { exact: true }).fill(emailC);
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Create invitation', exact: true })
    .click();
  await a.getByLabel('Invitation code').waitFor();
  await a.getByRole('button', { name: 'Close', exact: true }).click();
  await signInThroughTheForm(c, emailC);
  await c.getByRole('button', { name: 'Decline', exact: true }).click();
  await c.getByRole('heading', { name: 'Pending invitations' }).waitFor({
    state: 'detached',
  });
  await c.getByLabel('Workspace name').fill('Declined and created own');
  await c
    .getByRole('button', { name: 'Create workspace', exact: true })
    .click();
  await c.getByRole('heading', { name: setupHeading, exact: true }).waitFor();
  checks.push('declined invitation does not block creating an own workspace');

  assert.deepEqual(pageErrors, []);
  fs.writeFileSync(
    `${evidence}/collaboration-browser.json`,
    JSON.stringify({ result: 'PASS', checks, pageErrors }, null, 2),
  );
  console.log('PASS collaboration browser acceptance');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
