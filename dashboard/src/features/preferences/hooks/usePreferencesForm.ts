import { availableTopicIds } from '../lib/topic-selection';
import { useState } from 'react';
import { useViewingPreferences } from './preferences-context';
import type { TopicCatalogue } from './useTopicCatalogue';
import type { PreferencesFormValues } from '../types/preferences.types';
import { defaultPreferences } from '../lib/preferences-storage';
import {
  buildPreferencesFromForm,
  preferencesToForm,
} from '../lib/preferences-form';

export function usePreferencesForm(catalogue: TopicCatalogue) {
  const preferencesContext = useViewingPreferences();
  const initialPreferences =
    preferencesContext?.preferences ?? defaultPreferences();
  const [values, setValues] = useState(() =>
    preferencesToForm(initialPreferences),
  );
  const [error, setError] = useState<unknown>();
  const [hasSaved, setHasSaved] = useState(false);

  function updateFields(changes: Partial<PreferencesFormValues>) {
    setHasSaved(false);
    setValues((current) => ({ ...current, ...changes }));
  }

  function save() {
    setError(undefined);
    setHasSaved(false);
    try {
      const selectedTopics =
        catalogue.status === 'available'
          ? availableTopicIds(values.selectedTopics, catalogue.labels)
          : values.selectedTopics;
      const preferences = buildPreferencesFromForm({
        ...values,
        selectedTopics,
      });
      preferencesContext?.save(preferences);
      updateFields({ timezone: preferences.timezone });
      setHasSaved(true);
    } catch (failure) {
      setError(failure);
    }
  }

  function resetToDefaults() {
    const defaults = defaultPreferences();
    preferencesContext?.save(defaults);
    setValues(preferencesToForm(defaults));
    setError(undefined);
    setHasSaved(true);
  }

  return {
    values,
    updateFields,
    save,
    resetToDefaults,
    error,
    hasSaved,
    hasExistingPreferences: Boolean(preferencesContext?.preferences),
    isPersistent: preferencesContext?.persistent !== false,
  };
}
