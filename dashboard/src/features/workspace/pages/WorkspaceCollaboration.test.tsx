import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { beforeAll, expect, it, vi } from 'vitest';
import App from '../../../app/App';
import { fakeCollaborationApi } from '../testing/fake-collaboration-api';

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

it('lists members with their role as text and a remove button for others', async () => {
  const { calls } = fakeCollaborationApi();
  show('/workspace/settings');
  const table = await screen.findByRole('table', { name: 'Workspace members' });
  expect(within(table).getByText('You')).toBeVisible();
  const reviewer = within(table).getByRole('row', { name: /rev@example.com/ });
  expect(within(reviewer).getByText('Reviewer')).toBeVisible();
  expect(within(table).queryByRole('combobox')).toBeNull();
  expect(
    within(table).getByRole('button', { name: 'Remove user@example.com' }),
  ).toBeVisible();
  expect(
    within(table).queryByRole('button', { name: /^Remove admin@example.com/ }),
  ).toBeNull();
  expect(calls.some((c) => c.method === 'PUT')).toBe(false);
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

it('hides member management and the roles tab without those permissions', async () => {
  fakeCollaborationApi({ permissions: ['analytics.read', 'workspace.read'] });
  show('/workspace/settings');
  expect(
    await screen.findByRole('heading', { name: 'Basic information' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('link', { name: /Roles & permissions/ }),
  ).toBeNull();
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
              role: 'CUSTOM',
              role_id: 'r-reviewer',
              role_name: 'Reviewer',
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
  await vi.waitFor(() =>
    expect(
      within(dialog).getByRole('button', { name: 'Create invitation' }),
    ).toBeEnabled(),
  );
  await chooseOption(
    userEvent,
    within(dialog).getByLabelText('Role'),
    'Reviewer',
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
    body: { email: 'new@example.com', role_id: 'r-reviewer' },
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
