import { expect, it, vi } from 'vitest';
import {
  getWatchlistSeries,
  getMatchingPosts,
} from './watchlist-analytics.api';

it('serializes only supported UTC window fields and evidence pagination', async () => {
  const urls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(new URL(url, 'http://test'));
      return new Response('{}');
    }),
  );
  const query = {
    watchlistId: 'ai',
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-01T02:00:00Z',
    bucket: 'hour' as const,
    timezone: 'UTC',
  };
  await getWatchlistSeries(query);
  await getMatchingPosts(query, 20);
  expect(urls[0].pathname).toBe('/api/v1/analytics/watchlists/ai/series');
  expect(urls[0].searchParams.get('from')).toBe(query.from);
  expect(urls[0].searchParams.has('watchlistId')).toBe(false);
  expect(urls[1].searchParams.get('offset')).toBe('20');
});
