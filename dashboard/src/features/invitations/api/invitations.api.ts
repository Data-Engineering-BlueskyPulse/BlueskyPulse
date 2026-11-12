import { request } from '../../../lib/http';
import type { ReceivedInvitation } from '../../workspace/types/collaboration.types';

const invitation = (id: string) => `/invitations/${encodeURIComponent(id)}`;

export const getReceivedInvitations = (signal?: AbortSignal) =>
  request<ReceivedInvitation[]>('/invitations/mine', 'GET', undefined, signal);
export const acceptInvitation = (id: string, code: string) =>
  request<void>(`${invitation(id)}/accept`, 'POST', { code });
export const rejectInvitation = (id: string) =>
  request<void>(`${invitation(id)}/reject`, 'POST');
