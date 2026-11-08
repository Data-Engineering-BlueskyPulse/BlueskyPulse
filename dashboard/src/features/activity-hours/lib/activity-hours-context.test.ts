import { expect, it } from 'vitest';
import {
  assertActivityHeatmap,
  assertActivityOccurrences,
} from './activity-hours-context';
import { query, meta, cell, heatmap, envelope } from '../test-fixtures';
import type { HourOccurrences } from '../types/activity-hours.types';
const detail: HourOccurrences = {
  scope: { kind: 'all', value: null },
  cell,
  coverage: heatmap.coverage,
  ranking_available: true,
  reason: null,
  items: ['05', '12', '19', '26'].map((day, index) => ({
    from: `2026-10-${day}T20:00:00Z`,
    to: `2026-10-${day}T21:00:00Z`,
    local_from: `2026-10-${day}T20:00Z`,
    utc_offset: 'Z',
    status: index === 3 ? 'partial' : 'complete',
    reason: index === 3 ? 'PENDING_ENRICHMENT' : null,
    new_post_count: index === 3 ? null : [8, 12, 0][index],
    interaction_count: index === 3 ? null : [20, 40, 0][index],
  })),
};
it('accepts equivalent timestamps but rejects wrong source, workspace, scope, metric and top_n', () => {
  assertActivityHeatmap(envelope(heatmap), meta, query);
  assertActivityHeatmap(envelope(heatmap), meta, {
    ...query,
    from: query.from.replace('Z', '.000Z'),
  });
  for (const patch of [
    { source_mode: 'live' as const },
    { workspace_id: 'other' },
    { fixture_id: 'other' },
    { window: { ...meta.window!, timezone: 'Asia/Ho_Chi_Minh' } },
  ])
    expect(() =>
      assertActivityHeatmap(
        envelope(heatmap, { ...meta, ...patch }),
        meta,
        query,
      ),
    ).toThrow();
  for (const patch of [
    { metric: 'interaction_count' as const },
    { top_n: 5 },
    { scope: { kind: 'topic' as const, value: 'tech' } },
    { cells: [...heatmap.cells.slice(1), heatmap.cells[1]] },
  ])
    expect(() =>
      assertActivityHeatmap(envelope({ ...heatmap, ...patch }), meta, query),
    ).toThrow();
});
it('validates received occurrence geometry, status, sums and denominator without inferring coverage', () => {
  assertActivityOccurrences(envelope(detail), meta, query, cell);
  const altered = [
    { ...detail, items: detail.items.slice(1) },
    { ...detail, cell: { ...cell, covered_occurrences: 4 } },
    {
      ...detail,
      items: detail.items.map((row, index) =>
        index === 0 ? { ...row, new_post_count: 999 } : row,
      ),
    },
    {
      ...detail,
      items: detail.items.map((row, index) =>
        index === 3 ? { ...row, new_post_count: 0 } : row,
      ),
    },
    {
      ...detail,
      items: detail.items.map((row, index) =>
        index === 1 ? { ...row, from: detail.items[0].from } : row,
      ),
    },
  ];
  for (const data of altered)
    expect(() =>
      assertActivityOccurrences(envelope(data), meta, query, cell),
    ).toThrow();
});
