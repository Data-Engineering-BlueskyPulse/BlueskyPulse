import { MetricCard } from '../../../components/data-display/MetricCard';
import {
  statusText,
  type PostVolumeSeries,
} from '../types/topic-activity.types';

export function TopicMetrics({ series }: { series: PostVolumeSeries[] }) {
  return (
    <div className="metric-grid topic-metrics flex flex-wrap gap-[1rem] m-[1.25rem_0]">
      {series.map((item) => (
        <MetricCard
          key={item.label_id}
          label={item.name}
          value={item.total}
          unit="new posts"
          detail={statusText(item.status)}
        />
      ))}
    </div>
  );
}
