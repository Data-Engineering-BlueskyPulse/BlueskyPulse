import type { RankedPost } from '../types/top-posts.types';
export function TopPostsTable({
  items,
  canReadEvidence,
  onSelect,
}: {
  items: RankedPost[];
  canReadEvidence: boolean;
  onSelect: (post: RankedPost) => void;
}) {
  return (
    <div className="post-volume-table overflow-x-auto">
      <table>
        <caption>
          Top posts · Interactions received in the selected window
        </caption>
        <thead>
          <tr>
            <th>Rank</th>
            <th>Post</th>
            <th>Likes</th>
            <th>Reposts</th>
            <th>Replies</th>
            <th>Quotes</th>
            <th>Weighted score</th>
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {items.map((post, index) => (
            <tr key={post.subject_uri}>
              <td>{index + 1}</td>
              <td className="post-preview-cell min-w-[220px] max-w-[440px] wrap-anywhere">
                {post.preview_status !== 'restricted' && (
                  <>
                    <p>
                      {post.preview?.text ?? 'Post content is unavailable.'}
                    </p>
                    <small>
                      {post.preview?.display_name ??
                        post.preview?.author_did ??
                        'Author information is unavailable.'}
                    </small>
                  </>
                )}
                <p className="empty-note">{post.subject_uri}</p>
              </td>
              <td>{post.likes}</td>
              <td>{post.reposts}</td>
              <td>{post.replies}</td>
              <td>{post.quotes}</td>
              <td>{post.score}</td>
              <td>
                {canReadEvidence && post.preview_status !== 'restricted' ? (
                  <button className="button" onClick={() => onSelect(post)}>
                    View engagement
                  </button>
                ) : (
                  'Restricted'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
