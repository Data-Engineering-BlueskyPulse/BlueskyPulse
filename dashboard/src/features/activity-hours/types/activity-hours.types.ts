import type { Envelope } from '../../../types/analytics.types';
export type ScopeKind = 'all' | 'language' | 'hashtag' | 'topic';
export type Scope =
  | { kind: 'all'; value: null }
  | { kind: Exclude<ScopeKind, 'all'>; value: string };
export type HourMetric = 'new_post_count' | 'interaction_count';
export const hourMetrics: Record<HourMetric, string> = {
  new_post_count: 'New posts',
  interaction_count: 'Interactions',
};
export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export type HourWindow = Scope & { from: string; to: string; timezone: string };
export type HourQuery = HourWindow & { metric: HourMetric; top_n: number };
export type HourCatalogue = {
  topics: { id: string; name: string }[];
  languages: { id: string; name: string }[];
  hashtags: { id: string; name: string }[];
};
export type HourSource = {
  available: boolean;
  reason: string | null;
  capabilities: { heatmap: boolean; occurrences: boolean };
  defaults: HourQuery | null;
  fixture_bounds: { from: string; to: string } | null;
  supported_timezones: string[];
  limits: { min_hours: number; max_hours: number; min_covered_hours: number };
};
export type HourCell = {
  weekday: number;
  hour: number;
  covered_occurrences: number;
  excluded_occurrences: number;
  status: 'complete' | 'partial' | 'unknown' | 'unobserved';
  totals: { new_post_count: number | null; interaction_count: number | null };
  avg_posts_per_occurrence: number | null;
  avg_interactions_per_occurrence: number | null;
};
export type HourCoverage = {
  covered_hours: number;
  partial_hours: number;
  unknown_hours: number;
  outside_tracking_hours: number;
  requested_hours: number;
};
export type HourHeatmap = {
  scope: Scope;
  metric: HourMetric;
  top_n: number;
  ranking_available: boolean;
  reason: string | null;
  coverage: HourCoverage;
  cells: HourCell[];
  top: HourCell[];
};
export type HourOccurrence = {
  from: string;
  to: string;
  local_from: string;
  utc_offset: string;
  status: 'complete' | 'partial' | 'unknown' | 'outside_tracking';
  reason: string | null;
  new_post_count: number | null;
  interaction_count: number | null;
};
export type HourOccurrences = {
  scope: Scope;
  cell: HourCell;
  coverage: HourCoverage;
  ranking_available: boolean;
  reason: string | null;
  items: HourOccurrence[];
};
export type HourResult = Envelope<HourHeatmap>;
export const cellAverage = (cell: HourCell, metric: HourMetric) =>
  metric === 'new_post_count'
    ? cell.avg_posts_per_occurrence
    : cell.avg_interactions_per_occurrence;
export const displayCount = (value: number | null) =>
  value === null
    ? 'Unavailable'
    : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(
        value,
      );
export const cellName = (cell: HourCell) =>
  `${weekdays[cell.weekday - 1]} ${String(cell.hour).padStart(2, '0')}:00`;
