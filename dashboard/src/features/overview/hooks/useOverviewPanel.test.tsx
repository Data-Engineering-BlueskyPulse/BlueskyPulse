import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useOverviewPanel } from './useOverviewPanel';
import { context, topicSource, envelope, series, meta } from '../test-fixtures';
import type {
  OverviewContext,
  OverviewProvider,
  TopicOptions,
  TopicSummary,
} from '../types/overview.types';
const options = { workspaceId: 'ws', onUnauthorized: async () => {} };
function provider(): OverviewProvider<TopicOptions, TopicSummary> {
  return {
    id: 'test',
    loadSource: vi.fn(async () => topicSource),
    unsupported: () => null,
    loadData: vi.fn(async (ctx) =>
      envelope(
        series(ctx),
        meta('br1-demo-v1', {
          from: ctx.from,
          to: ctx.to,
          timezone: ctx.timezone,
          bucket: 'hour',
        }),
      ),
    ),
  };
}
it('loads sources once, isolates retries and ignores obsolete results', async () => {
  const source = provider();
  let release!: (value: Awaited<ReturnType<typeof source.loadData>>) => void;
  vi.mocked(source.loadData).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const { result, rerender } = renderHook(
    ({ ctx }: { ctx: OverviewContext }) =>
      useOverviewPanel(source, ctx, options),
    { initialProps: { ctx: context } },
  );
  await waitFor(() => expect(source.loadData).toHaveBeenCalledTimes(1));
  rerender({ ctx: { ...context, generation: 2, origin: 'apply' } });
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  await act(async () => release(envelope(series(), meta('wrong'))));
  expect(result.current.state.status).toBe('ready');
  expect(source.loadSource).toHaveBeenCalledTimes(1);
  act(() => result.current.retry());
  await waitFor(() => expect(source.loadData).toHaveBeenCalledTimes(3));
});
it('latches errors across automatic ticks and releases only explicit retry or Apply', async () => {
  const source = provider();
  vi.mocked(source.loadData).mockRejectedValueOnce(new Error('Paused failure'));
  const { result, rerender } = renderHook(
    ({ ctx }: { ctx: OverviewContext }) =>
      useOverviewPanel(source, ctx, options),
    { initialProps: { ctx: context } },
  );
  await waitFor(() => expect(result.current.state.status).toBe('error'));
  rerender({ ctx: { ...context, generation: 2, origin: 'refresh' } });
  await waitFor(() => expect(result.current.state.status).toBe('error'));
  expect(source.loadData).toHaveBeenCalledTimes(1);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  expect(source.loadData).toHaveBeenCalledTimes(2);
});
it('skips incompatible bounds and does not accept another workspace source', async () => {
  const source = provider();
  const { result, rerender } = renderHook(
    ({ ctx }: { ctx: OverviewContext }) =>
      useOverviewPanel(source, ctx, options),
    { initialProps: { ctx: { ...context, from: '2026-10-01T00:00:00Z' } } },
  );
  await waitFor(() =>
    expect(result.current.state.status).toBe('unsupportedSelection'),
  );
  expect(source.loadData).not.toHaveBeenCalled();
  vi.mocked(source.loadSource).mockResolvedValue({
    ...topicSource,
    meta: { ...topicSource.meta, workspace_id: 'other' },
  });
  act(() => result.current.retrySource());
  await waitFor(() => expect(result.current.state.status).toBe('error'));
  rerender({ ctx: context });
  expect(source.loadData).not.toHaveBeenCalled();
  vi.mocked(source.loadSource).mockResolvedValue(topicSource);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  expect(source.loadSource).toHaveBeenCalledTimes(3);
});

it('rejects a provider mode different from the applied context as a source error', async () => {
  const source = provider();
  vi.mocked(source.loadSource).mockResolvedValue({
    ...topicSource,
    meta: { ...topicSource.meta, source_mode: 'live' },
  });
  const { result } = renderHook(() =>
    useOverviewPanel(source, context, options),
  );
  await waitFor(() => expect(result.current.state.status).toBe('error'));
  expect(source.loadData).not.toHaveBeenCalled();
});
