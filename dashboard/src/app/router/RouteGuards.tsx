import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../../features/auth/hooks/auth-context';
export function SessionGate({ children }: { children: ReactNode }) {
  const { state, refresh } = useAuth();
  if (state.status === 'loading') return <main className="session-screen"><p role="status">Đang tải phiên…</p></main>;
  if (state.status === 'unavailable') return <main className="session-screen"><h1>Chưa thể kết nối</h1><p role="alert">{state.message}</p><button className="button" onClick={() => void refresh()}>Thử lại</button></main>;
  return children;
}
export function ProtectedRoute({ children, onboarding = false }: { children: ReactNode; onboarding?: boolean }) {
  const { state } = useAuth();
  if (state.status !== 'authenticated') return <Navigate to="/login" replace />;
  if (!state.session.workspace && !onboarding) return <Navigate to="/workspace/new" replace />;
  if (state.session.workspace && onboarding) return <Navigate to="/" replace />;
  return children;
}
export function PublicRoute({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  return state.status === 'authenticated' ? <Navigate to={state.session.workspace ? '/' : '/workspace/new'} replace /> : children;
}
