import { createContext, useContext } from 'react';
import type { Credentials, Registration, Session } from '../types/auth.types';
import type { Workspace } from '../../workspace/types/workspace.types';
export type AuthState =
  | { status: 'loading' | 'anonymous' | 'unavailable'; message?: string }
  | { status: 'authenticated'; session: Session; workspace: Workspace | null };
export type AuthContextValue = {
  state: AuthState;
  refresh: () => Promise<void>;
  login: (body: Credentials) => Promise<void>;
  register: (body: Registration) => Promise<void>;
  logout: () => Promise<void>;
  create: (name: string) => Promise<void>;
  acceptInvitation: (id: string, code: string) => Promise<void>;
  update: (name: string, description: string) => Promise<void>;
  updateProfile: (displayName: string) => Promise<void>;
};
export const AuthContext = createContext<AuthContextValue | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider required');
  return value;
}
