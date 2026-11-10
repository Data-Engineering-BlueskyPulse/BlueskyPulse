import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { AuthorAnalyticsPage } from './AuthorAnalyticsPage';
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
  topic_id: 'tech',
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  timezone: 'UTC',
  metric: 'interaction_count',
  top_n: 10,
};
const rows = [
  {
    author_did: 'did:plc:d',
    new_post_count: 0,
    interaction_count: 4,
    distinct_engagers: 1,
  },
  {
    author_did: 'did:plc:a',
    new_post_count: 2,
    interaction_count: 3,
    distinct_engagers: 2,
  },
];
function envelope(data: unknown, query?: URLSearchParams, override = {}) {
  return new Response(
    JSON.stringify({
      data,
      meta: {
        workspace_id: 'workspace',
        source_mode: 'fixture',
        fixture_id: 'authors-demo-v1',
        last_updated_at: defaults.to,
        coverage: { status: 'complete', gaps: [] },
        window: query
          ? {
              from: query.get('from'),
              to: query.get('to'),
              timezone: query.get('timezone'),
              bucket: 'hour',
            }
          : null,
        ...override,
      },
    }),
  );
}
function show(path = '/authors', refresh = action) {
  return render(
    <AuthContext.Provider value={{ ...auth, refresh }}>
      <MemoryRouter initialEntries={[path]}>
        <AuthorAnalyticsPage />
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
          capabilities: { ranking: true, series: true },
          defaults,
          fixture_bounds: {
            from: '2026-10-26T00:00:00Z',
            to: '2026-11-02T00:00:00Z',
          },
        });
      if (url.endsWith('/catalogue'))
        return envelope({
          topics: [
            { id: 'tech', name: 'Technology' },
            { id: 'news', name: 'News' },
          ],
        });
      if (url.includes('/ranking?'))
        return envelope(
          {
            topic_id: query.get('topic_id'),
            metric: query.get('metric'),
            top_n: Number(query.get('top_n')),
            items: rows,
          },
          query,
        );
      if (url.includes('/series?')) {
        const row = rows.find(
          (row) => row.author_did === query.get('author_did'),
        )!;
        return envelope(
          {
            topic_id: query.get('topic_id'),
            author_did: row.author_did,
            totals: {
              new_post_count: row.new_post_count,
              interaction_count: row.interaction_count,
              distinct_engagers: row.distinct_engagers,
            },
            buckets: [
              {
                from: query.get('from'),
                to: query.get('to'),
                new_post_count: row.new_post_count,
                interaction_count: row.interaction_count,
                clipped: false,
                status: 'complete',
              },
            ],
          },
          query,
        );
      }
      throw new Error(`Unexpected URL ${url}`);
    }),
  );
  return requests;
}
it('renders recipient raw counts including an author with no new posts', async () => {
  mockSource();
  show();
  const table = await screen.findByRole('table', { name: 'Author rankings' });
  expect(table).toHaveTextContent('did:plc:d');
  expect(table).toHaveTextContent('Distinct engagers');
  expect(screen.getByText(/Self-engagement is excluded/)).toBeVisible();
  expect(screen.queryByText(/average/i)).not.toBeInTheDocument();
});
it.each([
  '/authors?topic=missing',
  '/authors?topic=',
  '/authors?topic=tech&topic=news',
])('rejects invalid topic URL %s', async (path) => {
  const requests = mockSource();
  show(path);
  await screen.findByRole('alert');
  expect(requests.some((url) => url.includes('/ranking?'))).toBe(false);
});
it('keeps metric and Top N draft until Apply, and clears old ranking on topic selection', async () => {
  const requests = mockSource();
  show();
  await screen.findByRole('table', { name: 'Author rankings' });
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: 'Ranking metric' }),
    'New posts',
  );
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: 'Top N' }),
    '20',
  );
  expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(1);
  expect(
    screen.getByRole('heading', { name: 'Ranked by Interactions received' }),
  ).toBeVisible();
  await userEvent.clear(screen.getByLabelText('From (UTC)'));
  await userEvent.type(
    screen.getByLabelText('From (UTC)'),
    '2026-11-01T00:30:00Z',
  );
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: 'Topic' }),
    'News',
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.getByLabelText('From (UTC)')).toHaveValue(
    '2026-11-01T00:30:00Z',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Author rankings' });
  expect(
    screen.getByRole('heading', { name: 'Ranked by New posts' }),
  ).toBeVisible();
  const query = new URL(requests.at(-1)!, 'http://test').searchParams;
  expect(query.get('topic_id')).toBe('news');
  expect(query.get('top_n')).toBe('20');
});
it('does not fabricate rows or query unavailable live source', async () => {
  const requests = mockSource((url) =>
    url.endsWith('/meta')
      ? Promise.resolve(
          envelope({
            available: false,
            capabilities: { ranking: false, series: false },
            defaults: null,
          }),
        )
      : undefined,
  );
  show();
  await screen.findByRole('heading', {
    name: 'Author source is not connected',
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
        new Response(JSON.stringify({ message: 'Author access failed.' }), {
          status,
        }),
      ),
    );
    show('/authors', refresh);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Author access failed.',
    );
    expect(refresh).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);
it('discards an old ranking after a later Apply', async () => {
  let resolveOld: ((response: Response) => void) | undefined;
  let oldQuery: URLSearchParams | undefined;
  let count = 0;
  mockSource((url) => {
    if (!url.includes('/ranking?') || count++ > 0) return undefined;
    oldQuery = new URL(url, 'http://test').searchParams;
    return new Promise((resolve) => {
      resolveOld = resolve;
    });
  });
  show();
  await waitFor(() => expect(resolveOld).toBeDefined());
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Author rankings' });
  await act(async () =>
    resolveOld!(
      envelope(
        {
          topic_id: 'tech',
          metric: 'interaction_count',
          top_n: 10,
          items: [{ ...rows[0], interaction_count: 999 }],
        },
        oldQuery,
      ),
    ),
  );
  expect(
    screen.getByRole('table', { name: 'Author rankings' }),
  ).not.toHaveTextContent('999');
});
it.each(['topic', 'metric', 'source'])(
  'rejects mismatched ranking %s context',
  async (mismatch) => {
    mockSource((url) => {
      if (!url.includes('/ranking?')) return undefined;
      const query = new URL(url, 'http://test').searchParams;
      return Promise.resolve(
        envelope(
          {
            topic_id: mismatch === 'topic' ? 'news' : 'tech',
            metric:
              mismatch === 'metric' ? 'new_post_count' : 'interaction_count',
            top_n: 10,
            items: rows,
          },
          query,
          mismatch === 'source' ? { fixture_id: 'wrong' } : {},
        ),
      );
    });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /applied topic and window/,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  },
);
it('links API validation to the first invalid field', async () => {
  mockSource((url) =>
    url.includes('/ranking?')
      ? Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Invalid parameter.',
              field_errors: { from: 'Choose a minute-aligned UTC time.' },
            }),
            { status: 400 },
          ),
        )
      : undefined,
  );
  show();
  await screen.findByRole('alert');
  const field = screen.getByLabelText('From (UTC)');
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(field).toHaveAccessibleDescription(
    'Choose a minute-aligned UTC time.',
  );
  await waitFor(() => expect(field).toHaveFocus());
});

it('accepts equivalent timestamp precision and keeps 503 retry on the edited draft', async () => {
  let count = 0;
  const requests = mockSource((url) => {
    if (!url.includes('/ranking?')) return undefined;
    if (count++ === 0)
      return Promise.resolve(
        new Response(
          JSON.stringify({ message: 'Source temporarily unavailable.' }),
          { status: 503 },
        ),
      );
    const query = new URL(url, 'http://test').searchParams;
    return Promise.resolve(
      envelope(
        {
          topic_id: query.get('topic_id'),
          metric: query.get('metric'),
          top_n: Number(query.get('top_n')),
          items: rows,
        },
        query,
        {
          window: {
            from: new Date(query.get('from')!).toISOString(),
            to: new Date(query.get('to')!).toISOString(),
            timezone: query.get('timezone'),
            bucket: 'hour',
          },
        },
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
  await userEvent.click(screen.getByRole('button', { name: 'Retry authors' }));
  await screen.findByRole('table', { name: 'Author rankings' });
  expect(screen.getByLabelText('From (UTC)')).toHaveValue(
    '2026-11-01T00:30:00Z',
  );
  expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(2);
});
it('discards a pending request when the authenticated account changes', async () => {
  let resolveOld: ((response: Response) => void) | undefined;
  let oldQuery: URLSearchParams | undefined;
  let count = 0;
  mockSource((url) => {
    if (!url.includes('/ranking?') || count++ > 0) return undefined;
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
          <AuthorAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );
  }
  const view = render(application('first'));
  await waitFor(() => expect(resolveOld).toBeDefined());
  view.rerender(application('second'));
  await screen.findByRole('table', { name: 'Author rankings' });
  await act(async () =>
    resolveOld!(
      envelope(
        {
          topic_id: 'tech',
          metric: 'interaction_count',
          top_n: 10,
          items: [{ ...rows[0], interaction_count: 999 }],
        },
        oldQuery,
      ),
    ),
  );
  expect(
    screen.getByRole('table', { name: 'Author rankings' }),
  ).not.toHaveTextContent('999');
});
