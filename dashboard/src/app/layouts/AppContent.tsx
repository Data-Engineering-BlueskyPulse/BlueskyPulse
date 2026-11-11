import { OverviewPage } from '../../features/overview/pages/OverviewPage';
import type { ReactNode } from 'react';
import { ActivityHoursPage } from '../../features/activity-hours/pages/ActivityHoursPage';
import { Link } from 'react-router';
import { AuthorAnalyticsPage } from '../../features/authors/pages/AuthorAnalyticsPage';
import { LanguageAnalyticsPage } from '../../features/languages/pages/LanguageAnalyticsPage';
import { TopPostsPage } from '../../features/posts/pages/TopPostsPage';
import { ViewingPreferencesPage } from '../../features/preferences/pages/ViewingPreferencesPage';
import { WatchlistActivityPage } from '../../features/watchlists/pages/WatchlistActivityPage';
import { TopicActivityPage } from '../../features/topics/pages/TopicActivityPage';
import { WorkspaceSettingsPage } from '../../features/workspace/pages/WorkspaceSettingsPage';
import { ManagementPage } from '../../features/catalogue/pages/ManagementPage';
import { PipelineStatusPage } from '../../features/pipeline/pages/PipelineStatusPage';
import { RolesPage } from '../../features/workspace/pages/RolesPage';
import {
  canAccessPage,
  navigationPages,
  type NavigationPage,
} from './navigation';

export function AppContent({
  pathname,
  permissions,
  footer,
}: {
  pathname: string;
  permissions: string[];
  footer?: ReactNode;
}) {
  if (pathname === '/preferences')
    return <ViewingPreferencesPage permissions={permissions} />;
  if (pathname === '/workspace/settings')
    return <WorkspaceSettingsPage footer={footer} />;
  if (pathname === '/workspace/roles')
    return permissions.includes('permissions.read') ? (
      <RolesPage permissions={permissions} footer={footer} />
    ) : (
      <section className="empty-state">
        <h1>Access denied</h1>
        <p>Contact your workspace admin for help.</p>
      </section>
    );

  const page = navigationPages.find((item) => item.path === pathname);
  if (page && !canAccessPage(page.path, permissions)) {
    return (
      <section className="empty-state">
        <h1>Access denied</h1>
        <p>Contact your workspace admin for help.</p>
      </section>
    );
  }
  if (pathname === '/') return <OverviewPage />;
  if (pathname === '/topics') return <TopicActivityPage />;
  if (pathname === '/watchlist') return <WatchlistActivityPage />;
  if (pathname === '/posts') return <TopPostsPage />;
  if (pathname === '/languages') return <LanguageAnalyticsPage />;
  if (pathname === '/hours') return <ActivityHoursPage />;
  if (pathname === '/authors') return <AuthorAnalyticsPage />;
  if (pathname === '/status') return <PipelineStatusPage />;
  if (pathname === '/manage')
    return <ManagementPage permissions={permissions} />;

  return <PagePlaceholder page={page} />;
}

function PagePlaceholder({ page }: { page?: NavigationPage }) {
  return (
    <>
      <header className="page-heading">
        <div className="page-title flex items-center gap-[12px]">
          <h1>{page?.label ?? 'Page not found'}</h1>
        </div>
        <p>
          {page?.description ?? 'This URL does not exist in the application.'}
        </p>
      </header>
      {page ? (
        <section className="empty-state" aria-labelledby="empty-title">
          <div className="empty-symbol" aria-hidden="true">
            {page.mark}
          </div>
          <span className="availability">Coming soon</span>
          <h2 id="empty-title">
            {page.path === '/'
              ? 'Your analytics workspace is being prepared'
              : `${page.label} is being prepared`}
          </h2>
          <p>This feature will be added in a future release.</p>
          <p className="empty-note">No analytics data is available yet.</p>
        </section>
      ) : (
        <section className="empty-state">
          <span className="empty-symbol" aria-hidden="true">
            ?
          </span>
          <h2>Page does not exist</h2>
          <p>Choose a menu item or return to Overview.</p>
          <Link className="button" to="/">
            Back to Overview
          </Link>
        </section>
      )}
    </>
  );
}
