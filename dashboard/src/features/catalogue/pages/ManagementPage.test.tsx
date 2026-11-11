import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeAll, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/shared/ToastProvider';
import { clearCsrf } from '../../../lib/http';
import { ManagementPage } from './ManagementPage';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const allReads = ['topics.read', 'hashtags.read', 'watchlists.read'];

type Written = { method: string; url: string; body: unknown };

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

// GET responses are keyed by path; writes are keyed by "METHOD path" and recorded.
function show(
  permissions: string[],
  responses: Record<string, () => Response>,
  path = '/manage',
  written: Written[] = [],
) {
  clearCsrf();
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input).replace('/api/v1', '');
      const method = init?.method ?? 'GET';
      if (url === '/auth/csrf')
        return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
      if (method === 'GET') {
        calls.push(url);
        return (responses[url] ?? (() => json({ items: [] })))();
      }
      written.push({ method, url, body: JSON.parse(String(init?.body)) });
      return (responses[`${method} ${url}`] ?? (() => json({}, 500)))();
    }),
  );
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <ManagementPage permissions={permissions} />
      </MemoryRouter>
    </ToastProvider>,
  );
  return calls;
}

it('lists shared topics with their rules and status', async () => {
  show(allReads, {
    '/catalogue/topics': () =>
      json({
        items: [
          {
            id: 'tech',
            name: 'Technology',
            keywords: ['machine learning'],
            hashtags: ['ai'],
            enabled: true,
            updated_at: '2026-11-10T08:00:00Z',
          },
          {
            id: 'old',
            name: 'Retired',
            keywords: ['legacy'],
            hashtags: [],
            enabled: false,
            updated_at: '2026-11-01T08:00:00Z',
          },
        ],
      }),
  });
  const table = await screen.findByRole('table', { name: 'Shared topics' });
  const tech = within(table).getByRole('row', { name: /Technology/ });
  expect(within(tech).getByText('machine learning')).toBeVisible();
  expect(within(tech).getByText('#ai')).toBeVisible();
  expect(within(tech).getByText('Enabled')).toBeVisible();
  const retired = within(table).getByRole('row', { name: /Retired/ });
  expect(within(retired).getByText('Disabled')).toBeVisible();
  expect(within(retired).getByText('None')).toBeVisible();
  expect(screen.getByText(/shared by every workspace/)).toBeVisible();
});

it('switches between the catalogue tabs and loads only the open one', async () => {
  const calls = show(allReads, {
    '/catalogue/hashtags': () =>
      json({ items: [{ hashtag: 'bluesky', enabled: true }] }),
  });
  await screen.findByText('No topics have been set up yet.');
  expect(calls).toEqual(['/catalogue/topics']);
  await userEvent.click(screen.getByRole('link', { name: 'Tracked hashtags' }));
  expect(
    await screen.findByRole('rowheader', { name: '#bluesky' }),
  ).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Tracked hashtags' }),
  ).toHaveAttribute('aria-current', 'page');
});

it('shows only the tabs the role may read', async () => {
  const calls = show(['watchlists.read'], {});
  await screen.findByText('No watchlists have been set up yet.');
  expect(screen.queryByRole('link', { name: 'Topics' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Tracked hashtags' })).toBeNull();
  expect(calls).toEqual(['/catalogue/watchlists']);
});

it('reports a catalogue that processing has not set up and retries', async () => {
  let attempts = 0;
  show(
    allReads,
    {
      '/catalogue/hashtags': () =>
        attempts++ === 0
          ? json(
              {
                code: 'CATALOGUE_NOT_INITIALISED',
                message:
                  'This catalogue has not been set up by the processing service yet.',
              },
              409,
            )
          : json({ items: [] }),
    },
    '/manage?tab=hashtags',
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'has not been set up by the processing service',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry tracked hashtags' }),
  );
  expect(
    await screen.findByText('No tracked hashtags have been set up yet.'),
  ).toBeVisible();
});

const allPermissions = [
  ...allReads,
  'topics.manage',
  'hashtags.manage',
  'watchlists.manage',
];

const tech = {
  id: 'tech',
  name: 'Technology',
  keywords: ['machine learning'],
  hashtags: ['ai'],
  enabled: true,
  updated_at: '2026-11-10T08:00:00Z',
};

it('offers no editing without the manage permission', async () => {
  show(allReads, { '/catalogue/topics': () => json({ items: [tech] }) });
  await screen.findByRole('table', { name: 'Shared topics' });
  expect(screen.queryByRole('button', { name: 'New topic' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Disable/ })).toBeNull();
});

it('creates a topic and says the save is not confirmed by the pipeline', async () => {
  const written: Written[] = [];
  let topics = [tech];
  show(
    allPermissions,
    {
      '/catalogue/topics': () => json({ items: topics }),
      'POST /catalogue/topics': () => {
        topics = [...topics, { ...tech, id: 'data', name: 'Data' }];
        return json(
          {
            item: topics[1],
            pipeline_application: { status: 'unconfirmed' },
          },
          201,
        );
      },
    },
    '/manage',
    written,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'New topic' }),
  );
  const dialog = screen.getByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText('ID'), 'data');
  await userEvent.type(within(dialog).getByLabelText('Name'), 'Data');
  await userEvent.type(
    within(dialog).getByLabelText('Keywords'),
    'Spark{Enter}data engineering{Enter}',
  );
  await userEvent.type(within(dialog).getByLabelText('Hashtags'), 'DataEng');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Topic saved. It applies from the next processing batch; the pipeline does not confirm it.',
  );
  expect(written).toEqual([
    {
      method: 'POST',
      url: '/catalogue/topics',
      body: {
        id: 'data',
        name: 'Data',
        keywords: ['Spark', 'data engineering'],
        hashtags: ['DataEng'],
      },
    },
  ]);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByRole('row', { name: /Data data/ })).toBeVisible();
});

it('edits a topic with the version it read and keeps the dialog open on a conflict', async () => {
  const written: Written[] = [];
  show(
    allPermissions,
    {
      '/catalogue/topics': () => json({ items: [tech] }),
      'PUT /catalogue/topics/tech': () =>
        json(
          {
            code: 'CATALOGUE_CONFLICT',
            message:
              'Someone else changed this item. Reload it and apply your changes again.',
          },
          409,
        ),
    },
    '/manage',
    written,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Edit Technology' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByLabelText('ID')).toHaveAttribute('readonly');
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Remove #ai' }),
  );
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

  expect(
    await within(dialog).findByText(/Someone else changed this item/),
  ).toBeVisible();
  expect(written[0].body).toEqual({
    name: 'Technology',
    keywords: ['machine learning'],
    hashtags: [],
    updated_at: '2026-11-10T08:00:00Z',
  });
  expect(screen.getByRole('dialog')).toBeVisible();
});

it('tracks a hashtag and disables it after confirmation', async () => {
  const written: Written[] = [];
  let hashtags = [{ hashtag: 'bluesky', enabled: true }];
  show(
    allPermissions,
    {
      '/catalogue/hashtags': () => json({ items: hashtags }),
      'POST /catalogue/hashtags': () => {
        hashtags = [...hashtags, { hashtag: 'spark', enabled: true }];
        return json(
          {
            item: hashtags[1],
            pipeline_application: { status: 'unconfirmed' },
          },
          201,
        );
      },
      'PUT /catalogue/hashtags/bluesky/enabled': () => {
        hashtags = [{ hashtag: 'bluesky', enabled: false }, hashtags[1]];
        return json({
          item: hashtags[0],
          pipeline_application: { status: 'unconfirmed' },
        });
      },
    },
    '/manage?tab=hashtags',
    written,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Track hashtag' }),
  );
  await userEvent.type(screen.getByLabelText('Hashtag'), '#Spark');
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Track hashtag',
    }),
  );
  expect(
    await screen.findByRole('rowheader', { name: '#spark' }),
  ).toBeVisible();
  expect(written[0]).toEqual({
    method: 'POST',
    url: '/catalogue/hashtags',
    body: { hashtag: '#Spark' },
  });

  await userEvent.click(
    screen.getByRole('button', { name: 'Disable #bluesky' }),
  );
  const confirm = screen.getByRole('dialog');
  expect(confirm).toHaveTextContent('every workspace is affected');
  await userEvent.click(
    within(confirm).getByRole('button', { name: 'Disable hashtag' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Enable #bluesky' }),
  ).toBeVisible();
  expect(written[1]).toEqual({
    method: 'PUT',
    url: '/catalogue/hashtags/bluesky/enabled',
    body: { enabled: false },
  });
});

it('creates a watchlist without a hashtags field', async () => {
  const written: Written[] = [];
  show(
    allPermissions,
    {
      'POST /catalogue/watchlists': () =>
        json(
          {
            item: {
              id: 'brand',
              name: 'Brand',
              keywords: ['pulse'],
              enabled: true,
              updated_at: '2026-11-11T00:00:00Z',
            },
            pipeline_application: { status: 'unconfirmed' },
          },
          201,
        ),
    },
    '/manage?tab=watchlists',
    written,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'New watchlist' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText('Hashtags')).toBeNull();
  await userEvent.type(within(dialog).getByLabelText('ID'), 'brand');
  await userEvent.type(within(dialog).getByLabelText('Name'), 'Brand');
  await userEvent.type(within(dialog).getByLabelText('Keywords'), 'pulse');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  await screen.findByRole('status');
  expect(written[0].body).toEqual({
    id: 'brand',
    name: 'Brand',
    keywords: ['pulse'],
  });
});
