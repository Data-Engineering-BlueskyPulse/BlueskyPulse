import { createContext, type RefObject } from 'react';
import type { ViewingPreferences } from '../types/preferences.types';

export type PreferencesMemory = {
  scope: string;
  preferences: ViewingPreferences;
};
export const PreferencesMemoryContext =
  createContext<RefObject<PreferencesMemory | null> | null>(null);
