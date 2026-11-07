import { MetricCard } from '../../../components/data-display/MetricCard';
import {
  statusText,
  type PostVolumeSeries,
} from '../types/topic-activity.types';

export function TopicMetrics({ series }: { series: PostVolumeSeries[] }) {
  return (
    <div className="metric-grid topic-metrics">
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
