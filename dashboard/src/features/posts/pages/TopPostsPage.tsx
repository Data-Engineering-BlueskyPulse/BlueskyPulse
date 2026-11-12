import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useTopPosts } from '../hooks/useTopPosts';
import { TopPostsFilters } from '../components/TopPostsFilters';
import { TopPostsTable } from '../components/TopPostsTable';
import { PostScoreChart } from '../components/PostScoreChart';
import { PostEngagementDrawer } from '../components/PostEngagementDrawer';
import type { RankedPost, PostScope } from '../types/top-posts.types';
export function TopPostsPage() {
  const [parameters, setParameters] = useSearchParams();
  const scope = parameters.get('scope');
  const label = parameters.get('label');
  const model = useTopPosts(scope, label);
  const [selectedPost, setSelectedPost] = useState<string | null>(null);
  useEffect(() => setSelectedPost(null), [scope, label]);
  const hasSource =
    model.source?.data.available && model.source.data.capabilities.top_posts;
  const canReadEvidence = model.source?.data.capabilities.evidence ?? false;
  function selectPost(post: RankedPost) {
    if (canReadEvidence && post.preview_status !== 'restricted')
      setSelectedPost(post.subject_uri);
  }
  function selectScope(next: PostScope) {
    setSelectedPost(null);
    const labels =
      next === 'topic' ? model.catalogue?.topics : model.catalogue?.hashtags;
    setParameters(
      next === 'all'
        ? { scope: next }
        : { scope: next, label: labels?.[0]?.id ?? '' },
    );
  }
  function apply() {
    setSelectedPost(null);
    if (model.draft && model.isSelectionValid) void model.apply(model.draft);
  }
  return (
    <section className="top-posts-page">
      <header className="page-heading">
        <h1>Top posts</h1>
        <p>
          Explore posts receiving interactions in the selected window, including
          older posts. Self-engagement is included.
        </p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">Demo data · Top posts</p>
      )}
      <FormFeedback error={model.error} />
      {!!model.error && (
        <button
          className="button"
          onClick={() => {
            setSelectedPost(null);
            if (hasSource && model.draft && model.isSelectionValid)
              void model.apply(model.draft);
            else void model.reloadSource();
          }}
        >
          Retry top posts
        </button>
      )}
      {model.source && !hasSource && (
        <section className="analytics-panel">
          <h2>Top posts source is not connected</h2>
          <p>
            The shared interaction source is unavailable. Rankings are displayed
            only when a source is connected.
          </p>
        </section>
      )}
      {hasSource && model.catalogue && model.source?.data.defaults && (
        <TopPostsFilters
          error={model.error}
          value={model.draft ?? model.source.data.defaults}
          catalogue={model.catalogue}
          end={
            model.source.data.fixture_bounds?.to ??
            model.source.data.defaults.to
          }
          isSelectionValid={model.isSelectionValid}
          onChange={(query) => {
            setSelectedPost(null);
            model.changeDraft(query);
          }}
          onSelectScope={selectScope}
          onSelectLabel={(next) => {
            setSelectedPost(null);
            setParameters({ scope: model.draft?.scope ?? 'all', label: next });
          }}
          onApply={apply}
        />
      )}
      {model.isLoading && <p role="status">Loading top posts…</p>}
      {model.result && model.applied && (
        <>
          <p className="empty-note">
            [{model.applied.from}, {model.applied.to}) UTC · Scope:{' '}
            {model.applied.scope}
            {model.applied.label ? ` / ${model.applied.label}` : ''} · Display
            timezone: {model.applied.timezone} · Calculated at{' '}
            {model.result.meta.last_updated_at}. This is received activity in
            the observed data, not lifetime engagement.
          </p>
          <p>
            Score = {model.applied.weights.like} × likes +{' '}
            {model.applied.weights.repost} × reposts +{' '}
            {model.applied.weights.reply} × replies +{' '}
            {model.applied.weights.quote} × quotes.
          </p>
          {!model.result.data.items.length ? (
            <p role="status">
              No posts received interactions in this window and scope.
            </p>
          ) : (
            <section className="analytics-panel">
              <h2>Ranked by weighted score</h2>
              <p>
                {model.result.data.items.length} ranked posts · Top{' '}
                {model.applied.top_n}. Rankings across labels can overlap.
              </p>
              <PostScoreChart
                items={model.result.data.items}
                onSelect={selectPost}
              />
              <TopPostsTable
                items={model.result.data.items}
                canReadEvidence={canReadEvidence}
                onSelect={selectPost}
              />
            </section>
          )}
        </>
      )}
      {selectedPost && model.applied && model.result && (
        <PostEngagementDrawer
          key={selectedPost}
          query={model.applied}
          subjectUri={selectedPost}
          onClose={() => setSelectedPost(null)}
          reportError={model.reportError}
        />
      )}
    </section>
  );
}
