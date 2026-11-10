import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { chooseOption } from '../../../test/select';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { WatchlistActivityPage } from './WatchlistActivityPage';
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

function showPage(path = '/watchlist') {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <WatchlistActivityPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

it('reports unavailable without fetching fake series or displaying a zero metric', async () => {
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        data: {
          available: false,
          reason: 'SOURCE_NOT_CONNECTED',
          capabilities: { watchlists: false, evidence: false },
          defaults: null,
        },
        meta: { source_mode: 'live' },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetch);
  showPage();
  expect(
    await screen.findByRole('heading', {
      name: 'Watchlist source is not connected',
    }),
  ).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('New mentions')).not.toBeInTheDocument();
});

function mockSource(seriesResponse?: (id: string) => Promise<Response>) {
  const requests: string[] = [];
  const window = {
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-01T02:00:00Z',
    bucket: 'hour',
    timezone: 'UTC',
  };
  const envelope = (data: unknown) =>
    new Response(
      JSON.stringify({
        data,
        meta: {
          source_mode: 'fixture',
          fixture_id: 'watchlist-demo-v1',
          last_updated_at: window.to,
        },
      }),
    );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url.endsWith('/meta'))
        return envelope({
          available: true,
          capabilities: { watchlists: true, evidence: false },
          defaults: window,
          fixture_bounds: { from: window.from, to: window.to },
        });
      if (url.endsWith('/catalogue'))
        return envelope({
          items: [
            { id: 'ai', name: 'AI discussions' },
            { id: 'data', name: 'Data platforms' },
          ],
        });
      const id = url.includes('/ai/') ? 'ai' : 'data';
      return seriesResponse
        ? seriesResponse(id)
        : envelope({
            watchlist: { id, name: id },
            total: 2,
            status: 'complete',
            buckets: [],
          });
    }),
  );
  return { requests, envelope };
}

it.each(['missing', ''])(
  'does not substitute a watchlist for invalid URL selection %s',
  async (id) => {
    const { requests } = mockSource();
    showPage(`/watchlist?watchlist=${id}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The selected watchlist is unavailable',
    );
    expect(requests.some((url) => url.includes('/series'))).toBe(false);
  },
);

it('discards a late response after changing the selected watchlist', async () => {
  const { act, waitFor } = await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  let resolveOld: ((response: Response) => void) | undefined;
  const { envelope } = mockSource(async (id) =>
    id === 'ai'
      ? new Promise<Response>((resolve) => {
          resolveOld = resolve;
        })
      : envelope({
          watchlist: { id, name: 'Data platforms' },
          total: 7,
          status: 'complete',
          buckets: [],
        }),
  );
  const view = showPage('/watchlist?watchlist=ai');
  await waitFor(() => expect(resolveOld).toBeDefined());
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: /Watchlist/ }),
    'Data platforms',
  );
  await waitFor(() =>
    expect(
      view.container.querySelector('.watchlist-metrics strong'),
    ).toHaveTextContent('7'),
  );
  await act(async () =>
    resolveOld!(
      envelope({
        watchlist: { id: 'ai', name: 'AI discussions' },
        total: 2,
        status: 'complete',
        buckets: [],
      }),
    ),
  );
  expect(
    view.container.querySelector('.watchlist-metrics strong'),
  ).toHaveTextContent('7');
});

it.each([401, 403])(
  'refreshes only expired sessions while keeping %s failures visible',
  async (status) => {
    const refresh = vi.fn(action);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: status === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN',
            message: 'Watchlist access denied.',
          }),
          { status },
        ),
      ),
    );
    render(
      <AuthContext.Provider value={{ ...auth, refresh }}>
        <MemoryRouter>
          <WatchlistActivityPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Watchlist access denied.',
    );
    expect(refresh).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);

it('keeps pending window edits separate when changing watchlists', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const { requests } = mockSource();
  const view = showPage('/watchlist?watchlist=ai');
  await screen.findByRole('heading', { name: 'New mentions' });
  await userEvent.clear(screen.getByLabelText('From (UTC)'));
  await userEvent.type(
    screen.getByLabelText('From (UTC)'),
    '2026-11-01T00:30:00Z',
  );
  await chooseOption(
    userEvent,
    screen.getByRole('combobox', { name: /Watchlist/ }),
    'Data platforms',
  );
  const { waitFor } = await import('@testing-library/react');
  await waitFor(() =>
    expect(
      view.container.querySelector('.watchlist-metrics strong'),
    ).toBeInTheDocument(),
  );
  const request = requests.find((url) => url.includes('/data/series'))!;
  expect(new URL(request, 'http://test').searchParams.get('from')).toBe(
    '2026-11-01T00:00:00Z',
  );
  expect(screen.getByLabelText('From (UTC)')).toHaveValue(
    '2026-11-01T00:30:00Z',
  );
});
