import { describe, expect, it } from 'vitest';
import { buildStageDetailLines } from './stage-details';
import { component } from '../testing';

describe('buildStageDetailLines', () => {
  it('labels processing batches as posts stored', () => {
    const lines = buildStageDetailLines(
      component('processing-source', 'healthy', {
        message: 'Processing.',
        details: {
          last_batch_id: 2,
          last_batch_rows: 0,
          last_batch_at: '2026-11-11T11:00:00Z',
        },
      }),
    );
    expect(lines.some((l) => l.includes('(0 posts stored)'))).toBe(true);
  });

  it('hides stale errors while healthy', () => {
    const lines = buildStageDetailLines(
      component('processing-source', 'healthy', {
        message: 'Processing.',
        details: { last_error: 'StreamingQueryException: old' },
      }),
    );
    expect(lines.some((l) => l.startsWith('Last error:'))).toBe(false);
  });

  it('adds checkpoint hint for offset errors', () => {
    const lines = buildStageDetailLines(
      component('processing-sink', 'stopped', {
        reason: 'FAILED',
        message: 'The stream stopped with an error.',
        details: {
          last_error: 'OffsetOutOfRangeException: partition 0',
        },
      }),
    );
    expect(lines.some((l) => l.includes('clear processing-live'))).toBe(true);
  });
});
