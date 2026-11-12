import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { MetricCard } from '../../../components/data-display/MetricCard';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useWatchlistActivity } from '../hooks/useWatchlistActivity';
import { WatchlistFilters } from '../components/WatchlistFilters';
import { MentionVolumeChart } from '../components/MentionVolumeChart';
import { MentionVolumeTable } from '../components/MentionVolumeTable';
import { MatchingPostsDrawer } from '../components/MatchingPostsDrawer';
import {
  mentionStatus,
  type WatchlistQuery,
  type MentionBucket,
} from '../types/watchlist-analytics.types';

export function WatchlistActivityPage() {
  const [parameters, setParameters] = useSearchParams();
  const selectedId = parameters.get('watchlist');
  const model = useWatchlistActivity(selectedId);
  const [isTableVisible, setIsTableVisible] = useState(false);
  const [evidenceQuery, setEvidenceQuery] = useState<WatchlistQuery | null>(
    null,
  );
  useEffect(() => setEvidenceQuery(null), [selectedId]);
  const canReadEvidence = model.source?.data.capabilities.evidence ?? false;
  const hasSource =
    model.source?.data.available && model.source.data.capabilities.watchlists;

  function openBucket(bucket: MentionBucket) {
    if (model.applied && canReadEvidence)
      setEvidenceQuery({ ...model.applied, from: bucket.from, to: bucket.to });
  }
  function applyFilters() {
    setEvidenceQuery(null);
    if (model.draft) void model.apply(model.draft);
  }

  return (
    <section className="watchlist-activity-page min-w-0">
      <header className="page-heading">
        <h1>Watchlist</h1>
        <p>
          New mentions from stored watchlist matches. Multiple matching keywords
          in one post count as one mention per watchlist.
        </p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">Demo data · Watchlist analytics</p>
      )}
      <FormFeedback error={model.error} />
      {!!model.error && (
        <button
          className="button"
          onClick={() => {
            setEvidenceQuery(null);
            if (hasSource && model.draft) void model.apply(model.draft);
            else void model.reloadSource();
          }}
        >
          Retry watchlist
        </button>
      )}
      {model.source && !hasSource && (
        <section className="analytics-panel">
          <h2>Watchlist source is not connected</h2>
          <p>
            The shared watchlist source is unavailable. No counts are displayed
            until a data source is connected.
          </p>
        </section>
      )}
      {hasSource && model.source?.data.defaults && (
        <WatchlistFilters
          value={
            model.draft ?? { ...model.source.data.defaults, watchlistId: '' }
          }
          catalogue={model.catalogue}
          end={
            model.source.data.fixture_bounds?.to ??
            model.source.data.defaults.to
          }
          isLoading={model.isLoading}
          onChange={model.changeDraft}
          onSelect={(id) => {
            setEvidenceQuery(null);
            setParameters({ watchlist: id });
          }}
          onApply={applyFilters}
        />
      )}
      {model.isLoading && <p role="status">Loading watchlist activity…</p>}
      {model.result && model.applied && (
        <>
          <p className="empty-note">
            [{model.applied.from}, {model.applied.to}) UTC · Display timezone:{' '}
            {model.applied.timezone} · Calculated at{' '}
            {model.result.meta.last_updated_at}. Counts across watchlists may
            overlap.
          </p>
          <div className="metric-grid watchlist-metrics flex flex-wrap gap-[1rem] m-[1.25rem_0]">
            <MetricCard
              label="New mentions"
              value={model.result.data.total}
              unit={model.result.data.watchlist.name}
              detail={mentionStatus(model.result.data.status)}
            />
          </div>
          <section className="analytics-panel">
            <header className="analytics-panel-heading">
              <h2>New mentions over time</h2>
              <button
                className="button"
                onClick={() => setIsTableVisible((value) => !value)}
              >
                {isTableVisible ? 'View chart' : 'View data table'}
              </button>
            </header>
            {isTableVisible ? (
              <MentionVolumeTable
                key={`${model.applied.watchlistId}:${model.applied.from}:${model.applied.to}:${model.applied.bucket}`}
                series={model.result.data}
                timezone={model.applied.timezone}
                canReadEvidence={canReadEvidence}
                onSelect={openBucket}
              />
            ) : (
              <MentionVolumeChart
                series={model.result.data}
                timezone={model.applied.timezone}
                canReadEvidence={canReadEvidence}
                onSelect={openBucket}
              />
            )}
          </section>
        </>
      )}
      {evidenceQuery &&
        model.result &&
        model.applied?.watchlistId === evidenceQuery.watchlistId && (
          <MatchingPostsDrawer
            key={`${evidenceQuery.watchlistId}:${evidenceQuery.from}:${evidenceQuery.to}`}
            query={evidenceQuery}
            close={() => setEvidenceQuery(null)}
            reportError={model.reportError}
          />
        )}
    </section>
  );
}
