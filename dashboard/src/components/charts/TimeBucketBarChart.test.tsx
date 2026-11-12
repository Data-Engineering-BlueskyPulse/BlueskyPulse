import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TimeBucketBarChart } from './TimeBucketBarChart';

it('distinguishes zero from missing values and returns the selected bucket', async () => {
  const select = vi.fn();
  const view = render(
    <TimeBucketBarChart
      points={[
        { id: 'zero', value: 0, description: 'Zero' },
        { id: 'missing', value: null, description: 'Missing' },
        { id: 'positive', value: 2, description: 'Two' },
      ]}
      label="Mentions over time"
      axisLabels={['From', 'To']}
      onSelect={select}
    />,
  );
  expect(view.container.querySelectorAll('rect')).toHaveLength(2);
  await userEvent.click(view.container.querySelector('rect')!);
  expect(select).toHaveBeenCalledWith('zero');
});
