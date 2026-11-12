import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PostVolumeChart } from './PostVolumeChart';
import type { PostVolumeBucket } from '../types/topic-activity.types';

it('maps a shared chart selection to the exact bucket only when evidence is allowed', async () => {
  const bucket: PostVolumeBucket = {
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-01T01:00:00Z',
    count: 0,
    status: 'complete',
    clipped: false,
  };
  const series = [
    {
      label_id: 'tech',
      name: 'Technology',
      total: 0,
      status: 'complete',
      buckets: [bucket],
    },
  ];
  const onSelect = vi.fn();
  const view = render(
    <PostVolumeChart
      series={series}
      timezone="UTC"
      canReadEvidence
      onSelect={onSelect}
    />,
  );
  await userEvent.click(view.container.querySelector('circle')!);
  expect(onSelect).toHaveBeenCalledWith('tech', bucket);
  view.rerender(
    <PostVolumeChart
      series={series}
      timezone="UTC"
      canReadEvidence={false}
      onSelect={onSelect}
    />,
  );
  await userEvent.click(view.container.querySelector('circle')!);
  expect(onSelect).toHaveBeenCalledTimes(1);
});
