export type TimeBucketPoint = {
  id: string;
  value: number | null;
  description: string;
};

// Nonnegative values on an aligned time grid. Missing values do not become zero bars.
export function TimeBucketBarChart({
  points,
  label,
  axisLabels,
  onSelect,
}: {
  points: TimeBucketPoint[];
  label: string;
  axisLabels: [string | undefined, string | undefined];
  onSelect?: (id: string) => void;
}) {
  const maximum = Math.max(1, ...points.map((point) => point.value ?? 0));
  const step = 780 / Math.max(points.length, 1);
  return (
    <svg
      className="time-series-chart time-bucket-bar-chart w-full h-auto"
      viewBox="0 0 850 260"
      role="img"
      aria-label={label}
    >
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
      {points.map((point, index) =>
        point.value === null ? null : (
          <rect
            key={point.id}
            x={40 + index * step + step * 0.1}
            y={220 - (point.value * 200) / maximum}
            width={step * 0.8}
            height={Math.max(2, (point.value * 200) / maximum)}
            fill="var(--accent)"
            onClick={() => onSelect?.(point.id)}
          >
            <title>{point.description}</title>
          </rect>
        ),
      )}
      <text x="40" y="250">
        {axisLabels[0]}
      </text>
      <text x="830" y="250" textAnchor="end">
        {axisLabels[1]}
      </text>
    </svg>
  );
}
