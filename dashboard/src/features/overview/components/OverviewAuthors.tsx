import type { AuthorRanking } from '../../authors/types/author-analytics.types';
import { BarCell } from './BarCell';

export function OverviewAuthors({ data }: { data: AuthorRanking }) {
  if (!data.items.length)
    return (
      <p role="status" className="empty">
        No authors have eligible activity in this topic and window.
      </p>
    );
  const maximum = Math.max(...data.items.map((row) => row.interaction_count));
  return (
    <div
      className="overview-table-scroll max-w-full overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label="Author ranking scroll area"
    >
      <table className="bar-table" aria-label="Overview authors">
        <thead>
          <tr>
            <th scope="col">Author DID</th>
            <th scope="col">Interactions</th>
            <th scope="col" className="n">
              New posts
            </th>
            <th scope="col" className="n">
              Distinct engagers
            </th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((row) => (
            <tr key={row.author_did}>
              <th scope="row" className="lab" title={row.author_did}>
                {row.author_did}
              </th>
              <BarCell value={row.interaction_count} maximum={maximum} />
              <td className="n">{row.new_post_count}</td>
              <td className="n">{row.distinct_engagers}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
