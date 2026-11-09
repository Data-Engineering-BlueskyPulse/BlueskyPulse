import type { Envelope, Meta } from '../../../types/analytics.types';
import type { OverviewContext, TopicSummary } from '../types/overview.types';
import type { PostRanking } from '../../posts/types/top-posts.types';
import type { AuthorRanking } from '../../authors/types/author-analytics.types';
import type {
  LanguageComparison,
  LanguageQuery,
} from '../../languages/types/language-analytics.types';
const mismatch = (): never => {
  throw new Error(
    'Results must match this panel source and the applied viewing context. Retry the panel.',
  );
};
export function assertOverviewSourcePair(source: Meta, catalogue: Meta) {
  if (
    source.workspace_id !== catalogue.workspace_id ||
    source.source_mode !== catalogue.source_mode ||
    source.fixture_id !== catalogue.fixture_id
  )
    mismatch();
}
export function assertOverviewEnvelope(
  response: Envelope<unknown>,
  expected: { context: OverviewContext; meta: Meta; bucket: 'hour' | 'minute' },
) {
  const actual = response.meta;
  const window = actual.window;
  const context = expected.context;
  assertOverviewSourcePair(expected.meta, actual);
  if (
    actual.workspace_id !== context.workspaceId ||
    actual.source_mode !== context.sourceMode ||
    window?.bucket !== expected.bucket ||
    window.timezone !== context.timezone ||
    Date.parse(window.from) !== Date.parse(context.from) ||
    Date.parse(window.to) !== Date.parse(context.to)
  )
    mismatch();
}
function sameIds(actual: string[], expected: readonly string[]) {
  return (
    actual.length === expected.length &&
    new Set(actual).size === actual.length &&
    actual.every((id) => expected.includes(id))
  );
}
export function assertOverviewTopics(
  response: Envelope<TopicSummary>,
  expected: { context: OverviewContext; meta: Meta },
) {
  assertOverviewEnvelope(response, { ...expected, bucket: 'hour' });
  if (
    !sameIds(
      response.data.series.map((row) => row.label_id),
      expected.context.topics,
    )
  )
    mismatch();
  const from = Date.parse(expected.context.from);
  const to = Date.parse(expected.context.to);
  const firstHourStart = Math.floor(from / 3600000) * 3600000;
  for (const row of response.data.series) {
    if (row.buckets.length !== Math.ceil((to - firstHourStart) / 3600000))
      mismatch();
    row.buckets.forEach((point, index) => {
      const start = firstHourStart + index * 3600000;
      if (
        Date.parse(point.from) !== Math.max(from, start) ||
        Date.parse(point.to) !== Math.min(to, start + 3600000) ||
        point.clipped !== (start < from || start + 3600000 > to)
      )
        mismatch();
    });
  }
}
export function assertOverviewPosts(
  response: Envelope<PostRanking>,
  expected: { context: OverviewContext; meta: Meta },
) {
  assertOverviewEnvelope(response, { ...expected, bucket: 'minute' });
  const data = response.data;
  if (
    data.scope.kind !== 'topic' ||
    data.scope.label !== expected.context.activeTopic ||
    data.top_n !== 5 ||
    Object.values(data.weights).length !== 4 ||
    (['like', 'repost', 'reply', 'quote'] as const).some(
      (type) => data.weights[type] !== 1,
    ) ||
    data.items.length > 5 ||
    new Set(data.items.map((row) => row.subject_uri)).size !== data.items.length
  )
    mismatch();
}
export function assertOverviewLanguageResponse(
  response: Envelope<LanguageComparison>,
  expected: { context: OverviewContext; meta: Meta; query: LanguageQuery },
) {
  assertOverviewEnvelope(response, { ...expected, bucket: 'hour' });
  if (
    response.data.scope.kind !== 'topic' ||
    response.data.scope.label !== expected.context.activeTopic ||
    !sameIds(
      response.data.rows.map((row) => row.lang),
      expected.query.langs,
    )
  )
    mismatch();
}
export function assertOverviewAuthors(
  response: Envelope<AuthorRanking>,
  expected: { context: OverviewContext; meta: Meta },
) {
  assertOverviewEnvelope(response, { ...expected, bucket: 'hour' });
  const data = response.data;
  if (
    data.topic_id !== expected.context.activeTopic ||
    data.metric !== 'interaction_count' ||
    data.top_n !== 5 ||
    data.items.length > 5 ||
    new Set(data.items.map((row) => row.author_did)).size !== data.items.length
  )
    mismatch();
}
