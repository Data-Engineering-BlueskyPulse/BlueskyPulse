import { TimeSeriesChart } from '../../../components/charts/TimeSeriesChart';
import { displayTime } from '../../../lib/display-time';
import type { OverviewContext, TopicSummary } from '../types/overview.types';
export function OverviewTopicActivity({
  data,
  context,
}: {
  data: TopicSummary;
  context: OverviewContext;
}) {
  const number = (value: number | null) =>
    value === null
      ? 'Unavailable'
      : new Intl.NumberFormat('en-US').format(value);
  const series = data.series.map((row) => ({
    id: row.label_id,
    label: row.name,
    points: row.buckets.map((bucket) => ({
      id: bucket.from,
      value: bucket.count,
      description: `${displayTime(bucket.from, context.timezone)} to ${displayTime(bucket.to, context.timezone)}: ${number(bucket.count)} new posts; ${bucket.status}; ${bucket.clipped ? 'clipped clock hour' : 'complete clock hour'}`,
    })),
  }));
  return (
    <>
      <p>
        New posts per topic. Topics can overlap; their counts are not a combined
        total.
      </p>
      <div className="overview-topic-kpis">
        {data.series.map((row) => (
          <div key={row.label_id}>
            <h3>{row.name}</h3>
            <strong>{number(row.total)}</strong>
            <p>New posts in the applied window</p>
          </div>
        ))}
      </div>
      <TimeSeriesChart
        series={series}
        label="Overview new posts by hour"
        axisLabels={[
          displayTime(context.from, context.timezone),
          displayTime(context.to, context.timezone),
        ]}
      />
      <div
        className="overview-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Topic totals scroll area"
      >
        <table aria-label="Overview topic totals">
          <thead>
            <tr>
              <th>Topic</th>
              <th>New posts</th>
              <th>Data status</th>
            </tr>
          </thead>
          <tbody>
            {data.series.map((row) => (
              <tr key={row.label_id}>
                <th scope="row">{row.name}</th>
                <td>{number(row.total)}</td>
                <td>{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Inspect hourly raw values</summary>
        <div
          className="overview-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Hourly values scroll area"
        >
          <table aria-label="Overview hourly values">
            <thead>
              <tr>
                <th>Topic</th>
                <th>From (display time)</th>
                <th>To (exclusive)</th>
                <th>New posts</th>
                <th>Coverage</th>
                <th>Clock hour</th>
              </tr>
            </thead>
            <tbody>
              {data.series.flatMap((row) =>
                row.buckets.map((bucket) => (
                  <tr key={`${row.label_id}:${bucket.from}`}>
                    <th scope="row">{row.name}</th>
                    <td>{displayTime(bucket.from, context.timezone)}</td>
                    <td>{displayTime(bucket.to, context.timezone)}</td>
                    <td>{number(bucket.count)}</td>
                    <td>{bucket.status}</td>
                    <td>{bucket.clipped ? 'Clipped' : 'Full'}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
