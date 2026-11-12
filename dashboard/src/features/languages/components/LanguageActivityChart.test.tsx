import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '../../../test/select';
import { expect, it } from 'vitest';
import { LanguageActivityChart } from './LanguageActivityChart';
it('offers only additive counts and preserves clipped and unique UTC labels across DST', async () => {
  render(
    <LanguageActivityChart
      timezone="America/New_York"
      languages={[{ code: 'en', name: 'English' }]}
      data={{
        scope: { kind: 'all', label: null },
        series: [
          {
            lang: 'en',
            buckets: [
              {
                from: '2026-11-01T05:30:00Z',
                to: '2026-11-01T06:00:00Z',
                new_post_count: 0,
                interaction_count: 2,
                clipped: true,
                status: 'partial',
              },
              {
                from: '2026-11-01T06:00:00Z',
                to: '2026-11-01T07:00:00Z',
                new_post_count: 1,
                interaction_count: 3,
                clipped: false,
                status: 'complete',
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(
    [
      ...screen
        .getByRole('img', { name: 'New posts by hour' })
        .querySelectorAll('text'),
    ].at(-1),
  ).toHaveTextContent('01:00 EST');
  const selector = screen.getByRole('combobox', { name: 'Timeline metric' });
  await userEvent.click(selector);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await userEvent.keyboard('{Escape}');
  expect(
    screen.getByRole('table', { name: 'Hourly language activity' }),
  ).toHaveTextContent('2026-11-01T05:30:00Z');
  expect(
    screen.getByRole('table', { name: 'Hourly language activity' }),
  ).toHaveTextContent('Partial');
  expect(
    screen.getByRole('table', { name: 'Hourly language activity' }),
  ).toHaveTextContent('EDT');
  expect(
    screen.getByRole('table', { name: 'Hourly language activity' }),
  ).toHaveTextContent('EST');
  await chooseOption(userEvent, selector, 'Interactions');
  expect(
    screen.getByRole('img', { name: 'Interactions by hour' }),
  ).toBeVisible();
});
