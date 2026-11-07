import { expect, it, vi } from 'vitest';
import { getSeries, getTop } from './br1.api';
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
  await getSeries(q);
  await getTop(q);
  expect(urls[0].searchParams.getAll('labels')).toEqual(['tech', 'news']);
  expect(urls[0].searchParams.get('from')).toBe(q.from);
  expect(urls[1].searchParams.has('labels')).toBe(false);
  expect(urls[1].searchParams.get('top_n')).toBe('10');
});
