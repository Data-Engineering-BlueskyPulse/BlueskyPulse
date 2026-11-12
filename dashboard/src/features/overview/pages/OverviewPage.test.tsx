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
import { PipelineStatusContext } from '../../pipeline/hooks/pipeline-context';
import { pipelineStatus } from '../../pipeline/testing';
import { defaults, installOverviewFetch } from '../test-fixtures';
const noop = async () => {};
function show(
  permissions = ['analytics.read', 'evidence.read', 'watchlists.read'],
  path = '/',
  goal: ViewingPreferences['goal'] = 'general',
) {
  return render(overview(permissions, path, goal, null));
}
function overview(
  permissions: string[],
  path: string,
  goal: ViewingPreferences['goal'],
  dataThrough: string | null,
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
  return (
    <AuthContext.Provider value={auth}>
      <PreferencesContext.Provider
        value={{
          preferences: { ...defaultPreferences(), timezone: 'UTC', goal },
          persistent: true,
          save: () => {},
        }}
      >
        <PipelineStatusContext.Provider
          value={{
            status: dataThrough
              ? pipelineStatus('healthy', { data_through: dataThrough })
              : null,
            error: undefined,
            refresh: () => {},
          }}
        >
          <MemoryRouter initialEntries={[path]}>
            <OverviewPage />
          </MemoryRouter>
        </PipelineStatusContext.Provider>
      </PreferencesContext.Provider>
    </AuthContext.Provider>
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

function installLiveOverviewFetch(latestEnd: () => string) {
  const fetch = installOverviewFetch(),
    fixture = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) => {
    const body = await (await fixture(...args)).json();
    body.meta = { ...body.meta, source_mode: 'live', fixture_id: null };
    if ('fixture_bounds' in body.data) body.data.fixture_bounds = null;
    if (String(args[0]).endsWith('/analytics/meta'))
      body.data.defaults = { ...body.data.defaults, to: latestEnd() };
    return new Response(JSON.stringify(body));
  });
  return fetch;
}
const seriesRequests = (fetch: ReturnType<typeof installOverviewFetch>) =>
  fetch.mock.calls
    .map(([url]) => new URL(String(url), 'http://test'))
    .filter((url) => url.pathname.includes('/br1/series'));

it('moves a live window that ends at the latest data forward when new data is stored', async () => {
  let latestEnd = defaults.to;
  const nextEnd = '2026-11-02T01:00:00Z';
  const fetch = installLiveOverviewFetch(() => latestEnd);
  const permissions = ['analytics.read', 'evidence.read', 'watchlists.read'];
  const view = render(
    overview(permissions, '/', 'general', '2026-11-02T00:00:00Z'),
  );
  await screen.findByRole('table', { name: 'Overview authors' });
  latestEnd = nextEnd;
  view.rerender(overview(permissions, '/', 'general', nextEnd));
  await waitFor(() =>
    expect(screen.getByLabelText('To (UTC, exclusive)')).toHaveValue(nextEnd),
  );
  expect(screen.getByLabelText('From (UTC)')).toHaveValue(
    '2026-11-01T01:00:00Z',
  );
  await waitFor(() =>
    expect(
      seriesRequests(fetch).some(
        (url) => url.searchParams.get('to') === nextEnd,
      ),
    ).toBe(true),
  );
});

it('reloads the current 24 hours when new data is stored', async () => {
  const fetch = installLiveOverviewFetch(() => defaults.to);
  const permissions = ['analytics.read', 'evidence.read', 'watchlists.read'];
  const path = '/?range=last24h';
  const view = render(
    overview(permissions, path, 'general', '2026-11-02T00:00:00Z'),
  );
  await screen.findByRole('table', { name: 'Overview authors' });
  const before = seriesRequests(fetch).length;
  view.rerender(overview(permissions, path, 'general', '2026-11-02T01:00:00Z'));
  await waitFor(() =>
    expect(seriesRequests(fetch).length).toBeGreaterThan(before),
  );
});
