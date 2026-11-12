import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { TopPostsPage } from './TopPostsPage';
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
  top_n: 10,
  weights: { like: 1, repost: 1, reply: 1, quote: 1 },
};
const item = {
  subject_uri: 'at://did:plc:test/app.bsky.feed.post/p1',
  likes: 3,
  reposts: 1,
  replies: 1,
  quotes: 1,
  score: 6,
  preview_status: 'restricted',
  preview: null,
};
function envelope(data: unknown) {
  return new Response(
    JSON.stringify({
      data,
      meta: { source_mode: 'fixture', last_updated_at: defaults.to },
    }),
  );
}
function show(path = '/posts', refresh = action) {
  return render(
    <AuthContext.Provider value={{ ...auth, refresh }}>
      <MemoryRouter initialEntries={[path]}>
        <TopPostsPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}
function mockSource(ranking?: (url: string) => Promise<Response>) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url.endsWith('/meta'))
        return envelope({
          available: true,
          capabilities: { top_posts: true, evidence: false },
          defaults,
          fixture_bounds: { from: defaults.from, to: defaults.to },
        });
      if (url.endsWith('/catalogue'))
        return envelope({
          topics: [{ id: 'tech', name: 'Technology' }],
          hashtags: [{ id: 'ai', name: '#ai' }],
        });
      return ranking
        ? ranking(url)
        : envelope({
            scope: { kind: 'all', label: null },
            weights: defaults.weights,
            top_n: 10,
            items: [item],
          });
    }),
  );
  return requests;
}
it('does not fetch ranking or render fake zero when source is unavailable', async () => {
  const fetch = vi.fn().mockImplementation(async () =>
    envelope({
      available: false,
      capabilities: { top_posts: false, evidence: false },
      defaults: null,
    }),
  );
  vi.stubGlobal('fetch', fetch);
  show();
  expect(
    await screen.findByRole('heading', {
      name: 'Top posts source is not connected',
    }),
  ).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});
it('keeps draft weights separate until Apply and never exposes restricted previews', async () => {
  const requests = mockSource();
  show();
  await screen.findByRole('table');
  expect(
    screen.queryByRole('button', { name: 'View engagement' }),
  ).not.toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText('Like weight'));
  await userEvent.type(screen.getByLabelText('Like weight'), '0');
  expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() =>
    expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(2),
  );
  expect(
    new URL(requests.at(-1)!, 'http://test').searchParams.get('weight_like'),
  ).toBe('0');
});
it.each([
  '/posts?scope=unknown',
  '/posts?scope=topic&label=missing',
  '/posts?scope=all&label=tech',
])('does not silently substitute invalid URL selection %s', async (path) => {
  const requests = mockSource();
  show(path);
  await screen.findByRole('alert');
  expect(requests.some((url) => url.includes('/ranking?'))).toBe(false);
});
it('discards stale rankings after a newer Apply', async () => {
  let resolveOld: ((response: Response) => void) | undefined;
  let count = 0;
  mockSource(async () => {
    count++;
    return count === 1
      ? new Promise<Response>((resolve) => {
          resolveOld = resolve;
        })
      : envelope({ items: [{ ...item, score: 9 }] });
  });
  const view = show();
  await waitFor(() => expect(resolveOld).toBeDefined());
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table');
  await act(async () =>
    resolveOld!(envelope({ items: [{ ...item, score: 1 }] })),
  );
  expect(view.container.querySelector('tbody')).toHaveTextContent('9');
  expect(view.container.querySelector('tbody')).not.toHaveTextContent(
    'Score: 1',
  );
});
it.each([401, 403])(
  'refreshes expired sessions only, keeping %s errors stable',
  async (status) => {
    const refresh = vi.fn(action);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              message: 'Post analytics denied.',
              code: 'FORBIDDEN',
            }),
            { status },
          ),
      ),
    );
    show('/posts', refresh);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Post analytics denied.',
    );
    expect(refresh).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);

it('clears old results after scope selection and waits for Apply', async () => {
  const requests = mockSource();
  show();
  await screen.findByRole('table');
  await chooseOption(userEvent, screen.getByLabelText('Scope'), 'One topic');
  await waitFor(() =>
    expect(screen.queryByRole('table')).not.toBeInTheDocument(),
  );
  expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table');
  expect(
    new URL(requests.at(-1)!, 'http://test').searchParams.get('label'),
  ).toBe('tech');
});
it('recovers from a 503 ranking failure without discarding draft weights', async () => {
  let count = 0;
  mockSource(async () => {
    count++;
    return count === 1
      ? new Response(JSON.stringify({ message: 'Try again later.' }), {
          status: 503,
        })
      : envelope({ items: [item] });
  });
  show();
  await screen.findByRole('alert');
  await userEvent.clear(screen.getByLabelText('Like weight'));
  await userEvent.type(screen.getByLabelText('Like weight'), '3');
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry top posts' }),
  );
  await screen.findByRole('table');
  expect(screen.getByLabelText('Like weight')).toHaveValue(3);
});
it('renders twenty long synthetic rows for layout without filler in a real ranking', async () => {
  mockSource(async () =>
    envelope({
      items: Array.from({ length: 20 }, (_, index) => ({
        ...item,
        subject_uri: `at://did:plc:longauthor/app.bsky.feed.post/long-record-${index}`,
        score: 20 - index,
      })),
    }),
  );
  show();
  await screen.findByRole('table');
  expect(screen.getAllByRole('row')).toHaveLength(21);
  expect(
    screen.queryByText('Post content is unavailable.'),
  ).not.toBeInTheDocument();
});

it('lets an invalid URL recover by explicitly choosing All posts and applying', async () => {
  const requests = mockSource();
  show('/posts?scope=unknown');
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Scope')).toHaveTextContent('Select a scope');
  await chooseOption(userEvent, screen.getByLabelText('Scope'), 'All posts');
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table');
  expect(requests.filter((url) => url.includes('/ranking?'))).toHaveLength(1);
});

it('connects a rejected weight to inline feedback and focuses the invalid field', async () => {
  mockSource(
    async () =>
      new Response(
        JSON.stringify({
          code: 'VALIDATION_ERROR',
          message: 'Invalid parameter.',
          field_errors: { weight_like: 'Choose a whole number from 0 to 100.' },
        }),
        { status: 400 },
      ),
  );
  show();
  await screen.findByRole('alert');
  const input = screen.getByLabelText('Like weight');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(
    'Choose a whole number from 0 to 100.',
  );
  await waitFor(() => expect(input).toHaveFocus());
});
