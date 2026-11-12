import {
  formatLanguageMetric,
  languageName,
  type LanguageCatalogue,
  type LanguageRow,
} from '../types/language-analytics.types';
export function LanguageMetricsTable({
  rows,
  languages,
}: {
  rows: LanguageRow[];
  languages: LanguageCatalogue['languages'];
}) {
  return (
    <section className="analytics-panel">
      <h2>Whole-window metrics</h2>
      <p>
        Active posts include new posts and older posts receiving interactions.
        Active authors are the authors of those posts. Self-engagement is
        included.
      </p>
      <div className="post-volume-table overflow-x-auto">
        <table aria-label="Language metrics">
          <thead>
            <tr>
              {[
                'Language',
                'New posts',
                'Active posts',
                'Active authors',
                'Interactions',
                'Posts with response',
                'Interactions / active post',
                'Response rate',
                'Status',
              ].map((title) => (
                <th scope="col" key={title}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.lang}>
                <th scope="row">{languageName(row.lang, languages)}</th>
                <td>{row.new_post_count}</td>
                <td>{row.active_post_count}</td>
                <td>{row.active_authors}</td>
                <td>{row.interaction_count}</td>
                <td>{row.posts_with_response}</td>
                <td>
                  {formatLanguageMetric(
                    row.avg_interaction_per_active_post,
                    'avg_interaction_per_active_post',
                  )}
                  <small className="metric-denominator">
                    {row.interaction_count} / {row.active_post_count}
                  </small>
                </td>
                <td>
                  {formatLanguageMetric(row.response_rate, 'response_rate')}
                  <small className="metric-denominator">
                    {row.posts_with_response} / {row.active_post_count}
                  </small>
                </td>
                <td>
                  {row.row_status === 'no_activity'
                    ? 'No activity'
                    : 'Observed'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="empty-note">
        Response rate = distinct posts with a reply or quote / active posts. A
        like or repost alone is not a response. A zero denominator is shown as
        —. Distinct posts and authors are measured over this entire window.
      </p>
    </section>
  );
}
