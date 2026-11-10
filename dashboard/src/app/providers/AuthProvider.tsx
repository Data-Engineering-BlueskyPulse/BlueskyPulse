import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AuthContext,
  type AuthState,
} from '../../features/auth/hooks/auth-context';
import * as auth from '../../features/auth/api/auth.api';
import * as workspace from '../../features/workspace/api/workspace.api';
import * as invitations from '../../features/invitations/api/invitations.api';
import { ApiError, clearCsrf } from '../../lib/http';
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    setState({ status: 'loading' });
    try {
      const session = await auth.getSession();
      const canReadWorkspace =
        session.workspace?.effective_permissions.includes('workspace.read');
      const details = canReadWorkspace ? await workspace.getWorkspace() : null;
      if (seq === sequence.current) {
        setState({ status: 'authenticated', session, workspace: details });
      }
    } catch (error) {
      if (seq !== sequence.current) return;
      if (error instanceof ApiError && error.status === 401) {
        clearCsrf();
        setState({ status: 'anonymous' });
      } else
        setState({
          status: 'unavailable',
          message:
            error instanceof Error
              ? error.message
              : 'Unable to load your session.',
        });
    }
  }, []);
  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  useEffect(() => {
    void refresh();
    return invalidate;
  }, [refresh, invalidate]);
  async function mutation(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        sequence.current++;
        clearCsrf();
        setState({ status: 'anonymous' });
      } else if (error instanceof ApiError && error.code === 'FORBIDDEN')
        await refresh();
      throw error;
    }
  }
  return (
    <AuthContext.Provider
      value={{
        state,
        refresh,
        register: async (body) => {
          await auth.register(body);
        },
        login: async (body) => {
          await auth.login(body);
          await refresh();
        },
        logout: async () => {
          await auth.logout();
          sequence.current++;
          setState({ status: 'anonymous' });
        },
        create: (name) => mutation(() => workspace.createWorkspace(name)),
        acceptInvitation: (id, code) =>
          mutation(() => invitations.acceptInvitation(id, code)),
        update: (name, description) =>
          mutation(() => workspace.updateWorkspace(name, description)),
        updateProfile: (displayName) =>
          mutation(() => auth.updateProfile(displayName)),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
