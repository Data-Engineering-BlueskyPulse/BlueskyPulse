import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  Watchlist,
  WatchlistSource,
  WatchlistQuery,
  MentionSeries,
  MatchingPosts,
} from '../types/watchlist-analytics.types';

export const MATCHING_POSTS_PAGE_SIZE = 20;

export const getWatchlistMeta = (signal?: AbortSignal) =>
  request<Envelope<WatchlistSource>>(
    '/analytics/watchlists/meta',
    'GET',
    undefined,
    signal,
  );
export const getWatchlistCatalogue = (signal?: AbortSignal) =>
  request<Envelope<{ items: Watchlist[] }>>(
    '/analytics/watchlists/catalogue',
    'GET',
    undefined,
    signal,
  );

function windowParameters(query: WatchlistQuery) {
  return new URLSearchParams({
    from: query.from,
    to: query.to,
    bucket: query.bucket,
    timezone: query.timezone,
  });
}

export function getWatchlistSeries(
  query: WatchlistQuery,
  signal?: AbortSignal,
) {
  return request<Envelope<MentionSeries>>(
    `/analytics/watchlists/${encodeURIComponent(query.watchlistId)}/series?${windowParameters(query)}`,
    'GET',
    undefined,
    signal,
  );
}

export function getMatchingPosts(
  query: WatchlistQuery,
  offset: number,
  signal?: AbortSignal,
) {
  const parameters = windowParameters(query);
  parameters.set('offset', String(offset));
  parameters.set('limit', String(MATCHING_POSTS_PAGE_SIZE));
  return request<Envelope<MatchingPosts>>(
    `/analytics/watchlists/${encodeURIComponent(query.watchlistId)}/evidence?${parameters}`,
    'GET',
    undefined,
    signal,
  );
}
