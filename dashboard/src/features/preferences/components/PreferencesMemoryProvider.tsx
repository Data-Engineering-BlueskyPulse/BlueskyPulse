import { useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import {
  PreferencesMemoryContext,
  type PreferencesMemory,
} from '../hooks/preferences-memory-context';
import { preferencesKey } from '../lib/preferences-storage';

// Lives above SessionGate so a same-account refresh does not erase session-only choices.
export function PreferencesMemoryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const memory = useRef<PreferencesMemory | null>(null);
  const { state } = useAuth();
  const identity =
    state.status === 'authenticated' && state.session.workspace
      ? preferencesKey(state.session.user.id, state.session.workspace.id)
      : state.status === 'anonymous'
        ? 'anonymous'
        : null;

  useEffect(() => {
    if (
      identity === 'anonymous' ||
      (identity && memory.current?.scope !== identity)
    )
      memory.current = null;
  }, [identity]);

  return (
    <PreferencesMemoryContext.Provider value={memory}>
      {children}
    </PreferencesMemoryContext.Provider>
  );
}
