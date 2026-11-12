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
    <td className="bar-cell min-w-[160px]">
      <span className="bar-cell-layout grid grid-cols-[minmax(60px,_1fr)_auto] items-center gap-[10px]">
        <span className="bar-track h-[14px] block" aria-hidden="true">
          {value !== null && (
            <span
              className="bar-fill block h-full min-w-[2px] rounded-[0_4px_4px_0] bg-accent"
              style={{ width: `${width}%` }}
            />
          )}
        </span>
        <span className="val">{formatCount(value)}</span>
      </span>
    </td>
  );
}
