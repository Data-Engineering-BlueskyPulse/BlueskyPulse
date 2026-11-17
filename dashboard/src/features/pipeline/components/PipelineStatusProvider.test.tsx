import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../components/shared/toast-context';
import { usePipelineStatus } from '../hooks/pipeline-context';
import { pipelineStatus } from '../testing';
import { PipelineStatusProvider } from './PipelineStatusProvider';

const getPipelineStatus = vi.fn();
vi.mock('../api/pipeline.api', () => ({
  getPipelineStatus: (signal: AbortSignal) => getPipelineStatus(signal),
}));

const toast = { success: vi.fn(), error: vi.fn() };

function Probe() {
  const { status, error } = usePipelineStatus();
  return (
    <p>
      {status?.overall ?? 'none'}
      {error !== undefined && ' failed'}
    </p>
  );
}

function view(enabled = true) {
  return render(
    <ToastContext.Provider value={toast}>
      <PipelineStatusProvider enabled={enabled} pollMs={1000}>
        <Probe />
      </PipelineStatusProvider>
    </ToastContext.Provider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  getPipelineStatus.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
});

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

it('polls on an interval and stays quiet about the first reading', async () => {
  getPipelineStatus.mockResolvedValue(pipelineStatus('stopped'));
  view();
  await tick(0);
  expect(screen.getByText('stopped')).toBeVisible();
  await tick(3000);
  expect(getPipelineStatus.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(toast.error).not.toHaveBeenCalled();
});

it('does not poll without permission', async () => {
  view(false);
  await tick(3000);
  expect(getPipelineStatus).not.toHaveBeenCalled();
});

it('toasts a change for the worse once, and the way back to healthy', async () => {
  getPipelineStatus.mockResolvedValue(pipelineStatus('healthy'));
  view();
  await tick(0);
  getPipelineStatus.mockResolvedValue(
    pipelineStatus('stopped', {
      components: [
        {
          id: 'processing-sink',
          status: 'stopped',
          last_seen_at: null,
          reason: 'FAILED',
          message: 'The stream stopped with an error.',
          details: {},
        },
      ],
    }),
  );
  await tick(1000);
  await tick(1000);
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(
    'Pipeline stopped: The stream stopped with an error.',
  );
  getPipelineStatus.mockResolvedValue(pipelineStatus('healthy'));
  await tick(1000);
  expect(toast.success).not.toHaveBeenCalled();
  await tick(1000);
  expect(toast.success).toHaveBeenCalledWith('The pipeline is healthy again.');
});

it('keeps the last answer when a request fails', async () => {
  getPipelineStatus.mockResolvedValue(pipelineStatus('healthy'));
  view();
  await tick(0);
  getPipelineStatus.mockRejectedValue(new Error('offline'));
  await tick(1000);
  expect(screen.getByText('healthy failed')).toBeVisible();
  expect(toast.error).not.toHaveBeenCalled();
});

it('pauses while the tab is hidden and polls again when it returns', async () => {
  getPipelineStatus.mockResolvedValue(pipelineStatus('healthy'));
  view();
  await tick(0);
  const before = getPipelineStatus.mock.calls.length;
  Object.defineProperty(document, 'visibilityState', {
    value: 'hidden',
    configurable: true,
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await tick(5000);
  expect(getPipelineStatus.mock.calls.length).toBe(before);
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await tick(0);
  expect(getPipelineStatus.mock.calls.length).toBeGreaterThan(before);
});
