import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  AuthorCatalogue,
  AuthorRanking,
  AuthorRankingQuery,
  AuthorSeries,
  AuthorSeriesQuery,
  AuthorSource,
  AuthorWindowQuery,
} from '../types/author-analytics.types';
const base = '/analytics/authors';
export const getAuthorMeta = (signal?: AbortSignal) =>
  request<Envelope<AuthorSource>>(`${base}/meta`, 'GET', undefined, signal);
export const getAuthorCatalogue = (signal?: AbortSignal) =>
  request<Envelope<AuthorCatalogue>>(
    `${base}/catalogue`,
    'GET',
    undefined,
    signal,
  );
function parameters(query: AuthorWindowQuery) {
  return new URLSearchParams({
    topic_id: query.topic_id,
    from: query.from,
    to: query.to,
    timezone: query.timezone,
  });
}
export function getAuthorRanking(
  query: AuthorRankingQuery,
  signal?: AbortSignal,
) {
  const values = parameters(query);
  values.set('metric', query.metric);
  values.set('top_n', String(query.top_n));
  return request<Envelope<AuthorRanking>>(
    `${base}/ranking?${values}`,
    'GET',
    undefined,
    signal,
  );
}
export function getAuthorSeries(
  query: AuthorSeriesQuery,
  signal?: AbortSignal,
) {
  const values = parameters(query);
  values.set('author_did', query.author_did);
  return request<Envelope<AuthorSeries>>(
    `${base}/series?${values}`,
    'GET',
    undefined,
    signal,
  );
}
