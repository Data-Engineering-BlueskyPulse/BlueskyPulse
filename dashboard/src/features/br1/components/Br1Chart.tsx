import { useState } from 'react';
import type { Series, Bucket } from '../types/br1.types';
import { statusText } from '../types/br1.types';
const colors = ['#79a5ff', '#f5a462', '#66d3b2', '#bc9af7', '#f28eaf'];
export function Br1Chart({
  series,
  timezone,
  canEvidence,
  open,
}: {
  series: Series[];
  timezone: string;
  canEvidence: boolean;
  open: (id: string, b: Bucket) => void;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = series.filter((s) => !hidden.includes(s.label_id));
  const max = Math.max(
    1,
    ...visible.flatMap((s) => s.buckets.map((b) => b.count ?? 0)),
  );
  const length = Math.max(1, ...visible.map((s) => s.buckets.length - 1));
  return (
    <>
      <div className="br1-legend">
        {series.map((s, index) => (
          <button
            key={s.label_id}
            className="button"
            style={{ color: colors[index] }}
            aria-pressed={!hidden.includes(s.label_id)}
            onClick={() =>
              setHidden((v) =>
                v.includes(s.label_id)
                  ? v.filter((id) => id !== s.label_id)
                  : [...v, s.label_id],
              )
            }
          >
            {s.name}
          </button>
        ))}
      </div>
      <svg
        className="br1-chart"
        viewBox="0 0 850 260"
        role="img"
        aria-label="New posts by bucket. Use the data table for keyboard navigation."
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <g key={n}>
            <line
              x1="40"
              x2="830"
              y1={220 - n * 50}
              y2={220 - n * 50}
              className="chart-grid"
            />
            <text x="5" y={224 - n * 50}>
              {((max * n) / 4).toFixed(1)}
            </text>
          </g>
        ))}
        {visible.map((s) => {
          const color = colors[series.indexOf(s)];
          return (
            <g key={s.label_id}>
              {s.buckets.map((b, i) => {
                if (b.count === null) return null;
                const x = 40 + (i * 780) / length,
                  y = 220 - (b.count * 200) / max,
                  previous = s.buckets[i - 1];
                return (
                  <g key={b.from}>
                    {previous?.count != null && (
                      <line
                        x1={40 + ((i - 1) * 780) / length}
                        y1={220 - (previous.count * 200) / max}
                        x2={x}
                        y2={y}
                        stroke={color}
                        strokeWidth="2"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r="4"
                      fill={color}
                      onClick={() => {
                        if (canEvidence) open(s.label_id, b);
                      }}
                    >
                      <title>
                        {s.name}: {b.count} posts;{' '}
                        {new Date(b.from).toLocaleString('en-US', {
                          timeZone: timezone,
                        })}
                        ; {b.from} → {b.to}; {statusText(b.status)}
                      </title>
                    </circle>
                  </g>
                );
              })}
            </g>
          );
        })}
        <text x="40" y="250">
          {series[0]?.buckets[0]?.from}
        </text>
        <text x="830" y="250" textAnchor="end">
          {series[0]?.buckets.at(-1)?.to}
        </text>
      </svg>
      <p className="empty-note">
        Unit: new posts · Timezone: {timezone} · Gaps indicate untracked
        periods. Use the table to inspect each bucket and its source posts.
      </p>
    </>
  );
}
