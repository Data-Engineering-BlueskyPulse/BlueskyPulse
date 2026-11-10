import { useState } from 'react';
import { TimeSeriesChart } from '../../../components/charts/TimeSeriesChart';
import { Select } from '../../../components/shared/Select';
import { displayTime } from '../../../lib/display-time';
import {
  languageName,
  type LanguageCatalogue,
  type LanguageSeries,
} from '../types/language-analytics.types';
export function LanguageActivityChart({
  data,
  languages,
  timezone,
}: {
  data: LanguageSeries;
  languages: LanguageCatalogue['languages'];
  timezone: string;
}) {
  const [metric, setMetric] = useState<'new_post_count' | 'interaction_count'>(
    'new_post_count',
  );
  const title =
    metric === 'new_post_count' ? 'New posts by hour' : 'Interactions by hour';
  const buckets = data.series[0]?.buckets ?? [];
  const lastBucket = buckets.at(-1);
  return (
    <section className="analytics-panel">
      <h2>Language activity</h2>
      <label>
        Timeline metric
        <Select
          name="timeline_metric"
          value={metric}
          onChange={(next) => setMetric(next as typeof metric)}
          options={[
            { value: 'new_post_count', label: 'New posts' },
            { value: 'interaction_count', label: 'Interactions' },
          ]}
        />
      </label>
      <p>
        Hourly event counts · {timezone}. Partial buckets are clipped to the
        selected window.
      </p>
      <div className="language-timeline-viewport overflow-x-auto">
        <TimeSeriesChart
          label={title}
          series={data.series.map((series) => ({
            id: series.lang,
            label: languageName(series.lang, languages),
            points: series.buckets.map((bucket) => ({
              id: bucket.from,
              value: bucket[metric],
              description: `${languageName(series.lang, languages)}: ${bucket[metric]} · ${displayTime(bucket.from, timezone)} to ${displayTime(bucket.to, timezone)} · ${bucket.status}`,
            })),
          }))}
          axisLabels={[
            buckets[0] ? displayTime(buckets[0].from, timezone) : undefined,
            lastBucket ? displayTime(lastBucket.from, timezone) : undefined,
          ]}
        />
      </div>
      <div className="post-volume-table overflow-x-auto">
        <table aria-label="Hourly language activity">
          <thead>
            <tr>
              <th scope="col">Language</th>
              <th scope="col">From (display time)</th>
              <th scope="col">To (exclusive)</th>
              <th scope="col">From (UTC)</th>
              <th scope="col">To (UTC)</th>
              <th scope="col">New posts</th>
              <th scope="col">Interactions</th>
              <th scope="col">Window</th>
            </tr>
          </thead>
          <tbody>
            {data.series.flatMap((series) =>
              series.buckets.map((bucket) => (
                <tr key={`${series.lang}:${bucket.from}`}>
                  <th scope="row">{languageName(series.lang, languages)}</th>
                  <td>{displayTime(bucket.from, timezone)}</td>
                  <td>{displayTime(bucket.to, timezone)}</td>
                  <td>{bucket.from}</td>
                  <td>{bucket.to}</td>
                  <td>{bucket.new_post_count}</td>
                  <td>{bucket.interaction_count}</td>
                  <td>{bucket.clipped ? 'Partial' : 'Complete'}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
