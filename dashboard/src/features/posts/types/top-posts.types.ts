export type PostWeights = {
  like: number;
  repost: number;
  reply: number;
  quote: number;
};
export type PostScope = 'all' | 'topic' | 'hashtag';
export type TopPostsQuery = {
  from: string;
  to: string;
  timezone: string;
  scope: PostScope;
  label: string | null;
  top_n: number;
  weights: PostWeights;
};
export type PostCatalogue = {
  topics: { id: string; name: string }[];
  hashtags: { id: string; name: string }[];
};
export type TopPostsSource = {
  available: boolean;
  reason: string | null;
  capabilities: { top_posts: boolean; evidence: boolean };
  defaults: TopPostsQuery | null;
  fixture_bounds: { from: string; to: string } | null;
};
export type PostPreview = {
  author_did: string;
  display_name: string | null;
  handle: string | null;
  text: string | null;
  post_created_at: string | null;
};
export type RankedPost = {
  subject_uri: string;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  score: number;
  preview_status: 'available' | 'partial' | 'missing' | 'restricted';
  preview: PostPreview | null;
};
export type PostRanking = {
  scope: { kind: PostScope; label: string | null };
  weights: PostWeights;
  top_n: number;
  items: RankedPost[];
};
export type PostDetail = {
  scope: PostRanking['scope'];
  weights: PostWeights;
  item: RankedPost;
  contributions: PostWeights;
};
export const interactionTypes = ['like', 'repost', 'reply', 'quote'] as const;
