import type { CSSProperties } from 'react';
import {
  cellAverage,
  cellName,
  displayCount,
  weekdays,
  type HourCell,
  type HourMetric,
} from '../types/activity-hours.types';
export function ActivityHeatmap({
  cells,
  metric,
  onSelect,
}: {
  cells: HourCell[];
  metric: HourMetric;
  onSelect: (cell: HourCell) => void;
}) {
  const maximum = Math.max(
    1,
    ...cells.map((cell) => cellAverage(cell, metric) ?? 0),
  );
  return (
    <section className="analytics-panel">
      <h2>Activity by weekday and hour</h2>
      <p>
        Average per complete occurrence. Scroll inside the grid to view all
        hours.
      </p>
      <div
        className="hours-grid-scroll overflow-x-auto max-w-full"
        tabIndex={0}
        role="region"
        aria-label="Scrollable activity heatmap"
      >
        <div className="hours-grid">
          <span aria-hidden="true" />
          {Array.from({ length: 24 }, (_, hour) => (
            <span className="hour-axis" key={hour}>
              {String(hour).padStart(2, '0')}
            </span>
          ))}
          {weekdays.map((day, index) => (
            <div className="hours-grid-row contents" key={day}>
              <span className="hour-day">{day.slice(0, 3)}</span>
              {Array.from({ length: 24 }, (_, hour) => {
                const cell = cells.find(
                  (item) => item.weekday === index + 1 && item.hour === hour,
                )!;
                const average = cellAverage(cell, metric);
                const label = `${cellName(cell)}: ${average === null ? 'No ranked average' : displayCount(average)}; ${cell.covered_occurrences} complete, ${cell.excluded_occurrences} excluded. View occurrences`;
                return (
                  <button
                    type="button"
                    key={hour}
                    className={`hour-cell ${average === null ? 'hour-missing' : ''}`}
                    style={
                      {
                        '--heat-strength':
                          average === null
                            ? 0
                            : 0.12 + (0.88 * average) / maximum,
                      } as CSSProperties
                    }
                    title={label}
                    aria-label={label}
                    onClick={() => onSelect(cell)}
                  >
                    {average === null ? '—' : displayCount(average)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="empty-note">
        Darker cells show lower observed averages. A dash means no ranked
        average; a known zero is shown as 0. Open a cell to inspect coverage.
      </p>
    </section>
  );
}
