import { HorizontalBarChart } from '../../../components/charts/HorizontalBarChart';
import type { LanguageComparison } from '../../languages/types/language-analytics.types';
import type { LanguageOptions, OverviewContext } from '../types/overview.types';
import { selectOverviewLanguages } from '../lib/overview-selection';
export function OverviewLanguages({
  data,
  options,
  context,
}: {
  data: LanguageComparison;
  options: LanguageOptions;
  context: OverviewContext;
}) {
  const selection = selectOverviewLanguages(
    context.preferredLanguages,
    options.languages,
    options.defaultLangs,
  );
  const rows = selection.langs.map(
    (code) => data.rows.find((row) => row.lang === code)!,
  );
  const name = (code: string) =>
    options.languages.find((language) => language.code === code)?.name ?? code;
  return (
    <>
      <p>
        New posts by selected language group in the active topic.
        Self-engagement is included in interaction counts.
      </p>
      {selection.notice && <p role="status">{selection.notice}</p>}
      <HorizontalBarChart
        label="Overview language new posts"
        points={rows.map((row) => ({
          id: row.lang,
          label: name(row.lang),
          value: row.new_post_count,
          description: `${name(row.lang)}: ${row.new_post_count} new posts`,
        }))}
      />
      <div
        className="overview-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Language counts scroll area"
      >
        <table aria-label="Overview languages">
          <thead>
            <tr>
              <th>Language</th>
              <th>New posts</th>
              <th>Active posts</th>
              <th>Interactions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.lang}>
                <th scope="row">{name(row.lang)}</th>
                <td>{row.new_post_count}</td>
                <td>{row.active_post_count}</td>
                <td>{row.interaction_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
