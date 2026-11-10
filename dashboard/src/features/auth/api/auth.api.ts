import { clearCsrf, request } from '../../../lib/http';
import type {
  Credentials,
  Registration,
  Session,
  User,
} from '../types/auth.types';
export const getSession = () => request<Session>('/auth/me');
export const register = (body: Registration) =>
  request<User>('/auth/register', 'POST', body);
export async function login(body: Credentials) {
  const session = await request<Session>('/auth/login', 'POST', body);
  clearCsrf();
  return session;
}
export async function logout() {
  await request<void>('/auth/logout', 'POST');
  clearCsrf();
}
export const updateProfile = (display_name: string) =>
  request<Session>('/auth/me', 'PUT', { display_name });
