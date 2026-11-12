type NavigationPage = {
  path: string;
  label: string;
  mark: string;
};

export const navigationPages: NavigationPage[] = [
  {
    path: '/',
    label: 'Overview',
    mark: '◈',
  },
  {
    path: '/topics',
    label: 'Topics & hashtags',
    mark: '↗',
  },
  {
    path: '/watchlist',
    label: 'Watchlist',
    mark: '◎',
  },
  {
    path: '/posts',
    label: 'Top posts',
    mark: '☆',
  },
  {
    path: '/languages',
    label: 'Languages',
    mark: '⊕',
  },
  {
    path: '/hours',
    label: 'Activity hours',
    mark: '▦',
  },
  {
    path: '/authors',
    label: 'Authors by topic',
    mark: '♙',
  },
  {
    path: '/manage',
    label: 'Management',
    mark: '⚙',
  },
  {
    path: '/status',
    label: 'Pipeline status',
    mark: '◉',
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
