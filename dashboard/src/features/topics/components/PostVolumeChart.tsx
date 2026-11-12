import { displayTime } from '../../../lib/display-time';
import { TimeSeriesChart } from '../../../components/charts/TimeSeriesChart';
import type {
  PostVolumeSeries,
  PostVolumeBucket,
} from '../types/topic-activity.types';
import { statusText } from '../types/topic-activity.types';

export function PostVolumeChart({
  series,
  timezone,
  canReadEvidence,
  onSelect,
}: {
  series: PostVolumeSeries[];
  timezone: string;
  canReadEvidence: boolean;
  onSelect: (id: string, bucket: PostVolumeBucket) => void;
}) {
  const chartSeries = series.map((item) => ({
    id: item.label_id,
    label: item.name,
    points: item.buckets.map((bucket) => ({
      id: bucket.from,
      value: bucket.count,
      description: `${item.name}: ${bucket.count} posts; ${displayTime(bucket.from, timezone)}; ${bucket.from} → ${bucket.to}; ${statusText(bucket.status)}`,
    })),
  }));

  function openBucket(seriesId: string, bucketId: string) {
    const bucket = series
      .find((item) => item.label_id === seriesId)
      ?.buckets.find((item) => item.from === bucketId);
    if (bucket && canReadEvidence) onSelect(seriesId, bucket);
  }

  return (
    <>
      <TimeSeriesChart
        series={chartSeries}
        label="New posts by bucket. Use the data table for keyboard navigation."
        axisLabels={[
          series[0]?.buckets[0]
            ? displayTime(series[0].buckets[0].from, timezone)
            : undefined,
          series[0]?.buckets.at(-1)
            ? displayTime(series[0].buckets.at(-1)!.to, timezone)
            : undefined,
        ]}
        onPointSelect={canReadEvidence ? openBucket : undefined}
      />
      <p className="empty-note">
        Unit: new posts · Timezone: {timezone} · Gaps indicate untracked
        periods. Use the table to inspect each bucket and its source posts.
      </p>
    </>
  );
}
