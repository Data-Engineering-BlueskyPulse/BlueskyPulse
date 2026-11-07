import type { Window } from '../../../types/analytics.types';
export type Query = Window & {
  kind: 'topic' | 'hashtag';
  labels: string[];
  top_n: number;
};
export type Label = { id: string; name: string };
export type Bucket = {
  from: string;
  to: string;
  count: number | null;
  status: string;
  clipped: boolean;
};
export type Series = {
  label_id: string;
  name: string;
  total: number | null;
  status: string;
  buckets: Bucket[];
};
export type Rank = {
  label_id: string;
  name: string;
  count: number;
  status: string;
};
export type Source = {
  available: boolean;
  reason: string | null;
  capabilities: { br1: boolean; evidence: boolean };
  defaults: Query | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type Evidence = {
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
