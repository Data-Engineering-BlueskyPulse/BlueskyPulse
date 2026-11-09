import type { AuthorRow } from '../types/author-analytics.types';
export function AuthorRankingTable({
  rows,
  canViewActivity,
  onSelect,
}: {
  rows: AuthorRow[];
  canViewActivity: boolean;
  onSelect: (row: AuthorRow) => void;
}) {
  const format = new Intl.NumberFormat('en-US');
  return (
    <div className="post-volume-table overflow-x-auto">
      <table aria-label="Author rankings">
        <thead>
          <tr>
            <th scope="col">Rank</th>
            <th scope="col">Author DID</th>
            <th scope="col">New posts</th>
            <th scope="col">Interactions received</th>
            <th scope="col">Distinct engagers</th>
            <th scope="col">Activity</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.author_did}>
              <td>{index + 1}</td>
              <th scope="row" className="author-identity">
                {row.author_did}
              </th>
              <td>{format.format(row.new_post_count)}</td>
              <td>{format.format(row.interaction_count)}</td>
              <td>{format.format(row.distinct_engagers)}</td>
              <td>
                {canViewActivity && (
                  <button
                    className="button"
                    aria-label={`View activity for ${row.author_did}`}
                    onClick={() => onSelect(row)}
                  >
                    View activity
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
