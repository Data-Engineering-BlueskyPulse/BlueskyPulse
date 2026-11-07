import type { Window } from '../../../types/analytics.types';
export type TopicActivityQuery = Window & {
  kind: 'topic' | 'hashtag';
  labels: string[];
  top_n: number;
};
export type TopicLabel = { id: string; name: string };
export type PostVolumeBucket = {
  from: string;
  to: string;
  count: number | null;
  status: string;
  clipped: boolean;
};
export type PostVolumeSeries = {
  label_id: string;
  name: string;
  total: number | null;
  status: string;
  buckets: PostVolumeBucket[];
};
export type TopicRanking = {
  label_id: string;
  name: string;
  count: number;
  status: string;
};
export type TopicAnalyticsSource = {
  available: boolean;
  reason: string | null;
  capabilities: { post_volume: boolean; evidence: boolean };
  defaults: TopicActivityQuery | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type PostEvidence = {
  items: {
    record_uri: string;
    author_did: string;
    event_time: string;
    text: string;
    lang: string;
    label_ids: string[];
  }[];
  offset: number;
  limit: number;
  total: number;
  has_more: boolean;
};
export const statusText = (status: string) =>
  status === 'not_tracked'
    ? 'Not tracked'
    : status === 'partial'
      ? 'Partially tracked window'
      : 'Within tracked coverage';
