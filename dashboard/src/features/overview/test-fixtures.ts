import { vi } from 'vitest';
import type { Envelope, Meta } from '../../types/analytics.types';
import type {
  OverviewContext,
  OverviewSource,
  TopicOptions,
} from './types/overview.types';
export const context: OverviewContext = {
  generation: 1,
  origin: 'initial',
  workspaceId: 'ws',
  sourceMode: 'fixture',
  topics: ['tech'],
  activeTopic: 'tech',
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-02T00:00:00Z',
  timezone: 'UTC',
  range: 'custom',
  preferredLanguages: [],
};
export const labels = [
  { id: 'tech', name: 'Technology' },
  { id: 'news', name: 'News' },
  { id: 'quiet', name: 'Quiet topic' },
];
export const defaults = {
  kind: 'topic' as const,
  labels: ['tech'],
  from: context.from,
  to: context.to,
  bucket: 'hour' as const,
  timezone: 'UTC',
  top_n: 10,
};
export const bounds = { from: '2026-10-26T00:00:00Z', to: context.to };
export function meta(id = 'br1-demo-v1', window: Meta['window'] = null): Meta {
  return {
    workspace_id: 'ws',
    source_mode: 'fixture',
    fixture_id: id,
    window,
    unit: 'test',
    last_updated_at: '2026-11-02T00:00:00Z',
    coverage: { status: 'complete', gaps: [] },
  };
}
export function envelope<T>(data: T, metadata = meta()): Envelope<T> {
  return { data, meta: metadata };
}
export const topicSource: OverviewSource<TopicOptions> & { available: true } = {
  available: true,
  reason: null,
  meta: meta(),
  bounds,
  options: { labels, defaults },
};
export function series(query: OverviewContext = context) {
  const from = Date.parse(query.from),
    to = Date.parse(query.to),
    first = Math.floor(from / 3600000) * 3600000;
  return {
    series: query.topics.map((id) => ({
      label_id: id,
      name: labels.find((label) => label.id === id)?.name ?? id,
      total: id === 'quiet' ? 0 : 5,
      status: 'tracked',
      buckets: Array.from(
        { length: Math.ceil((to - first) / 3600000) },
        (_, index) => {
          const start = first + index * 3600000,
            end = start + 3600000;
          return {
            from: new Date(Math.max(from, start)).toISOString(),
            to: new Date(Math.min(to, end)).toISOString(),
            count:
              id === 'quiet'
                ? 0
                : index === 0
                  ? 3
                  : index === 3 || index === 23
                    ? 1
                    : 0,
            status: 'tracked',
            clipped: start < from || end > to,
          };
        },
      ),
    })),
  };
}
export function installOverviewFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const url = new URL(String(input), 'http://test'),
      path = url.pathname,
      p = url.searchParams;
    const id = path.includes('/posts/')
      ? 'top-posts-demo-v1'
      : path.includes('/languages/')
        ? 'language-demo-v1'
        : path.includes('/authors/')
          ? 'authors-demo-v1'
          : 'br1-demo-v1';
    const window = p.has('from')
      ? {
          from: p.get('from')!,
          to: p.get('to')!,
          timezone: p.get('timezone')!,
          bucket: path.includes('/posts/')
            ? ('minute' as const)
            : ('hour' as const),
        }
      : null;
    let data: unknown;
    if (path.endsWith('/analytics/meta'))
      data = {
        available: true,
        reason: null,
        capabilities: { br1: true, evidence: true },
        defaults,
        fixture_bounds: bounds,
      };
    else if (path.endsWith('/meta'))
      data = {
        available: true,
        reason: null,
        capabilities: {
          top_posts: true,
          evidence: true,
          comparison: true,
          ranking: true,
        },
        defaults: { ...defaults, langs: ['en', 'vi', 'unknown'] },
        fixture_bounds: bounds,
      };
    else if (path.endsWith('/labels')) data = { labels };
    else if (path.endsWith('/catalogue'))
      data = {
        topics: labels.filter((label) => label.id !== 'quiet'),
        hashtags: [],
        languages: ['en', 'vi', 'unknown'].map((code) => ({
          code,
          name: code,
        })),
      };
    else if (path.includes('/br1/series'))
      data = series({
        ...context,
        topics: p.getAll('labels'),
        from: p.get('from')!,
        to: p.get('to')!,
        timezone: p.get('timezone')!,
      });
    else if (path.includes('/posts/ranking'))
      data = {
        scope: { kind: 'topic', label: p.get('label') },
        weights: { like: 1, repost: 1, reply: 1, quote: 1 },
        top_n: 5,
        items: [
          {
            subject_uri: 'at://did:plc:a/app.bsky.feed.post/p1',
            likes: 3,
            reposts: 1,
            replies: 1,
            quotes: 1,
            score: 6,
            preview_status: 'available',
            preview: {
              author_did: 'did:plc:a',
              display_name: 'Demo author',
              handle: null,
              text: 'A source-specific post preview.',
              post_created_at: context.from,
            },
          },
        ],
      };
    else if (path.includes('/languages/comparison'))
      data = {
        scope: { kind: 'topic', label: p.get('label') },
        rows: p.getAll('langs').map((lang) => ({
          lang,
          new_post_count: lang === 'en' ? 3 : 0,
          active_post_count: lang === 'en' ? 4 : 0,
          active_authors: lang === 'en' ? 3 : 0,
          interaction_count: lang === 'en' ? 4 : 0,
          posts_with_response: lang === 'en' ? 2 : 0,
          avg_interaction_per_active_post: lang === 'en' ? 1 : null,
          response_rate: lang === 'en' ? 0.5 : null,
          row_status: lang === 'en' ? 'observed' : 'no_activity',
        })),
        unknown_share: {
          unknown_active_post_count: 0,
          all_language_active_post_count: 4,
          value: 0,
        },
        top_hashtags: null,
        top_hashtags_status: 'unsupported_for_topic',
      };
    else if (path.includes('/authors/ranking'))
      data = {
        topic_id: p.get('topic_id'),
        metric: 'interaction_count',
        top_n: 5,
        items: [
          {
            author_did: 'did:plc:a',
            new_post_count: 2,
            interaction_count: 4,
            distinct_engagers: 3,
          },
        ],
      };
    else throw new Error(`Unexpected Overview request: ${path}`);
    return new Response(JSON.stringify(envelope(data, meta(id, window))));
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
