import { useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useLocation } from 'react-router';
import { HealthStatus } from '../../features/health/components/HealthStatus';
import { useAuth } from '../../features/auth/hooks/auth-context';
import { FormFeedback } from '../../components/shared/FormFeedback';
import { AppNavigation } from './AppNavigation';
import { AppContent } from './AppContent';
import { ViewingPreferencesProvider } from '../../features/preferences/components/ViewingPreferencesProvider';
import { useViewingPreferences } from '../../features/preferences/hooks/preferences-context';
import { OnboardingPage } from '../../features/preferences/pages/OnboardingPage';
import { canAccessPage, pageTitle } from './navigation';
import { InviteUserDialog } from '../../features/workspace/components/InviteUserDialog';
import { AccountDialog } from '../../features/auth/components/AccountDialog';
import { PipelineStatusProvider } from '../../features/pipeline/components/PipelineStatusProvider';
import { PipelineStatusPill } from '../../features/pipeline/components/PipelineStatusPill';
import { PipelineBanner } from '../../features/pipeline/components/PipelineBanner';
import { InvitationsVersionContext } from '../../features/workspace/hooks/invitations-version';

export default function AppShell() {
  const { state } = useAuth();
  if (state.status !== 'authenticated' || !state.session.workspace) return null;
  const userId = state.session.user.id;
  const workspaceId = state.session.workspace.id;
  const canSeePipeline = canAccessPage(
    '/status',
    state.session.workspace.effective_permissions,
  );

  return (
    <ViewingPreferencesProvider
      key={`${userId}:${workspaceId}`}
      userId={userId}
      workspaceId={workspaceId}
    >
      <PipelineStatusProvider enabled={canSeePipeline}>
        <WorkspaceShell />
      </PipelineStatusProvider>
    </ViewingPreferencesProvider>
  );
}

function WorkspaceShell() {
  const location = useLocation();
  const auth = useAuth();
  const preferences = useViewingPreferences();
  const [logoutError, setLogoutError] = useState<unknown>();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [invitationsVersion, setInvitationsVersion] = useState(0);
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [location.pathname]);
  if (auth.state.status !== 'authenticated') return null;
  const { session } = auth.state;
  const permissions = session.workspace?.effective_permissions ?? [];
  const { pathname } = location;
  const isSettingsPage =
    pathname === '/workspace/settings' ||
    (pathname === '/workspace/roles' &&
      permissions.includes('permissions.read'));
  // First-time analytics readers start in setup; returning users open it on purpose.
  const needsSetup =
    preferences?.preferences === null &&
    permissions.includes('analytics.read') &&
    ['/', '/topics'].includes(pathname);
  if (needsSetup)
    return (
      <Navigate
        to="/onboarding"
        replace
        state={{ from: `${pathname}${location.search}` }}
      />
    );
  if (pathname === '/onboarding')
    return <OnboardingPage permissions={permissions} />;
  function handleLogout() {
    setIsSigningOut(true);
    setLogoutError(undefined);
    void auth
      .logout()
      .catch(setLogoutError)
      .finally(() => setIsSigningOut(false));
  }
  const footer = (
    <>
      <HealthStatus />
      <footer className="page-footer flex flex-wrap gap-[12px] justify-between text-muted text-[11px] p-[26px_0_0]">
        BlueskyPulse<span>Bluesky activity analytics</span>
      </footer>
    </>
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <AppNavigation permissions={permissions} />
      <div className="workspace min-w-0">
        <header className="topbar">
          <b className="topbar-title text-ink text-[15px]">
            {pageTitle(pathname)}
          </b>
          <span className="topbar-spacer flex-1" />
          <PipelineStatusPill />
          <Link
            className="btn-ghost sm"
            to="/onboarding"
            state={{ from: `${pathname}${location.search}` }}
          >
            Edit setup
          </Link>
          {permissions.includes('members.invite') && (
            <button
              type="button"
              className="btn btn-sec header-invite"
              onClick={() => setIsInviteOpen(true)}
            >
              Invite user
            </button>
          )}
          <div className="account-actions">
            {permissions.includes('workspace.read') && (
              <NavLink
                className="icon-link"
                to="/workspace/settings"
                aria-label="Workspace settings"
                title="Workspace settings"
              >
                <GearIcon />
              </NavLink>
            )}
            <button
              type="button"
              className="account-chip"
              onClick={() => setIsAccountOpen(true)}
              aria-haspopup="dialog"
              title="Your account"
            >
              <span className="avatar" aria-hidden="true">
                {session.user.email.charAt(0).toUpperCase() || '?'}
              </span>
              <span className="account-name">
                <span>{session.user.email}</span>
                <small>{session.workspace?.role_name}</small>
              </span>
            </button>
            <button
              className="button"
              disabled={isSigningOut}
              onClick={handleLogout}
            >
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </header>
        <main
          ref={main}
          id="main-content"
          className={isSettingsPage ? 'app-main app-main-settings' : 'app-main'}
          tabIndex={-1}
        >
          <div className="app-content">
            <FormFeedback error={logoutError} />
            {preferences?.persistent === false && (
              <p className="notice">
                Browser storage is unavailable. Changes cannot be persisted
                across page reloads.
              </p>
            )}
            <PipelineBanner />
            <InvitationsVersionContext.Provider value={invitationsVersion}>
              <AppContent
                pathname={location.pathname}
                permissions={permissions}
                footer={isSettingsPage ? footer : undefined}
              />
            </InvitationsVersionContext.Provider>
            {isInviteOpen && (
              <InviteUserDialog
                onClose={() => setIsInviteOpen(false)}
                onInvited={() => setInvitationsVersion((value) => value + 1)}
              />
            )}
            {isAccountOpen && (
              <AccountDialog
                user={session.user}
                roleName={session.workspace?.role_name}
                onClose={() => setIsAccountOpen(false)}
              />
            )}
            {!isSettingsPage && footer}
          </div>
        </main>
      </div>
    </div>
  );
}

function GearIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}
