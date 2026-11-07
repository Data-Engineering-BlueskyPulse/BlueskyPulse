import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  TopicAnalyticsSource,
  TopicActivityQuery,
  TopicLabel,
  PostVolumeSeries,
  TopicRanking,
  PostEvidence,
} from '../types/topic-activity.types';
// Keep legacy backend capability codes at the HTTP adapter boundary.
type TopicAnalyticsApiSource = Omit<TopicAnalyticsSource, 'capabilities'> & {
  capabilities: { br1: boolean; evidence: boolean };
};

export async function getTopicAnalyticsMeta(signal?: AbortSignal) {
  const response = await request<Envelope<TopicAnalyticsApiSource>>(
    '/analytics/meta',
    'GET',
    undefined,
    signal,
  );
  return {
    ...response,
    data: {
      ...response.data,
      capabilities: {
        post_volume: response.data.capabilities?.br1 ?? false,
        evidence: response.data.capabilities?.evidence ?? false,
      },
    },
  };
}

export const getTopicLabels = (kind: string, signal?: AbortSignal) =>
  request<Envelope<{ labels: TopicLabel[] }>>(
    `/analytics/br1/labels?kind=${encodeURIComponent(kind)}`,
    'GET',
    undefined,
    signal,
  );
export function topicQueryParams(q: TopicActivityQuery) {
  return new URLSearchParams({
    kind: q.kind,
    from: q.from,
    to: q.to,
    bucket: q.bucket,
    timezone: q.timezone,
  });
}
export function getPostVolumeSeries(
  q: TopicActivityQuery,
  signal?: AbortSignal,
) {
  const p = topicQueryParams(q);
  q.labels.forEach((id) => p.append('labels', id));
  return request<Envelope<{ series: PostVolumeSeries[] }>>(
    `/analytics/br1/series?${p}`,
    'GET',
    undefined,
    signal,
  );
}
export function getTopicRankings(q: TopicActivityQuery, signal?: AbortSignal) {
  const p = topicQueryParams(q);
  p.set('top_n', String(q.top_n));
  return request<Envelope<{ items: TopicRanking[] }>>(
    `/analytics/br1/top?${p}`,
    'GET',
    undefined,
    signal,
  );
}
export function getPostEvidence(
  q: TopicActivityQuery,
  label: string,
  offset: number,
  signal?: AbortSignal,
) {
  const p = topicQueryParams(q);
  p.set('label', label);
  p.set('offset', String(offset));
  p.set('limit', '20');
  return request<Envelope<PostEvidence>>(
    `/analytics/br1/evidence?${p}`,
    'GET',
    undefined,
    signal,
  );
}
