import { request } from '../../../lib/http';
import type {
  CreatedInvitation,
  MemberPermissions,
  OverrideState,
  Role,
  RoleAction,
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types/collaboration.types';

const member = (id: string) => `/workspace/members/${encodeURIComponent(id)}`;

export const getMembers = (signal?: AbortSignal) =>
  request<WorkspaceMember[]>('/workspace/members', 'GET', undefined, signal);
export const changeMemberRole = (id: string, role: Role) =>
  request<WorkspaceMember>(`${member(id)}/role`, 'PUT', { role });
export const removeMember = (id: string) => request<void>(member(id), 'DELETE');
export const getMemberPermissions = (id: string, signal?: AbortSignal) =>
  request<MemberPermissions>(
    `${member(id)}/permissions`,
    'GET',
    undefined,
    signal,
  );
export const saveMemberPermissions = (
  id: string,
  overrides: Record<string, OverrideState>,
) =>
  request<MemberPermissions>(`${member(id)}/permissions`, 'PUT', {
    overrides,
  });
export const getRoles = (signal?: AbortSignal) =>
  request<{ actions: RoleAction[] }>(
    '/workspace/roles',
    'GET',
    undefined,
    signal,
  );
export const getWorkspaceInvitations = (signal?: AbortSignal) =>
  request<WorkspaceInvitation[]>(
    '/workspace/invitations',
    'GET',
    undefined,
    signal,
  );
export const createInvitation = (email: string, role: Role) =>
  request<CreatedInvitation>('/workspace/invitations', 'POST', { email, role });
export const revokeInvitation = (id: string) =>
  request<void>(`/workspace/invitations/${encodeURIComponent(id)}`, 'DELETE');
