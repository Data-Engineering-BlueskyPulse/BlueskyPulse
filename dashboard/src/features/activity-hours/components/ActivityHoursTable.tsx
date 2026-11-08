import {
  cellName,
  displayCount,
  type HourCell,
} from '../types/activity-hours.types';
export function ActivityHoursTable({
  cells,
  title,
  onSelect,
}: {
  cells: HourCell[];
  title: string;
  onSelect: (cell: HourCell) => void;
}) {
  return (
    <section className="analytics-panel">
      <h2>{title}</h2>
      <div
        className="hours-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${title} scroll area`}
      >
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Slot</th>
              <th scope="col">Complete</th>
              <th scope="col">Excluded</th>
              <th scope="col">New posts</th>
              <th scope="col">Interactions</th>
              <th scope="col">Avg posts</th>
              <th scope="col">Avg interactions</th>
              <th scope="col">Coverage</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {cells.map((cell) => (
              <tr key={`${cell.weekday}:${cell.hour}`}>
                <th scope="row">{cellName(cell)}</th>
                <td>{cell.covered_occurrences}</td>
                <td>{cell.excluded_occurrences}</td>
                <td>{displayCount(cell.totals.new_post_count)}</td>
                <td>{displayCount(cell.totals.interaction_count)}</td>
                <td>{displayCount(cell.avg_posts_per_occurrence)}</td>
                <td>{displayCount(cell.avg_interactions_per_occurrence)}</td>
                <td>{cell.status}</td>
                <td>
                  <button
                    className="button"
                    aria-label={`View occurrences for ${cellName(cell)}`}
                    onClick={() => onSelect(cell)}
                  >
                    View occurrences
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!cells.length && <p>No ranked slots are available.</p>}
      </div>
    </section>
  );
}
