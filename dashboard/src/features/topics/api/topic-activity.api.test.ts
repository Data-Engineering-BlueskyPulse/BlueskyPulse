import { expect, it, vi } from 'vitest';
import { getPostVolumeSeries, getTopicRankings } from './topic-activity.api';
const q = {
  kind: 'topic' as const,
  labels: ['tech', 'news'],
  top_n: 10,
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-02T00:00:00Z',
  bucket: 'hour' as const,
  timezone: 'Asia/Ho_Chi_Minh',
};
it('sends repeated labels only to series, with an exact window', async () => {
  const urls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(new URL(url, 'http://localhost'));
      return new Response('{}');
    }),
  );
  await getPostVolumeSeries(q);
  await getTopicRankings(q);
  expect(urls[0].searchParams.getAll('labels')).toEqual(['tech', 'news']);
  expect(urls[0].searchParams.get('from')).toBe(q.from);
  expect(urls[1].searchParams.has('labels')).toBe(false);
  expect(urls[1].searchParams.get('top_n')).toBe('10');
});

it('maps backend capability codes to product-facing topic capabilities', async () => {
  const { getTopicAnalyticsMeta } = await import('./topic-activity.api');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            available: true,
            capabilities: { br1: true, evidence: false },
            defaults: null,
            fixture_bounds: null,
          },
          meta: { source_mode: 'fixture' },
        }),
      ),
    ),
  );
  const source = await getTopicAnalyticsMeta();
  expect(source.data.capabilities).toEqual({
    post_volume: true,
    evidence: false,
  });
  expect(source.meta.source_mode).toBe('fixture');
});
