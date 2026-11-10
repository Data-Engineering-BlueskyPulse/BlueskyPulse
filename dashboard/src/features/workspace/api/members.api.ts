import { request } from '../../../lib/http';
import type {
  CreatedInvitation,
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types/collaboration.types';

const member = (id: string) => `/workspace/members/${encodeURIComponent(id)}`;

export const getMembers = (signal?: AbortSignal) =>
  request<WorkspaceMember[]>('/workspace/members', 'GET', undefined, signal);
export const changeMemberRole = (id: string, roleId: string) =>
  request<WorkspaceMember>(`${member(id)}/role`, 'PUT', { role_id: roleId });
export const removeMember = (id: string) => request<void>(member(id), 'DELETE');
export const getWorkspaceInvitations = (signal?: AbortSignal) =>
  request<WorkspaceInvitation[]>(
    '/workspace/invitations',
    'GET',
    undefined,
    signal,
  );
export const createInvitation = (email: string, roleId: string) =>
  request<CreatedInvitation>('/workspace/invitations', 'POST', {
    email,
    role_id: roleId,
  });
export const revokeInvitation = (id: string) =>
  request<void>(`/workspace/invitations/${encodeURIComponent(id)}`, 'DELETE');
