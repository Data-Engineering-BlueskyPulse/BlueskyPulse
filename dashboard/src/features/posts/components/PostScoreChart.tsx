import { HorizontalBarChart } from '../../../components/charts/HorizontalBarChart';
import type { RankedPost } from '../types/top-posts.types';
export function PostScoreChart({
  items,
  onSelect,
}: {
  items: RankedPost[];
  onSelect: (post: RankedPost) => void;
}) {
  const points = items.map((post) => ({
    id: post.subject_uri,
    label:
      post.preview_status === 'restricted'
        ? post.subject_uri
        : (post.preview?.text ?? post.preview?.author_did ?? post.subject_uri),
    value: post.score,
    description: `${post.subject_uri}: ${post.score} weighted score; ${post.likes} likes, ${post.reposts} reposts, ${post.replies} replies, ${post.quotes} quotes.`,
  }));
  return (
    <HorizontalBarChart
      points={points}
      label="Posts ranked by weighted score. Use the table for keyboard navigation."
      onSelect={(id) => {
        const post = items.find((item) => item.subject_uri === id);
        if (post && post.preview_status !== 'restricted') onSelect(post);
      }}
    />
  );
}
