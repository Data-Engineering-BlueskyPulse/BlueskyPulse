import { ModalDialog } from '../../../components/shared/ModalDialog';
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
  const { data, error, retry } = usePostEngagement(
    query,
    subjectUri,
    reportError,
  );
  const link = postLink(subjectUri);
  return (
    <ModalDialog
      title="Post engagement"
      className="post-evidence-drawer"
      headerClassName="flex items-center justify-between gap-4"
      closeButtonClassName="button"
      closeLabel="Close"
      onClose={onClose}
    >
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
    </ModalDialog>
  );
}
