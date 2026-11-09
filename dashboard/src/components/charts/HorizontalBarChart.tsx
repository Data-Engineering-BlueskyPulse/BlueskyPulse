export type HorizontalBarPoint = {
  id: string;
  label: string;
  value: number | null;
  description: string;
  formattedValue?: string;
};
export function HorizontalBarChart({
  points,
  label,
  onSelect,
}: {
  points: HorizontalBarPoint[];
  label: string;
  onSelect?: (id: string) => void;
}) {
  const maximum = Math.max(1, ...points.map((point) => point.value ?? 0));
  return (
    <div className="horizontal-bar-chart-viewport max-w-full overflow-x-auto">
      <svg
        className="horizontal-bar-chart"
        viewBox={`0 0 850 ${Math.max(80, points.length * 40 + 25)}`}
        role="img"
        aria-label={label}
      >
        {points.map((point, index) => (
          <g key={point.id}>
            <text x="5" y={index * 40 + 29}>
              {point.label.length > 28
                ? `${point.label.slice(0, 25)}…`
                : point.label}
            </text>
            {point.value === null ? (
              <text x="260" y={index * 40 + 29}>
                Unavailable
              </text>
            ) : (
              <>
                <rect
                  x="260"
                  y={index * 40 + 10}
                  width={Math.max(2, (point.value / maximum) * 490)}
                  height="26"
                  fill="var(--accent)"
                  onClick={() => onSelect?.(point.id)}
                >
                  <title>{point.description}</title>
                </rect>
                <text x="770" y={index * 40 + 29}>
                  {point.formattedValue ?? point.value}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
