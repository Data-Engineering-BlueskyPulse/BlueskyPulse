import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../../../lib/http';
import { PipelineStatusContext } from '../hooks/pipeline-context';
import { component, pipelineStatus } from '../testing';
import type { PipelineStatus } from '../types/pipeline.types';
import { PipelineStatusPage } from './PipelineStatusPage';

vi.mock('../api/collector-jobs.api', () => ({
  listCollectorJobs: vi.fn().mockResolvedValue([]),
}));

function show(
  status: PipelineStatus | null,
  error?: unknown,
  refresh = vi.fn(),
) {
  render(
    <PipelineStatusContext.Provider value={{ status, error, refresh }}>
      <PipelineStatusPage
        permissions={['analytics.read', 'workspace.update']}
      />
    </PipelineStatusContext.Provider>,
  );
  return refresh;
}

it('lists every stage with its state, last batch and last error', () => {
  show(
    pipelineStatus('stopped', {
      components: [
        component('collector'),
        component('processing-source', 'healthy', {
          details: {
            last_batch_id: 12,
            last_batch_rows: 40,
            dropped_since_start: 0,
          },
        }),
        component('processing-sink', 'stopped', {
          reason: 'FAILED',
          message: 'The stream stopped with an error.',
          details: {
            last_error: 'RuntimeError: code 252',
            dropped_since_start: 3,
          },
        }),
        component('data', 'unknown', {
          last_seen_at: null,
          reason: 'SOURCE_NOT_CONNECTED',
          message: 'ClickHouse is not connected.',
        }),
      ],
    }),
  );
  const table = screen.getByRole('table', { name: 'Pipeline stages' });
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(4);
  expect(
    within(rows[1]).getByText(/Last batch 12 \(40 posts stored\)/),
  ).toBeVisible();
  const sink = rows[2];
  expect(within(sink).getByRole('rowheader')).toHaveTextContent(
    'Processing · interactions',
  );
  expect(within(sink).getByText('Stopped')).toBeVisible();
  expect(
    within(sink).getByText('Last error: RuntimeError: code 252'),
  ).toBeVisible();
  expect(
    within(sink).getByText('3 records dropped since this run started.'),
  ).toBeVisible();
  expect(within(rows[3]).getByText('—')).toBeVisible();
});

it('shows loading, then a retryable error', async () => {
  show(null);
  expect(screen.getByText('Loading pipeline status…')).toBeVisible();
});

it('offers a retry when the status cannot be loaded', async () => {
  const refresh = show(
    null,
    new ApiError(0, 'NETWORK_ERROR', 'Unable to connect. Please try again.'),
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to connect');
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refresh).toHaveBeenCalled();
});
