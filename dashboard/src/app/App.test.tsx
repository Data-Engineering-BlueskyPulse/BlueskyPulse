import { pipelineStatus } from '../features/pipeline/testing';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

import {
  defaultPreferences,
  loadPreferences,
  preferencesKey,
  savePreferences,
} from '../features/preferences/lib/preferences-storage';
beforeEach(() => {
  // jsdom has no <dialog> API; the account dialog relies on showModal/close.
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
  localStorage.clear();
  savePreferences('user', 'ws', defaultPreferences());
});

const response = () => new Response(JSON.stringify({}));
const workspace = {
  id: 'ws',
  name: 'Demo',
  description: '',
  role: 'ADMIN',
  effective_permissions: [
    'analytics.read',
    'workspace.read',
    'workspace.update',
    'topics.read',
    'watchlists.read',
  ],
  pipeline: { id: 'pipeline', status: 'pending' },
};
function mockFetch(otherRequests: typeof fetch) {
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/me'))
      return Promise.resolve(
        new Response(
          JSON.stringify({
            user: {
              id: 'user',
              email: 'user@example.com',
              display_name: 'User',
            },
            workspace,
          }),
        ),
      );
    if (
      url.endsWith('/analytics/meta') ||
      url.endsWith('/analytics/watchlists/meta') ||
      url.endsWith('/analytics/posts/meta') ||
      url.endsWith('/analytics/languages/meta') ||
      url.endsWith('/analytics/authors/meta') ||
      url.endsWith('/analytics/activity-hours/meta')
    )
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: {
              available: false,
              capabilities: { br1: false, evidence: false },
              defaults: null,
              fixture_bounds: null,
            },
            meta: { source_mode: 'live' },
          }),
        ),
      );
    if (url.endsWith('/workspace'))
      return Promise.resolve(new Response(JSON.stringify(workspace)));
    if (url.endsWith('/pipeline/status'))
      return Promise.resolve(new Response(JSON.stringify(pipelineStatus())));
    return otherRequests(url, options);
  });
}
function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('foundation shell', () => {
  it('AC-03 renders a deep link and navigation without fake metrics', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp('/topics');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Topics & hashtags',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: /Topics & hashtags/ }),
    ).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('link', { name: /Watchlist/ }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Watchlist' }),
    ).toBeVisible();
    await screen.findByRole('heading', {
      name: 'Watchlist source is not connected',
    });
    await userEvent.click(screen.getByRole('link', { name: /Languages/ }));
    await screen.findByRole('heading', {
      name: 'Language source is not connected',
    });
  });

  it('AC-03 shows not found and offers a route home', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp('/missing');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Page not found',
      }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('link', { name: 'Back to Overview' }),
    );
    expect(
      screen.getByRole('heading', { level: 1, name: /^Hello, / }),
    ).toBeVisible();
  });

  it('AC-04 toggles the mobile navigation and closes it on selection', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp();
    const toggle = await screen.findByRole('button', { name: 'Open menu' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('link', { name: /Languages/ }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});

it('onboards a new analytics reader and can reopen preferences after skipping', async () => {
  localStorage.clear();
  mockFetch(vi.fn().mockResolvedValue(response()));
  renderApp();
  await screen.findByRole('heading', {
    name: 'What will you use BlueskyPulse for?',
  });
  await userEvent.click(screen.getByRole('button', { name: 'Skip setup' }));
  await screen.findByRole('heading', { level: 1, name: /^Hello, / });
  expect(loadPreferences('user', 'ws').preferences?.onboarding_status).toBe(
    'skipped',
  );
  await userEvent.click(
    screen.getByRole('link', { name: 'Viewing preferences' }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Viewing preferences' }),
  ).toBeVisible();
});

it('lets a returning user reopen setup and cancel without changing preferences', async () => {
  savePreferences('user', 'ws', {
    ...defaultPreferences(),
    onboarding_status: 'completed',
    goal: 'research',
    timezone: 'UTC',
  });
  const before = localStorage.getItem(preferencesKey('user', 'ws'));
  mockFetch(vi.fn().mockResolvedValue(response()));
  renderApp();
  await screen.findByRole('heading', { level: 1, name: /^Hello, / });
  await userEvent.click(screen.getByRole('link', { name: 'Edit setup' }));
  await screen.findByRole('heading', {
    name: 'What will you use BlueskyPulse for?',
  });
  expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull();
  expect(screen.getByRole('button', { name: /^Research/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /^Content and community/ }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { level: 1, name: /^Hello, / });
  expect(localStorage.getItem(preferencesKey('user', 'ws'))).toBe(before);
});

it('keeps preferences usable when catalogue 403 persists after a valid session', async () => {
  let sessionRequests = 0;
  let catalogueRequests = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/auth/me')) {
        sessionRequests++;
        return new Response(
          JSON.stringify({
            user: {
              id: 'user',
              email: 'user@example.com',
              display_name: 'User',
            },
            workspace,
          }),
        );
      }
      if (url.endsWith('/workspace'))
        return new Response(JSON.stringify(workspace));
      if (
        url.endsWith('/analytics/meta') ||
        url.endsWith('/analytics/watchlists/meta') ||
        url.endsWith('/analytics/posts/meta') ||
        url.endsWith('/analytics/languages/meta') ||
        url.endsWith('/analytics/authors/meta') ||
        url.endsWith('/analytics/activity-hours/meta')
      ) {
        catalogueRequests++;
        return new Response(
          JSON.stringify({
            code: 'FORBIDDEN',
            message: 'Catalogue access denied.',
          }),
          { status: 403 },
        );
      }
      return response();
    }),
  );
  renderApp('/preferences');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Catalogue access denied.',
  );
  await userEvent.clear(screen.getByLabelText('Display timezone'));
  await userEvent.type(screen.getByLabelText('Display timezone'), 'UTC');
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(screen.getByText('Preferences saved.', { exact: true })).toBeVisible();
  expect(sessionRequests).toBe(1);
  expect(catalogueRequests).toBe(1);
});

it.each([
  ['/posts', 'Top posts source is not connected'],
  ['/authors', 'Author source is not connected'],
  ['/hours', 'Activity coverage source is not connected'],
])(
  'renders the source state at the protected %s route',
  async (path, heading) => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp(path);
    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
  },
);

it.each([
  ['/languages', ['/analytics/languages/']],
  ['/authors', ['/analytics/authors/']],
  ['/hours', ['/analytics/activity-hours/']],
  [
    '/',
    [
      '/analytics/posts/',
      '/analytics/authors/',
      '/analytics/languages/',
      '/analytics/br1/',
    ],
  ],
])(
  'blocks %s before fetching its APIs when analytics permission is absent',
  async (path, blockedApis) => {
    const requests: string[] = [];
    const restricted = {
      ...workspace,
      role: 'USER',
      effective_permissions: ['workspace.read'],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requests.push(url);
        if (url.endsWith('/auth/me'))
          return new Response(
            JSON.stringify({
              user: {
                id: 'user',
                email: 'user@example.com',
                display_name: 'User',
              },
              workspace: restricted,
            }),
          );
        if (url.endsWith('/workspace'))
          return new Response(JSON.stringify(restricted));
        return response();
      }),
    );
    renderApp(path);
    expect(
      await screen.findByRole('heading', { name: 'Access denied' }),
    ).toBeVisible();
    expect(
      requests.filter((url) => blockedApis.some((api) => url.includes(api))),
    ).toEqual([]);
  },
);

it('renders the protected Overview panels', async () => {
  mockFetch(vi.fn().mockResolvedValue(response()));
  renderApp('/');
  await screen.findByRole('heading', { name: 'Topic activity' });
  await screen.findByRole('heading', { name: 'Authors' });
});

it('starts the content scroller at the top after navigating to another page', async () => {
  mockFetch(vi.fn().mockResolvedValue(response()));
  renderApp('/');
  await screen.findByRole('heading', { name: 'Topic activity' });
  const main = screen.getByRole('main');
  main.scrollTop = 600;
  await userEvent.click(screen.getByRole('link', { name: /^Watchlist$/ }));
  await waitFor(() => expect(main.scrollTop).toBe(0));
});

it('opens the account dialog from the header and saves a new display name only', async () => {
  const calls: { method?: string; url: string; body?: string }[] = [];
  mockFetch((url) =>
    Promise.resolve(
      String(url).endsWith('/auth/csrf')
        ? new Response(
            JSON.stringify({ token: 't', header_name: 'X-CSRF-TOKEN' }),
          )
        : response(),
    ),
  );
  const stubbed = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) => {
    calls.push({ method: options?.method, url, body: options?.body as string });
    return stubbed(url, options);
  });
  renderApp('/topics');
  await userEvent.click(
    await screen.findByRole('button', { name: /user@example.com/ }),
  );
  const dialog = await screen.findByRole('dialog', { name: 'Your account' });
  expect(within(dialog).getByLabelText('Email')).toHaveAttribute('readonly');
  const name = within(dialog).getByLabelText('Display name');
  expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  await userEvent.clear(name);
  await userEvent.type(name, 'Renamed');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(
      calls.find(
        (call) => call.method === 'PUT' && call.url.endsWith('/auth/me'),
      ),
    ).toMatchObject({ body: JSON.stringify({ display_name: 'Renamed' }) }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Your account' })).toBeNull(),
  );
});
