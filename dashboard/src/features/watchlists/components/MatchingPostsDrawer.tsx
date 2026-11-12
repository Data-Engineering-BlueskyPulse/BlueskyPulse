import { ModalDialog } from '../../../components/shared/ModalDialog';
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
  const { data, error, canGoBack, previousPage, nextPage, retry } =
    useMatchingPosts(query, reportError);

  return (
    <ModalDialog
      title={`Matching posts · ${query.watchlistId}`}
      className="post-evidence-drawer"
      headerClassName="flex items-center justify-between gap-4"
      closeButtonClassName="button"
      closeLabel="Close"
      onClose={close}
    >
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
    </ModalDialog>
  );
}
