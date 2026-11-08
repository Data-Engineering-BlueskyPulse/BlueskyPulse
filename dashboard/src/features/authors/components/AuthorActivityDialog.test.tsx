import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, expect, it, vi } from 'vitest';
import type { Meta } from '../../../types/analytics.types';
import { AuthorActivityDialog } from './AuthorActivityDialog';
const query = {
  topic_id: 'tech',
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  timezone: 'UTC',
  metric: 'interaction_count' as const,
  top_n: 10,
};
const row = {
  author_did: 'did:plc:d',
  new_post_count: 0,
  interaction_count: 4,
  distinct_engagers: 1,
};
const meta: Meta = {
  workspace_id: 'workspace',
  source_mode: 'fixture',
  fixture_id: 'authors-demo-v1',
  window: { from: query.from, to: query.to, timezone: 'UTC', bucket: 'hour' },
  unit: 'author_activity',
  last_updated_at: query.to,
  coverage: { status: 'complete', gaps: [] },
};
const data = {
  topic_id: 'tech',
  author_did: row.author_did,
  totals: { new_post_count: 0, interaction_count: 4, distinct_engagers: 1 },
  buckets: [
    {
      from: query.from,
      to: query.to,
      new_post_count: 0,
      interaction_count: 4,
      clipped: false,
      status: 'complete',
    },
  ],
};
const success = () => new Response(JSON.stringify({ data, meta }));
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});
it('opens the observed zero-post author and restores focus on close', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => success()),
  );
  const origin = document.createElement('button');
  origin.textContent = 'Origin';
  document.body.append(origin);
  origin.focus();
  const onClose = vi.fn();
  const view = render(
    <AuthorActivityDialog
      query={query}
      row={row}
      expectedMeta={meta}
      reportError={async () => {}}
      onClose={onClose}
    />,
  );
  await screen.findByRole('table', { name: 'Author hourly activity' });
  expect(screen.getByRole('dialog')).toHaveTextContent('did:plc:d');
  expect(screen.getByRole('button', { name: 'Close activity' })).toHaveFocus();
  fireEvent(
    screen.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  );
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();
  expect(origin).toHaveFocus();
  origin.remove();
});
it.each(['counts', 'author', 'window'])(
  'rejects mismatched activity %s instead of displaying old context',
  async (mismatch) => {
    const response = {
      data: {
        ...data,
        ...(mismatch === 'counts'
          ? { totals: { ...data.totals, interaction_count: 999 } }
          : {}),
        ...(mismatch === 'author' ? { author_did: 'did:plc:other' } : {}),
      },
      meta: {
        ...meta,
        ...(mismatch === 'window'
          ? { window: { ...meta.window, from: '2026-10-31T00:00:00Z' } }
          : {}),
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(response))),
    );
    render(
      <AuthorActivityDialog
        query={query}
        row={row}
        expectedMeta={meta}
        reportError={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /selected author and applied/,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  },
);
it('discards a delayed activity failure after closing', async () => {
  let release: ((response: Response) => void) | undefined;
  const reportError = vi.fn(async () => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    ),
  );
  const view = render(
    <AuthorActivityDialog
      query={query}
      row={row}
      expectedMeta={meta}
      reportError={reportError}
      onClose={() => {}}
    />,
  );
  await waitFor(() => expect(release).toBeDefined());
  view.unmount();
  await act(async () =>
    release!(
      new Response(JSON.stringify({ message: 'Late failure' }), {
        status: 503,
      }),
    ),
  );
  expect(reportError).not.toHaveBeenCalled();
});
it('keeps a missing author error stable and allows explicit retry', async () => {
  let count = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      count++ === 0
        ? new Response(
            JSON.stringify({ message: 'Author has no eligible activity.' }),
            { status: 404 },
          )
        : success(),
    ),
  );
  render(
    <AuthorActivityDialog
      query={query}
      row={row}
      expectedMeta={meta}
      reportError={async () => {}}
      onClose={() => {}}
    />,
  );
  await screen.findByRole('alert');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Retry activity' }));
  await screen.findByRole('table', { name: 'Author hourly activity' });
});
