import { Fragment, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useOverviewDashboard } from '../hooks/useOverviewDashboard';
import { selectOverviewLanguages } from '../lib/overview-selection';
import { OverviewFilters } from '../components/OverviewFilters';
import { OverviewPanel } from '../components/OverviewPanel';
import { OverviewTopicActivity } from '../components/OverviewTopicActivity';
import { OverviewPosts } from '../components/OverviewPosts';
import { OverviewLanguages } from '../components/OverviewLanguages';
import { OverviewAuthors } from '../components/OverviewAuthors';
import { OverviewTopicTiles } from '../components/OverviewTopicTiles';
import { OverviewAppliedContext } from '../components/OverviewAppliedContext';
import { OverviewMoreAnalysis } from '../components/OverviewMoreAnalysis';
import {
  goalOption,
  overviewPanelOrder,
  type OverviewPanelId,
} from '../../preferences/lib/goals';
export function OverviewPage() {
  const { state } = useAuth();
  if (state.status !== 'authenticated' || !state.session.workspace) return null;
  return (
    <OverviewContent
      key={`${state.session.user.id}:${state.session.workspace.id}`}
      workspaceId={state.session.workspace.id}
      permissions={state.session.workspace.effective_permissions}
      name={state.session.user.display_name}
    />
  );
}
function OverviewContent({
  workspaceId,
  permissions,
  name,
}: {
  workspaceId: string;
  permissions: string[];
  name: string;
}) {
  const { refresh } = useAuth();
  const preferences = useViewingPreferences();
  const [parameters, setParameters] = useSearchParams();
  const model = useOverviewDashboard({
    workspaceId,
    preferences: preferences?.preferences ?? defaultPreferences(),
    parameters,
    onParameters: setParameters,
    refreshAuth: refresh,
  });
  const { context, filters, topics, posts, languages, authors } = model;
  const active = context?.activeTopic;
  const postQuery = new URLSearchParams({
    scope: 'topic',
    label: active ?? '',
  });
  const languageQuery = new URLSearchParams(postQuery);
  if (context && languages.source?.available)
    selectOverviewLanguages(
      context.preferredLanguages,
      languages.source.options.languages,
      languages.source.options.defaultLangs,
    ).langs.forEach((lang) => languageQuery.append('lang', lang));
  const goal = preferences?.preferences?.goal ?? 'general';
  const topicName = (id: string) =>
    (topics.source?.available &&
      topics.source.options.labels.find((label) => label.id === id)?.name) ||
    id;
  const activeName = active ? topicName(active) : null;
  const canReadWatchlist =
    permissions.includes('analytics.read') &&
    permissions.includes('watchlists.read');
  const panels: Record<OverviewPanelId, ReactNode> = {
    topics: (
      <OverviewPanel
        title="Topic activity"
        subtitle={
          context
            ? `New posts per hour · ${context.topics.length} ${context.topics.length === 1 ? 'topic' : 'topics'}`
            : 'New posts per hour'
        }
        state={topics.state}
        source={topics.source}
        context={context}
        retry={topics.retry}
        detailsTo="/topics"
        foot="Topics can overlap; their counts are never a combined total."
      >
        {context && topics.state.status === 'ready' && (
          <OverviewTopicActivity
            data={topics.state.response.data}
            context={context}
          />
        )}
      </OverviewPanel>
    ),
    posts: (
      <OverviewPanel
        title="Top posts"
        subtitle={`Top 5 in ${activeName ?? 'the active topic'} · score = likes + reposts + replies + quotes, self-engagement included`}
        state={posts.state}
        source={posts.source}
        context={context}
        retry={posts.retry}
        detailsTo={active ? `/posts?${postQuery}` : undefined}
      >
        {context && posts.state.status === 'ready' && (
          <OverviewPosts
            data={posts.state.response.data}
            timezone={context.timezone}
            canReadEvidence={
              permissions.includes('evidence.read') &&
              Boolean(
                posts.source?.available && posts.source.options.canReadEvidence,
              )
            }
          />
        )}
      </OverviewPanel>
    ),
    authors: (
      <OverviewPanel
        title="Authors"
        subtitle={`Interactions received in ${activeName ?? 'the active topic'} · top 5, self-engagement excluded`}
        state={authors.state}
        source={authors.source}
        context={context}
        retry={authors.retry}
        detailsTo={
          active
            ? `/authors?${new URLSearchParams({ topic: active })}`
            : undefined
        }
        foot="Distinct engagers are counted over the whole window."
      >
        {authors.state.status === 'ready' && (
          <OverviewAuthors data={authors.state.response.data} />
        )}
      </OverviewPanel>
    ),
    languages: (
      <OverviewPanel
        title="Languages"
        subtitle={`New posts by declared language in ${activeName ?? 'the active topic'}`}
        state={languages.state}
        source={languages.source}
        context={context}
        retry={languages.retry}
        detailsTo={active ? `/languages?${languageQuery}` : undefined}
        foot="Interaction counts include self-engagement."
      >
        {context &&
          languages.state.status === 'ready' &&
          languages.source?.available && (
            <OverviewLanguages
              data={languages.state.response.data}
              context={context}
              options={languages.source.options}
            />
          )}
      </OverviewPanel>
    ),
  };
  return (
    <section className="overview-page">
      <header className="ph flex flex-col gap-[6px]">
        <h1>Hello, {name}</h1>
        <p className="q">
          Activity in the topics you follow, with the posts and authors behind
          it.
        </p>
        {context && (
          <OverviewAppliedContext
            context={context}
            topicName={topicName}
            goalLabel={goalOption(goal).label}
          />
        )}
      </header>
      <FormFeedback error={filters.error} />
      {filters.notices.map((notice) => (
        <p role="status" className="note" key={notice}>
          {notice}
        </p>
      ))}
      {context?.sourceMode === 'fixture' && (
        <p className="demo-data-notice">
          Independent demo datasets: counts from different panels may differ and
          must not be combined.
        </p>
      )}
      {topics.source?.available && filters.draft && (
        <OverviewFilters
          value={filters.draft}
          options={topics.source.options}
          error={filters.error}
          focusErrors={filters.focusErrors}
          canUseCurrent={topics.source.meta.source_mode === 'live'}
          refreshEnabled={model.refreshEnabled}
          canRefresh={model.refresh.canRefresh}
          disabledReason={model.refresh.disabledReason}
          onRefreshToggle={model.setRefreshEnabled}
          onChange={filters.changeDraft}
          onApply={filters.apply}
        />
      )}
      {topics.state.status === 'ready' && (
        <OverviewTopicTiles data={topics.state.response.data} />
      )}
      <div className="grid2 grid grid-cols-[repeat(auto-fit,_minmax(min(440px,_100%),_1fr))] gap-[20px] [align-items:start]">
        {overviewPanelOrder(goal).map((id) => (
          <Fragment key={id}>{panels[id]}</Fragment>
        ))}
      </div>
      <OverviewMoreAnalysis
        activeTopicId={active}
        activeTopicName={activeName}
        canReadWatchlist={canReadWatchlist}
      />
    </section>
  );
}
