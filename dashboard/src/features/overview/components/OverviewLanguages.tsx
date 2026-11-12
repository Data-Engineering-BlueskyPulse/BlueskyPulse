import type { LanguageComparison } from '../../languages/types/language-analytics.types';
import type { LanguageOptions, OverviewContext } from '../types/overview.types';
import { selectOverviewLanguages } from '../lib/overview-selection';
import { BarCell } from './BarCell';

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
  const maximum = Math.max(...rows.map((row) => row.new_post_count));
  const name = (code: string) =>
    options.languages.find((language) => language.code === code)?.name ?? code;
  return (
    <>
      {selection.notice && (
        <p role="status" className="note">
          {selection.notice}
        </p>
      )}
      <div
        className="overview-table-scroll max-w-full overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Language counts scroll area"
      >
        <table className="bar-table" aria-label="Overview languages">
          <thead>
            <tr>
              <th scope="col">Language</th>
              <th scope="col">New posts</th>
              <th scope="col" className="n">
                Active posts
              </th>
              <th scope="col" className="n">
                Interactions
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.lang}>
                <th scope="row" className="lab">
                  {name(row.lang)}
                </th>
                <BarCell value={row.new_post_count} maximum={maximum} />
                <td className="n">{row.active_post_count}</td>
                <td className="n">{row.interaction_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
