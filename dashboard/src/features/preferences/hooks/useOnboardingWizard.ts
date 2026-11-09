import { useState } from 'react';
import { useViewingPreferences } from './preferences-context';
import type { TopicCatalogue } from './useTopicCatalogue';
import { availableTopicIds } from '../lib/topic-selection';
import { defaultPreferences } from '../lib/preferences-storage';
import {
  buildPreferencesFromForm,
  preferencesToForm,
} from '../lib/preferences-form';
import type { ViewingGoal } from '../lib/goals';
import type {
  PreferencesFormValues,
  ViewingPreferences,
} from '../types/preferences.types';

export const onboardingSteps = ['Goal', 'Topics', 'Display', 'Review'] as const;
export type OnboardingStep = 1 | 2 | 3 | 4;
export type OnboardingDraft = Omit<PreferencesFormValues, 'goal'> & {
  goal: ViewingGoal | null;
};

// The draft lives only in this hook: Back and Edit keep it, and nothing is
// written to storage until finish() (or skip() on a first run).
export function useOnboardingWizard(catalogue: TopicCatalogue) {
  const context = useViewingPreferences();
  const [isFirstRun] = useState(() => !context?.preferences);
  const [step, setStep] = useState<OnboardingStep>(1);
  const [draft, setDraft] = useState<OnboardingDraft>(() =>
    context?.preferences
      ? preferencesToForm(context.preferences)
      : { ...preferencesToForm(defaultPreferences()), goal: null },
  );
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState<ViewingPreferences | null>(null);

  const blocker =
    step === 1 && !draft.goal ? 'Choose a goal to continue.' : null;

  function update(changes: Partial<OnboardingDraft>) {
    setError(undefined);
    setDraft((current) => ({ ...current, ...changes }));
  }

  const availableSelectedTopics =
    catalogue.status === 'available'
      ? availableTopicIds(draft.selectedTopics, catalogue.labels)
      : draft.selectedTopics;

  function buildPreferencesFromDraft() {
    return buildPreferencesFromForm({
      ...draft,
      goal: draft.goal ?? 'general',
      selectedTopics: availableSelectedTopics,
    });
  }

  function goTo(target: OnboardingStep) {
    setError(undefined);
    setStep(target);
  }

  function next() {
    if (blocker) return;
    if (step === 3) {
      try {
        buildPreferencesFromDraft();
      } catch (failure) {
        setError(failure);
        return;
      }
    }
    if (step === 4) finish();
    else goTo((step + 1) as OnboardingStep);
  }

  function finish() {
    if (saved) return;
    try {
      const preferences = buildPreferencesFromDraft();
      context?.save(preferences);
      setSaved(preferences);
    } catch (failure) {
      setStep(3);
      setError(failure);
    }
  }

  function skip() {
    context?.save(defaultPreferences());
  }

  return {
    step,
    draft,
    availableSelectedTopics,
    update,
    blocker,
    error,
    next,
    back: () => goTo(Math.max(1, step - 1) as OnboardingStep),
    goTo,
    skip,
    saved,
    isFirstRun,
    isPersistent: context?.persistent !== false,
  };
}
