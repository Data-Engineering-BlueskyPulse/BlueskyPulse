import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import App from '../../../app/App';
import { clearCsrf } from '../../../lib/http';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const user = { id: 'u', email: 'invitee@example.com', display_name: 'Invitee' };
const invitation = {
  id: 'inv1',
  workspace_name: 'Acme Research',
  invited_by_name: 'Ada',
  role: 'USER',
  expires_at: '2026-11-16T00:00:00Z',
};

function stub({ accept }: { accept: () => Response }) {
  clearCsrf();
  let joined = false;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      const path = url.replace(/^.*\/api\/v1/, '');
      const method = options?.method ?? 'GET';
      if (path === '/auth/csrf')
        return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
      calls.push(`${method} ${path}`);
      if (path === '/auth/me')
        return json({
          user,
          workspace: joined
            ? {
                id: 'w',
                role: 'USER',
                effective_permissions: ['analytics.read', 'workspace.read'],
              }
            : null,
        });
      if (path === '/workspace' && joined)
        return json({
          id: 'w',
          name: 'Acme Research',
          description: '',
          role: 'USER',
          effective_permissions: ['analytics.read', 'workspace.read'],
          pipeline: { id: 'p', status: 'pending' },
        });
      if (path === '/invitations/mine') return json([invitation]);
      if (path === '/invitations/inv1/accept') {
        const response = accept();
        if (response.ok) joined = true;
        return response;
      }
      if (path === '/invitations/inv1/reject')
        return new Response(null, { status: 204 });
      return json({ status: 'UP' });
    }),
  );
  return calls;
}

const show = () =>
  render(
    <MemoryRouter initialEntries={['/workspace/new']}>
      <App />
    </MemoryRouter>,
  );

it('joins the inviting workspace with the code and then starts setup', async () => {
  localStorage.clear();
  const calls = stub({ accept: () => new Response(null, { status: 204 }) });
  show();
  expect(await screen.findByText(/Acme Research/)).toBeVisible();
  await userEvent.type(
    screen.getByLabelText('Invitation code'),
    'abcdef-ghjkmn',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Accept invitation' }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'What will you use BlueskyPulse for?',
    }),
  ).toBeVisible();
  expect(calls).toContain('POST /invitations/inv1/accept');
});

it('keeps the invitation and shows the code error when the code is wrong', async () => {
  const calls = stub({
    accept: () =>
      json(
        {
          code: 'INVALID_INVITE_CODE',
          message: 'The invitation code is not correct.',
          field_errors: {
            code: 'Check the code with the person who invited you.',
          },
        },
        400,
      ),
  });
  show();
  await userEvent.type(
    await screen.findByLabelText('Invitation code'),
    'WRONG',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Accept invitation' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('not correct');
  expect(
    screen.getByText('Check the code with the person who invited you.'),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Accept invitation' }),
  ).toBeEnabled();
  expect(calls.filter((c) => c.endsWith('/accept'))).toHaveLength(1);
});

it('declines an invitation and keeps the create-workspace form', async () => {
  stub({ accept: () => new Response(null, { status: 204 }) });
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));
  expect(screen.queryByText(/Acme Research/)).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Create workspace' }),
  ).toBeVisible();
});
