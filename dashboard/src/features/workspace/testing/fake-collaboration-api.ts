import { vi } from 'vitest';
import { clearCsrf } from '../../../lib/http';
import type {
  MemberPermissions,
  OverrideState,
} from '../types/collaboration.types';

type Calls = { method: string; path: string; body?: unknown }[];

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

export const members = [
  {
    membership_id: 'm-admin',
    user_id: 'u-admin',
    email: 'admin@example.com',
    display_name: 'Admin Person',
    role: 'ADMIN',
    is_self: true,
    has_overrides: false,
  },
  {
    membership_id: 'm-user',
    user_id: 'u-user',
    email: 'user@example.com',
    display_name: 'User Person',
    role: 'USER',
    is_self: false,
    has_overrides: true,
  },
];

export function matrixFor(
  role: 'ADMIN' | 'USER',
  overrides: Record<string, string> = {},
): MemberPermissions {
  const userDefaults = [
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
  return {
    membership_id: 'm-user',
    email: 'user@example.com',
    role,
    actions: adminPermissions.map((code) => {
      const adminOnly = /^(members|permissions)\./.test(code);
      const override = (overrides[code] ?? 'INHERIT') as OverrideState;
      return {
        code,
        role_default: role === 'ADMIN' || userDefaults.includes(code),
        override,
        effective: role === 'ADMIN' || userDefaults.includes(code),
        overridable: role === 'USER' && !adminOnly,
        requires: requires[code] ?? null,
        available: !/^(topics|hashtags|watchlists)\.manage$/.test(code),
      };
    }),
  };
}

/** Routes the collaboration endpoints; `handlers` may override any of them. */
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
      if (path === '/workspace/roles')
        return json({
          actions: matrixFor('ADMIN').actions.map((a) => ({
            code: a.code,
            admin: true,
            user: a.role_default && a.code !== 'members.read',
            overridable: a.overridable,
            requires: a.requires,
            available: a.available,
          })),
        });
      if (path === '/workspace/members/m-user/permissions' && method === 'GET')
        return json(matrixFor('USER'));
      return json({ code: 'NOT_FOUND', message: 'Unhandled test route.' }, 404);
    }),
  );
  return { calls };
}
