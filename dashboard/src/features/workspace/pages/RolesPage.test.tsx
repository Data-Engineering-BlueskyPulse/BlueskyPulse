import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeAll, expect, it, vi } from 'vitest';
import App from '../../../app/App';
import {
  fakeCollaborationApi,
  roleDetails,
  userDefaults,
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

function show(path = '/workspace/roles') {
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

const row = (label: string) =>
  screen.getByText(label, { selector: '.permission-row-title' });
const checkboxOf = (label: string) =>
  within(row(label).closest('label') as HTMLElement).getByRole('checkbox');

it('lists default and custom roles and opens the Admin role read-only', async () => {
  fakeCollaborationApi();
  show();
  const nav = await screen.findByRole('navigation', { name: 'Roles' });
  expect(within(nav).getByText('Default roles')).toBeVisible();
  expect(within(nav).getByText('Custom roles')).toBeVisible();
  expect(within(nav).getByRole('button', { name: /Reviewer/ })).toBeVisible();
  expect(within(nav).getByRole('button', { name: /New role/ })).toBeVisible();
  expect(within(nav).getByRole('button', { name: /Admin/ })).toHaveAttribute(
    'aria-current',
    'true',
  );

  expect(await screen.findByText('Admin permissions')).toBeVisible();
  expect(screen.getByLabelText(/Role name/)).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Description')).toHaveAttribute('readonly');
  expect(checkboxOf('Invite members')).toBeChecked();
  expect(checkboxOf('Invite members')).toBeDisabled();
  expect(checkboxOf('View analytics')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Reset to Default' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete role' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByText('6 / 6 enabled')).toBeVisible();
});

it('edits User permissions with group counters, resets to default and saves once', async () => {
  const { calls } = fakeCollaborationApi({
    handlers: {
      'PUT /workspace/roles/r-user': () =>
        json({
          ...roleDetails['r-user'],
          permissions: userDefaults.filter((code) => code !== 'evidence.read'),
        }),
    },
  });
  show();
  await userEvent.click(await screen.findByRole('button', { name: /^User/ }));
  expect(await screen.findByText('User permissions')).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Reset to Default' }),
  ).toBeDisabled();
  expect(
    screen.getByText('2 / 2 enabled', { selector: '.permission-group-count' }),
  ).toBeVisible();

  await userEvent.click(checkboxOf('View posts behind the numbers'));
  expect(
    screen.getByRole('button', { name: /Analytics.*1 \/ 2 enabled/ }),
  ).toBeVisible();
  const group = screen.getByRole('checkbox', {
    name: 'All Analytics permissions',
  });
  expect((group as HTMLInputElement).indeterminate).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Reset to Default' }),
  ).toBeEnabled();

  await userEvent.click(
    screen.getByRole('button', { name: 'Reset to Default' }),
  );
  expect(checkboxOf('View posts behind the numbers')).toBeChecked();
  await userEvent.click(checkboxOf('View posts behind the numbers'));

  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await vi.waitFor(() =>
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1),
  );
  const saved = calls.find((call) => call.method === 'PUT');
  expect(saved?.body).toEqual({
    member_ids: ['m-user'],
    permissions: userDefaults.filter((code) => code !== 'evidence.read'),
  });
  expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
});

it('keeps management and read actions consistent and locks Admin-only actions', async () => {
  fakeCollaborationApi();
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: /Reviewer/ }),
  );
  expect(await screen.findByText('Reviewer permissions')).toBeVisible();
  expect(checkboxOf('View topics')).not.toBeChecked();

  await userEvent.click(checkboxOf('Manage topics'));
  expect(checkboxOf('View topics')).toBeChecked();
  await userEvent.click(checkboxOf('View topics'));
  expect(checkboxOf('Manage topics')).not.toBeChecked();

  expect(checkboxOf('Invite members')).toBeDisabled();
  expect(checkboxOf('Invite members')).not.toBeChecked();
  expect(screen.getAllByText('Admin only').length).toBe(6);
  // Every action now has its feature, so nothing is marked as unavailable.
  expect(screen.queryByText('Feature not available yet')).toBeNull();
});

it('filters permissions by search and collapses groups', async () => {
  fakeCollaborationApi();
  show();
  await screen.findByText('Admin permissions');
  await userEvent.type(screen.getByLabelText('Search permissions'), 'behind');
  expect(row('View posts behind the numbers')).toBeVisible();
  expect(
    screen.queryByText('Manage topics', { selector: '.permission-row-title' }),
  ).toBeNull();
  await userEvent.clear(screen.getByLabelText('Search permissions'));
  await userEvent.type(screen.getByLabelText('Search permissions'), 'zzz');
  expect(screen.getByText(/No permissions match/)).toBeVisible();
  await userEvent.clear(screen.getByLabelText('Search permissions'));

  const toggle = screen.getByRole('button', { name: /Analytics/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  // Collapsed rows stay mounted for the height animation but are inert.
  expect(
    screen
      .getByText('View analytics', { selector: '.permission-row-title' })
      .closest('.permission-rows-wrap'),
  ).toHaveAttribute('inert');
});

it('creates a role from New role with assigned users', async () => {
  const created = {
    ...roleDetails['r-reviewer'],
    id: 'r-new',
    name: 'Auditor',
    description: 'Checks things',
    permissions: ['analytics.read'],
    assigned_users: [],
  };
  const { calls } = fakeCollaborationApi({
    handlers: {
      'POST /workspace/roles': () => json(created, 201),
      'GET /workspace/roles/r-new': () => json(created),
    },
  });
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: /New role/ }),
  );
  expect(
    await screen.findByRole('heading', { name: 'New role' }),
  ).toBeVisible();
  const create = screen.getByRole('button', { name: 'Create' });
  expect(create).toBeDisabled();

  await userEvent.type(screen.getByLabelText(/Role name/), 'Auditor');
  await userEvent.type(screen.getByLabelText('Description'), 'Checks things');
  await userEvent.click(checkboxOf('View analytics'));
  const box = screen.getByRole('combobox', { name: 'Assigned users' });
  await userEvent.click(box);
  await userEvent.type(box, 'user@');
  await userEvent.click(
    screen.getByRole('option', { name: /user@example.com/ }),
  );
  expect(create).toBeEnabled();
  await userEvent.click(create);

  await vi.waitFor(() =>
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/workspace/roles',
      body: {
        member_ids: ['m-user'],
        name: 'Auditor',
        description: 'Checks things',
        permissions: ['analytics.read'],
      },
    }),
  );
  expect(await screen.findByText('Auditor permissions')).toBeVisible();
});

it('asks before discarding edits when switching roles or cancelling', async () => {
  fakeCollaborationApi();
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: /Reviewer/ }),
  );
  await screen.findByText('Reviewer permissions');
  await userEvent.click(checkboxOf('View hashtags'));

  await userEvent.click(screen.getByRole('button', { name: /^User/ }));
  let dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Discard changes?');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Reviewer permissions')).toBeVisible();
  expect(checkboxOf('View hashtags')).toBeChecked();

  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  dialog = await screen.findByRole('dialog');
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Discard changes' }),
  );
  expect(checkboxOf('View hashtags')).not.toBeChecked();

  await userEvent.click(checkboxOf('View hashtags'));
  await userEvent.click(screen.getByRole('button', { name: /^User/ }));
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Discard changes',
    }),
  );
  expect(await screen.findByText('User permissions')).toBeVisible();
});

it('deletes a custom role after confirming where its people go', async () => {
  const { calls } = fakeCollaborationApi({
    handlers: {
      'DELETE /workspace/roles/r-reviewer': () =>
        new Response(null, { status: 204 }),
    },
  });
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: /Reviewer/ }),
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Delete role' }),
  );
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('move to the User role');
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Delete role' }),
  );
  await vi.waitFor(() =>
    expect(calls).toContainEqual({
      method: 'DELETE',
      path: '/workspace/roles/r-reviewer',
      body: undefined,
    }),
  );
  expect(await screen.findByText('Admin permissions')).toBeVisible();
});

it('shows server errors beside the form and keeps the edits', async () => {
  fakeCollaborationApi({
    handlers: {
      'PUT /workspace/roles/r-reviewer': () =>
        json(
          {
            code: 'ROLE_NAME_EXISTS',
            message: 'A role with this name already exists.',
            field_errors: { name: 'Choose a different name.' },
          },
          409,
        ),
    },
  });
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: /Reviewer/ }),
  );
  const name = await screen.findByLabelText(/Role name/);
  await userEvent.clear(name);
  await userEvent.type(name, 'User');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  expect(screen.getByText('Choose a different name.')).toBeVisible();
  expect(screen.getByLabelText(/Role name/)).toHaveValue('User');
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('does not show the roles page to people without the roles permission', async () => {
  fakeCollaborationApi({ permissions: ['analytics.read', 'workspace.read'] });
  show();
  expect(
    await screen.findByRole('heading', { name: 'Access denied' }),
  ).toBeVisible();
});
