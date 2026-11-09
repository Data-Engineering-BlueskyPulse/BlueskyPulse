import type { AuthorRanking } from '../../authors/types/author-analytics.types';
export function OverviewAuthors({ data }: { data: AuthorRanking }) {
  return (
    <>
      <p>
        Top 5 recipient authors by interactions received. Self-engagement is
        excluded; engagers are distinct over this window.
      </p>
      {!data.items.length ? (
        <p role="status">
          No authors have eligible activity in this topic and window.
        </p>
      ) : (
        <div
          className="overview-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Author ranking scroll area"
        >
          <table aria-label="Overview authors">
            <thead>
              <tr>
                <th>Author DID</th>
                <th>New posts</th>
                <th>Interactions</th>
                <th>Distinct engagers</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.author_did}>
                  <th scope="row">{row.author_did}</th>
                  <td>{row.new_post_count}</td>
                  <td>{row.interaction_count}</td>
                  <td>{row.distinct_engagers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
