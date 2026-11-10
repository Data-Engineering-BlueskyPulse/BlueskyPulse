import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { ViewingPreferencesProvider } from '../components/ViewingPreferencesProvider';
import { OnboardingPage } from './OnboardingPage';
import {
  defaultPreferences,
  loadPreferences,
  preferencesKey,
  savePreferences,
} from '../lib/preferences-storage';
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

function mockCatalogues({ languages = true } = {}) {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/analytics/meta'))
        return json({
          data: { available: true, capabilities: { br1: true } },
          meta: { source_mode: 'fixture' },
        });
      if (url.includes('/analytics/br1/labels'))
        return json({
          data: {
            labels: Array.from({ length: 6 }, (_, index) => ({
              id: `topic-${index}`,
              name: `Topic ${index}`,
            })),
          },
        });
      if (url.endsWith('/analytics/languages/meta'))
        return json({ data: { available: languages } });
      if (url.endsWith('/analytics/languages/catalogue'))
        return json({
          data: {
            languages: [
              { code: 'en', name: 'English' },
              { code: 'vi', name: 'Vietnamese' },
              { code: 'unknown', name: 'Unknown' },
            ],
            topics: [],
          },
        });
      return json({});
    }),
  );
}

function showSetup() {
  return render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <AuthContext.Provider value={auth}>
        <ViewingPreferencesProvider userId="u" workspaceId="w">
          <Routes>
            <Route
              path="/onboarding"
              element={<OnboardingPage permissions={['analytics.read']} />}
            />
            <Route path="/" element={<h1>Overview route</h1>} />
          </Routes>
        </ViewingPreferencesProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const next = () =>
  userEvent.click(screen.getByRole('button', { name: 'Continue' }));

it('requires a goal, keeps the draft across Back and saves once on Finish', async () => {
  mockCatalogues();
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  showSetup();
  const step = await screen.findByRole('heading', {
    name: 'What will you use BlueskyPulse for?',
  });
  expect(step).toBeVisible();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  expect(screen.getByText('Choose a goal to continue.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /^Research/ }));
  await next();

  await screen.findByText('Demo topic catalogue');
  for (let index = 0; index < 5; index++)
    await userEvent.click(
      screen.getByRole('button', { name: `Topic ${index}` }),
    );
  expect(screen.getByRole('button', { name: 'Topic 5' })).toBeDisabled();
  expect(screen.getByText('Selected 5/5')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Remove Topic 4' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('button', { name: /^Research/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await next();
  expect(screen.getByText('Selected 4/5')).toBeVisible();
  await next();

  await userEvent.click(
    await screen.findByRole('button', { name: 'Vietnamese' }),
  );
  expect(screen.queryByRole('button', { name: 'Unknown' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'UTC' }));
  await next();

  expect(
    screen.getByRole('heading', { name: 'Review your setup' }),
  ).toHaveFocus();
  expect(screen.getByText('Vietnamese')).toBeVisible();
  expect(setItem).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Create dashboard' }),
  );

  expect(
    await screen.findByRole('heading', { name: 'Viewing preferences saved' }),
  ).toBeVisible();
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(loadPreferences('u', 'w').preferences).toEqual({
    ...defaultPreferences(),
    onboarding_status: 'completed',
    goal: 'research',
    selected_analytics_topic_ids: ['topic-0', 'topic-1', 'topic-2', 'topic-3'],
    preferred_languages: ['vi'],
    timezone: 'UTC',
  });
  expect(screen.queryByText(/collection started|processing complete/i)).toBe(
    null,
  );
  await userEvent.click(screen.getByRole('link', { name: 'Open Overview' }));
  expect(
    await screen.findByRole('heading', { name: 'Overview route' }),
  ).toBeVisible();
});

it('edits from review, blocks an invalid timezone and keeps typed languages as a fallback', async () => {
  mockCatalogues({ languages: false });
  showSetup();
  await userEvent.click(
    await screen.findByRole('button', { name: /^General exploration/ }),
  );
  await next();
  await next();
  await userEvent.type(
    screen.getByLabelText('Preferred content languages'),
    'en, ja',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Other' }));
  const timezone = screen.getByLabelText('IANA timezone');
  await userEvent.clear(timezone);
  await userEvent.type(timezone, '+07:00');
  await next();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'supported IANA timezone',
  );
  await userEvent.clear(timezone);
  await userEvent.type(timezone, 'Europe/Berlin');
  await next();

  const review = screen.getByRole('heading', { name: 'Review your setup' });
  expect(review).toBeVisible();
  expect(screen.getByText('Dashboard defaults')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Edit goal' }));
  await userEvent.click(
    screen.getByRole('button', { name: /^Content and community/ }),
  );
  await next();
  await next();
  await next();
  const goalRow = screen
    .getByRole('button', { name: 'Edit goal' })
    .closest('.rrow') as HTMLElement;
  expect(within(goalRow).getByText('Content and community')).toBeVisible();
  expect(screen.getByText('en, ja')).toBeVisible();
  expect(screen.getByText('Europe/Berlin')).toBeVisible();
});

it('skips a first run with defaults but cancels a returning edit without writing', async () => {
  mockCatalogues();
  const view = showSetup();
  await userEvent.click(
    await screen.findByRole('button', { name: 'Skip setup' }),
  );
  await screen.findByRole('heading', { name: 'Overview route' });
  expect(loadPreferences('u', 'w').preferences?.onboarding_status).toBe(
    'skipped',
  );
  view.unmount();

  savePreferences('u', 'w', {
    ...defaultPreferences(),
    onboarding_status: 'completed',
    goal: 'content_community',
  });
  const before = localStorage.getItem(preferencesKey('u', 'w'));
  showSetup();
  await userEvent.click(
    await screen.findByRole('button', { name: /^Research/ }),
  );
  expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: 'Overview route' });
  expect(localStorage.getItem(preferencesKey('u', 'w'))).toBe(before);
});
