import { expect, it, vi } from 'vitest';
import { getPostRanking, getPostDetail } from './top-posts.api';
const query = {
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  timezone: 'UTC',
  scope: 'all' as const,
  label: null,
  top_n: 10,
  weights: { like: 1, repost: 1, reply: 1, quote: 1 },
};
it('encodes exact ranking/detail windows and weights without a client bucket or tenant', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(
      async () => new Response(JSON.stringify({ data: { items: [] } })),
    );
  vi.stubGlobal('fetch', fetch);
  await getPostRanking(query);
  const uri = 'at://did:plc:author/app.bsky.feed.post/p1';
  await getPostDetail(query, uri);
  const ranking = new URL(fetch.mock.calls[0][0], 'http://test');
  const detail = new URL(fetch.mock.calls[1][0], 'http://test');
  expect(ranking.searchParams.get('weight_like')).toBe('1');
  expect(ranking.searchParams.has('label')).toBe(false);
  expect(ranking.searchParams.has('bucket')).toBe(false);
  expect(detail.searchParams.get('subject_uri')).toBe(uri);
  expect(detail.searchParams.has('top_n')).toBe(false);
  expect(detail.searchParams.get('from')).toBe(query.from);
});
