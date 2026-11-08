export type AuthorMetric =
  | 'new_post_count'
  | 'interaction_count'
  | 'distinct_engagers';
export const authorMetrics: Record<AuthorMetric, string> = {
  new_post_count: 'New posts',
  interaction_count: 'Interactions received',
  distinct_engagers: 'Distinct engagers',
};
export type AuthorWindowQuery = {
  topic_id: string;
  from: string;
  to: string;
  timezone: string;
};
export type AuthorRankingQuery = AuthorWindowQuery & {
  metric: AuthorMetric;
  top_n: number;
};
export type AuthorSeriesQuery = AuthorWindowQuery & { author_did: string };
export type AuthorCatalogue = { topics: { id: string; name: string }[] };
export type AuthorSource = {
  available: boolean;
  reason: string | null;
  capabilities: { ranking: boolean; series: boolean };
  defaults: AuthorRankingQuery | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type AuthorTotals = {
  new_post_count: number;
  interaction_count: number;
  distinct_engagers: number;
};
export type AuthorRow = AuthorTotals & { author_did: string };
export type AuthorRanking = {
  topic_id: string;
  metric: AuthorMetric;
  top_n: number;
  items: AuthorRow[];
};
export type AuthorBucket = {
  from: string;
  to: string;
  new_post_count: number;
  interaction_count: number;
  clipped: boolean;
  status: 'complete' | 'partial';
};
export type AuthorSeries = {
  topic_id: string;
  author_did: string;
  totals: AuthorTotals;
  buckets: AuthorBucket[];
};
