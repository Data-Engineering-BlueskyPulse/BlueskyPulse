import type { PostRanking } from '../../posts/types/top-posts.types';
export function OverviewPosts({
  data,
  canReadEvidence,
}: {
  data: PostRanking;
  canReadEvidence: boolean;
}) {
  return (
    <>
      <p>
        Top 5 posts by received interactions. Score = likes + reposts + replies
        + quotes; self-engagement is included.
      </p>
      {!data.items.length ? (
        <p role="status">
          No posts received interactions in this topic and window.
        </p>
      ) : (
        <div
          className="overview-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Post ranking scroll area"
        >
          <table aria-label="Overview posts">
            <thead>
              <tr>
                <th>Post</th>
                <th>Likes</th>
                <th>Reposts</th>
                <th>Replies</th>
                <th>Quotes</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.subject_uri}>
                  <td>
                    {!canReadEvidence || row.preview_status === 'restricted' ? (
                      <p>Post preview is restricted.</p>
                    ) : row.preview ? (
                      <>
                        <strong>
                          {row.preview.display_name ?? row.preview.author_did}
                        </strong>
                        <p>{row.preview.text ?? 'Post text is unavailable.'}</p>
                      </>
                    ) : (
                      <p>Post preview is unavailable.</p>
                    )}
                  </td>
                  <td>{row.likes}</td>
                  <td>{row.reposts}</td>
                  <td>{row.replies}</td>
                  <td>{row.quotes}</td>
                  <td>{row.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
