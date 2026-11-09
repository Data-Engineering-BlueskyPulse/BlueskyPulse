// Human labels for the 16 workspace actions, grouped as they appear in settings.
export const actionGroups: { title: string; codes: string[] }[] = [
  { title: 'Analytics', codes: ['analytics.read', 'evidence.read'] },
  { title: 'Workspace', codes: ['workspace.read', 'workspace.update'] },
  { title: 'Topics', codes: ['topics.read', 'topics.manage'] },
  { title: 'Hashtags', codes: ['hashtags.read', 'hashtags.manage'] },
  { title: 'Watchlists', codes: ['watchlists.read', 'watchlists.manage'] },
  {
    title: 'Members and permissions',
    codes: [
      'members.read',
      'members.invite',
      'members.remove',
      'members.assign_role',
      'permissions.read',
      'permissions.manage',
    ],
  },
];

const labels: Record<string, string> = {
  'analytics.read': 'View analytics',
  'evidence.read': 'View posts behind the numbers',
  'workspace.read': 'View workspace details',
  'workspace.update': 'Edit workspace name and description',
  'topics.read': 'View topics',
  'topics.manage': 'Manage topics',
  'hashtags.read': 'View hashtags',
  'hashtags.manage': 'Manage tracked hashtags',
  'watchlists.read': 'View watchlists',
  'watchlists.manage': 'Manage watchlists',
  'members.read': 'View members and invitations',
  'members.invite': 'Invite members',
  'members.remove': 'Remove members',
  'members.assign_role': 'Change member roles',
  'permissions.read': 'View member permissions',
  'permissions.manage': 'Change member permissions',
};

export const actionLabel = (code: string) => labels[code] ?? code;
export const roleLabel = (role: 'ADMIN' | 'USER') =>
  role === 'ADMIN' ? 'Admin' : 'User';
