import { displayTime } from '../../../lib/display-time';
import type { MatchingPost } from '../types/watchlist-analytics.types';

export function MatchingPostCard({
  post,
  timezone,
}: {
  post: MatchingPost;
  timezone: string;
}) {
  return (
    <article>
      <time dateTime={post.event_time}>
        {displayTime(post.event_time, timezone)}
      </time>
      <small>UTC: {post.event_time}</small>
      <p>{post.text ?? 'Post content is unavailable.'}</p>
      <p>Matched keywords: {post.matched_keywords.join(', ')}</p>
      <small>
        {post.author_did} · {post.lang || 'unknown'}
      </small>
      <p className="empty-note">{post.record_uri}</p>
    </article>
  );
}
