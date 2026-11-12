import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { ViewingPreferencesProvider } from '../components/ViewingPreferencesProvider';
import { ViewingPreferencesPage } from './ViewingPreferencesPage';
import { loadPreferences } from '../lib/preferences-storage';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
const action = async () => {};
const auth: AuthContextValue = {
  state: { status: 'anonymous' },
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

function showPreferences() {
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <ViewingPreferencesProvider userId="u" workspaceId="w">
          <ViewingPreferencesPage permissions={['analytics.read']} />
        </ViewingPreferencesProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

it('can save preferences or skip when the shared source is unavailable', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ data: { available: false } })),
    );
  vi.stubGlobal('fetch', fetch);
  showPreferences();
  await screen.findByText(
    'The shared analytics source is not connected yet. You can still save your viewing preferences.',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(loadPreferences('u', 'w').preferences?.onboarding_status).toBe(
    'completed',
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps invalid timezone input from being saved', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { available: false } })),
      ),
  );
  showPreferences();
  await userEvent.clear(screen.getByLabelText('Display timezone'));
  await userEvent.type(screen.getByLabelText('Display timezone'), '+07:00');
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Choose a supported IANA timezone',
  );
  expect(loadPreferences('u', 'w').preferences).toBeNull();
});

it('saves a session choice with an honest warning when storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { available: false } })),
      ),
  );
  showPreferences();
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Preferences are saved for this session only',
  );
});

it('loads a shared demo catalogue and limits topic selection to five', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.endsWith('/meta')
              ? {
                  data: { available: true, capabilities: { br1: true } },
                  meta: { source_mode: 'fixture' },
                }
              : {
                  data: {
                    labels: Array.from({ length: 6 }, (_, index) => ({
                      id: `topic-${index}`,
                      name: `Topic ${index}`,
                    })),
                  },
                },
          ),
        ),
    ),
  );
  showPreferences();
  await screen.findByText('Demo topic catalogue');
  for (let index = 0; index < 5; index++)
    await userEvent.click(screen.getByLabelText(`Topic ${index}`));
  expect(screen.getByLabelText('Topic 5')).toBeDisabled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(
    loadPreferences('u', 'w').preferences?.selected_analytics_topic_ids,
  ).toHaveLength(5);
});

it('does not request analytics data without analytics permission', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(
    <AuthContext.Provider value={auth}>
      <ViewingPreferencesProvider userId="u" workspaceId="w">
        <ViewingPreferencesPage permissions={[]} />
      </ViewingPreferencesProvider>
    </AuthContext.Provider>,
    { wrapper: MemoryRouter },
  );
  await screen.findByText(
    'Your account cannot access analytics topics. Other viewing preferences are available.',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('resets visible fields and subsequent saved preferences to defaults', async () => {
  const { defaultPreferences, savePreferences } = await import(
    '../lib/preferences-storage'
  );
  savePreferences('u', 'w', {
    ...defaultPreferences(),
    goal: 'research',
    timezone: 'UTC',
    preferred_languages: ['vi'],
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { available: false } })),
      ),
  );
  showPreferences();
  await userEvent.click(
    screen.getByRole('button', { name: 'Reset to defaults' }),
  );
  expect(
    screen.getByRole('combobox', { name: /Viewing goal/ }),
  ).toHaveTextContent('General exploration');
  expect(screen.getByLabelText('Display timezone')).toHaveValue(
    'Asia/Ho_Chi_Minh',
  );
  expect(screen.getByLabelText('Preferred content languages')).toHaveValue('');
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(loadPreferences('u', 'w').preferences).toEqual({
    ...defaultPreferences(),
    onboarding_status: 'completed',
  });
});

it('clears saved feedback when the current form has unsaved edits', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { available: false } })),
      ),
  );
  showPreferences();
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(screen.getByRole('status')).toHaveTextContent('Preferences saved.');
  await userEvent.clear(screen.getByLabelText('Display timezone'));
  await userEvent.type(screen.getByLabelText('Display timezone'), 'UTC');
  expect(screen.queryByText('Preferences saved.')).not.toBeInTheDocument();
  expect(loadPreferences('u', 'w').preferences?.timezone).toBe(
    'Asia/Ho_Chi_Minh',
  );
});

it('keeps a forbidden catalogue error stable without refreshing authentication', async () => {
  const refresh = vi.fn(action);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'FORBIDDEN',
          message: 'Catalogue access denied.',
        }),
        { status: 403 },
      ),
    ),
  );
  render(
    <AuthContext.Provider value={{ ...auth, refresh }}>
      <ViewingPreferencesProvider userId="u" workspaceId="w">
        <ViewingPreferencesPage permissions={['analytics.read']} />
      </ViewingPreferencesProvider>
    </AuthContext.Provider>,
    { wrapper: MemoryRouter },
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Catalogue access denied.',
  );
  expect(refresh).not.toHaveBeenCalled();
  await userEvent.clear(screen.getByLabelText('Display timezone'));
  await userEvent.type(screen.getByLabelText('Display timezone'), 'UTC');
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(loadPreferences('u', 'w').preferences?.timezone).toBe('UTC');
});

it('does not claim blocked-storage changes are saved before saving or after editing', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { available: false } })),
      ),
  );
  showPreferences();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'Save preferences' }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Preferences are saved for this session only',
  );
  await userEvent.clear(screen.getByLabelText('Display timezone'));
  await userEvent.type(screen.getByLabelText('Display timezone'), 'UTC');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
