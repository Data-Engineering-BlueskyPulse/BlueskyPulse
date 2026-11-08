import { useState } from 'react';
import { HorizontalBarChart } from '../../../components/charts/HorizontalBarChart';
import {
  comparisonMetrics,
  formatLanguageMetric,
  languageName,
  type ComparisonMetric,
  type LanguageCatalogue,
  type LanguageRow,
} from '../types/language-analytics.types';
export function LanguageComparisonChart({
  rows,
  languages,
}: {
  rows: LanguageRow[];
  languages: LanguageCatalogue['languages'];
}) {
  const [metric, setMetric] = useState<ComparisonMetric>('interaction_count');
  const sorted = [...rows].sort((left, right) => {
    const leftValue = left[metric];
    const rightValue = right[metric];
    if (leftValue === rightValue) return left.lang.localeCompare(right.lang);
    if (leftValue === null) return 1;
    if (rightValue === null) return -1;
    return rightValue - leftValue;
  });
  return (
    <section className="analytics-panel">
      <h2>Compare languages</h2>
      <label>
        Comparison metric
        <select
          name="comparison_metric"
          value={metric}
          onChange={(event) =>
            setMetric(event.target.value as ComparisonMetric)
          }
        >
          {Object.entries(comparisonMetrics).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <HorizontalBarChart
        label={`${comparisonMetrics[metric]} by language`}
        points={sorted.map((row) => ({
          id: row.lang,
          label: languageName(row.lang, languages),
          value:
            row[metric] === null
              ? null
              : row[metric] * (metric === 'response_rate' ? 100 : 1),
          formattedValue: formatLanguageMetric(row[metric], metric),
          description: `${languageName(row.lang, languages)}: ${formatLanguageMetric(row[metric], metric)} ${comparisonMetrics[metric]}`,
        }))}
      />
      <p className="empty-note">
        {comparisonMetrics[metric]} per language. Undefined ratios are
        unavailable. Exact counts and denominators appear in the table below.
      </p>
    </section>
  );
}
