import { displayTime } from '../../../lib/display-time';
import { TimeBucketBarChart } from '../../../components/charts/TimeBucketBarChart';
import {
  mentionStatus,
  type MentionSeries,
  type MentionBucket,
} from '../types/watchlist-analytics.types';

export function MentionVolumeChart({
  series,
  timezone,
  canReadEvidence,
  onSelect,
}: {
  series: MentionSeries;
  timezone: string;
  canReadEvidence: boolean;
  onSelect: (bucket: MentionBucket) => void;
}) {
  const points = series.buckets.map((bucket) => ({
    id: bucket.from,
    value: bucket.count,
    description: `${series.watchlist.name}: ${bucket.count ?? 'Unavailable'} new mentions; ${displayTime(bucket.from, timezone)} → ${displayTime(bucket.to, timezone)}; UTC ${bucket.from} → ${bucket.to}; ${mentionStatus(bucket.status)}`,
  }));
  function selectBucket(id: string) {
    const bucket = series.buckets.find((item) => item.from === id);
    if (bucket && canReadEvidence) onSelect(bucket);
  }
  return (
    <TimeBucketBarChart
      points={points}
      label="New mentions over time. Use the data table for keyboard navigation."
      axisLabels={[
        series.buckets[0]
          ? displayTime(series.buckets[0].from, timezone)
          : undefined,
        series.buckets.at(-1)
          ? displayTime(series.buckets.at(-1)!.to, timezone)
          : undefined,
      ]}
      onSelect={canReadEvidence ? selectBucket : undefined}
    />
  );
}
