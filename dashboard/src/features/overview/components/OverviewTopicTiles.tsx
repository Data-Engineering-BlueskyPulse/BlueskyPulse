import { Link } from 'react-router';
import { formatCount } from '../../../lib/format-count';
import { Sparkline } from '../../../components/charts/Sparkline';
import { seriesColors } from '../../../components/charts/series-colors';
import { statusText } from '../../topics/types/topic-activity.types';
import type { TopicSummary } from '../types/overview.types';

// Topic tiles reuse the Topic activity response; they never request more data.
export function OverviewTopicTiles({ data }: { data: TopicSummary }) {
  return (
    <ul className="kpis" aria-label="New posts by selected topic">
      {data.series.map((row, index) => (
        <li key={row.label_id}>
          <Link className="kpi" to="/topics">
            <span className="k-l">
              <i
                className="dot"
                style={{
                  background: seriesColors[index % seriesColors.length],
                }}
              />
              <span>{row.name}</span>
            </span>
            <span className="k-v num">{formatCount(row.total)}</span>
            <span className="k-s">New posts in the applied window</span>
            <Sparkline
              values={row.buckets.map((bucket) => bucket.count)}
              color={seriesColors[index % seriesColors.length]}
            />
            {row.status !== 'complete' && (
              <span className="pill warn">{statusText(row.status)}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
