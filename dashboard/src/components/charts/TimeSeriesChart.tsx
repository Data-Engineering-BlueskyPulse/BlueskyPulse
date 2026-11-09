import { useState } from 'react';
import { seriesColors } from './series-colors';

export type TimeSeriesPoint = {
  id: string;
  value: number | null;
  description: string;
};

export type TimeSeries = {
  id: string;
  label: string;
  points: TimeSeriesPoint[];
};

type PointSelection = (seriesId: string, pointId: string) => void;
type ChartScale = { maximum: number; intervals: number };

// Nonnegative activity values share an aligned, evenly spaced grid; nulls leave gaps.
export function TimeSeriesChart({
  series,
  label,
  axisLabels,
  onPointSelect,
}: {
  series: TimeSeries[];
  label: string;
  axisLabels: [string | undefined, string | undefined];
  onPointSelect?: PointSelection;
}) {
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const visibleSeries = series.filter((item) => !hiddenIds.includes(item.id));
  const scale = {
    maximum: Math.max(
      1,
      ...visibleSeries.flatMap((item) =>
        item.points.map((point) => point.value ?? 0),
      ),
    ),
    intervals: Math.max(
      1,
      ...visibleSeries.map((item) => item.points.length - 1),
    ),
  };

  function toggleSeries(id: string) {
    setHiddenIds((current) =>
      current.includes(id)
        ? current.filter((hidden) => hidden !== id)
        : [...current, id],
    );
  }

  return (
    <>
      <div className="chart-legend">
        {series.map((item, index) => (
          <button
            key={item.id}
            className="button"
            style={{ color: seriesColors[index % seriesColors.length] }}
            aria-pressed={!hiddenIds.includes(item.id)}
            onClick={() => toggleSeries(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <svg
        className="time-series-chart w-full h-auto"
        viewBox="0 0 850 260"
        role="img"
        aria-label={label}
      >
        <ChartGrid maximum={scale.maximum} />
        {visibleSeries.map((item) => (
          <SeriesPoints
            key={item.id}
            series={item}
            color={seriesColors[series.indexOf(item) % seriesColors.length]}
            scale={scale}
            onPointSelect={onPointSelect}
          />
        ))}
        <text x="40" y="250">
          {axisLabels[0]}
        </text>
        <text x="830" y="250" textAnchor="end">
          {axisLabels[1]}
        </text>
      </svg>
    </>
  );
}

function ChartGrid({ maximum }: { maximum: number }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((tick) => (
        <g key={tick}>
          <line
            x1="40"
            x2="830"
            y1={220 - tick * 50}
            y2={220 - tick * 50}
            className="chart-grid"
          />
          <text x="5" y={224 - tick * 50}>
            {((maximum * tick) / 4).toFixed(1)}
          </text>
        </g>
      ))}
    </>
  );
}

function SeriesPoints({
  series,
  color,
  scale,
  onPointSelect,
}: {
  series: TimeSeries;
  color: string;
  scale: ChartScale;
  onPointSelect?: PointSelection;
}) {
  const xPosition = (index: number) => 40 + (index * 780) / scale.intervals;
  const yPosition = (value: number) => 220 - (value * 200) / scale.maximum;
  return (
    <g>
      {series.points.map((point, index) => {
        if (point.value === null) return null;
        const previous = series.points[index - 1];
        return (
          <g key={point.id}>
            {previous?.value != null && (
              <line
                x1={xPosition(index - 1)}
                y1={yPosition(previous.value)}
                x2={xPosition(index)}
                y2={yPosition(point.value)}
                stroke={color}
                strokeWidth="2"
              />
            )}
            <circle
              cx={xPosition(index)}
              cy={yPosition(point.value)}
              r="4"
              fill={color}
              onClick={() => onPointSelect?.(series.id, point.id)}
            >
              <title>{point.description}</title>
            </circle>
          </g>
        );
      })}
    </g>
  );
}
