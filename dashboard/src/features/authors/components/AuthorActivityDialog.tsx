import { useEffect, useRef } from 'react';
import type { Meta } from '../../../types/analytics.types';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useAuthorActivity } from '../hooks/useAuthorActivity';
import { AuthorActivityChart } from './AuthorActivityChart';
import {
  authorMetrics,
  type AuthorRankingQuery,
  type AuthorRow,
} from '../types/author-analytics.types';
export function AuthorActivityDialog({
  query,
  row,
  expectedMeta,
  reportError,
  onClose,
}: {
  query: AuthorRankingQuery;
  row: AuthorRow;
  expectedMeta: Meta;
  reportError: (failure: unknown) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { data, error, retry } = useAuthorActivity({
    query,
    row,
    expectedMeta,
    reportError,
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current!;
    element.showModal();
    closeButton.current?.focus();
    return () => {
      element.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="author-activity-dialog"
      aria-labelledby="author-activity-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="author-activity-title">Author activity</h2>
        <button ref={closeButton} className="button" onClick={onClose}>
          Close activity
        </button>
      </header>
      <p className="author-identity">{row.author_did}</p>
      <p>
        [{query.from}, {query.to}) UTC · Topic: {query.topic_id} · Display
        timezone: {query.timezone}
      </p>
      <p>
        Self-engagement is excluded. Distinct engagers are measured over the
        whole window.
      </p>
      <FormFeedback error={error} />
      {error ? (
        <button className="button" onClick={retry}>
          Retry activity
        </button>
      ) : !data ? (
        <p role="status">Loading author activity…</p>
      ) : (
        <>
          <dl className="author-totals">
            {(
              [
                'new_post_count',
                'interaction_count',
                'distinct_engagers',
              ] as const
            ).map((metric) => (
              <div key={metric}>
                <dt>{authorMetrics[metric]}</dt>
                <dd>
                  {new Intl.NumberFormat('en-US').format(
                    data.data.totals[metric],
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <AuthorActivityChart data={data.data} timezone={query.timezone} />
        </>
      )}
    </dialog>
  );
}
