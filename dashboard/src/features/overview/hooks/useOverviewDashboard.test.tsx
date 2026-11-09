import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useOverviewDashboard } from './useOverviewDashboard';
import { installOverviewFetch } from '../test-fixtures';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
const noop = async () => {};
const parameters = new URLSearchParams();
const onParameters = () => {};
it('lets working panels settle when another source fails', async () => {
  const fetch = installOverviewFetch(),
    normal = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) =>
    String(args[0]).endsWith('/posts/meta')
      ? new Response(
          JSON.stringify({ message: 'Posts offline', code: 'OFFLINE' }),
          { status: 503 },
        )
      : normal(...args),
  );
  const { result } = renderHook(() =>
    useOverviewDashboard({
      workspaceId: 'ws',
      preferences: defaultPreferences(),
      parameters,
      onParameters,
      refreshAuth: noop,
    }),
  );
  await waitFor(() => expect(result.current.topics.state.status).toBe('ready'));
  await waitFor(() =>
    expect(result.current.authors.state.status).toBe('ready'),
  );
  expect(result.current.posts.state.status).toBe('error');
});
it('coalesces simultaneous unauthorized responses into one auth refresh', async () => {
  installOverviewFetch().mockImplementation(
    async () =>
      new Response(
        JSON.stringify({ message: 'Sign in', code: 'UNAUTHENTICATED' }),
        { status: 401 },
      ),
  );
  const refreshAuth = vi.fn(async () => {});
  const { result } = renderHook(() =>
    useOverviewDashboard({
      workspaceId: 'ws',
      preferences: defaultPreferences(),
      parameters,
      onParameters,
      refreshAuth,
    }),
  );
  await waitFor(() =>
    expect(result.current.authors.state.status).toBe('error'),
  );
  expect(refreshAuth).toHaveBeenCalledOnce();
});
