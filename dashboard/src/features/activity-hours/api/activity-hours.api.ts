import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  HourSource,
  HourCatalogue,
  HourQuery,
  HourWindow,
  HourHeatmap,
  HourOccurrences,
} from '../types/activity-hours.types';
const base = '/analytics/activity-hours';
export const getActivityHourMeta = (signal?: AbortSignal) =>
  request<Envelope<HourSource>>(`${base}/meta`, 'GET', undefined, signal);
export const getActivityHourCatalogue = (signal?: AbortSignal) =>
  request<Envelope<HourCatalogue>>(
    `${base}/catalogue`,
    'GET',
    undefined,
    signal,
  );
function parameters(query: HourWindow) {
  const values = new URLSearchParams({
    kind: query.kind,
    from: query.from,
    to: query.to,
    timezone: query.timezone,
  });
  if (query.kind !== 'all') values.set('value', query.value);
  return values;
}
export function getActivityHeatmap(query: HourQuery, signal?: AbortSignal) {
  const values = parameters(query);
  values.set('metric', query.metric);
  values.set('top_n', String(query.top_n));
  return request<Envelope<HourHeatmap>>(
    `${base}/heatmap?${values}`,
    'GET',
    undefined,
    signal,
  );
}
export function getActivityHourOccurrences(
  query: HourWindow,
  weekday: number,
  hour: number,
  signal?: AbortSignal,
) {
  const values = parameters(query);
  values.set('weekday', String(weekday));
  values.set('hour', String(hour));
  return request<Envelope<HourOccurrences>>(
    `${base}/occurrences?${values}`,
    'GET',
    undefined,
    signal,
  );
}
