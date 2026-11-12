import { isSupportedTimezone, normalizeTimezone } from './timezone';
import type { ViewingPreferences } from '../types/preferences.types';

export const preferencesKey = (userId: string, workspaceId: string) =>
  `blueskypulse:view:v1:${encodeURIComponent(userId)}:${encodeURIComponent(workspaceId)}`;

export function defaultPreferences(): ViewingPreferences {
  return {
    schema_version: 1,
    onboarding_status: 'skipped',
    goal: 'general',
    selected_analytics_topic_ids: [],
    preferred_languages: [],
    timezone: 'Asia/Ho_Chi_Minh',
  };
}

export function isViewingPreferences(
  value: unknown,
): value is ViewingPreferences {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.schema_version === 1 &&
    typeof candidate.onboarding_status === 'string' &&
    ['completed', 'skipped'].includes(candidate.onboarding_status) &&
    typeof candidate.goal === 'string' &&
    ['content_community', 'research', 'general'].includes(candidate.goal) &&
    typeof candidate.timezone === 'string' &&
    isSupportedTimezone(candidate.timezone) &&
    isStringList(candidate.selected_analytics_topic_ids, 5, 128) &&
    isLanguageList(candidate.preferred_languages)
  );
}

function isStringList(
  value: unknown,
  limit: number,
  maxLength: number,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= limit &&
    value.every(
      (item) =>
        typeof item === 'string' &&
        item.trim().length > 0 &&
        item.length <= maxLength,
    ) &&
    new Set(value).size === value.length
  );
}

function isLanguageList(value: unknown): value is string[] {
  if (!isStringList(value, 10, 64)) return false;
  try {
    return Intl.getCanonicalLocales(value).every(
      (language, index) => language === value[index],
    );
  } catch {
    return false;
  }
}

export function loadPreferences(userId: string, workspaceId: string) {
  try {
    const raw = localStorage.getItem(preferencesKey(userId, workspaceId));
    return {
      preferences: parseStoredPreferences(raw),
      persistent: true,
    };
  } catch {
    return { preferences: null, persistent: false };
  }
}

function parseStoredPreferences(raw: string | null): ViewingPreferences | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isViewingPreferences(value)) return null;
    return {
      ...value,
      timezone: normalizeTimezone(value.timezone) ?? value.timezone,
    };
  } catch {
    return null;
  }
}

export function savePreferences(
  userId: string,
  workspaceId: string,
  value: ViewingPreferences,
) {
  try {
    localStorage.setItem(
      preferencesKey(userId, workspaceId),
      JSON.stringify({
        ...value,
        timezone: normalizeTimezone(value.timezone) ?? value.timezone,
      }),
    );
    return true;
  } catch {
    return false;
  }
}
