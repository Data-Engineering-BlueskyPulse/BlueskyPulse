import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useAuthorRanking } from '../hooks/useAuthorRanking';
import { AuthorFilters } from '../components/AuthorFilters';
import { AuthorRankingChart } from '../components/AuthorRankingChart';
import { AuthorRankingTable } from '../components/AuthorRankingTable';
import { AuthorActivityDialog } from '../components/AuthorActivityDialog';
import { authorMetrics, type AuthorRow } from '../types/author-analytics.types';
export function AuthorAnalyticsPage() {
  const [parameters, setParameters] = useSearchParams();
  const model = useAuthorRanking(parameters);
  const [selectedAuthor, setSelectedAuthor] = useState<AuthorRow | null>(null);
  const selectionKey = parameters.toString();
  useEffect(() => setSelectedAuthor(null), [selectionKey, model.applied]);
  const hasSource =
    model.source?.data.available && model.source.data.capabilities.ranking;
  function apply() {
    setSelectedAuthor(null);
    if (model.draft && model.isSelectionValid) void model.apply(model.draft);
  }
  return (
    <section className="author-analytics-page grid gap-[1.25rem] min-w-0">
      <header className="page-heading">
        <h1>Authors by topic</h1>
        <p>
          Explore authors publishing posts and receiving interactions within one
          topic.
        </p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">Demo data · Authors</p>
      )}
      <FormFeedback error={model.error} />
      {!!model.error && (
        <button
          className="button"
          onClick={() => {
            if (hasSource && model.draft && model.isSelectionValid) apply();
            else void model.reloadSource();
          }}
        >
          Retry authors
        </button>
      )}
      {model.source && !hasSource && (
        <section className="analytics-panel">
          <h2>Author source is not connected</h2>
          <p>
            Author analytics will appear when the shared source is available.
          </p>
        </section>
      )}
      {hasSource && model.catalogue && model.source?.data.defaults && (
        <AuthorFilters
          value={model.draft ?? model.source.data.defaults}
          catalogue={model.catalogue}
          error={model.error}
          isSelectionValid={model.isSelectionValid}
          end={
            model.source.data.fixture_bounds?.to ??
            model.source.data.defaults.to
          }
          onChange={model.changeDraft}
          onTopic={(topic) => {
            setSelectedAuthor(null);
            model.clearResults();
            setParameters({ topic });
          }}
          onApply={apply}
        />
      )}
      {model.isLoading && <p role="status">Loading author rankings…</p>}
      {model.result && model.applied && (
        <>
          <p className="empty-note">
            [{model.applied.from}, {model.applied.to}) UTC · Topic:{' '}
            {model.applied.topic_id} · Display timezone:{' '}
            {model.applied.timezone} · Coverage:{' '}
            {model.result.meta.coverage.status} · Calculated at{' '}
            {model.result.meta.last_updated_at}.
          </p>
          <p>
            Self-engagement is excluded. Counts credit the author receiving
            interactions. Distinct engagers are measured per author over the
            entire window.
          </p>
          {!model.result.data.items.length ? (
            <p role="status">
              No authors have eligible activity in this topic and window.
            </p>
          ) : (
            <section className="analytics-panel">
              <h2>Ranked by {authorMetrics[model.applied.metric]}</h2>
              <p>
                Top {model.applied.top_n} · All three counts are shown for each
                recipient author.
              </p>
              <AuthorRankingChart
                rows={model.result.data.items}
                metric={model.applied.metric}
              />
              <AuthorRankingTable
                rows={model.result.data.items}
                canViewActivity={
                  model.source?.data.capabilities.series ?? false
                }
                onSelect={setSelectedAuthor}
              />
            </section>
          )}
        </>
      )}
      {selectedAuthor && model.applied && model.result && (
        <AuthorActivityDialog
          key={selectedAuthor.author_did}
          query={model.applied}
          row={selectedAuthor}
          expectedMeta={model.result.meta}
          reportError={model.reportError}
          onClose={() => setSelectedAuthor(null)}
        />
      )}
    </section>
  );
}
