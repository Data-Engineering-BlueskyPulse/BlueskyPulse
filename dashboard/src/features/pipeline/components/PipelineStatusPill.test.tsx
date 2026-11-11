import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { PipelineStatusContext } from '../hooks/pipeline-context';
import type { PipelineStatus } from '../types/pipeline.types';
import { pipelineStatus } from '../testing';
import { PipelineBanner } from './PipelineBanner';
import { PipelineStatusPill } from './PipelineStatusPill';

function show(status: PipelineStatus | null) {
  return render(
    <MemoryRouter>
      <PipelineStatusContext.Provider
        value={{ status, error: undefined, refresh: () => {} }}
      >
        <PipelineStatusPill />
        <PipelineBanner />
      </PipelineStatusContext.Provider>
    </MemoryRouter>,
  );
}

it('renders nothing before the first reading', () => {
  const { container } = show(null);
  expect(container).toBeEmptyDOMElement();
});

it('shows a healthy pill that links to the status page, without a banner', () => {
  show(pipelineStatus('healthy'));
  const pill = screen.getByRole('link', { name: /Pipeline healthy/ });
  expect(pill).toHaveAttribute('href', '/status');
  expect(pill).toHaveTextContent('Data through');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('warns on every page when the pipeline is stopped or delayed', () => {
  const { unmount } = show(
    pipelineStatus('stopped', {
      components: [
        {
          id: 'collector',
          status: 'stopped',
          last_seen_at: null,
          reason: 'WORKER_STOPPED',
          message: 'No collector worker has reported.',
          details: {},
        },
      ],
    }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'The data pipeline has stopped',
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'No collector worker has reported.',
  );
  expect(
    screen.getByRole('link', { name: 'View pipeline status' }),
  ).toHaveAttribute('href', '/status');
  unmount();
  show(pipelineStatus('delayed'));
  expect(screen.getByRole('status')).toHaveTextContent('delayed');
});

it('does not raise a banner for a paused pipeline', () => {
  show(pipelineStatus('paused'));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
