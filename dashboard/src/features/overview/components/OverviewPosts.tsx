import { displayTime } from '../../../lib/display-time';
import { formatCount } from '../../../lib/format-count';
import { postLink } from '../../posts/lib/post-link';
import type {
  RankedPost,
  PostRanking,
} from '../../posts/types/top-posts.types';

const counts = [
  ['Likes', 'likes'],
  ['Reposts', 'reposts'],
  ['Replies', 'replies'],
  ['Quotes', 'quotes'],
  ['Score', 'score'],
] as const;

export function OverviewPosts({
  data,
  canReadEvidence,
  timezone,
}: {
  data: PostRanking;
  canReadEvidence: boolean;
  timezone: string;
}) {
  if (!data.items.length)
    return (
      <p role="status" className="empty">
        No posts received interactions in this topic and window.
      </p>
    );
  return (
    <ol className="posts" aria-label="Overview posts">
      {data.items.map((row) => (
        <li key={row.subject_uri}>
          <PostCard
            row={row}
            canReadEvidence={canReadEvidence}
            timezone={timezone}
          />
        </li>
      ))}
    </ol>
  );
}

function PostCard({
  row,
  canReadEvidence,
  timezone,
}: {
  row: RankedPost;
  canReadEvidence: boolean;
  timezone: string;
}) {
  const isRestricted = !canReadEvidence || row.preview_status === 'restricted';
  const preview = isRestricted ? null : row.preview;
  const link = isRestricted ? null : postLink(row.subject_uri);
  return (
    <article className="post">
      {isRestricted ? (
        <p className="muted">Post preview is restricted.</p>
      ) : preview ? (
        <>
          <div className="who">
            <b>{preview.display_name ?? preview.author_did}</b>
            {preview.handle && <span className="muted">@{preview.handle}</span>}
            {preview.post_created_at && (
              <span className="muted">
                {displayTime(preview.post_created_at, timezone)}
              </span>
            )}
          </div>
          <p className="txt">{preview.text ?? 'Post text is unavailable.'}</p>
        </>
      ) : (
        <p className="muted">Post preview is unavailable.</p>
      )}
      <dl className="cnt num">
        {counts.map(([label, key]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{formatCount(row[key])}</dd>
          </div>
        ))}
      </dl>
      {link && (
        <a className="link sm" href={link} target="_blank" rel="noreferrer">
          Open post on Bluesky
        </a>
      )}
    </article>
  );
}
