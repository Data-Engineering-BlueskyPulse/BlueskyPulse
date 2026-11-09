import { formatCount } from '../../../lib/format-count';

// A table cell drawn as a prototype bar row: the number stays the readable value.
export function BarCell({
  value,
  maximum,
}: {
  value: number | null;
  maximum: number;
}) {
  const width = value === null ? 0 : (value / Math.max(1, maximum)) * 100;
  return (
    <td className="bar-cell">
      <span className="bar-cell-layout">
        <span className="bar-track" aria-hidden="true">
          {value !== null && (
            <span className="bar-fill" style={{ width: `${width}%` }} />
          )}
        </span>
        <span className="val">{formatCount(value)}</span>
      </span>
    </td>
  );
}
