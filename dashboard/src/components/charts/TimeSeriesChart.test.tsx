import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TimeSeriesChart } from './TimeSeriesChart';

it('keeps null values as gaps while plotting real zeroes and selecting a point', async () => {
  const select = vi.fn();
  const points = [0, null, 2, 3].map((value, index) => ({
    id: String(index),
    value,
    description: `Sample ${index}`,
  }));
  const view = render(
    <TimeSeriesChart
      series={[{ id: 'events', label: 'Events', points }]}
      label="Activity over time"
      axisLabels={['Start', 'End']}
      onPointSelect={select}
    />,
  );
  expect(view.container.querySelectorAll('circle')).toHaveLength(3);
  expect(
    view.container.querySelectorAll('line[stroke-width="2"]'),
  ).toHaveLength(1);
  await userEvent.click(view.container.querySelector('circle')!);
  expect(select).toHaveBeenCalledWith('events', '0');
  await userEvent.click(screen.getByRole('button', { name: 'Events' }));
  expect(view.container.querySelectorAll('circle')).toHaveLength(0);
});
