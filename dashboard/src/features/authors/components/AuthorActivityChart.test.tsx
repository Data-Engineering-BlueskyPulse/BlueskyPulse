import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { expect, it } from 'vitest';
import { AuthorActivityChart } from './AuthorActivityChart';
it('shows additive counts only with clipped UTC and repeated local-hour labels', async () => {
  render(
    <AuthorActivityChart
      timezone="America/New_York"
      data={{
        topic_id: 'tech',
        author_did: 'did:plc:a',
        totals: {
          new_post_count: 1,
          interaction_count: 3,
          distinct_engagers: 2,
        },
        buckets: [
          {
            from: '2026-11-01T05:30:00Z',
            to: '2026-11-01T06:00:00Z',
            new_post_count: 0,
            interaction_count: 1,
            clipped: true,
            status: 'partial',
          },
          {
            from: '2026-11-01T06:00:00Z',
            to: '2026-11-01T07:00:00Z',
            new_post_count: 1,
            interaction_count: 2,
            clipped: false,
            status: 'complete',
          },
        ],
      }}
    />,
  );
  const selector = screen.getByRole('combobox', { name: 'Activity metric' });
  await userEvent.click(selector);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await userEvent.keyboard('{Escape}');
  const table = screen.getByRole('table', { name: 'Author hourly activity' });
  expect(table).toHaveTextContent('EDT');
  expect(table).toHaveTextContent('EST');
  expect(table).toHaveTextContent('Partial');
  expect(table).toHaveTextContent('2026-11-01T05:30:00Z');
  expect(
    [
      ...screen
        .getByRole('img', { name: 'New posts by hour' })
        .querySelectorAll('text'),
    ].at(-1),
  ).toHaveTextContent('01:00 EST');
  await chooseOption(userEvent, selector, 'Interactions received');
  expect(
    screen.getByRole('img', { name: 'Interactions received by hour' }),
  ).toBeVisible();
});
