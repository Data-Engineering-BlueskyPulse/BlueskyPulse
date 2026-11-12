import { expect, it, vi } from 'vitest';
import {
  getLanguageComparison,
  getLanguageSeries,
  getLanguageHashtags,
} from './language-analytics.api';
const query = {
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-01T02:00:00Z',
  timezone: 'UTC',
  scope: 'topic' as const,
  label: 'tech',
  langs: ['en', 'unknown'],
};
it('serializes repeated API langs and a separate hashtag lang without unsupported filters', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response(JSON.stringify({ data: {} })),
  );
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;
  await getLanguageComparison(query, signal);
  await getLanguageSeries(query, signal);
  await getLanguageHashtags(query, 'en', 10, signal);
  const urls = fetch.mock.calls.map(
    (call) => new URL(String(call[0]), 'http://test'),
  );
  expect(urls[0].searchParams.getAll('langs')).toEqual(['en', 'unknown']);
  expect(urls[2].searchParams.get('lang')).toBe('en');
  expect(urls[2].searchParams.has('langs')).toBe(false);
  for (const url of urls) {
    expect(url.searchParams.get('label')).toBe('tech');
    for (const key of ['bucket', 'metric', 'workspace_id', 'source_key'])
      expect(url.searchParams.has(key)).toBe(false);
  }
  expect(fetch.mock.calls[0][1]).toMatchObject({ signal });
});
