import { expect, it, vi } from 'vitest';
import { getAuthorRanking, getAuthorSeries } from './author-analytics.api';
it('keeps ranking-only parameters out of the selected-author activity request', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response(JSON.stringify({ data: {} })),
  );
  vi.stubGlobal('fetch', fetch);
  const query = {
    topic_id: 'tech',
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-01T02:00:00Z',
    timezone: 'UTC',
    metric: 'interaction_count' as const,
    top_n: 10,
  };
  const signal = new AbortController().signal;
  await getAuthorRanking(query, signal);
  await getAuthorSeries(
    { ...query, author_did: 'did:web:example.com%3A3000:alice' },
    signal,
  );
  const rank = new URL(String(fetch.mock.calls[0][0]), 'http://test');
  const series = new URL(String(fetch.mock.calls[1][0]), 'http://test');
  expect(rank.searchParams.get('metric')).toBe('interaction_count');
  expect(series.searchParams.get('author_did')).toBe(
    'did:web:example.com%3A3000:alice',
  );
  for (const key of [
    'metric',
    'top_n',
    'bucket',
    'scope',
    'workspace_id',
    'source_key',
  ])
    expect(series.searchParams.has(key)).toBe(false);
  expect(fetch.mock.calls[1][1]).toMatchObject({ signal });
});
