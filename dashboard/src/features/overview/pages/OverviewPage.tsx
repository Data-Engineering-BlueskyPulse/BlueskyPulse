import { Link, useSearchParams } from 'react-router';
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
  return (
    <section className="overview-page">
      <header className="page-heading">
        <h1>Overview</h1>
        <p>
          Hello, {name}. Explore new posts and engagement across your selected
          topics.
        </p>
      </header>
      <FormFeedback error={filters.error} />
      {filters.notices.map((notice) => (
        <p role="status" key={notice}>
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
      {context && (
        <section
          className="overview-applied-context"
          aria-label="Applied overview filters"
        >
          <h2>Applied viewing context</h2>
          <p>Selected topics: {context.topics.join(', ')}.</p>
          <p>
            Active topic:{' '}
            {topics.source?.available
              ? (topics.source.options.labels.find(
                  (label) => label.id === context.activeTopic,
                )?.name ?? context.activeTopic)
              : context.activeTopic}{' '}
            ({context.activeTopic}).
          </p>
          <p>
            [{context.from}, {context.to}) UTC. Display timezone:{' '}
            {context.timezone}.
          </p>
        </section>
      )}
      <OverviewPanel
        title="Topic activity"
        state={topics.state}
        source={topics.source}
        context={context}
        retry={topics.retry}
      >
        {context && topics.state.status === 'ready' && (
          <OverviewTopicActivity
            data={topics.state.response.data}
            context={context}
          />
        )}
      </OverviewPanel>
      <div className="overview-supporting-panels">
        <OverviewPanel
          title="Top posts"
          state={posts.state}
          source={posts.source}
          context={context}
          retry={posts.retry}
        >
          {posts.state.status === 'ready' && (
            <OverviewPosts
              data={posts.state.response.data}
              canReadEvidence={
                permissions.includes('evidence.read') &&
                Boolean(
                  posts.source?.available &&
                    posts.source.options.canReadEvidence,
                )
              }
            />
          )}
        </OverviewPanel>
        <OverviewPanel
          title="Authors"
          state={authors.state}
          source={authors.source}
          context={context}
          retry={authors.retry}
        >
          {authors.state.status === 'ready' && (
            <OverviewAuthors data={authors.state.response.data} />
          )}
        </OverviewPanel>
      </div>
      <OverviewPanel
        title="Languages"
        state={languages.state}
        source={languages.source}
        context={context}
        retry={languages.retry}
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
      <section className="overview-links" aria-label="Focused analysis pages">
        <h2>Explore further</h2>
        <p>
          Focused pages use their own time filters. Activity hours uses a
          separate observation window of at least 7 days.
        </p>
        <Link to="/topics">Open Topics analysis</Link>
        {active && (
          <>
            <Link to={`/posts?${postQuery}`}>Open Top posts analysis</Link>
            <Link to={`/languages?${languageQuery}`}>
              Open Languages analysis
            </Link>
            <Link to={`/authors?${new URLSearchParams({ topic: active })}`}>
              Open Authors analysis
            </Link>
            <Link
              to={`/hours?${new URLSearchParams({ kind: 'topic', value: active })}`}
            >
              Open Activity hours
            </Link>
          </>
        )}
        {permissions.includes('analytics.read') &&
          permissions.includes('watchlists.read') && (
            <Link to="/watchlist">Open Watchlist</Link>
          )}
      </section>
    </section>
  );
}
