import { afterEach, expect, it, vi } from 'vitest';
import {
  defaultPreferences,
  loadPreferences,
  savePreferences,
  preferencesKey,
} from './preferences-storage';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it('persists preferences for one user and workspace without leaking scope', () => {
  const preferences = {
    ...defaultPreferences(),
    onboarding_status: 'completed' as const,
  };
  expect(savePreferences('alice', 'one', preferences)).toBe(true);
  expect(loadPreferences('alice', 'one').preferences).toEqual(preferences);
  expect(loadPreferences('bob', 'one').preferences).toBeNull();
  expect(loadPreferences('alice', 'two').preferences).toBeNull();
});

it('ignores malformed, unsupported and invalid preference values', () => {
  for (const value of [
    '{',
    '{"schema_version":2}',
    JSON.stringify({ ...defaultPreferences(), timezone: '+07:00' }),
  ]) {
    localStorage.setItem(preferencesKey('user', 'workspace'), value);
    expect(loadPreferences('user', 'workspace').preferences).toBeNull();
  }
});

it('survives storage access and write failures', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  expect(loadPreferences('u', 'w')).toEqual({
    preferences: null,
    persistent: false,
  });
  expect(savePreferences('u', 'w', defaultPreferences())).toBe(false);
});

it('rejects wrong types, duplicate selections and oversized selections', () => {
  const invalid = [
    { goal: ['research'] },
    { onboarding_status: ['completed'] },
    { selected_analytics_topic_ids: ['news', 'news'] },
    { selected_analytics_topic_ids: ['a', 'b', 'c', 'd', 'e', 'f'] },
    { preferred_languages: ['not_a_language'] },
    { timezone: 'No/SuchZone' },
  ];
  for (const patch of invalid) {
    localStorage.setItem(
      preferencesKey('u', 'w'),
      JSON.stringify({ ...defaultPreferences(), ...patch }),
    );
    expect(loadPreferences('u', 'w').preferences).toBeNull();
  }
});

it('normalizes case-insensitive timezone inputs before applying them to topic activity', () => {
  const preferences = { ...defaultPreferences(), timezone: 'america/new_york' };
  savePreferences('u', 'w', preferences);
  expect(loadPreferences('u', 'w').preferences?.timezone).toBe(
    'America/New_York',
  );
});
