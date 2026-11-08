import type { Envelope, Meta } from '../../../types/analytics.types';
import type {
  AuthorWindowQuery,
  AuthorRankingQuery,
  AuthorRanking,
  AuthorSeries,
  AuthorRow,
} from '../types/author-analytics.types';
export function matchesAuthorContext(
  response: Envelope<{ topic_id: string }>,
  expected: { meta: Meta; query: AuthorWindowQuery },
) {
  const { meta, data } = response;
  const { meta: source, query } = expected;
  return (
    meta.source_mode === source.source_mode &&
    meta.fixture_id === source.fixture_id &&
    meta.workspace_id === source.workspace_id &&
    Date.parse(meta.window?.from ?? '') === Date.parse(query.from) &&
    Date.parse(meta.window?.to ?? '') === Date.parse(query.to) &&
    meta.window?.timezone === query.timezone &&
    meta.window?.bucket === 'hour' &&
    data.topic_id === query.topic_id
  );
}

export function assertAuthorRankingContext(
  response: Envelope<AuthorRanking>,
  expected: { meta: Meta; query: AuthorRankingQuery },
) {
  if (
    !matchesAuthorContext(response, expected) ||
    response.data.metric !== expected.query.metric ||
    response.data.top_n !== expected.query.top_n
  )
    throw new Error(
      'Author results must match the applied topic and window. Retry the request.',
    );
}

export function assertAuthorActivityContext(
  response: Envelope<AuthorSeries>,
  expected: { meta: Meta; query: AuthorWindowQuery; row: AuthorRow },
) {
  const { totals, author_did } = response.data;
  const { row } = expected;
  if (
    !matchesAuthorContext(response, expected) ||
    author_did !== row.author_did ||
    totals.new_post_count !== row.new_post_count ||
    totals.interaction_count !== row.interaction_count ||
    totals.distinct_engagers !== row.distinct_engagers
  )
    throw new Error(
      'Activity must match the selected author and applied topic/window. Retry the request.',
    );
}
