import { request } from '../../../lib/http';
import type { Workspace } from '../types/workspace.types';
export const getWorkspace = () => request<Workspace>('/workspace');
export const createWorkspace = (name: string) =>
  request<Workspace>('/workspace', 'POST', { name });
export const updateWorkspace = (name: string, description: string) =>
  request<Workspace>('/workspace', 'PUT', { name, description });
