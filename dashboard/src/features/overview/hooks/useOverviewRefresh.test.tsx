import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useOverviewRefresh } from './useOverviewRefresh';
import { context, topicSource } from '../test-fixtures';
const source = {
  ...topicSource,
  meta: { ...topicSource.meta, source_mode: 'live' as const },
};
const liveContext = {
  ...context,
  sourceMode: 'live' as const,
  range: 'last24h' as const,
};
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it('does not schedule for fixture, custom, unavailable, unchecked or no healthy panels', () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  for (const patch of [
    { context },
    { context: { ...liveContext, range: 'custom' as const } },
    { enabled: false },
    { hasRefreshablePanels: false },
    { source: null },
  ]) {
    const view = renderHook(() =>
      useOverviewRefresh({
        context: liveContext,
        source,
        enabled: true,
        isRefreshing: false,
        hasRefreshablePanels: true,
        onRefresh: refresh,
        ...patch,
      }),
    );
    act(() => vi.advanceTimersByTime(120000));
    view.unmount();
  }
  expect(refresh).not.toHaveBeenCalled();
});
it('waits for busy generations then emits one overdue tick, and cleans up', () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const { rerender, unmount } = renderHook(
    ({ busy }) =>
      useOverviewRefresh({
        context: liveContext,
        source,
        enabled: true,
        isRefreshing: busy,
        hasRefreshablePanels: true,
        onRefresh: refresh,
      }),
    { initialProps: { busy: true } },
  );
  act(() => vi.advanceTimersByTime(61000));
  expect(refresh).not.toHaveBeenCalled();
  rerender({ busy: false });
  act(() => vi.advanceTimersByTime(1));
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender({ busy: true });
  rerender({ busy: false });
  act(() => vi.advanceTimersByTime(120000));
  expect(refresh).toHaveBeenCalledTimes(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it('pauses hidden pages and refreshes only once on overdue visibility return', () => {
  vi.useFakeTimers();
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  const refresh = vi.fn();
  renderHook(() =>
    useOverviewRefresh({
      context: liveContext,
      source,
      enabled: true,
      isRefreshing: false,
      hasRefreshablePanels: true,
      onRefresh: refresh,
    }),
  );
  act(() => vi.advanceTimersByTime(61000));
  expect(refresh).not.toHaveBeenCalled();
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  act(() => vi.advanceTimersByTime(1));
  expect(refresh).toHaveBeenCalledTimes(1);
});
