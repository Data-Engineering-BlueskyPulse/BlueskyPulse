import { Link } from 'react-router';
import { Br1Page } from '../../features/br1/pages/Br1Page';
import { WorkspaceSettingsPage } from '../../features/workspace/pages/WorkspaceSettingsPage';
import {
  canAccessPage,
  navigationPages,
  type NavigationPage,
} from './navigation';

export function AppContent({
  pathname,
  permissions,
}: {
  pathname: string;
  permissions: string[];
}) {
  if (pathname === '/workspace/settings') return <WorkspaceSettingsPage />;

  const page = navigationPages.find((item) => item.path === pathname);
  if (page && !canAccessPage(page.path, permissions)) {
    return (
      <section className="empty-state">
        <h1>Access denied</h1>
        <p>Contact your workspace admin for help.</p>
      </section>
    );
  }
  if (pathname === '/topics') return <Br1Page />;

  return <PagePlaceholder page={page} />;
}

function PagePlaceholder({ page }: { page?: NavigationPage }) {
  return (
    <>
      <header className="page-heading">
        <div className="page-title">
          <h1>{page?.label ?? 'Page not found'}</h1>
          {page?.br && <span className="br-label">{page.br}</span>}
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
