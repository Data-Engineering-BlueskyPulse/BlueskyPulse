import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useOverviewFilters } from './useOverviewFilters';
import { context, topicSource } from '../test-fixtures';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
it('applies initial defaults once and retains drafts/context on source retry', async () => {
  const onApply = vi.fn(),
    onParameters = vi.fn();
  const options = {
    topicSource,
    preferences: defaultPreferences(),
    parameters: new URLSearchParams(),
    onParameters,
    onApply,
    workspaceId: 'ws',
  };
  const { result, rerender } = renderHook(
    ({ source }) => useOverviewFilters({ ...options, topicSource: source }),
    { initialProps: { source: topicSource } },
  );
  await waitFor(() => expect(onApply).toHaveBeenCalledOnce());
  act(() =>
    result.current.changeDraft({
      ...result.current.draft!,
      activeTopic: 'news',
      topics: ['tech', 'news'],
    }),
  );
  rerender({ source: { ...topicSource } });
  expect(result.current.draft?.activeTopic).toBe('news');
  expect(onApply).toHaveBeenCalledOnce();
  act(() => result.current.apply());
  expect(onApply).toHaveBeenCalledTimes(2);
  expect(onApply.mock.calls[1][0]).toMatchObject({
    origin: 'apply',
    activeTopic: 'news',
  });
  expect(onParameters).toHaveBeenCalledOnce();
});
it('does not apply explicit bad URL defaults, and history replaces the applied context', async () => {
  const onApply = vi.fn();
  const { result, rerender } = renderHook(
    ({ parameters }) =>
      useOverviewFilters({
        topicSource,
        preferences: defaultPreferences(),
        parameters,
        onParameters: () => {},
        onApply,
        workspaceId: 'ws',
      }),
    { initialProps: { parameters: new URLSearchParams('topics=missing') } },
  );
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(onApply).toHaveBeenLastCalledWith(null);
  onApply.mockClear();
  expect(result.current.draft).not.toBeNull();
  rerender({ parameters: new URLSearchParams('topics=news') });
  await waitFor(() => expect(onApply).toHaveBeenCalledOnce());
  expect(onApply.mock.calls[0][0]).toMatchObject({
    topics: ['news'],
    origin: 'history',
  });
});
it('keeps fixture fixed and rejects relative live window selection on demo source', async () => {
  const onApply = vi.fn();
  const { result } = renderHook(() =>
    useOverviewFilters({
      topicSource,
      preferences: defaultPreferences(),
      parameters: new URLSearchParams(),
      onParameters: () => {},
      onApply,
      workspaceId: 'ws',
    }),
  );
  await waitFor(() => expect(result.current.draft).not.toBeNull());
  expect(result.current.draft?.to).toBe(context.to);
  act(() =>
    result.current.changeDraft({ ...result.current.draft!, range: 'last24h' }),
  );
  act(() => result.current.apply());
  expect(result.current.error).toBeTruthy();
  expect(onApply).toHaveBeenCalledOnce();
});
