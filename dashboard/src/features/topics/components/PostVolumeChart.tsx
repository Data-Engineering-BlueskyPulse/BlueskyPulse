import { TimeSeriesChart } from '../../../components/charts/TimeSeriesChart';
import type {
  PostVolumeSeries,
  PostVolumeBucket,
} from '../types/topic-activity.types';
import { statusText } from '../types/topic-activity.types';

export function PostVolumeChart({
  series,
  timezone,
  canEvidence,
  open,
}: {
  series: PostVolumeSeries[];
  timezone: string;
  canEvidence: boolean;
  open: (id: string, bucket: PostVolumeBucket) => void;
}) {
  const chartSeries = series.map((item) => ({
    id: item.label_id,
    label: item.name,
    points: item.buckets.map((bucket) => ({
      id: bucket.from,
      value: bucket.count,
      description: `${item.name}: ${bucket.count} posts; ${new Date(bucket.from).toLocaleString('en-US', { timeZone: timezone })}; ${bucket.from} → ${bucket.to}; ${statusText(bucket.status)}`,
    })),
  }));

  function openBucket(seriesId: string, bucketId: string) {
    const bucket = series
      .find((item) => item.label_id === seriesId)
      ?.buckets.find((item) => item.from === bucketId);
    if (bucket && canEvidence) open(seriesId, bucket);
  }

  return (
    <>
      <TimeSeriesChart
        series={chartSeries}
        label="New posts by bucket. Use the data table for keyboard navigation."
        axisLabels={[
          series[0]?.buckets[0]?.from,
          series[0]?.buckets.at(-1)?.to,
        ]}
        onPointSelect={canEvidence ? openBucket : undefined}
      />
      <p className="empty-note">
        Unit: new posts · Timezone: {timezone} · Gaps indicate untracked
        periods. Use the table to inspect each bucket and its source posts.
      </p>
    </>
  );
}
