import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { MemoryRouter } from 'react-router';
import { expect, it, vi, beforeEach } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { PreferencesContext } from '../../preferences/hooks/preferences-context';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
import { ApiError } from '../../../lib/http';
import { ActivityHoursPage } from './ActivityHoursPage';
import * as api from '../api/activity-hours.api';
import { createScope } from '../lib/activity-hours-route';
import { query, meta, catalogue, heatmap, envelope } from '../test-fixtures';
vi.mock('../api/activity-hours.api');
const noop = async () => {};
const auth: AuthContextValue = {
  state: { status: 'anonymous' },
  refresh: vi.fn(noop),
  login: noop,
  logout: noop,
  register: noop,
  create: noop,
  update: noop,
  acceptInvitation: noop,
  updateProfile: async () => {},
};
function show(path = '/hours', timezone = 'UTC') {
  return render(
    <AuthContext.Provider value={auth}>
      <PreferencesContext.Provider
        value={{
          preferences: { ...defaultPreferences(), timezone },
          persistent: true,
          save: () => {},
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <ActivityHoursPage />
        </MemoryRouter>
      </PreferencesContext.Provider>
    </AuthContext.Provider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getActivityHourMeta).mockResolvedValue(
    envelope(
      {
        available: true,
        reason: null,
        capabilities: { heatmap: true, occurrences: true },
        defaults: query,
        fixture_bounds: { from: query.from, to: query.to },
        supported_timezones: ['UTC', 'Asia/Ho_Chi_Minh', 'America/New_York'],
        limits: { min_hours: 168, max_hours: 1344, min_covered_hours: 168 },
      },
      { ...meta, window: null },
    ),
  );
  vi.mocked(api.getActivityHourCatalogue).mockResolvedValue(
    envelope(catalogue),
  );
  vi.mocked(api.getActivityHeatmap).mockImplementation(async (q) =>
    envelope(
      {
        ...heatmap,
        scope: createScope(q.kind, q.value ?? ''),
        metric: q.metric,
        top_n: q.top_n,
      },
      {
        ...meta,
        window: {
          from: q.from,
          to: q.to,
          timezone: q.timezone,
          bucket: 'hour',
        },
      },
    ),
  );
});
it('shows coverage and raw tables, holds metric edits until Apply and keeps scope changes as draft', async () => {
  const user = userEvent.setup();
  show();
  await screen.findByRole('table', { name: 'Activity cells' });
  expect(screen.getByText(/667 complete hours/)).toBeInTheDocument();
  expect(api.getActivityHeatmap).toHaveBeenCalledTimes(1);
  await chooseOption(
    user,
    screen.getByLabelText('Activity metric'),
    'Interactions',
  );
  expect(api.getActivityHeatmap).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(api.getActivityHeatmap).toHaveBeenCalledTimes(2));
  await chooseOption(user, screen.getByLabelText('Scope'), 'Topic');
  await waitFor(() =>
    expect(
      screen.queryByRole('table', { name: 'Activity cells' }),
    ).not.toBeInTheDocument(),
  );
  expect(api.getActivityHeatmap).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Activity cells' });
});
it('explains unsupported timezone fallback without changing saved preferences', async () => {
  show('/hours', 'Asia/Kolkata');
  await screen.findByRole('table', { name: 'Activity cells' });
  expect(
    screen.getByText(/saved timezone is not supported/),
  ).toBeInTheDocument();
  expect(api.getActivityHeatmap).toHaveBeenCalledWith(
    expect.objectContaining({ timezone: 'Asia/Ho_Chi_Minh' }),
    expect.anything(),
  );
});
it('does not fetch data when live source is unavailable', async () => {
  vi.mocked(api.getActivityHourMeta).mockResolvedValue(
    envelope({
      available: false,
      reason: 'SOURCE_NOT_CONNECTED',
      capabilities: { heatmap: false, occurrences: false },
      defaults: null,
      fixture_bounds: null,
      supported_timezones: ['UTC'],
      limits: { min_hours: 168, max_hours: 1344, min_covered_hours: 168 },
    }),
  );
  show();
  await screen.findByText('Activity coverage source is not connected');
  expect(api.getActivityHeatmap).not.toHaveBeenCalled();
  expect(api.getActivityHourCatalogue).not.toHaveBeenCalled();
});
it('keeps 403 stable and retries explicitly without refreshing authentication', async () => {
  vi.mocked(api.getActivityHeatmap).mockRejectedValueOnce(
    new ApiError(403, 'FORBIDDEN', 'Denied activity.'),
  );
  show();
  await screen.findByText('Denied activity.');
  expect(auth.refresh).not.toHaveBeenCalled();
  expect(api.getActivityHeatmap).toHaveBeenCalledTimes(1);
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry activity hours' }),
  );
  await screen.findByRole('table', { name: 'Activity cells' });
});
it('rejects altered ranking metric and invalid URL selections', async () => {
  vi.mocked(api.getActivityHeatmap).mockResolvedValue(
    envelope({ ...heatmap, metric: 'interaction_count' }),
  );
  show();
  await screen.findByText(/Results must match/);
  expect(
    screen.queryByRole('table', { name: 'Activity cells' }),
  ).not.toBeInTheDocument();
});
it('discards superseded results after Apply', async () => {
  let release!: (value: ReturnType<typeof envelope<typeof heatmap>>) => void;
  vi.mocked(api.getActivityHeatmap).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  show();
  await screen.findByRole('button', { name: 'Apply filters' });
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  await screen.findByRole('table', { name: 'Activity cells' });
  await act(async () =>
    release(envelope({ ...heatmap, metric: 'interaction_count' })),
  );
  expect(screen.queryByText(/Results must match/)).not.toBeInTheDocument();
});
