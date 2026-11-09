import { useState } from 'react';
import { useTopicActivity } from '../hooks/useTopicActivity';
import { PostVolumeFilters } from '../components/PostVolumeFilters';
import { TopicMetrics } from '../components/TopicMetrics';
import { PostVolumeChart } from '../components/PostVolumeChart';
import { PostVolumeTable } from '../components/PostVolumeTable';
import { TopicRankingList } from '../components/TopicRankingList';
import { PostEvidenceDrawer } from '../components/PostEvidenceDrawer';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import type {
  TopicActivityQuery,
  PostVolumeBucket,
} from '../types/topic-activity.types';
export function TopicActivityPage() {
  const model = useTopicActivity();
  const [isTableVisible, setIsTableVisible] = useState(false);
  const [evidence, setEvidence] = useState<{
    query: TopicActivityQuery;
    label: string;
  } | null>(null);
  const closeEvidence = () => setEvidence(null);
  function openBucketEvidence(labelId: string, bucket: PostVolumeBucket) {
    if (model.applied)
      setEvidence({
        query: { ...model.applied, from: bucket.from, to: bucket.to },
        label: labelId,
      });
  }
  return (
    <section className="topic-activity-page min-w-0">
      <header className="page-heading">
        <span className="availability">NEW POSTS BY TOPIC AND HASHTAG</span>
        <h1>Topics &amp; hashtags</h1>
        <p>Explore new post activity by label in the observed data.</p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">
          Demo data · Shared analytics catalogue
        </p>
      )}
      <FormFeedback error={model.error} />
      {!!model.error && (
        <button
          className="button"
          onClick={() => {
            closeEvidence();
            void model.reloadSource();
          }}
        >
          Retry topic activity
        </button>
      )}
      {model.source && !model.source.data.available && (
        <section className="analytics-panel">
          <h2>No data source connected</h2>
          <p>
            The shared analytics source is not connected yet. Data integration
            will be added in the next milestone.
          </p>
        </section>
      )}
      {model.source?.data.available && model.draft && (
        <PostVolumeFilters
          value={model.draft}
          labels={model.labels}
          isLoading={model.isLoading}
          end={model.source.data.fixture_bounds!.to}
          onChange={(query) => {
            closeEvidence();
            model.setDraft(query);
          }}
          onChangeKind={(kind) => {
            closeEvidence();
            void model.changeLabelKind(kind);
          }}
          onApply={() => {
            closeEvidence();
            void model.apply(model.draft!);
          }}
        />
      )}
      {model.isLoading && <p role="status">Loading topic activity…</p>}
      {model.result && model.applied && (
        <>
          <p className="empty-note">
            [{model.applied.from}, {model.applied.to}) ·{' '}
            {model.applied.timezone} · Calculated at {model.result.updated}.
            Overlapping labels must not be summed into a total post count.
          </p>
          <TopicMetrics series={model.result.series} />
          <section className="analytics-panel">
            <div className="analytics-panel-heading">
              <h2>New posts over time</h2>
              <button
                className="button"
                onClick={() => setIsTableVisible((value) => !value)}
              >
                {isTableVisible ? 'View chart' : 'View data table'}
              </button>
            </div>
            {isTableVisible ? (
              <PostVolumeTable
                key={JSON.stringify(model.applied)}
                series={model.result.series}
                timezone={model.applied.timezone}
                canReadEvidence={
                  model.source?.data.capabilities.evidence ?? false
                }
                onSelect={openBucketEvidence}
              />
            ) : (
              <PostVolumeChart
                key={JSON.stringify(model.applied)}
                series={model.result.series}
                timezone={model.applied.timezone}
                canReadEvidence={
                  model.source?.data.capabilities.evidence ?? false
                }
                onSelect={openBucketEvidence}
              />
            )}
          </section>
          <TopicRankingList
            items={model.result.top}
            choose={(id) => {
              closeEvidence();
              const query = { ...model.applied!, labels: [id] };
              model.setDraft(query);
              void model.apply(query);
            }}
          />
        </>
      )}
      {evidence && (
        <PostEvidenceDrawer
          query={evidence.query}
          label={evidence.label}
          close={closeEvidence}
          reportError={model.reportError}
        />
      )}
    </section>
  );
}
