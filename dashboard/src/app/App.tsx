import { Route, Routes } from 'react-router';
import { AuthProvider } from './providers/AuthProvider';
import { SessionGate, PublicRoute, ProtectedRoute } from './router/RouteGuards';
import { AuthPage } from '../features/auth/pages/AuthPages';
import { CreateWorkspacePage } from '../features/workspace/pages/CreateWorkspacePage';
import AppShell from './layouts/AppShell';
export default function App() {
  return (
    <AuthProvider>
      <SessionGate>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <AuthPage key="login" />
              </PublicRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicRoute>
                <AuthPage key="register" registration />
              </PublicRoute>
            }
          />
          <Route
            path="/workspace/new"
            element={
              <ProtectedRoute onboarding>
                <CreateWorkspacePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="*"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          />
        </Routes>
      </SessionGate>
    </AuthProvider>
  );
}
