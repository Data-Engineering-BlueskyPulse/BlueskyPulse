import { expect, it, vi } from 'vitest';
import {
  getActivityHeatmap,
  getActivityHourOccurrences,
} from './activity-hours.api';
it('serializes one scope and keeps metric and top_n out of occurrence requests', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response(JSON.stringify({ data: {} })),
  );
  vi.stubGlobal('fetch', fetch);
  const query = {
    kind: 'all' as const,
    value: null,
    from: '2026-10-05T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    timezone: 'UTC',
    metric: 'new_post_count' as const,
    top_n: 10,
  };
  await getActivityHeatmap(query);
  await getActivityHourOccurrences(query, 1, 20);
  const heatmap = new URL(String(fetch.mock.calls[0][0]), 'http://test');
  const detail = new URL(String(fetch.mock.calls[1][0]), 'http://test');
  expect(heatmap.searchParams.has('value')).toBe(false);
  expect(heatmap.searchParams.get('top_n')).toBe('10');
  expect(detail.searchParams.get('weekday')).toBe('1');
  for (const field of ['metric', 'top_n', 'source', 'workspace_id', 'bucket'])
    expect(detail.searchParams.has(field)).toBe(false);
});
