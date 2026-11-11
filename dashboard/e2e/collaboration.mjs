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

// Shared custom Select: open the trigger, then pick the option by its visible label.
async function chooseOption(page, locator, label) {
  await locator.click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function invite(page, email, roleName) {
  await page.getByRole('button', { name: 'Invite user', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email', { exact: true }).fill(email);
  await dialog
    .getByRole('button', { name: 'Create invitation', exact: true })
    .waitFor();
  const roleSelect = dialog.getByRole('combobox', {
    name: 'Role',
    exact: true,
  });
  await dialog
    .getByRole('combobox', { name: 'Role', exact: true, disabled: false })
    .waitFor();
  await chooseOption(page, roleSelect, roleName);
  await dialog
    .getByRole('button', { name: 'Create invitation', exact: true })
    .click();
  const code = (
    await dialog.getByLabel('Invitation code').textContent()
  ).trim();
  assert.match(code, /^[0-9A-Z]{6}(-[0-9A-Z]{6}){3}$/);
  return { code, dialog };
}

async function assignRoleDraft(page, email, roleName) {
  await page.goto(`${baseUrl}/workspace/roles`);
  await roleButton(page, roleName).click();
  await page.getByText(`${roleName} permissions`, { exact: true }).waitFor();
  const users = page.getByRole('combobox', { name: 'Assigned users' });
  await users.fill(email);
  await page.getByRole('option', { name: new RegExp(email) }).click();
  await users.press('Escape');
}

async function changeRole(page, email, roleName) {
  await assignRoleDraft(page, email, roleName);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      /\/api\/v1\/workspace\/roles\/[^/]+$/.test(
        new URL(response.url()).pathname,
      ),
  );
  await saveButton(page).click();
  assert.equal((await saved).status(), 200);
  await page
    .locator('.role-form[aria-busy="true"]')
    .waitFor({ state: 'detached' });
}

const roleButton = (page, name) =>
  page
    .getByRole('navigation', { name: 'Roles' })
    .getByRole('button', { name: new RegExp(`^${name}`) });
const permissionBox = (page, label) =>
  page
    .locator('.permission-row-label')
    .filter({ hasText: label })
    .getByRole('checkbox');
const saveButton = (page) =>
  page.getByRole('button', { name: 'Save', exact: true });
// Saved means: the request finished (form no longer busy) and Save is disabled again.
const roleSaved = (page) =>
  page.waitForFunction(() => {
    const form = document.querySelector('.role-form');
    return (
      form?.getAttribute('aria-busy') === 'false' &&
      form.querySelector('button[type="submit"]')?.disabled === true
    );
  });
const roleSummaries = (page) =>
  page.evaluate(
    async () => (await (await fetch('/api/v1/workspace/roles')).json()).roles,
  );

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
  const { code, dialog } = await invite(a, emailB, 'User');
  await a.screenshot({
    path: `${evidence}/collab-invite-code-desktop.png`,
    fullPage: true,
  });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await a.getByText(emailB).first().waitFor();
  checks.push('admin creates invitation and sees code once');

  // B signs in with the invited email and first enters a wrong code.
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
  assert.equal(
    await b
      .getByRole('link', { name: 'Workspace settings', exact: true })
      .count(),
    1,
  );
  checks.push('wrong code rejected; correct code joins and starts setup');

  // On a narrow screen the focused table scrolls, while the page stays aligned.
  await a.goto(`${baseUrl}/workspace/settings`);
  await a.getByRole('table', { name: 'Workspace members' }).waitFor();
  await a.screenshot({
    path: `${evidence}/collab-members-desktop.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 375, height: 812 });
  const membersScroll = a.getByRole('region', {
    name: 'Members table scroll area',
    exact: true,
  });
  assert(
    await membersScroll.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
    'The Members fixture must exercise a horizontally overflowing table',
  );
  await membersScroll.focus();
  await a.keyboard.press('ArrowRight');
  await a.waitForFunction(
    () => document.querySelector('.members-table').scrollLeft > 0,
    null,
    { timeout: 3000 },
  );
  assert.equal(
    await a.locator('.app-main').evaluate((element) => element.scrollLeft),
    0,
  );
  await membersScroll.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await noOverflow(a, 'Members mobile');
  await a.screenshot({
    path: `${evidence}/collab-members-mobile.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 1440, height: 1000 });
  checks.push(
    'Members table scrolls with the keyboard at 375px without moving the page',
  );
  await a.goto(`${baseUrl}/workspace/roles`);

  // A creates a custom role without evidence access and assigns B to it.
  await a.reload();
  await a
    .getByRole('link', { name: 'Roles & permissions', exact: true })
    .click();
  await a.getByText('Admin permissions').waitFor();
  assert(await permissionBox(a, 'Invite members').isDisabled());
  await roleButton(a, 'New role').click();
  await a.getByRole('heading', { name: 'New role' }).waitFor();
  assert(
    await a.getByRole('button', { name: 'Create', exact: true }).isDisabled(),
  );
  await a.getByLabel(/Role name/).fill('Reviewer');
  await a.locator('#role-description').fill('Reads analytics, no evidence');
  await permissionBox(a, 'View analytics').check();
  await permissionBox(a, 'View workspace details').check();
  const box = a.getByRole('combobox', { name: 'Assigned users' });
  await box.click();
  await box.fill(emailB);
  await a.getByRole('option', { name: new RegExp(emailB) }).click();
  await a.screenshot({
    path: `${evidence}/collab-roles-new-desktop.png`,
    fullPage: true,
  });
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await a.getByText('Reviewer permissions').waitFor();
  const bPermissions = await effectivePermissions(b);
  assert(!bPermissions.includes('evidence.read'));
  assert(bPermissions.includes('analytics.read'));
  assert(!bPermissions.includes('members.read'));
  await a.screenshot({
    path: `${evidence}/collab-roles-desktop.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 375, height: 812 });
  await noOverflow(a, 'roles mobile');
  await a.screenshot({
    path: `${evidence}/collab-roles-mobile.png`,
    fullPage: true,
  });
  await a.setViewportSize({ width: 1440, height: 1000 });
  checks.push(
    'custom role created with assigned user; permissions apply next request',
  );

  // User defaults can be edited and restored with Reset to Default.
  await roleButton(a, 'User').click();
  await a.getByText('User permissions').waitFor();
  assert(
    await a.getByRole('button', { name: 'Reset to Default' }).isDisabled(),
  );
  await permissionBox(a, 'View posts behind the numbers').uncheck();
  await saveButton(a).click();
  await roleSaved(a);
  assert.equal(
    (await roleSummaries(a)).find((role) => role.kind === 'USER').enabled_count,
    5,
  );
  await a.getByRole('button', { name: 'Reset to Default' }).click();
  await saveButton(a).click();
  await roleSaved(a);
  assert.equal(
    (await roleSummaries(a)).find((role) => role.kind === 'USER').enabled_count,
    6,
  );
  checks.push('User permissions edited, then restored with Reset to Default');

  // Unsaved edits ask before they are discarded.
  await roleButton(a, 'Reviewer').click();
  await a.getByText('Reviewer permissions').waitFor();
  await permissionBox(a, 'View topics').check();
  await a.getByRole('button', { name: 'Cancel', exact: true }).click();
  await a.getByRole('dialog').getByText('Discard changes?').waitFor();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  assert(!(await permissionBox(a, 'View topics').isChecked()));
  await permissionBox(a, 'View topics').check();
  await roleButton(a, 'Admin').click();
  await a.getByRole('dialog').getByText('Discard changes?').waitFor();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  assert(await permissionBox(a, 'View topics').isChecked());
  await a.getByRole('button', { name: 'Cancel', exact: true }).click();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  checks.push('discard-changes confirmation on Cancel and on switching roles');

  // The last Admin cannot be taken out of the Admin role.
  await roleButton(a, 'Admin').click();
  await a.getByText('Admin permissions').waitFor();
  await a
    .getByRole('button', { name: `Remove ${emailA}`, exact: true })
    .click();
  await saveButton(a).click();
  await a.getByRole('alert').getByText('at least one Admin').waitFor();
  await a.getByRole('button', { name: 'Cancel', exact: true }).click();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  assert.equal((await effectivePermissions(a)).length, 16);
  checks.push('last Admin cannot leave the Admin role');

  // Deleting a custom role moves its people back to User.
  await roleButton(a, 'Reviewer').click();
  await a.getByRole('button', { name: 'Delete role', exact: true }).click();
  await a
    .getByRole('dialog')
    .getByText(/move to the User role/)
    .waitFor();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete role', exact: true })
    .click();
  await a.getByText('Admin permissions').waitFor();
  assert.equal((await roleSummaries(a)).length, 2);
  const afterDelete = await effectivePermissions(b);
  assert(afterDelete.includes('evidence.read'));
  assert(!afterDelete.includes('members.read'));
  checks.push('deleted role moves its people to User');

  // Role assignments apply immediately; the last Admin is protected.
  await changeRole(a, emailB, 'Admin');
  const promoted = await effectivePermissions(b);
  assert(
    promoted.includes('evidence.read') && promoted.includes('members.invite'),
  );
  await changeRole(a, emailB, 'User');
  await assignRoleDraft(a, emailA, 'User');
  await saveButton(a).click();
  await a
    .getByRole('alert')
    .getByText(/at least one Admin/)
    .waitFor();
  await a.getByRole('button', { name: 'Cancel', exact: true }).click();
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  checks.push('role assignment from Roles; last Admin is protected');

  // With a second Admin, A may step down and B promotes A back.
  await changeRole(a, emailB, 'Admin');
  await changeRole(a, emailA, 'User');
  await a
    .getByRole('heading', { name: 'Access denied', exact: true })
    .waitFor();
  await changeRole(b, emailA, 'Admin');
  await a.goto(`${baseUrl}/workspace/roles`);
  await a.getByText('Admin permissions', { exact: true }).waitFor();
  checks.push(
    'Admin steps down when another Admin remains and is promoted back',
  );

  // A removes B; B lands on create-workspace.
  await changeRole(a, emailB, 'User');
  await a.goto(`${baseUrl}/workspace/settings`);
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
  await invite(a, emailC, 'User');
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
