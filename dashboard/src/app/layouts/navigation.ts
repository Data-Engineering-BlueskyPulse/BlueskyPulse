export type NavigationPage = {
  path: string;
  label: string;
  mark: string;
  description: string;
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
    description: 'Track new post counts by topic and hashtag.',
  },
  {
    path: '/watchlist',
    label: 'Watchlist',
    mark: '◎',
    description: 'Track new posts mentioning the keywords you care about.',
  },
  {
    path: '/posts',
    label: 'Top posts',
    mark: '☆',
    description:
      'Explore posts receiving engagement in the selected time window.',
  },
  {
    path: '/languages',
    label: 'Languages',
    mark: '⊕',
    description: 'Compare activity across language groups.',
  },
  {
    path: '/hours',
    label: 'Activity hours',
    mark: '▦',
    description: 'Explore activity by day of the week and hour.',
  },
  {
    path: '/authors',
    label: 'Authors by topic',
    mark: '♙',
    description: 'Explore authors and their engagement by topic.',
  },
  {
    path: '/manage',
    label: 'Management',
    mark: '⚙',
    description:
      'Topics, tracked hashtags and watchlists used to classify posts.',
  },
  {
    path: '/status',
    label: 'Pipeline status',
    mark: '◉',
    description: 'Check that new data is still being collected and processed.',
  },
];

export function canAccessPage(path: string, permissions: string[]) {
  if (path === '/watchlist')
    return ['analytics.read', 'watchlists.read'].every((permission) =>
      permissions.includes(permission),
    );
  if (path === '/manage') {
    return ['topics.read', 'hashtags.read', 'watchlists.read'].some(
      (permission) => permissions.includes(permission),
    );
  }

  return permissions.includes('analytics.read');
}

const extraTitles: Record<string, string> = {
  '/preferences': 'Viewing preferences',
  '/workspace/settings': 'Workspace settings',
  '/workspace/roles': 'Roles & permissions',
};

export function pageTitle(pathname: string) {
  return (
    navigationPages.find((page) => page.path === pathname)?.label ??
    extraTitles[pathname] ??
    'BlueskyPulse'
  );
}
