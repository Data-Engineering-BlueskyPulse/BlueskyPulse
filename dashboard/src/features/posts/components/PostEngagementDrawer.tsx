import { useEffect, useRef } from 'react';
import { PostEngagementBreakdown } from './PostEngagementBreakdown';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { displayTime } from '../../../lib/display-time';
import { usePostEngagement } from '../hooks/usePostEngagement';
import { postLink } from '../lib/post-link';
import { type TopPostsQuery } from '../types/top-posts.types';
export function PostEngagementDrawer({
  query,
  subjectUri,
  onClose,
  reportError,
}: {
  query: TopPostsQuery;
  subjectUri: string;
  onClose: () => void;
  reportError: (failure: unknown) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error, retry } = usePostEngagement(
    query,
    subjectUri,
    reportError,
  );
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      previous?.focus();
    };
  }, []);
  const link = postLink(subjectUri);
  return (
    <dialog
      ref={dialog}
      className="post-evidence-drawer"
      aria-labelledby="post-engagement-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="post-engagement-title">Post engagement</h2>
        <button className="button" onClick={onClose} autoFocus>
          Close
        </button>
      </header>
      <p>
        [{query.from}, {query.to}) UTC · Interaction window · Display timezone:{' '}
        {query.timezone}
      </p>
      <FormFeedback error={error} />
      {error ? (
        <button className="button" onClick={retry}>
          Retry engagement
        </button>
      ) : !data ? (
        <p role="status">Loading post engagement…</p>
      ) : (
        <>
          <p>{data.item.preview?.text ?? 'Post content is unavailable.'}</p>
          <small>
            {data.item.preview?.display_name ??
              data.item.preview?.author_did ??
              'Author information is unavailable.'}
          </small>
          {data.item.preview?.post_created_at && (
            <p>
              Post created:{' '}
              <time dateTime={data.item.preview.post_created_at}>
                {displayTime(data.item.preview.post_created_at, query.timezone)}
              </time>
              <br />
              <small>UTC: {data.item.preview.post_created_at}</small>
            </p>
          )}
          <p className="empty-note">{subjectUri}</p>
          <PostEngagementBreakdown detail={data} weights={query.weights} />
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer">
              Open post on Bluesky
            </a>
          )}
        </>
      )}
    </dialog>
  );
}
