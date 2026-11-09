import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeAll, expect, it, vi } from 'vitest';
import App from '../../../app/App';
import {
  adminPermissions,
  fakeCollaborationApi,
  matrixFor,
} from '../testing/fake-collaboration-api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});

function show(path: string) {
  localStorage.setItem(
    'blueskypulse:view:v1:u-admin:w',
    JSON.stringify({
      schema_version: 1,
      onboarding_status: 'skipped',
      goal: 'general',
      selected_analytics_topic_ids: [],
      preferred_languages: [],
      timezone: 'UTC',
    }),
  );
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

it('lists members and confirms a role change before saving it', async () => {
  const { calls } = fakeCollaborationApi({
    handlers: {
      'PUT /workspace/members/m-user/role': () => json({ ok: true }),
    },
  });
  show('/workspace/settings');
  const table = await screen.findByRole('table', { name: 'Workspace members' });
  expect(within(table).getByText('You')).toBeVisible();
  expect(within(table).getByText('Customised')).toBeVisible();
  await userEvent.selectOptions(
    screen.getByLabelText('Role for user@example.com'),
    'ADMIN',
  );
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(
    'Any custom permissions for this member are cleared',
  );
  expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Make Admin' }),
  );
  await vi.waitFor(() =>
    expect(calls).toContainEqual({
      method: 'PUT',
      path: '/workspace/members/m-user/role',
      body: { role: 'ADMIN' },
    }),
  );
});

it('keeps the confirmation open and shows the reason when a removal fails', async () => {
  fakeCollaborationApi({
    handlers: {
      'DELETE /workspace/members/m-user': () =>
        json(
          {
            code: 'LAST_ADMIN',
            message: 'A workspace must keep at least one Admin.',
          },
          409,
        ),
    },
  });
  show('/workspace/settings');
  await userEvent.click(
    await screen.findByRole('button', { name: /^Remove user@example.com/ }),
  );
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Remove member' }),
  );
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'at least one Admin',
  );
  expect(
    screen.queryByRole('button', { name: /^Remove admin@example.com/ }),
  ).toBeNull();
});

it('hides member management without member permissions but keeps the roles reference', async () => {
  fakeCollaborationApi({ permissions: ['analytics.read', 'workspace.read'] });
  show('/workspace/settings');
  expect(await screen.findByRole('heading', { name: 'Roles' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Members' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Invite user' })).toBeNull();
});

it('creates an invitation from the header and shows the one-time code', async () => {
  const { calls } = fakeCollaborationApi({
    handlers: {
      'POST /workspace/invitations': () =>
        json(
          {
            invitation: {
              id: 'i1',
              email: 'new@example.com',
              role: 'USER',
              invited_by_name: 'Admin Person',
              created_at: '2026-11-09T00:00:00Z',
              expires_at: '2026-11-16T00:00:00Z',
            },
            code: 'ABCDEF-GHJKMN-PQRSTV-WXYZ01',
          },
          201,
        ),
    },
  });
  show('/workspace/settings');
  await userEvent.click(
    await screen.findByRole('button', { name: 'Invite user' }),
  );
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(
    within(dialog).getByLabelText('Email'),
    'new@example.com',
  );
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Create invitation' }),
  );
  expect(
    await within(dialog).findByLabelText('Invitation code'),
  ).toHaveTextContent('ABCDEF-GHJKMN-PQRSTV-WXYZ01');
  expect(dialog).toHaveTextContent('No email is sent');
  expect(calls).toContainEqual({
    method: 'POST',
    path: '/workspace/invitations',
    body: { email: 'new@example.com', role: 'USER' },
  });
});

it('shows server field errors for a duplicate invitation inside the dialog', async () => {
  fakeCollaborationApi({
    handlers: {
      'POST /workspace/invitations': () =>
        json(
          {
            code: 'INVITATION_EXISTS',
            message: 'This email already has a pending invitation.',
          },
          409,
        ),
    },
  });
  show('/workspace/settings');
  await userEvent.click(
    await screen.findByRole('button', { name: 'Invite user' }),
  );
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(
    within(dialog).getByLabelText('Email'),
    'dup@example.com',
  );
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Create invitation' }),
  );
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'already has a pending invitation',
  );
});

it('edits member permissions with manage→read coupling, then saves and resets', async () => {
  const { calls } = fakeCollaborationApi({
    handlers: {
      'PUT /workspace/members/m-user/permissions': (body) =>
        json(
          matrixFor(
            'USER',
            (body as { overrides: Record<string, string> }).overrides,
          ),
        ),
    },
  });
  show('/workspace/members/m-user/permissions');
  const row = async (name: string) =>
    (await screen.findByText(name)).closest('.permission-row') as HTMLElement;
  expect(await screen.findAllByText('Feature not available yet')).toHaveLength(
    3,
  );
  expect(screen.getAllByText('Admin only').length).toBeGreaterThan(0);
  const save = await screen.findByRole('button', { name: 'Save permissions' });
  expect(save).toBeDisabled();

  await userEvent.click(
    within(await row('Edit workspace name and description')).getByRole(
      'button',
      { name: 'Allow' },
    ),
  );
  await userEvent.click(
    within(await row('View workspace details')).getByRole('button', {
      name: 'Deny',
    }),
  );
  expect(
    within(await row('Edit workspace name and description')).getByRole(
      'button',
      { name: 'Deny' },
    ),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('You have unsaved changes.')).toBeVisible();

  await userEvent.click(save);
  expect(await screen.findByText('Permissions saved.')).toBeVisible();
  const saved = calls.find((c) => c.method === 'PUT');
  expect(saved?.body).toMatchObject({
    overrides: { 'workspace.read': 'DENY', 'workspace.update': 'DENY' },
  });

  await userEvent.click(
    screen.getByRole('button', { name: 'Reset to role defaults' }),
  );
  expect(
    within(await row('View workspace details')).getByRole('button', {
      name: 'Inherit',
    }),
  ).toHaveAttribute('aria-pressed', 'true');
});

it('locks every action for an Admin target', async () => {
  fakeCollaborationApi({
    handlers: {
      'GET /workspace/members/m-user/permissions': () =>
        json(matrixFor('ADMIN')),
    },
  });
  show('/workspace/members/m-user/permissions');
  expect(
    await screen.findByText(/Admins always have every permission/),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save permissions' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  expect(adminPermissions).toHaveLength(16);
});
