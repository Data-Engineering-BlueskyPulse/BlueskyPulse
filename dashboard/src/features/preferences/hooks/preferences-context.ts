import { createContext, useContext } from 'react';
import type { ViewingPreferences } from '../types/preferences.types';

export type PreferencesContextValue = {
  preferences: ViewingPreferences | null;
  persistent: boolean;
  save: (preferences: ViewingPreferences) => void;
};

export const PreferencesContext = createContext<PreferencesContextValue | null>(
  null,
);
export const useViewingPreferences = () => useContext(PreferencesContext);
