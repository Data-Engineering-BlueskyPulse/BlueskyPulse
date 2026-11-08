import { useEffect, useRef } from 'react';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useMatchingPosts } from '../hooks/useMatchingPosts';
import { MatchingPostCard } from './MatchingPostCard';
import type { WatchlistQuery } from '../types/watchlist-analytics.types';

export function MatchingPostsDrawer({
  query,
  close,
  reportError,
}: {
  query: WatchlistQuery;
  close: () => void;
  reportError: (error: unknown) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error, canGoBack, previousPage, nextPage, retry } =
    useMatchingPosts(query, reportError);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      previous?.focus();
    };
  }, []);

  return (
    <dialog
      className="post-evidence-drawer"
      ref={dialog}
      aria-labelledby="matching-posts-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id="matching-posts-title">Matching posts · {query.watchlistId}</h2>
        <button className="button" onClick={close} autoFocus>
          Close
        </button>
      </header>
      <p>
        [{query.from}, {query.to}) UTC · Frozen matched keywords
      </p>
      <FormFeedback error={error} />
      {error ? (
        <button className="button" onClick={retry}>
          Retry matching posts
        </button>
      ) : !data ? (
        <p role="status">Loading matching posts…</p>
      ) : (
        <>
          <p>{data.total} matching posts in this window</p>
          {!data.items.length && <p>No matching posts in this bucket.</p>}
          {data.items.map((post) => (
            <MatchingPostCard
              key={post.record_uri}
              post={post}
              timezone={query.timezone}
            />
          ))}
          <div className="table-pagination">
            <button
              className="button"
              disabled={!canGoBack}
              onClick={previousPage}
            >
              Previous posts
            </button>
            <button
              className="button"
              disabled={!data.has_more}
              onClick={nextPage}
            >
              Next posts
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
