import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { HorizontalBarChart } from './HorizontalBarChart';
it('distinguishes a zero from missing and selects stable point identifiers', async () => {
  const onSelect = vi.fn();
  const view = render(
    <HorizontalBarChart
      points={[
        { id: 'zero', label: 'Zero', value: 0, description: 'Zero score' },
        {
          id: 'missing',
          label: 'Missing',
          value: null,
          description: 'Missing score',
        },
      ]}
      label="Post scores"
      onSelect={onSelect}
    />,
  );
  expect(screen.getByRole('img', { name: 'Post scores' })).toBeVisible();
  expect(view.container.querySelectorAll('rect')).toHaveLength(1);
  await userEvent.click(view.container.querySelector('rect')!);
  expect(onSelect).toHaveBeenCalledWith('zero');
});
it('uses formatted display labels while preserving numeric bar geometry', () => {
  const view = render(
    <HorizontalBarChart
      label="Response rates"
      points={[
        {
          id: 'en',
          label: 'English',
          value: 66.666,
          formattedValue: '66.67%',
          description: '2 / 3 active posts',
        },
        {
          id: 'vi',
          label: 'Vietnamese',
          value: 33.333,
          formattedValue: '33.33%',
          description: '1 / 3 active posts',
        },
      ]}
    />,
  );
  expect(screen.getByText('66.67%')).toBeVisible();
  const bars = view.container.querySelectorAll('rect');
  expect(Number(bars[0].getAttribute('width'))).toBeCloseTo(
    Number(bars[1].getAttribute('width')) * 2,
  );
});
