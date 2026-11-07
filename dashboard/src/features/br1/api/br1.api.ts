import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  Source,
  Query,
  Label,
  Series,
  Rank,
  Evidence,
} from '../types/br1.types';
export const getMeta = (signal?: AbortSignal) =>
  request<Envelope<Source>>('/analytics/meta', 'GET', undefined, signal);
export const getLabels = (kind: string, signal?: AbortSignal) =>
  request<Envelope<{ labels: Label[] }>>(
    `/analytics/br1/labels?kind=${encodeURIComponent(kind)}`,
    'GET',
    undefined,
    signal,
  );
export function queryParams(q: Query) {
  return new URLSearchParams({
    kind: q.kind,
    from: q.from,
    to: q.to,
    bucket: q.bucket,
    timezone: q.timezone,
  });
}
export function getSeries(q: Query, signal?: AbortSignal) {
  const p = queryParams(q);
  q.labels.forEach((id) => p.append('labels', id));
  return request<Envelope<{ series: Series[] }>>(
    `/analytics/br1/series?${p}`,
    'GET',
    undefined,
    signal,
  );
}
export function getTop(q: Query, signal?: AbortSignal) {
  const p = queryParams(q);
  p.set('top_n', String(q.top_n));
  return request<Envelope<{ items: Rank[] }>>(
    `/analytics/br1/top?${p}`,
    'GET',
    undefined,
    signal,
  );
}
export function getEvidence(
  q: Query,
  label: string,
  offset: number,
  signal?: AbortSignal,
) {
  const p = queryParams(q);
  p.set('label', label);
  p.set('offset', String(offset));
  p.set('limit', '20');
  return request<Envelope<Evidence>>(
    `/analytics/br1/evidence?${p}`,
    'GET',
    undefined,
    signal,
  );
}
