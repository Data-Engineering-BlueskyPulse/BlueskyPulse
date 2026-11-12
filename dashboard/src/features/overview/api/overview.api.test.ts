import { expect, it } from 'vitest';
import {
  topicProvider,
  postProvider,
  languageProvider,
  authorProvider,
} from './overview.api';
import { context, installOverviewFetch } from '../test-fixtures';
it('uses existing bounded adapters and separate identities without detail or evidence requests', async () => {
  const fetch = installOverviewFetch();
  const signal = new AbortController().signal;
  const sources = [];
  for (const provider of [
    topicProvider,
    postProvider,
    languageProvider,
    authorProvider,
  ]) {
    const source = await provider.loadSource(signal);
    sources.push(source.meta.fixture_id);
    expect(source.available).toBe(true);
    if (source.available)
      await provider.loadData(context, source as never, signal);
  }
  expect(new Set(sources).size).toBe(4);
  expect(fetch).toHaveBeenCalledTimes(12);
  const urls = fetch.mock.calls.map(
    ([url]) => new URL(String(url), 'http://test'),
  );
  const post = urls.find((url) => url.pathname.endsWith('/posts/ranking'))!;
  expect(post.searchParams.get('top_n')).toBe('5');
  expect(post.searchParams.get('weight_reply')).toBe('1');
  expect(
    urls.some((url) =>
      /detail|evidence|hashtags|activity-hours|watchlist/.test(url.pathname),
    ),
  ).toBe(false);
});
it('does not load catalogue or data when metadata is unavailable', async () => {
  const fetch = installOverviewFetch();
  fetch.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        data: {
          available: false,
          capabilities: {},
          defaults: null,
          fixture_bounds: null,
          reason: 'SOURCE_NOT_CONNECTED',
        },
        meta: {
          workspace_id: 'ws',
          source_mode: 'live',
          fixture_id: null,
          window: null,
        },
      }),
    ),
  );
  const source = await postProvider.loadSource(new AbortController().signal);
  expect(source.available).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
});
