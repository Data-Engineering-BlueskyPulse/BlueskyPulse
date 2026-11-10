import { useState } from 'react';
import { TimeSeriesChart } from '../../../components/charts/TimeSeriesChart';
import { Select } from '../../../components/shared/Select';
import { displayTime } from '../../../lib/display-time';
import type { AuthorSeries } from '../types/author-analytics.types';
export function AuthorActivityChart({
  data,
  timezone,
}: {
  data: AuthorSeries;
  timezone: string;
}) {
  const [metric, setMetric] = useState<'new_post_count' | 'interaction_count'>(
    'new_post_count',
  );
  const title =
    metric === 'new_post_count'
      ? 'New posts by hour'
      : 'Interactions received by hour';
  const first = data.buckets[0];
  const last = data.buckets.at(-1);
  return (
    <>
      <label>
        Activity metric
        <Select
          name="activity_metric"
          value={metric}
          onChange={(next) => setMetric(next as typeof metric)}
          options={[
            { value: 'new_post_count', label: 'New posts' },
            { value: 'interaction_count', label: 'Interactions received' },
          ]}
        />
      </label>
      <p>
        Hourly counts · {timezone}. Partial buckets are clipped to the applied
        window.
      </p>
      <div className="author-timeline-viewport overflow-x-auto">
        <TimeSeriesChart
          label={title}
          series={[
            {
              id: data.author_did,
              label: data.author_did,
              points: data.buckets.map((bucket) => ({
                id: bucket.from,
                value: bucket[metric],
                description: `${bucket[metric]} · ${displayTime(bucket.from, timezone)} to ${displayTime(bucket.to, timezone)} · ${bucket.status}`,
              })),
            },
          ]}
          axisLabels={[
            first ? displayTime(first.from, timezone) : undefined,
            last ? displayTime(last.from, timezone) : undefined,
          ]}
        />
      </div>
      <div className="post-volume-table overflow-x-auto">
        <table aria-label="Author hourly activity">
          <thead>
            <tr>
              <th scope="col">From (display time)</th>
              <th scope="col">To (exclusive)</th>
              <th scope="col">From (UTC)</th>
              <th scope="col">To (UTC)</th>
              <th scope="col">New posts</th>
              <th scope="col">Interactions received</th>
              <th scope="col">Window</th>
            </tr>
          </thead>
          <tbody>
            {data.buckets.map((bucket) => (
              <tr key={bucket.from}>
                <th scope="row">{displayTime(bucket.from, timezone)}</th>
                <td>{displayTime(bucket.to, timezone)}</td>
                <td>{bucket.from}</td>
                <td>{bucket.to}</td>
                <td>{bucket.new_post_count}</td>
                <td>{bucket.interaction_count}</td>
                <td>{bucket.clipped ? 'Partial' : 'Complete'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
