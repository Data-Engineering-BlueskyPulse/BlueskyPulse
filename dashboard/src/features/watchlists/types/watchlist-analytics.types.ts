import type { Window } from '../../../types/analytics.types';

export type Watchlist = { id: string; name: string };
export type WatchlistQuery = Window & { watchlistId: string };
export type WatchlistSource = {
  available: boolean;
  reason: string | null;
  capabilities: { watchlists: boolean; evidence: boolean };
  defaults: Window | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type MentionBucket = {
  from: string;
  to: string;
  count: number | null;
  status: string;
  clipped: boolean;
};
export type MentionSeries = {
  watchlist: Watchlist;
  total: number | null;
  status: string;
  buckets: MentionBucket[];
};
export type MatchingPost = {
  record_uri: string;
  author_did: string;
  event_time: string;
  text: string | null;
  lang: string;
  matched_keywords: string[];
};
export type MatchingPosts = {
  items: MatchingPost[];
  total: number;
  offset: number;
  limit: number;
  has_more: boolean;
};
export const mentionStatus = (status: string) =>
  status === 'partial'
    ? 'Partial bucket coverage'
    : status === 'complete'
      ? 'Complete within the selected window'
      : 'Coverage unavailable';
