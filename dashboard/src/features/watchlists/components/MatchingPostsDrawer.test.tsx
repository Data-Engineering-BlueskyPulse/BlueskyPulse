import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MatchingPostsDrawer } from './MatchingPostsDrawer';
import type { WatchlistQuery } from '../types/watchlist-analytics.types';

const query: WatchlistQuery = {
  watchlistId: 'ai',
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  bucket: 'hour',
  timezone: 'UTC',
};

const originalDialogMethods = Object.getOwnPropertyDescriptors(
  HTMLDialogElement.prototype,
);

beforeEach(() => {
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
});

afterEach(() => {
  cleanup();
  for (const name of ['showModal', 'close']) {
    const descriptor = originalDialogMethods[name];
    if (descriptor)
      Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

function matchingPostsResponse(hasMore: boolean) {
  return new Response(
    JSON.stringify({
      data: {
        items: [],
        total: hasMore ? 21 : 0,
        has_more: hasMore,
      },
    }),
  );
}

it('paginates matching posts within the selected window', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => matchingPostsResponse(true));
  vi.stubGlobal('fetch', fetch);
  render(
    <MatchingPostsDrawer query={query} close={vi.fn()} reportError={vi.fn()} />,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Next posts' }),
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const parameters = new URL(fetch.mock.calls[1][0], 'http://test')
    .searchParams;
  expect(parameters.get('offset')).toBe('20');
  expect(parameters.get('from')).toBe(query.from);
  expect(parameters.get('to')).toBe(query.to);
});

it('reports request failures and retries the same evidence window', async () => {
  const reportError = vi.fn();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Evidence unavailable.' }), {
        status: 503,
      }),
    )
    .mockResolvedValueOnce(matchingPostsResponse(false));
  vi.stubGlobal('fetch', fetch);
  render(
    <MatchingPostsDrawer
      query={query}
      close={vi.fn()}
      reportError={reportError}
    />,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Evidence unavailable.',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry matching posts' }),
  );
  expect(
    await screen.findByText('No matching posts in this bucket.'),
  ).toBeVisible();
  expect(reportError).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[0][0]);
});

it('aborts pending evidence requests when the drawer unmounts', async () => {
  const fetch = vi.fn().mockReturnValue(new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const view = render(
    <MatchingPostsDrawer query={query} close={vi.fn()} reportError={vi.fn()} />,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const signal = fetch.mock.calls[0][1].signal as AbortSignal;
  view.unmount();
  expect(signal.aborted).toBe(true);
});
