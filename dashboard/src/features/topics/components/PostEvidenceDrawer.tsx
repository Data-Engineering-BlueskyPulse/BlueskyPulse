import { displayTime } from '../../../lib/display-time';
import { useEffect, useRef, useState } from 'react';
import { getPostEvidence } from '../api/topic-activity.api';
import type {
  TopicActivityQuery,
  PostEvidence,
} from '../types/topic-activity.types';
import { FormFeedback } from '../../../components/shared/FormFeedback';
export function PostEvidenceDrawer({
  query,
  label,
  close,
  reportError,
}: {
  query: TopicActivityQuery;
  label: string;
  close: () => void;
  reportError: (failure: unknown) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<PostEvidence | null>(null);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    getPostEvidence(query, label, offset, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setData(value.data);
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          void reportError(failure);
        }
      },
    );
    return () => controller.abort();
  }, [query, label, offset, attempt, reportError]);
  return (
    <dialog
      className="post-evidence-drawer"
      ref={dialog}
      aria-labelledby="evidence-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id="evidence-title">Source posts · {label}</h2>
        <button className="button" onClick={close} autoFocus>
          Close
        </button>
      </header>
      <p>
        Demo data · [{query.from}, {query.to}) UTC
      </p>
      <FormFeedback error={error} />
      {error ? (
        <button className="button" onClick={() => setAttempt((v) => v + 1)}>
          Retry evidence
        </button>
      ) : !data ? (
        <p role="status">Loading evidence…</p>
      ) : (
        <>
          <p>{data.total} posts in this window</p>
          {!data.items.length && <p>No matching posts in this bucket.</p>}
          {data.items.map((post) => (
            <article key={post.record_uri}>
              <time dateTime={post.event_time}>
                {displayTime(post.event_time, query.timezone)}
              </time>
              <small>UTC: {post.event_time}</small>
              <p>{post.text}</p>
              <small>
                {post.author_did} · {post.lang}
              </small>
              <p className="empty-note">{post.record_uri}</p>
            </article>
          ))}
          <div className="table-pagination">
            <button
              className="button"
              disabled={offset === 0}
              onClick={() => setOffset((v) => v - 20)}
            >
              Previous posts
            </button>
            <button
              className="button"
              disabled={!data.has_more}
              onClick={() => setOffset((v) => v + 20)}
            >
              Next posts
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
