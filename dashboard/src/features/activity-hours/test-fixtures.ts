import type { Envelope, Meta } from '../../types/analytics.types';
import type {
  HourQuery,
  HourCell,
  HourHeatmap,
  HourCatalogue,
} from './types/activity-hours.types';
export const query: HourQuery = {
  kind: 'all',
  value: null,
  from: '2026-10-05T00:00:00Z',
  to: '2026-11-02T00:00:00Z',
  timezone: 'UTC',
  metric: 'new_post_count',
  top_n: 10,
};
export const meta: Meta = {
  workspace_id: 'workspace',
  source_mode: 'fixture',
  fixture_id: 'activity-hours-demo-v1',
  window: { from: query.from, to: query.to, timezone: 'UTC', bucket: 'hour' },
  unit: 'activity_hours',
  last_updated_at: '2026-11-02T00:00:00Z',
  coverage: { status: 'partial', gaps: [] },
};
export const catalogue: HourCatalogue = {
  topics: [{ id: 'tech', name: 'Technology' }],
  languages: [{ id: 'en', name: 'English' }],
  hashtags: [{ id: 'ai', name: '#ai' }],
};
export const cell: HourCell = {
  weekday: 1,
  hour: 20,
  covered_occurrences: 3,
  excluded_occurrences: 1,
  status: 'partial',
  totals: { new_post_count: 20, interaction_count: 60 },
  avg_posts_per_occurrence: 6.666667,
  avg_interactions_per_occurrence: 20,
};
export const heatmap: HourHeatmap = {
  scope: { kind: 'all', value: null },
  metric: 'new_post_count',
  top_n: 10,
  ranking_available: true,
  reason: null,
  coverage: {
    covered_hours: 667,
    partial_hours: 1,
    unknown_hours: 4,
    outside_tracking_hours: 0,
    requested_hours: 672,
  },
  cells: Array.from({ length: 168 }, (_, index) =>
    index === 20
      ? cell
      : {
          weekday: Math.floor(index / 24) + 1,
          hour: index % 24,
          covered_occurrences: 4,
          excluded_occurrences: 0,
          status: 'complete',
          totals: { new_post_count: 0, interaction_count: 0 },
          avg_posts_per_occurrence: 0,
          avg_interactions_per_occurrence: 0,
        },
  ),
  top: [cell],
};
export function envelope<T>(data: T, metadata: Meta = meta): Envelope<T> {
  return { data, meta: metadata };
}
