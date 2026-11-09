import { ModalDialog } from '../../../components/shared/ModalDialog';
import type { Meta } from '../../../types/analytics.types';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useActivityHourOccurrences } from '../hooks/useActivityHourOccurrences';
import {
  cellName,
  displayCount,
  type HourQuery,
  type HourCell,
} from '../types/activity-hours.types';
export function ActivityHourDialog({
  query,
  cell,
  expectedMeta,
  reportError,
  onClose,
}: {
  query: HourQuery;
  cell: HourCell;
  expectedMeta: Meta;
  reportError: (failure: unknown) => Promise<void>;
  onClose: () => void;
}) {
  const { data, error, retry } = useActivityHourOccurrences({
    query,
    cell,
    expectedMeta,
    reportError,
  });
  return (
    <ModalDialog
      title={`${cellName(cell)} occurrences`}
      className="hours-occurrence-dialog"
      headerClassName="flex items-center justify-between gap-4"
      closeButtonClassName="button"
      closeLabel="Close occurrences"
      onClose={onClose}
    >
      <p>
        {query.kind}
        {query.value ? `: ${query.value}` : ''}. [{query.from}, {query.to}) UTC.{' '}
        {query.timezone}.
      </p>
      <p>
        {cell.covered_occurrences} complete occurrences;{' '}
        {cell.excluded_occurrences} excluded. Only complete occurrences
        contribute to both totals and the denominator.
      </p>
      <FormFeedback error={error} />
      {error ? (
        <button className="button" onClick={retry}>
          Retry occurrences
        </button>
      ) : !data ? (
        <p role="status">Loading occurrences…</p>
      ) : (
        <>
          <div
            className="hours-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Occurrence table scroll area"
          >
            <table aria-label="Hour occurrences">
              <thead>
                <tr>
                  <th>Local date / offset</th>
                  <th>From (UTC)</th>
                  <th>To (UTC, exclusive)</th>
                  <th>Coverage</th>
                  <th>Exclusion reason</th>
                  <th>New posts</th>
                  <th>Interactions</th>
                </tr>
              </thead>
              <tbody>
                {data.data.items.map((item) => (
                  <tr key={item.from}>
                    <td>
                      {item.local_from}
                      <br />
                      {item.utc_offset}
                    </td>
                    <td>{item.from}</td>
                    <td>{item.to}</td>
                    <td>{item.status}</td>
                    <td>{item.reason ?? 'Included'}</td>
                    <td>{displayCount(item.new_post_count)}</td>
                    <td>{displayCount(item.interaction_count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.data.items.length && (
            <p>
              No UTC occurrences map to this local slot in the selected window.
            </p>
          )}
        </>
      )}
    </ModalDialog>
  );
}
