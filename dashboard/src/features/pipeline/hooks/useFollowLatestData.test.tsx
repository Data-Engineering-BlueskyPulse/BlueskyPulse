import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PipelineStatusContext } from './pipeline-context';
import { RETRY_MS, useFollowLatestData } from './useFollowLatestData';
import { pipelineStatus } from '../testing';

type Query = { from: string; to: string; label: string };
const applied: Query = {
  from: '2026-11-10T11:58:00Z',
  to: '2026-11-11T11:58:00Z',
  label: 'ai',
};
const later = '2026-11-11T12:03:00Z';
const source = (to = applied.to, mode = 'live', available = true) => ({
  meta: { source_mode: mode },
  data: { available, defaults: { from: applied.from, to } },
});

afterEach(() => vi.useRealTimers());

function setup(
  patch: Partial<Parameters<typeof useFollowLatestData<Query>>[0]> = {},
) {
  const apply = vi.fn();
  const changeDraft = vi.fn();
  const fetchMeta = vi.fn().mockResolvedValue(source(later));
  let through = '2026-11-11T11:58:00Z';
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PipelineStatusContext.Provider
      value={{
        status: pipelineStatus('healthy', { data_through: through }),
        error: undefined,
        refresh: () => {},
      }}
    >
      {children}
    </PipelineStatusContext.Provider>
  );
  const props = {
    source: source(),
    draft: applied,
    applied,
    isBusy: false,
    fetchMeta,
    changeDraft,
    apply,
    ...patch,
  };
  const view = renderHook(() => useFollowLatestData<Query>(props), { wrapper });
  const settle = async () => {
    // Let the due flag, the meta request and its answer settle.
    for (let step = 0; step < 4; step++) await act(async () => {});
  };
  const advance = async (next: string) => {
    through = next;
    view.rerender();
    await settle();
  };
  return { apply, changeDraft, fetchMeta, advance, settle };
}

it('moves a window that ends at the latest data forward, keeping its span and filters', async () => {
  const { apply, advance } = setup();
  await advance(later);
  expect(apply).toHaveBeenCalledWith({
    from: '2026-11-10T12:03:00Z',
    to: later,
    label: 'ai',
  });
});

it('moves the form with the page so a later Apply does not send the old window back', async () => {
  const draft = { ...applied, label: 'edited' };
  const { changeDraft, advance } = setup({ draft });
  await advance(later);
  expect(changeDraft).toHaveBeenCalledWith({
    from: '2026-11-10T12:03:00Z',
    to: later,
    label: 'edited',
  });
});

it('keeps a window the viewer edited in the form but has not applied', async () => {
  const draft = { ...applied, from: '2026-11-01T00:00:00Z' };
  const { apply, changeDraft, advance } = setup({ draft });
  await advance(later);
  expect(apply).toHaveBeenCalled();
  expect(changeDraft).not.toHaveBeenCalled();
});

it('does nothing on the first reading or when the stored data did not move', async () => {
  const { apply, fetchMeta, advance } = setup();
  await advance('2026-11-11T11:58:00Z');
  expect(fetchMeta).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
});

it('leaves a window the viewer moved, fixture data, busy pages and unavailable sources alone', async () => {
  for (const patch of [
    { applied: { ...applied, to: '2026-11-10T00:00:00Z' } },
    { source: source(applied.to, 'fixture') },
    { source: source(applied.to, 'live', false) },
    { isBusy: true },
    { applied: null },
  ]) {
    const { apply, advance } = setup(patch);
    await advance(later);
    expect(apply).not.toHaveBeenCalled();
  }
});

it('survives a failing meta request', async () => {
  const { apply, fetchMeta, advance } = setup();
  fetchMeta.mockRejectedValue(new Error('offline'));
  await advance(later);
  expect(apply).not.toHaveBeenCalled();
});

it('asks again when the source metadata has not caught up with the status yet', async () => {
  vi.useFakeTimers();
  const { apply, fetchMeta, advance, settle } = setup();
  fetchMeta
    .mockResolvedValueOnce(source(applied.to))
    .mockResolvedValue(source(later));
  await advance(later);
  expect(fetchMeta).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(RETRY_MS));
  await settle();
  expect(fetchMeta).toHaveBeenCalledTimes(2);
  expect(apply).toHaveBeenCalledTimes(1);
});

it('gives up after a few retries until the next report', async () => {
  vi.useFakeTimers();
  const { apply, fetchMeta, advance, settle } = setup();
  fetchMeta.mockResolvedValue(source(applied.to));
  await advance(later);
  for (let round = 0; round < 8; round++) {
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MS));
    await settle();
  }
  expect(fetchMeta).toHaveBeenCalledTimes(5);
  expect(apply).not.toHaveBeenCalled();
});
