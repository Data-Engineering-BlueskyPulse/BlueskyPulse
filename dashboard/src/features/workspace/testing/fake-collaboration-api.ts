import { vi } from 'vitest';
import { clearCsrf } from '../../../lib/http';
import type {
  ActionInfo,
  RoleDetail,
  RoleSummary,
  WorkspaceMember,
} from '../types/collaboration.types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

export const adminPermissions = [
  'analytics.read',
  'evidence.read',
  'workspace.read',
  'workspace.update',
  'topics.read',
  'topics.manage',
  'hashtags.read',
  'hashtags.manage',
  'watchlists.read',
  'watchlists.manage',
  'permissions.read',
  'permissions.manage',
  'members.read',
  'members.invite',
  'members.remove',
  'members.assign_role',
];

export const userDefaults = [
  'analytics.read',
  'evidence.read',
  'workspace.read',
  'topics.read',
  'hashtags.read',
  'watchlists.read',
];

const requires: Record<string, string> = {
  'workspace.update': 'workspace.read',
  'topics.manage': 'topics.read',
  'hashtags.manage': 'hashtags.read',
  'watchlists.manage': 'watchlists.read',
};

export const actions: ActionInfo[] = adminPermissions.map((code) => ({
  code,
  assignable: !/^(members|permissions)\./.test(code),
  requires: requires[code] ?? null,
  available: !/^(topics|hashtags|watchlists)\.manage$/.test(code),
}));

export const members: WorkspaceMember[] = [
  {
    membership_id: 'm-admin',
    user_id: 'u-admin',
    email: 'admin@example.com',
    display_name: 'Admin Person',
    role: 'ADMIN',
    role_id: 'r-admin',
    role_name: 'Admin',
    is_self: true,
  },
  {
    membership_id: 'm-user',
    user_id: 'u-user',
    email: 'user@example.com',
    display_name: 'User Person',
    role: 'USER',
    role_id: 'r-user',
    role_name: 'User',
    is_self: false,
  },
  {
    membership_id: 'm-rev',
    user_id: 'u-rev',
    email: 'rev@example.com',
    display_name: 'Rev Person',
    role: 'CUSTOM',
    role_id: 'r-reviewer',
    role_name: 'Reviewer',
    is_self: false,
  },
];

const assigned = (roleId: string) =>
  members
    .filter((m) => m.role_id === roleId)
    .map(({ membership_id, user_id, email, display_name }) => ({
      membership_id,
      user_id,
      email,
      display_name,
    }));

export const roleDetails: Record<string, RoleDetail> = {
  'r-admin': {
    id: 'r-admin',
    kind: 'ADMIN',
    name: 'Admin',
    description: 'Full access, including members and roles.',
    permissions: adminPermissions,
    default_permissions: null,
    assigned_users: assigned('r-admin'),
    can_edit_details: false,
    can_edit_permissions: false,
    can_delete: false,
  },
  'r-user': {
    id: 'r-user',
    kind: 'USER',
    name: 'User',
    description: 'Read-only access to analytics and the posts behind them.',
    permissions: userDefaults,
    default_permissions: userDefaults,
    assigned_users: assigned('r-user'),
    can_edit_details: false,
    can_edit_permissions: true,
    can_delete: false,
  },
  'r-reviewer': {
    id: 'r-reviewer',
    kind: 'CUSTOM',
    name: 'Reviewer',
    description: 'Reads analytics only.',
    permissions: ['analytics.read', 'workspace.read'],
    default_permissions: null,
    assigned_users: assigned('r-reviewer'),
    can_edit_details: true,
    can_edit_permissions: true,
    can_delete: true,
  },
};

export const roleSummaries: RoleSummary[] = Object.values(roleDetails).map(
  (role) => ({
    id: role.id,
    kind: role.kind,
    name: role.name,
    description: role.description,
    member_count: role.assigned_users.length,
    enabled_count: role.permissions.length,
  }),
);

type Calls = { method: string; path: string; body?: unknown }[];

/** Routes the collaboration endpoints; `handlers["METHOD /path"]` overrides any of them. */
export function fakeCollaborationApi({
  permissions = adminPermissions,
  handlers = {},
}: {
  permissions?: string[];
  handlers?: Record<string, (body: unknown) => Response>;
} = {}) {
  clearCsrf();
  const calls: Calls = [];
  const workspace = {
    id: 'w',
    name: 'Research',
    description: '',
    role: 'ADMIN',
    role_id: 'r-admin',
    role_name: 'Admin',
    effective_permissions: permissions,
    pipeline: { id: 'p', status: 'pending' },
  };
  const user = {
    id: 'u-admin',
    email: 'admin@example.com',
    display_name: 'Admin Person',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      const path = url.replace(/^.*\/api\/v1/, '');
      const method = options?.method ?? 'GET';
      const body = options?.body ? JSON.parse(String(options.body)) : undefined;
      if (path === '/auth/csrf')
        return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
      calls.push({ method, path, body });
      const handler = handlers[`${method} ${path}`];
      if (handler) return handler(body);
      if (path === '/auth/me') return json({ user, workspace });
      if (path === '/workspace') return json(workspace);
      if (path === '/workspace/members') return json(members);
      if (path === '/workspace/invitations' && method === 'GET')
        return json([]);
      if (path === '/workspace/roles' && method === 'GET')
        return json({ roles: roleSummaries, actions });
      const detail = path.match(/^\/workspace\/roles\/([^/]+)$/);
      if (detail && method === 'GET' && roleDetails[detail[1]])
        return json(roleDetails[detail[1]]);
      return json({ code: 'NOT_FOUND', message: 'Unhandled test route.' }, 404);
    }),
  );
  return { calls };
}
