import type { Envelope } from '../../../types/analytics.types';
export type LanguageQuery = {
  from: string;
  to: string;
  timezone: string;
  scope: 'all' | 'topic';
  label: string | null;
  langs: string[];
};
export type LanguageCatalogue = {
  languages: { code: string; name: string }[];
  topics: { id: string; name: string }[];
};
export type LanguageSource = {
  available: boolean;
  reason: string | null;
  capabilities: {
    comparison: boolean;
    series: boolean;
    top_hashtags_all_scope: boolean;
  };
  defaults: LanguageQuery | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type LanguageRow = {
  lang: string;
  new_post_count: number;
  active_post_count: number;
  active_authors: number;
  interaction_count: number;
  posts_with_response: number;
  avg_interaction_per_active_post: number | null;
  response_rate: number | null;
  row_status: 'observed' | 'no_activity';
};
export type ComparisonMetric =
  | 'new_post_count'
  | 'active_post_count'
  | 'active_authors'
  | 'interaction_count'
  | 'avg_interaction_per_active_post'
  | 'response_rate';
export const comparisonMetrics: Record<ComparisonMetric, string> = {
  new_post_count: 'New posts',
  active_post_count: 'Active posts',
  active_authors: 'Active authors',
  interaction_count: 'Interactions',
  avg_interaction_per_active_post: 'Interactions per active post',
  response_rate: 'Response rate',
};
export type LanguageScope = { kind: 'all' | 'topic'; label: string | null };
export type LanguageComparison = {
  scope: LanguageScope;
  rows: LanguageRow[];
  unknown_share: {
    unknown_active_post_count: number;
    all_language_active_post_count: number;
    value: number | null;
  };
  top_hashtags: null;
  top_hashtags_status: 'select_language' | 'unsupported_for_topic';
};
type LanguageBucket = {
  from: string;
  to: string;
  new_post_count: number;
  interaction_count: number;
  clipped: boolean;
  status: 'complete' | 'partial';
};
export type LanguageSeries = {
  scope: LanguageScope;
  series: { lang: string; buckets: LanguageBucket[] }[];
};
export type LanguageResults = {
  comparison: Envelope<LanguageComparison>;
  series: Envelope<LanguageSeries>;
};
export type LanguageHashtags = {
  scope: LanguageScope;
  lang: string;
  top_hashtags: { hashtag: string; active_post_count: number }[] | null;
  top_hashtags_status: 'ready' | 'unsupported_for_topic';
};
export function languageName(
  code: string,
  languages: LanguageCatalogue['languages'],
) {
  return languages.find((language) => language.code === code)?.name ?? code;
}
export function formatLanguageMetric(
  value: number | null,
  metric: ComparisonMetric,
) {
  if (value === null) return '—';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
    ...(metric === 'response_rate' ? { style: 'percent' } : {}),
  }).format(value);
}
