import type { Envelope, Meta } from '../../../types/analytics.types';
import type {
  LanguageComparison,
  LanguageQuery,
  LanguageScope,
  LanguageSeries,
} from '../types/language-analytics.types';

export type LanguageResults = {
  comparison: Envelope<LanguageComparison>;
  series: Envelope<LanguageSeries>;
};
type AppliedContext = { meta: Meta; query: LanguageQuery };

export function matchesAppliedLanguageContext(
  response: Envelope<{ scope: LanguageScope }>,
  expected: AppliedContext,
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
    data.scope.kind === query.scope &&
    data.scope.label === query.label
  );
}

export function assertMatchingLanguageResults(
  results: LanguageResults,
  expected: AppliedContext,
) {
  if (
    !matchesAppliedLanguageContext(results.comparison, expected) ||
    !matchesAppliedLanguageContext(results.series, expected)
  )
    throw new Error(
      'Language results must use the same source and window. Retry the request.',
    );
  if (
    !containsSelectedLanguages(
      results.comparison.data.rows.map((row) => row.lang),
      expected.query.langs,
    ) ||
    !containsSelectedLanguages(
      results.series.data.series.map((series) => series.lang),
      expected.query.langs,
    )
  )
    throw new Error(
      'Language results must contain exactly the selected languages. Retry the request.',
    );
  assertAlignedLanguageBuckets(results.series.data);
}

function containsSelectedLanguages(actual: string[], selected: string[]) {
  return [...actual].sort().join(',') === [...selected].sort().join(',');
}

function assertAlignedLanguageBuckets(data: LanguageSeries) {
  const reference = data.series[0]?.buckets ?? [];
  const isAligned = data.series.every(
    (series) =>
      series.buckets.length === reference.length &&
      series.buckets.every(
        (bucket, index) =>
          bucket.from === reference[index].from &&
          bucket.to === reference[index].to,
      ),
  );
  if (!isAligned)
    throw new Error(
      'Language timelines must use the same ordered time buckets. Retry the request.',
    );
}
