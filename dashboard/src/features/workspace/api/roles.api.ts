import { request } from '../../../lib/http';
import type {
  RoleCatalogue,
  RoleDetail,
  RoleWrite,
} from '../types/collaboration.types';

const role = (id: string) => `/workspace/roles/${encodeURIComponent(id)}`;

export const getRoleCatalogue = (signal?: AbortSignal) =>
  request<RoleCatalogue>('/workspace/roles', 'GET', undefined, signal);
export const getRole = (id: string, signal?: AbortSignal) =>
  request<RoleDetail>(role(id), 'GET', undefined, signal);
export const createRole = (write: RoleWrite) =>
  request<RoleDetail>('/workspace/roles', 'POST', write);
export const updateRole = (id: string, write: RoleWrite) =>
  request<RoleDetail>(role(id), 'PUT', write);
export const deleteRole = (id: string) => request<void>(role(id), 'DELETE');
