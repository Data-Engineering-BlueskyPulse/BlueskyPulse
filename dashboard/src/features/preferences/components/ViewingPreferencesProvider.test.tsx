import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { ViewingPreferencesProvider } from './ViewingPreferencesProvider';
import { PreferencesMemoryProvider } from './PreferencesMemoryProvider';
import { useViewingPreferences } from '../hooks/preferences-context';
import {
  defaultPreferences,
  savePreferences,
} from '../lib/preferences-storage';

const action = async () => {};
const auth: AuthContextValue = {
  state: {
    status: 'authenticated',
    session: {
      user: { id: 'u', email: 'u@example.com', display_name: 'User' },
      workspace: {
        id: 'w',
        role: 'ADMIN',
        role_id: 'role',
        role_name: 'Admin',
        effective_permissions: ['analytics.read'],
      },
    },
    workspace: null,
  },
  refresh: action,
  login: action,
  logout: action,
  register: action,
  create: action,
  update: action,
  acceptInvitation: action,
  updateProfile: async () => {},
};
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function Probe() {
  const preferences = useViewingPreferences();
  return (
    <>
      <p>{preferences?.preferences?.timezone ?? 'No preference'}</p>
      <button
        onClick={() =>
          preferences?.save({ ...defaultPreferences(), timezone: 'UTC' })
        }
      >
        Save UTC
      </button>
    </>
  );
}

it.each([false, true])(
  'retains the newest session choices across refresh and clears fallback on logout (preexisting storage: %s)',
  async (hasPersistedChoice) => {
    if (hasPersistedChoice) savePreferences('u', 'w', defaultPreferences());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const tree = (context: AuthContextValue, showPreferences: boolean) => (
      <AuthContext.Provider value={context}>
        <PreferencesMemoryProvider>
          {showPreferences && (
            <ViewingPreferencesProvider userId="u" workspaceId="w">
              <Probe />
            </ViewingPreferencesProvider>
          )}
        </PreferencesMemoryProvider>
      </AuthContext.Provider>
    );
    const view = render(tree(auth, true));
    await userEvent.click(screen.getByRole('button', { name: 'Save UTC' }));
    expect(screen.getByText('UTC')).toBeVisible();
    view.rerender(tree({ ...auth, state: { status: 'loading' } }, false));
    view.rerender(tree(auth, true));
    expect(screen.getByText('UTC')).toBeVisible();
    view.rerender(tree({ ...auth, state: { status: 'anonymous' } }, false));
    view.rerender(tree(auth, true));
    expect(
      screen.getByText(
        hasPersistedChoice ? 'Asia/Ho_Chi_Minh' : 'No preference',
      ),
    ).toBeVisible();
  },
);
