import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { ActivityHourDialog } from './ActivityHourDialog';
import * as api from '../api/activity-hours.api';
import { cell, meta, query, envelope, heatmap } from '../test-fixtures';
import type { HourOccurrences } from '../types/activity-hours.types';
vi.mock('../api/activity-hours.api');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (
    this: HTMLDialogElement,
  ) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
const unknown = {
  ...cell,
  covered_occurrences: 0,
  excluded_occurrences: 4,
  status: 'unknown' as const,
  totals: { new_post_count: null, interaction_count: null },
  avg_posts_per_occurrence: null,
  avg_interactions_per_occurrence: null,
};
const data: HourOccurrences = {
  scope: { kind: 'all', value: null },
  cell: unknown,
  coverage: heatmap.coverage,
  ranking_available: true,
  reason: null,
  items: ['05', '12', '19', '26'].map((day) => ({
    from: `2026-10-${day}T20:00:00Z`,
    to: `2026-10-${day}T21:00:00Z`,
    local_from: `2026-10-${day}T20:00Z`,
    utc_offset: 'Z',
    status: 'unknown',
    reason: 'SOURCE_GAP',
    new_post_count: null,
    interaction_count: null,
  })),
};
it('opens excluded occurrences, focuses Close and restores focus when unmounted', async () => {
  vi.mocked(api.getActivityHourOccurrences).mockResolvedValue(envelope(data));
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const view = render(
    <ActivityHourDialog
      query={query}
      cell={unknown}
      expectedMeta={meta}
      reportError={async () => {}}
      onClose={() => {}}
    />,
  );
  await screen.findByRole('table', { name: 'Hour occurrences' });
  expect(
    screen.getByRole('button', { name: 'Close occurrences' }),
  ).toHaveFocus();
  expect(screen.getAllByText('SOURCE_GAP')).toHaveLength(4);
  view.unmount();
  expect(trigger).toHaveFocus();
  trigger.remove();
});
it('discards a late failure after closing and handles native Escape', async () => {
  let reject!: (error: Error) => void;
  vi.mocked(api.getActivityHourOccurrences).mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  const report = vi.fn(async () => {}),
    close = vi.fn();
  const view = render(
    <ActivityHourDialog
      query={query}
      cell={unknown}
      expectedMeta={meta}
      reportError={report}
      onClose={close}
    />,
  );
  fireEvent(
    screen.getByRole('dialog', { hidden: true }),
    new Event('cancel', { cancelable: true }),
  );
  expect(close).toHaveBeenCalledOnce();
  view.unmount();
  await act(async () => reject(new Error('Late failure')));
  await waitFor(() => expect(report).not.toHaveBeenCalled());
});
