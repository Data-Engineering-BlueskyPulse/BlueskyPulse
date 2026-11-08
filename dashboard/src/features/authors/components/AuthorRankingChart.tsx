import { HorizontalBarChart } from '../../../components/charts/HorizontalBarChart';
import {
  authorMetrics,
  type AuthorMetric,
  type AuthorRow,
} from '../types/author-analytics.types';
export function AuthorRankingChart({
  rows,
  metric,
}: {
  rows: AuthorRow[];
  metric: AuthorMetric;
}) {
  return (
    <HorizontalBarChart
      label={`${authorMetrics[metric]} by author`}
      points={rows.map((row) => ({
        id: row.author_did,
        label: row.author_did,
        value: row[metric],
        formattedValue: new Intl.NumberFormat('en-US').format(row[metric]),
        description: `${row.author_did}: ${row[metric]} ${authorMetrics[metric]}`,
      }))}
    />
  );
}
