import { useState } from 'react';
import { useLocation } from 'react-router';
import { HealthStatus } from '../../features/health/components/HealthStatus';
import { useAuth } from '../../features/auth/hooks/auth-context';
import { FormFeedback } from '../../components/shared/FormFeedback';
import { AppNavigation } from './AppNavigation';
import { AppContent } from './AppContent';
import { ViewingPreferencesProvider } from '../../features/preferences/components/ViewingPreferencesProvider';
import { useViewingPreferences } from '../../features/preferences/hooks/preferences-context';

export default function AppShell() {
  const { state } = useAuth();
  if (state.status !== 'authenticated' || !state.session.workspace) return null;
  const userId = state.session.user.id;
  const workspaceId = state.session.workspace.id;

  return (
    <ViewingPreferencesProvider
      key={`${userId}:${workspaceId}`}
      userId={userId}
      workspaceId={workspaceId}
    >
      <WorkspaceShell />
    </ViewingPreferencesProvider>
  );
}

function WorkspaceShell() {
  const location = useLocation();
  const auth = useAuth();
  const preferences = useViewingPreferences();
  const [logoutError, setLogoutError] = useState<unknown>();
  const [isSigningOut, setIsSigningOut] = useState(false);
  if (auth.state.status !== 'authenticated') return null;
  const { session, workspace } = auth.state;
  const permissions = session.workspace?.effective_permissions ?? [];
  function handleLogout() {
    setIsSigningOut(true);
    setLogoutError(undefined);
    void auth
      .logout()
      .catch(setLogoutError)
      .finally(() => setIsSigningOut(false));
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <AppNavigation permissions={permissions} />
      <div className="workspace">
        <header className="topbar">
          <span>{workspace?.name ?? 'Workspace'}</span>
          <div className="account-actions">
            <span>
              {session.workspace?.role === 'ADMIN' ? 'Admin' : 'User'}
            </span>
            <button
              className="button"
              disabled={isSigningOut}
              onClick={handleLogout}
            >
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <FormFeedback error={logoutError} />
          {preferences?.persistent === false && (
            <p className="notice">
              Browser storage is unavailable. Changes cannot be persisted across
              page reloads.
            </p>
          )}
          <p className="pending-banner">
            Analytics availability is shown on each page.
          </p>
          <AppContent pathname={location.pathname} permissions={permissions} />
          <HealthStatus />
          <footer className="page-footer">
            BlueskyPulse<span>Bluesky activity analytics</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
