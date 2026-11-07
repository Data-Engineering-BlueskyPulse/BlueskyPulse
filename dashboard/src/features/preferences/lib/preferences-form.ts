import { normalizeTimezone } from './timezone';
import type {
  PreferencesFormValues,
  ViewingPreferences,
} from '../types/preferences.types';
import {
  defaultPreferences,
  isViewingPreferences,
} from './preferences-storage';

export function preferencesToForm(
  preferences: ViewingPreferences,
): PreferencesFormValues {
  return {
    goal: preferences.goal,
    timezone: preferences.timezone,
    languages: preferences.preferred_languages.join(', '),
    selectedTopics: preferences.selected_analytics_topic_ids,
  };
}

export function buildPreferencesFromForm(
  values: PreferencesFormValues,
): ViewingPreferences {
  const preferences = {
    ...defaultPreferences(),
    onboarding_status: 'completed' as const,
    goal: values.goal,
    timezone: requireSupportedTimezone(values.timezone),
    preferred_languages: parseLanguageCodes(values.languages),
    selected_analytics_topic_ids: values.selectedTopics,
  };
  if (!isViewingPreferences(preferences)) {
    throw new Error('Choose up to 5 topics and up to 10 language codes.');
  }
  return preferences;
}

function requireSupportedTimezone(value: string) {
  const timezone = normalizeTimezone(value);
  if (!timezone) {
    throw new Error(
      'Choose a supported IANA timezone, such as Asia/Ho_Chi_Minh or UTC.',
    );
  }
  return timezone;
}

function parseLanguageCodes(value: string) {
  try {
    const codes = value
      .split(',')
      .map((code) => code.trim())
      .filter(Boolean);
    return Intl.getCanonicalLocales(codes);
  } catch {
    throw new Error('Enter valid BCP47 language codes, such as en, vi or ja.');
  }
}
