import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { TopicActivityPage } from './TopicActivityPage';
import { TopicMetrics } from '../components/TopicMetrics';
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
it('live unavailable does not render fake zero statistics', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            available: false,
            capabilities: { br1: false, evidence: false },
            defaults: null,
          },
          meta: { source_mode: 'live' },
        }),
      ),
    ),
  );
  render(
    <AuthContext.Provider value={auth}>
      <TopicActivityPage />
    </AuthContext.Provider>,
  );
  expect(
    await screen.findByRole('heading', { name: 'No data source connected' }),
  ).toBeVisible();
  expect(screen.queryByText('Demo data')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'View data table' }),
  ).not.toBeInTheDocument();
});
it('represents not-tracked as a gap and a tracked empty label as zero', () => {
  render(
    <TopicMetrics
      series={[
        {
          label_id: 'gap',
          name: 'Gap',
          total: null,
          status: 'not_tracked',
          buckets: [],
        },
        {
          label_id: 'quiet',
          name: 'Quiet',
          total: 0,
          status: 'complete',
          buckets: [],
        },
      ]}
    />,
  );
  expect(screen.getByText('—')).toBeVisible();
  expect(screen.getByText('0')).toBeVisible();
  expect(screen.getByText('Not tracked')).toBeVisible();
});
it('rejects a browser-unsupported timezone without crashing the chart', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const q = {
    kind: 'topic',
    labels: ['tech'],
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    bucket: 'hour',
    timezone: 'UTC',
    top_n: 10,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const meta = { source_mode: 'fixture', last_updated_at: q.to };
      const data = url.includes('/meta')
        ? {
            available: true,
            capabilities: { br1: true, evidence: false },
            defaults: q,
            fixture_bounds: { from: q.from, to: q.to },
          }
        : url.includes('/labels')
          ? { labels: [{ id: 'tech', name: 'Technology' }] }
          : url.includes('/series')
            ? {
                series: [
                  {
                    label_id: 'tech',
                    name: 'Technology',
                    total: 1,
                    status: 'complete',
                    buckets: [
                      {
                        from: q.from,
                        to: q.to,
                        count: 1,
                        status: 'complete',
                        clipped: false,
                      },
                    ],
                  },
                ],
              }
            : { items: [] };
      return new Response(JSON.stringify({ data, meta }));
    }),
  );
  render(
    <AuthContext.Provider value={auth}>
      <TopicActivityPage />
    </AuthContext.Provider>,
  );
  await screen.findByRole('button', { name: 'View data table' });
  const timezone = screen.getByLabelText('Display timezone');
  await userEvent.clear(timezone);
  await userEvent.type(timezone, 'UTC+07:00');
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This timezone is not supported by your browser.',
  );
  expect(
    screen.getByRole('heading', { name: 'Topics & hashtags' }),
  ).toBeVisible();
});

it('uses saved viewing preferences for the initial query without adding unsupported filters', async () => {
  const { PreferencesContext } = await import(
    '../../preferences/hooks/preferences-context'
  );
  const { defaultPreferences } = await import(
    '../../preferences/lib/preferences-storage'
  );
  const requests: string[] = [];
  const query = {
    kind: 'topic',
    labels: ['tech'],
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    bucket: 'hour',
    timezone: 'Asia/Ho_Chi_Minh',
    top_n: 10,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      const data = url.includes('/meta')
        ? {
            available: true,
            capabilities: { br1: true, evidence: false },
            defaults: query,
            fixture_bounds: { from: query.from, to: query.to },
          }
        : url.includes('/labels')
          ? {
              labels: [
                { id: 'news', name: 'News' },
                { id: 'tech', name: 'Technology' },
              ],
            }
          : url.includes('/series')
            ? { series: [] }
            : { items: [] };
      return new Response(
        JSON.stringify({
          data,
          meta: { source_mode: 'fixture', last_updated_at: query.to },
        }),
      );
    }),
  );
  const preferenceContext = {
    persistent: true,
    save: () => {},
    preferences: {
      ...defaultPreferences(),
      selected_analytics_topic_ids: ['news'],
      timezone: 'UTC',
      preferred_languages: ['vi'],
    },
  };
  render(
    <AuthContext.Provider value={auth}>
      <PreferencesContext.Provider value={preferenceContext}>
        <TopicActivityPage />
      </PreferencesContext.Provider>
    </AuthContext.Provider>,
  );
  await screen.findByRole('button', { name: 'View data table' });
  const seriesUrl = new URL(
    requests.find((url) => url.includes('/series'))!,
    'http://test',
  );
  expect(seriesUrl.searchParams.getAll('labels')).toEqual(['news']);
  expect(seriesUrl.searchParams.get('timezone')).toBe('UTC');
  expect(seriesUrl.searchParams.get('from')).toBe(query.from);
  expect(seriesUrl.searchParams.get('to')).toBe(query.to);
  expect(seriesUrl.searchParams.has('lang')).toBe(false);
});

it.each([401, 403])(
  'refreshes session for 401 but keeps a %s data error stable',
  async (status) => {
    const refresh = vi.fn(action);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: status === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN',
            message: 'Analytics access denied.',
          }),
          { status },
        ),
      ),
    );
    render(
      <AuthContext.Provider value={{ ...auth, refresh }}>
        <TopicActivityPage />
      </AuthContext.Provider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Analytics access denied.',
    );
    expect(refresh).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);

it('uses the applied timezone in chart, table and evidence while retaining UTC boundaries', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const query = {
    kind: 'topic',
    labels: ['tech'],
    bucket: 'hour',
    top_n: 10,
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-01T01:00:00Z',
    timezone: 'America/New_York',
  };
  const bucket = {
    from: query.from,
    to: query.to,
    count: 1,
    status: 'complete',
    clipped: false,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const data = url.includes('/meta')
        ? {
            available: true,
            capabilities: { br1: true, evidence: true },
            defaults: query,
            fixture_bounds: { from: query.from, to: query.to },
          }
        : url.includes('/labels')
          ? { labels: [{ id: 'tech', name: 'Technology' }] }
          : url.includes('/series')
            ? {
                series: [
                  {
                    label_id: 'tech',
                    name: 'Technology',
                    total: 1,
                    status: 'complete',
                    buckets: [bucket],
                  },
                ],
              }
            : url.includes('/evidence')
              ? {
                  total: 1,
                  items: [
                    {
                      record_uri: 'at://test/post/1',
                      author_did: 'did:plc:test',
                      event_time: query.from,
                      text: 'Timezone evidence',
                      lang: 'en',
                    },
                  ],
                  has_more: false,
                }
              : { items: [] };
      return new Response(
        JSON.stringify({
          data,
          meta: { source_mode: 'fixture', last_updated_at: query.to },
        }),
      );
    }),
  );
  const descriptors = Object.getOwnPropertyDescriptors(
    HTMLDialogElement.prototype,
  );
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
  const view = render(
    <AuthContext.Provider value={auth}>
      <TopicActivityPage />
    </AuthContext.Provider>,
  );
  try {
    await screen.findByRole('button', { name: 'View data table' });
    const axisLabels = Array.from(view.container.querySelectorAll('svg text'))
      .map((element) => element.textContent)
      .join(' ');
    expect(axisLabels).toContain('10/31/2026, 20:00');
    await userEvent.click(
      screen.getByRole('button', { name: 'View data table' }),
    );
    expect(screen.getByRole('table')).toHaveTextContent('10/31/2026, 20:00');
    expect(screen.getByRole('table')).toHaveTextContent(query.from);
    await userEvent.click(screen.getByRole('button', { name: 'View posts' }));
    await screen.findByText('Timezone evidence');
    const time = screen.getByRole('dialog').querySelector('time');
    expect(time).toHaveTextContent('10/31/2026, 20:00');
    expect(time).toHaveAttribute('dateTime', query.from);
  } finally {
    view.unmount();
    for (const name of ['showModal', 'close']) {
      if (descriptors[name])
        Object.defineProperty(
          HTMLDialogElement.prototype,
          name,
          descriptors[name],
        );
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
  }
});
