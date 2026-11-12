import { normalizeTimezone } from '../lib/timezone';
import { useContext, useState, type ReactNode } from 'react';
import { PreferencesContext } from '../hooks/preferences-context';
import {
  loadPreferences,
  savePreferences,
  preferencesKey,
} from '../lib/preferences-storage';
import { PreferencesMemoryContext } from '../hooks/preferences-memory-context';
import type { ViewingPreferences } from '../types/preferences.types';

export function ViewingPreferencesProvider({
  userId,
  workspaceId,
  children,
}: {
  userId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const memory = useContext(PreferencesMemoryContext);
  const scope = preferencesKey(userId, workspaceId);
  const [state, setState] = useState(() => {
    const loaded = loadPreferences(userId, workspaceId);
    const cached = memory?.current;
    return cached?.scope === scope
      ? { preferences: cached.preferences, persistent: false }
      : loaded;
  });

  function save(preferences: ViewingPreferences) {
    const normalized = {
      ...preferences,
      timezone: normalizeTimezone(preferences.timezone) ?? preferences.timezone,
    };
    const persistent = savePreferences(userId, workspaceId, normalized);
    if (memory)
      memory.current = persistent ? null : { scope, preferences: normalized };
    setState({ preferences: normalized, persistent });
  }

  return (
    <PreferencesContext.Provider value={{ ...state, save }}>
      {children}
    </PreferencesContext.Provider>
  );
}
