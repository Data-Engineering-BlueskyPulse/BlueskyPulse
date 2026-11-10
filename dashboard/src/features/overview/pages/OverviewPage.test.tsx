import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { OverviewPage } from './OverviewPage';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { PreferencesContext } from '../../preferences/hooks/preferences-context';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import { installOverviewFetch } from '../test-fixtures';
const noop = async () => {};
function show(
  permissions = ['analytics.read', 'evidence.read', 'watchlists.read'],
  path = '/',
  goal: ViewingPreferences['goal'] = 'general',
) {
  const auth: AuthContextValue = {
    state: {
      status: 'authenticated',
      session: {
        user: {
          id: 'user',
          email: 'user@example.com',
          display_name: 'Reviewer',
        },
        workspace: {
          id: 'ws',
          role: 'USER',
          role_id: 'role',
          role_name: 'User',
          effective_permissions: permissions,
        },
      },
      workspace: null,
    },
    refresh: noop,
    login: noop,
    logout: noop,
    register: noop,
    create: noop,
    update: noop,
    acceptInvitation: noop,
    updateProfile: async () => {},
  };
  return render(
    <AuthContext.Provider value={auth}>
      <PreferencesContext.Provider
        value={{
          preferences: { ...defaultPreferences(), timezone: 'UTC', goal },
          persistent: true,
          save: () => {},
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <OverviewPage />
        </MemoryRouter>
      </PreferencesContext.Provider>
    </AuthContext.Provider>,
  );
}
it('renders four independent sources, topic counts and raw tables without a combined total', async () => {
  installOverviewFetch();
  show();
  await screen.findByRole('table', { name: 'Overview topic totals' });
  await screen.findByRole('table', { name: 'Overview languages' });
  expect(
    screen.getByRole('heading', { level: 1, name: 'Hello, Reviewer' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/Independent demo datasets/)).toBeInTheDocument();
  expect(screen.getByText('br1-demo-v1')).toBeInTheDocument();
  expect(screen.getByText('authors-demo-v1')).toBeInTheDocument();
  expect(
    within(
      screen.getByRole('table', { name: 'Overview topic totals' }),
    ).getByText('5'),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole('table', { name: 'Overview languages' })).getByText(
      '3',
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Refresh every 60 seconds')).toBeDisabled();
});
it('keeps a failed posts panel local while peers are usable', async () => {
  const fetch = installOverviewFetch(),
    normal = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) =>
    String(args[0]).endsWith('/posts/meta')
      ? new Response(
          JSON.stringify({ message: 'Posts offline', code: 'OFFLINE' }),
          { status: 503 },
        )
      : normal(...args),
  );
  show();
  await screen.findByText('Posts offline');
  await screen.findByRole('table', { name: 'Overview authors' });
  expect(
    screen.getByRole('button', { name: 'Retry Top posts' }),
  ).toBeInTheDocument();
});
it('supports analytics without workspace details, restricts previews and hides Watchlist without permission', async () => {
  const fetch = installOverviewFetch();
  show(['analytics.read']);
  await screen.findByRole('list', { name: 'Overview posts' });
  expect(
    screen.queryByText('A source-specific post preview.'),
  ).not.toBeInTheDocument();
  expect(screen.getByText('Post preview is restricted.')).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Open Watchlist' }),
  ).not.toBeInTheDocument();
  expect(
    fetch.mock.calls.some(([url]) => String(url).includes('/workspace')),
  ).toBe(false);
});
it('keeps active topic edits draft until Apply, then queries all panels using one context', async () => {
  const fetch = installOverviewFetch();
  show(undefined, '/?topics=tech&topics=news');
  await screen.findByRole('table', { name: 'Overview authors' });
  const count = fetch.mock.calls.length;
  await chooseOption(userEvent, screen.getByLabelText('Active topic'), 'News');
  expect(fetch).toHaveBeenCalledTimes(count);
  await userEvent.click(
    screen.getByRole('button', { name: 'Apply overview filters' }),
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(count + 4));
  await screen.findByRole('table', { name: 'Overview authors' });
  expect(
    screen.getByRole('link', { name: 'View details for Authors' }),
  ).toHaveAttribute('href', '/authors?topic=news');
});

it('links invalid time feedback and focuses only after explicit Apply', async () => {
  installOverviewFetch();
  show();
  await screen.findByRole('table', { name: 'Overview authors' });
  const to = screen.getByLabelText('To (UTC, exclusive)');
  await userEvent.clear(to);
  await userEvent.type(to, '2026-11-01T00:00:00Z');
  await userEvent.click(
    screen.getByRole('button', { name: 'Apply overview filters' }),
  );
  await waitFor(() => expect(to).toHaveFocus());
  expect(to).toHaveAttribute('aria-invalid', 'true');
});

it('keeps applied topic scope visible while a different active topic is only a draft', async () => {
  installOverviewFetch();
  show(undefined, '/?topics=tech&topics=news');
  await screen.findByRole('list', { name: 'Overview posts' });
  const applied = screen.getByRole('region', {
    name: 'Applied overview filters',
  });
  expect(
    within(applied).getByText('Active topic: Technology (tech).'),
  ).toBeInTheDocument();
  await chooseOption(userEvent, screen.getByLabelText('Active topic'), 'News');
  expect(
    within(applied).getByText('Active topic: Technology (tech).'),
  ).toBeInTheDocument();
});

it('keeps topic tiles first and orders analysis panels by the saved goal', async () => {
  installOverviewFetch();
  show(undefined, '/?topics=tech&topics=news', 'research');
  const tiles = await screen.findByRole('list', {
    name: 'New posts by selected topic',
  });
  expect(within(tiles).getAllByRole('listitem')).toHaveLength(2);
  const headings = screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent);
  expect(headings.slice(0, 4)).toEqual([
    'Languages',
    'Authors',
    'Topic activity',
    'Top posts',
  ]);
  expect(
    tiles.compareDocumentPosition(
      screen.getByRole('heading', { name: 'Languages' }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    screen.getByRole('region', { name: 'Applied overview filters' }),
  ).toHaveTextContent('Ordered for Research');
});
