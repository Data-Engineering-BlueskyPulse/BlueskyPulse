export type NavigationPage = {
  path: string;
  label: string;
  mark: string;
  description: string;
  br?: string;
};

export const navigationPages: NavigationPage[] = [
  {
    path: '/',
    label: 'Overview',
    mark: '◈',
    description: 'Track activity in your workspace.',
  },
  {
    path: '/topics',
    label: 'Topics & hashtags',
    mark: '↗',
    br: 'BR1',
    description: 'Track new post counts by topic and hashtag.',
  },
  {
    path: '/watchlist',
    label: 'Watchlist',
    mark: '◎',
    br: 'BR2',
    description: 'Track new posts mentioning the keywords you care about.',
  },
  {
    path: '/posts',
    label: 'Top posts',
    mark: '☆',
    br: 'BR3',
    description:
      'Explore posts receiving engagement in the selected time window.',
  },
  {
    path: '/languages',
    label: 'Languages',
    mark: '⊕',
    br: 'BR4',
    description: 'Compare activity across language groups.',
  },
  {
    path: '/hours',
    label: 'Activity hours',
    mark: '▦',
    br: 'BR5',
    description: 'Explore activity by day of the week and hour.',
  },
  {
    path: '/authors',
    label: 'Authors by topic',
    mark: '♙',
    br: 'BR6',
    description: 'Explore authors and their engagement by topic.',
  },
  {
    path: '/manage',
    label: 'Management',
    mark: '⚙',
    description: 'Manage topics, hashtags, and watchlists for your workspace.',
  },
];

export function canAccessPage(path: string, permissions: string[]) {
  if (path === '/manage') {
    return ['topics.read', 'hashtags.read', 'watchlists.read'].some(
      (permission) => permissions.includes(permission),
    );
  }

  return permissions.includes('analytics.read');
}
