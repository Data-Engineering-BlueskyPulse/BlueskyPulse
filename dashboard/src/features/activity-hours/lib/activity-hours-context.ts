import type { Envelope, Meta } from '../../../types/analytics.types';
import type {
  HourQuery,
  HourCell,
  HourHeatmap,
  HourOccurrences,
  HourOccurrence,
  Scope,
} from '../types/activity-hours.types';
function mismatch(): never {
  throw new Error(
    'Results must match the applied activity scope, metric and window. Retry the request.',
  );
}
function scopeMatches(left: Scope, right: Scope) {
  return left.kind === right.kind && left.value === right.value;
}
function matchesActivityContext(
  response: Envelope<{ scope: Scope }>,
  meta: Meta,
  query: HourQuery,
) {
  const actual = response.meta;
  return (
    actual.workspace_id === meta.workspace_id &&
    actual.source_mode === meta.source_mode &&
    actual.fixture_id === meta.fixture_id &&
    actual.window?.bucket === 'hour' &&
    actual.window.timezone === query.timezone &&
    Date.parse(actual.window.from) === Date.parse(query.from) &&
    Date.parse(actual.window.to) === Date.parse(query.to) &&
    scopeMatches(response.data.scope, query)
  );
}
function cellKey(cell: HourCell) {
  return `${cell.weekday}:${cell.hour}`;
}
function matchesActivityCell(actual: HourCell, expected: HourCell) {
  return (
    cellKey(actual) === cellKey(expected) &&
    actual.covered_occurrences === expected.covered_occurrences &&
    actual.excluded_occurrences === expected.excluded_occurrences &&
    actual.status === expected.status &&
    actual.totals.new_post_count === expected.totals.new_post_count &&
    actual.totals.interaction_count === expected.totals.interaction_count &&
    actual.avg_posts_per_occurrence === expected.avg_posts_per_occurrence &&
    actual.avg_interactions_per_occurrence ===
      expected.avg_interactions_per_occurrence
  );
}
export function assertActivityHeatmap(
  response: Envelope<HourHeatmap>,
  meta: Meta,
  query: HourQuery,
) {
  const data = response.data;
  if (
    !matchesActivityContext(response, meta, query) ||
    data.metric !== query.metric ||
    data.top_n !== query.top_n ||
    data.cells.length !== 168 ||
    new Set(data.cells.map(cellKey)).size !== 168 ||
    data.cells.some(
      (cell) =>
        !Number.isInteger(cell.weekday) ||
        cell.weekday < 1 ||
        cell.weekday > 7 ||
        !Number.isInteger(cell.hour) ||
        cell.hour < 0 ||
        cell.hour > 23,
    ) ||
    data.top.length > query.top_n ||
    data.top.some(
      (cell) =>
        !data.cells.some((candidate) => matchesActivityCell(cell, candidate)),
    )
  )
    mismatch();
}
export function assertActivityOccurrences(
  response: Envelope<HourOccurrences>,
  meta: Meta,
  query: HourQuery,
  selected: HourCell,
) {
  const { cell, items } = response.data;
  if (
    !matchesActivityContext(response, meta, query) ||
    !matchesActivityCell(cell, selected) ||
    items.length !== cell.covered_occurrences + cell.excluded_occurrences
  )
    mismatch();
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: query.timezone,
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  let previousStart = -Infinity;
  let coveredOccurrences = 0;
  let newPosts = 0;
  let interactions = 0;
  for (const item of items) {
    previousStart = assertOccurrenceWindow(item, {
      query,
      cell,
      formatter,
      previousStart,
    });
    if (item.status === 'complete') {
      const counts = completeCounts(item);
      coveredOccurrences++;
      newPosts += counts.newPosts;
      interactions += counts.interactions;
    } else if (
      !['partial', 'unknown', 'outside_tracking'].includes(item.status) ||
      item.new_post_count !== null ||
      item.interaction_count !== null ||
      !item.reason
    ) {
      mismatch();
    }
  }
  if (
    !Number.isSafeInteger(newPosts) ||
    !Number.isSafeInteger(interactions) ||
    coveredOccurrences !== cell.covered_occurrences ||
    (coveredOccurrences ? newPosts : null) !== cell.totals.new_post_count ||
    (coveredOccurrences ? interactions : null) !== cell.totals.interaction_count
  )
    mismatch();
}

function assertOccurrenceWindow(
  item: HourOccurrence,
  expected: {
    query: HourQuery;
    cell: HourCell;
    formatter: Intl.DateTimeFormat;
    previousStart: number;
  },
) {
  const start = Date.parse(item.from);
  const end = Date.parse(item.to);
  const parts = expected.formatter.formatToParts(start);
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekday =
    weekdays.indexOf(
      parts.find((part) => part.type === 'weekday')?.value ?? '',
    ) + 1;
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  if (
    !Number.isFinite(start) ||
    start <= expected.previousStart ||
    start < Date.parse(expected.query.from) ||
    end > Date.parse(expected.query.to) ||
    end - start !== 3600000 ||
    start % 3600000 !== 0 ||
    weekday !== expected.cell.weekday ||
    hour !== expected.cell.hour
  )
    mismatch();
  return start;
}

function completeCounts(item: HourOccurrence) {
  const newPosts = item.new_post_count;
  const interactions = item.interaction_count;
  if (
    typeof newPosts !== 'number' ||
    typeof interactions !== 'number' ||
    !Number.isSafeInteger(newPosts) ||
    !Number.isSafeInteger(interactions) ||
    newPosts < 0 ||
    interactions < 0 ||
    item.reason !== null
  )
    mismatch();
  return { newPosts, interactions };
}
