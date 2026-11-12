// Human labels for the 16 workspace actions, grouped as they appear on the roles page.
export const actionGroups: { title: string; codes: string[] }[] = [
  { title: 'Analytics', codes: ['analytics.read', 'evidence.read'] },
  { title: 'Workspace', codes: ['workspace.read', 'workspace.update'] },
  { title: 'Topics', codes: ['topics.read', 'topics.manage'] },
  { title: 'Hashtags', codes: ['hashtags.read', 'hashtags.manage'] },
  { title: 'Watchlists', codes: ['watchlists.read', 'watchlists.manage'] },
  {
    title: 'Members and roles',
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
  'permissions.read': 'View roles',
  'permissions.manage': 'Create, edit and delete roles',
};

const descriptions: Record<string, string> = {
  'analytics.read': 'See activity charts and rankings on every analytics page.',
  'evidence.read': 'Open the posts and previews behind each number.',
  'workspace.read': 'See the workspace name and description.',
  'workspace.update': 'Rename the workspace and edit its description.',
  'topics.read': 'See shared topics and their rules.',
  'topics.manage': 'Create, edit and switch topics on or off.',
  'hashtags.read': 'See tracked hashtags and when they were tracked.',
  'hashtags.manage': 'Start or stop tracking hashtags.',
  'watchlists.read': 'See watchlists and their keywords.',
  'watchlists.manage': 'Create, edit and switch watchlists on or off.',
  'members.read': 'See who is in the workspace and pending invitations.',
  'members.invite': 'Invite people and revoke invitations.',
  'members.remove': 'Remove people from the workspace.',
  'members.assign_role': 'Move people between roles.',
  'permissions.read': 'See roles and what each role may do.',
  'permissions.manage': 'Create, edit and delete custom roles and edit User.',
};

export const actionLabel = (code: string) => labels[code] ?? code;
export const actionDescription = (code: string) => descriptions[code] ?? '';
