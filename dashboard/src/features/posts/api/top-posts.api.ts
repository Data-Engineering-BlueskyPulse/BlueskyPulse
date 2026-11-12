import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  PostCatalogue,
  TopPostsSource,
  TopPostsQuery,
  PostRanking,
  PostDetail,
} from '../types/top-posts.types';
export const getTopPostsMeta = (signal?: AbortSignal) =>
  request<Envelope<TopPostsSource>>(
    '/analytics/posts/meta',
    'GET',
    undefined,
    signal,
  );
export const getPostCatalogue = (signal?: AbortSignal) =>
  request<Envelope<PostCatalogue>>(
    '/analytics/posts/catalogue',
    'GET',
    undefined,
    signal,
  );
function parameters(query: TopPostsQuery) {
  const result = new URLSearchParams({
    from: query.from,
    to: query.to,
    timezone: query.timezone,
    scope: query.scope,
  });
  if (query.scope !== 'all' && query.label !== null)
    result.set('label', query.label);
  for (const [type, value] of Object.entries(query.weights))
    result.set(`weight_${type}`, String(value));
  return result;
}
export function getPostRanking(query: TopPostsQuery, signal?: AbortSignal) {
  const search = parameters(query);
  search.set('top_n', String(query.top_n));
  return request<Envelope<PostRanking>>(
    `/analytics/posts/ranking?${search}`,
    'GET',
    undefined,
    signal,
  );
}
export function getPostDetail(
  query: TopPostsQuery,
  subjectUri: string,
  signal?: AbortSignal,
) {
  const search = parameters(query);
  search.set('subject_uri', subjectUri);
  return request<Envelope<PostDetail>>(
    `/analytics/posts/detail?${search}`,
    'GET',
    undefined,
    signal,
  );
}
