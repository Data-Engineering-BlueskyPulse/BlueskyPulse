import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { LanguageAnalyticsPage } from './LanguageAnalyticsPage';
const action = async () => {};
const auth: AuthContextValue = {
  state: { status: 'anonymous' },
  refresh: action,
  login: action,
  logout: action,
  register: action,
  create: action,
  update: action,
  acceptInvitation: action,
  updateProfile: async () => {},
};
const defaults = {
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  timezone: 'UTC',
  scope: 'all',
  label: null,
  langs: ['en', 'unknown', 'fr'],
};
const row = {
  lang: 'en',
  new_post_count: 2,
  active_post_count: 3,
  active_authors: 2,
  interaction_count: 3,
  posts_with_response: 2,
  avg_interaction_per_active_post: 1,
  response_rate: 2 / 3,
  row_status: 'observed',
};
const comparison = {
  scope: { kind: 'all', label: null },
  rows: [
    row,
    {
      ...row,
      lang: 'fr',
      new_post_count: 0,
      active_post_count: 0,
      active_authors: 0,
      interaction_count: 0,
      posts_with_response: 0,
      response_rate: null,
      avg_interaction_per_active_post: null,
      row_status: 'no_activity',
    },
  ],
  unknown_share: {
    unknown_active_post_count: 1,
    all_language_active_post_count: 5,
    value: 0.2,
  },
  top_hashtags: null,
  top_hashtags_status: 'select_language',
};
function comparisonFor(query: URLSearchParams) {
  return {
    ...comparison,
    scope: { kind: query.get('scope'), label: query.get('label') },
    rows: query
      .getAll('langs')
      .map(
        (lang) =>
          comparison.rows.find((row) => row.lang === lang) ?? { ...row, lang },
      ),
  };
}
function envelope(data: unknown, query?: URLSearchParams, overrides = {}) {
  return new Response(
    JSON.stringify({
      data,
      meta: {
        source_mode: 'fixture',
        fixture_id: 'language-demo-v1',
        workspace_id: 'workspace',
        window: query
          ? {
              from: query.get('from'),
              to: query.get('to'),
              timezone: query.get('timezone'),
              bucket: 'hour',
            }
          : null,
        coverage: { status: 'complete', gaps: [] },
        last_updated_at: defaults.to,
        ...overrides,
      },
    }),
  );
}
function show(path = '/languages', refresh = action) {
  return render(
    <AuthContext.Provider value={{ ...auth, refresh }}>
      <MemoryRouter initialEntries={[path]}>
        <LanguageAnalyticsPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}
function mockSource(override?: (url: string) => Promise<Response> | undefined) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      const custom = override?.(url);
      if (custom) return custom;
      const query = new URL(url, 'http://test').searchParams;
      if (url.endsWith('/meta'))
        return envelope({
          available: true,
          capabilities: {
            comparison: true,
            series: true,
            top_hashtags_all_scope: true,
          },
          defaults,
          fixture_bounds: {
            from: '2026-10-26T00:00:00Z',
            to: '2026-11-02T00:00:00Z',
          },
        });
      if (url.endsWith('/catalogue'))
        return envelope({
          languages: [
            { code: 'en', name: 'English' },
            { code: 'vi', name: 'Vietnamese' },
            { code: 'unknown', name: 'Unknown' },
            { code: 'fr', name: 'French' },
          ],
          topics: [{ id: 'tech', name: 'Technology' }],
        });
      if (url.includes('/comparison?'))
        return envelope(comparisonFor(query), query);
      if (url.includes('/series?'))
        return envelope(
          {
            scope: { kind: query.get('scope'), label: query.get('label') },
            series: query.getAll('langs').map((lang) => ({
              lang,
              buckets: [
                {
                  from: query.get('from'),
                  to: query.get('to'),
                  new_post_count: lang === 'en' ? 2 : 0,
                  interaction_count: lang === 'en' ? 3 : 0,
                  clipped: false,
                  status: 'complete',
                },
              ],
            })),
          },
          query,
        );
      if (url.includes('/top-hashtags?'))
        return envelope(
          {
            scope: comparison.scope,
            lang: query.get('lang'),
            top_hashtags: [{ hashtag: 'ai', active_post_count: 2 }],
            top_hashtags_status: 'ready',
          },
          query,
        );
      throw new Error(`Unexpected URL ${url}`);
    }),
  );
  return requests;
}
it('shows exact response denominators, inactive nulls and full-scope unknown share', async () => {
  mockSource();
  show();
  const table = await screen.findByRole('table', { name: 'Language metrics' });
  expect(table).toHaveTextContent('66.67%');
  expect(table).toHaveTextContent('No activity');
  expect(table).toHaveTextContent('—');
  expect(
    screen.getByText(/1 \/ 5 active posts across all source languages/),
  ).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Unknown' })).toBeChecked();
});
it.each([
  '/languages?scope=bad',
  '/languages?scope=all&label=tech',
  '/languages?lang=en&lang=en',
  '/languages?lang=xx',
  '/languages?scope=all&scope=topic',
])('rejects explicit invalid URL %s without fetching data', async (path) => {
  const requests = mockSource();
  show(path);
  await screen.findByRole('alert');
  expect(requests.some((url) => url.includes('/comparison?'))).toBe(false);
});
it('clears results on selection changes, preserves draft times and waits for Apply', async () => {
  const requests = mockSource();
  show();
  await screen.findByRole('table', { name: 'Language metrics' });
  await userEvent.clear(screen.getByLabelText('From (UTC)'));
  await userEvent.type(
    screen.getByLabelText('From (UTC)'),
    '2026-11-01T00:30:00Z',
  );
  await userEvent.click(screen.getByRole('checkbox', { name: 'French' }));
  expect(
    screen.queryByRole('table', { name: 'Language metrics' }),
  ).not.toBeInTheDocument();
  expect(requests.filter((url) => url.includes('/comparison?'))).toHaveLength(
    1,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Language metrics' });
  expect(
    new URL(
      [...requests].reverse().find((url) => url.includes('/comparison?'))!,
      'http://test',
    ).searchParams.get('from'),
  ).toBe('2026-11-01T00:30:00Z');
});
it('does not request unsupported topic hashtags', async () => {
  const requests = mockSource();
  show('/languages?scope=topic&label=tech&lang=en');
  await screen.findByRole('table', { name: 'Language metrics' });
  expect(
    screen.getByText(/Top hashtags are unavailable for topic scope/),
  ).toBeVisible();
  expect(requests.some((url) => url.includes('/top-hashtags?'))).toBe(false);
});
it('does not fabricate unavailable rows', async () => {
  const requests = mockSource((url) =>
    url.endsWith('/meta')
      ? Promise.resolve(
          envelope({
            available: false,
            capabilities: {
              comparison: false,
              series: false,
              top_hashtags_all_scope: false,
            },
            defaults: null,
          }),
        )
      : undefined,
  );
  show();
  await screen.findByRole('heading', {
    name: 'Language source is not connected',
  });
  expect(requests).toHaveLength(1);
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});
it.each([401, 403, 503])(
  'keeps %s errors stable and refreshes only expired sessions',
  async (status) => {
    const refresh = vi.fn(action);
    mockSource(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            message: 'Language access failed.',
            code: 'FORBIDDEN',
          }),
          { status },
        ),
      ),
    );
    show('/languages', refresh);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Language access failed.',
    );
    expect(refresh).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);
it('rejects comparison and timeline from different source snapshots', async () => {
  mockSource((url) =>
    url.includes('/comparison?')
      ? Promise.resolve(
          envelope(comparison, new URL(url, 'http://test').searchParams, {
            fixture_id: 'wrong',
          }),
        )
      : undefined,
  );
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /same source and window/,
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});
it('discards an older comparison after a newer Apply', async () => {
  let resolveOld: ((value: Response) => void) | undefined;
  let count = 0;
  mockSource((url) => {
    if (!url.includes('/comparison?')) return undefined;
    count++;
    return count === 1
      ? new Promise((resolve) => {
          resolveOld = resolve;
        })
      : Promise.resolve(
          envelope(
            comparisonFor(new URL(url, 'http://test').searchParams),
            new URL(url, 'http://test').searchParams,
          ),
        );
  });
  show();
  await waitFor(() => expect(resolveOld).toBeDefined());
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Language metrics' });
  await act(async () =>
    resolveOld!(
      envelope(
        { ...comparison, rows: [] },
        new URLSearchParams(defaults as unknown as Record<string, string>),
      ),
    ),
  );
  expect(
    screen.getByRole('table', { name: 'Language metrics' }),
  ).toHaveTextContent('English');
});
it('links API validation feedback to its input and focuses it', async () => {
  mockSource((url) =>
    url.includes('/comparison?')
      ? Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Invalid parameter.',
              code: 'VALIDATION_ERROR',
              field_errors: { from: 'Use a minute-aligned UTC timestamp.' },
            }),
            { status: 400 },
          ),
        )
      : undefined,
  );
  show();
  await screen.findByRole('alert');
  const input = screen.getByLabelText('From (UTC)');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(
    'Use a minute-aligned UTC timestamp.',
  );
  await waitFor(() => expect(input).toHaveFocus());
});

it('accepts equivalent UTC timestamps with normalized fractional precision', async () => {
  mockSource((url) => {
    if (!url.includes('/comparison?') && !url.includes('/series?'))
      return undefined;
    const query = new URL(url, 'http://test').searchParams;
    if (!url.includes('/comparison?')) return undefined;
    return Promise.resolve(
      envelope(comparisonFor(query), query, {
        window: {
          from: '2026-11-01T00:00:00.000Z',
          to: '2026-11-01T02:00:00.000Z',
          timezone: 'UTC',
          bucket: 'hour',
        },
      }),
    );
  });
  show();
  expect(
    await screen.findByRole('table', { name: 'Language metrics' }),
  ).toBeVisible();
});

it.each(['scope', 'comparison-language', 'timeline-language'])(
  'rejects results for the wrong %s instead of relabeling them',
  async (mismatch) => {
    mockSource((url) => {
      const query = new URL(url, 'http://test').searchParams;
      if (mismatch === 'scope' && url.includes('/comparison?'))
        return Promise.resolve(
          envelope(
            { ...comparison, scope: { kind: 'topic', label: 'tech' } },
            query,
          ),
        );
      if (mismatch === 'comparison-language' && url.includes('/comparison?'))
        return Promise.resolve(
          envelope({ ...comparison, rows: [{ ...row, lang: 'vi' }] }, query),
        );
      if (mismatch === 'timeline-language' && url.includes('/series?'))
        return Promise.resolve(
          envelope(
            { scope: comparison.scope, series: [{ lang: 'vi', buckets: [] }] },
            query,
          ),
        );
      return undefined;
    });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /same source and window|selected languages/,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  },
);
it('rejects a hashtag response for a different applied language', async () => {
  mockSource((url) =>
    url.includes('/top-hashtags?')
      ? Promise.resolve(
          envelope(
            {
              scope: comparison.scope,
              lang: 'vi',
              top_hashtags: [{ hashtag: 'wrong', active_post_count: 99 }],
              top_hashtags_status: 'ready',
            },
            new URL(url, 'http://test').searchParams,
          ),
        )
      : undefined,
  );
  show();
  await screen.findByRole('table', { name: 'Language metrics' });
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: 'Hashtag language' }),
    'English',
  );
  await waitFor(() =>
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent(
      /applied language and window/,
    ),
  );
  expect(
    screen.queryByRole('table', { name: 'Top language hashtags' }),
  ).not.toBeInTheDocument();
});

it('discards a delayed hashtag response after changing the applied window', async () => {
  let resolveOld: ((value: Response) => void) | undefined;
  let oldQuery: URLSearchParams | undefined;
  mockSource((url) => {
    if (!url.includes('/top-hashtags?')) return undefined;
    oldQuery = new URL(url, 'http://test').searchParams;
    return new Promise((resolve) => {
      resolveOld = resolve;
    });
  });
  show();
  await screen.findByRole('table', { name: 'Language metrics' });
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: 'Hashtag language' }),
    'English',
  );
  await waitFor(() => expect(resolveOld).toBeDefined());
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Language metrics' });
  await act(async () =>
    resolveOld!(
      envelope(
        {
          scope: comparison.scope,
          lang: 'en',
          top_hashtags: [{ hashtag: 'stale', active_post_count: 99 }],
          top_hashtags_status: 'ready',
        },
        oldQuery,
      ),
    ),
  );
  expect(
    screen.queryByRole('table', { name: 'Top language hashtags' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText('#stale')).not.toBeInTheDocument();
});
it('retries a 503 without resetting the draft window', async () => {
  let count = 0;
  mockSource((url) => {
    if (!url.includes('/comparison?') || count++ > 0) return undefined;
    return Promise.resolve(
      new Response(
        JSON.stringify({ message: 'Language source temporarily unavailable.' }),
        { status: 503 },
      ),
    );
  });
  show();
  await screen.findByRole('alert');
  await userEvent.clear(screen.getByLabelText('From (UTC)'));
  await userEvent.type(
    screen.getByLabelText('From (UTC)'),
    '2026-11-01T00:30:00Z',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry languages' }),
  );
  await screen.findByRole('table', { name: 'Language metrics' });
  expect(screen.getByLabelText('From (UTC)')).toHaveValue(
    '2026-11-01T00:30:00Z',
  );
});

it('aborts old account requests when the authenticated account changes', async () => {
  let resolveOld: ((value: Response) => void) | undefined;
  let oldQuery: URLSearchParams | undefined;
  let count = 0;
  mockSource((url) => {
    if (!url.includes('/comparison?') || count++ > 0) return undefined;
    oldQuery = new URL(url, 'http://test').searchParams;
    return new Promise((resolve) => {
      resolveOld = resolve;
    });
  });
  function account(id: string): AuthContextValue {
    return {
      ...auth,
      state: {
        status: 'authenticated',
        session: {
          user: { id, email: `${id}@example.com`, display_name: id },
          workspace: null,
        },
        workspace: null,
      },
    };
  }
  function application(id: string) {
    return (
      <AuthContext.Provider value={account(id)}>
        <MemoryRouter>
          <LanguageAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );
  }
  const view = render(application('first'));
  await waitFor(() => expect(resolveOld).toBeDefined());
  view.rerender(application('second'));
  await screen.findByRole('table', { name: 'Language metrics' });
  await act(async () =>
    resolveOld!(
      envelope(
        {
          ...comparisonFor(oldQuery!),
          rows: [{ ...row, interaction_count: 999 }],
        },
        oldQuery,
      ),
    ),
  );
  expect(
    screen.getByRole('table', { name: 'Language metrics' }),
  ).not.toHaveTextContent('999');
});

it('limits selection to five languages and keeps draft changes pending Apply', async () => {
  const requests = mockSource((url) =>
    url.endsWith('/catalogue')
      ? Promise.resolve(
          envelope({
            languages: [
              { code: 'en', name: 'English' },
              { code: 'fr', name: 'French' },
              { code: 'unknown', name: 'Unknown' },
              { code: 'vi', name: 'Vietnamese' },
              { code: 'ja', name: 'Japanese' },
              { code: 'zh', name: 'Chinese' },
            ],
            topics: [{ id: 'tech', name: 'Technology' }],
          }),
        )
      : undefined,
  );
  show();
  await screen.findByRole('table', { name: 'Language metrics' });
  await userEvent.click(screen.getByRole('checkbox', { name: 'Vietnamese' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Japanese' }));
  expect(screen.getByRole('checkbox', { name: 'Chinese' })).toBeDisabled();
  expect(
    screen
      .getAllByRole('checkbox')
      .filter((input) => (input as HTMLInputElement).checked),
  ).toHaveLength(5);
  expect(requests.filter((url) => url.includes('/comparison?'))).toHaveLength(
    1,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Language metrics' });
  const last = [...requests]
    .reverse()
    .find((url) => url.includes('/comparison?'))!;
  expect(new URL(last, 'http://test').searchParams.getAll('langs')).toEqual([
    'en',
    'unknown',
    'fr',
    'vi',
    'ja',
  ]);
});
