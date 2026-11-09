import { useSearchParams } from 'react-router';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useLanguageAnalytics } from '../hooks/useLanguageAnalytics';
import { LanguageFilters } from '../components/LanguageFilters';
import { LanguageComparisonChart } from '../components/LanguageComparisonChart';
import { LanguageMetricsTable } from '../components/LanguageMetricsTable';
import { LanguageActivityChart } from '../components/LanguageActivityChart';
import { TopLanguageHashtags } from '../components/TopLanguageHashtags';
import {
  formatLanguageMetric,
  type LanguageQuery,
} from '../types/language-analytics.types';
export function LanguageAnalyticsPage() {
  const [parameters, setParameters] = useSearchParams();
  const model = useLanguageAnalytics(parameters);
  const hasSource =
    model.source?.data.available &&
    model.source.data.capabilities.comparison &&
    model.source.data.capabilities.series;
  function select(query: LanguageQuery) {
    model.clearResults();
    model.changeDraft(query);
    const next = new URLSearchParams({ scope: query.scope });
    if (query.scope === 'topic' && query.label !== null)
      next.set('label', query.label);
    query.langs.forEach((lang) => next.append('lang', lang));
    // Empty selection is explicit invalid state; absence would restore defaults.
    if (!query.langs.length) next.append('lang', '');
    setParameters(next);
  }
  function retry() {
    if (hasSource && model.draft && model.isSelectionValid)
      void model.apply(model.draft);
    else void model.reloadSource();
  }
  const comparison = model.results?.comparison;
  const share = comparison?.data.unknown_share;
  return (
    <section className="language-analytics-page grid gap-[1.25rem] min-w-0">
      <header className="page-heading">
        <h1>Languages</h1>
        <p>
          Compare language activity across new posts, active posts and their
          responses.
        </p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">Demo data · Languages</p>
      )}
      <FormFeedback error={model.error} />
      {!!model.error && (
        <button className="button" onClick={retry}>
          Retry languages
        </button>
      )}
      {model.source && !hasSource && (
        <section className="analytics-panel">
          <h2>Language source is not connected</h2>
          <p>
            Language analytics will appear when the shared source is available.
          </p>
        </section>
      )}
      {hasSource && model.catalogue && model.source?.data.defaults && (
        <LanguageFilters
          value={model.draft ?? model.source.data.defaults}
          catalogue={model.catalogue}
          error={model.error}
          isSelectionValid={model.isSelectionValid}
          end={
            model.source.data.fixture_bounds?.to ??
            model.source.data.defaults.to
          }
          onChange={model.changeDraft}
          onSelection={select}
          onApply={() => {
            if (model.draft && model.isSelectionValid)
              void model.apply(model.draft);
          }}
        />
      )}
      {model.isLoading && <p role="status">Loading language analytics…</p>}
      {model.results && comparison && model.applied && model.catalogue && (
        <>
          <p className="empty-note">
            [{model.applied.from}, {model.applied.to}) UTC · Scope:{' '}
            {model.applied.scope}
            {model.applied.label ? ` / ${model.applied.label}` : ''} · Display
            timezone: {model.applied.timezone} · Coverage:{' '}
            {comparison.meta.coverage.status} · Calculated at{' '}
            {comparison.meta.last_updated_at}.
          </p>
          {share && (
            <section className="analytics-panel language-unknown-share">
              <h2>Unknown language share</h2>
              <strong>
                {formatLanguageMetric(share.value, 'response_rate')}
              </strong>
              <p>
                {share.unknown_active_post_count} /{' '}
                {share.all_language_active_post_count} active posts across all
                source languages in this scope and window, before the selected
                language filter.
              </p>
            </section>
          )}
          {comparison.data.rows.every(
            (row) => row.row_status === 'no_activity',
          ) && (
            <p role="status">
              No activity for the selected languages in this window.
            </p>
          )}
          <LanguageComparisonChart
            rows={comparison.data.rows}
            languages={model.catalogue.languages}
          />
          <LanguageMetricsTable
            rows={comparison.data.rows}
            languages={model.catalogue.languages}
          />
          <LanguageActivityChart
            data={model.results.series.data}
            languages={model.catalogue.languages}
            timezone={model.applied.timezone}
          />
          {model.source?.data.capabilities.top_hashtags_all_scope && (
            <TopLanguageHashtags
              key={JSON.stringify(model.applied)}
              query={model.applied}
              expectedMeta={comparison.meta}
              languages={model.catalogue.languages}
              reportError={model.reportError}
            />
          )}
        </>
      )}
    </section>
  );
}
