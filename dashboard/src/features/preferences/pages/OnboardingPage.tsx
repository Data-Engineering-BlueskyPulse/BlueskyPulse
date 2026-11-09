import { BrandName } from '../../../components/shared/BrandName';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useTopicCatalogue } from '../hooks/useTopicCatalogue';
import { useLanguageCatalogue } from '../hooks/useLanguageCatalogue';
import {
  onboardingSteps,
  useOnboardingWizard,
} from '../hooks/useOnboardingWizard';
import { SharedTopicCatalogue } from '../components/SharedTopicCatalogue';
import { GoalStep } from '../components/onboarding/GoalStep';
import { TopicCards } from '../components/onboarding/TopicCards';
import { DisplayStep } from '../components/onboarding/DisplayStep';
import { ReviewStep } from '../components/onboarding/ReviewStep';
import { SetupReadyScreen } from '../components/onboarding/SetupReadyScreen';
import { SetupProgress } from '../components/onboarding/SetupProgress';

const stepCopy = [
  {
    title: 'What will you use BlueskyPulse for?',
    lead: 'Choose a goal to order your Overview. Every panel stays available, and you can change this later with Edit setup.',
  },
  {
    title: 'Choose the topics you want to follow',
    lead: 'Pick up to 5 topics from the shared analytics catalogue. Overview compares them side by side.',
  },
  {
    title: 'Languages and timezone',
    lead: 'Optional. These settings change how your dashboard is displayed.',
  },
  {
    title: 'Review your setup',
    lead: 'Check your choices before saving. You can edit any of them.',
  },
];

export function OnboardingPage({ permissions }: { permissions: string[] }) {
  const navigate = useNavigate();
  const location = useLocation();
  const catalogue = useTopicCatalogue(permissions);
  const languages = useLanguageCatalogue(permissions);
  const wizard = useOnboardingWizard(catalogue);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(wizard.step);
  const returnTo = (location.state as { from?: string } | null)?.from ?? '/';

  useEffect(() => {
    if (previousStep.current === wizard.step) return;
    previousStep.current = wizard.step;
    heading.current?.focus();
  }, [wizard.step]);

  function topicName(id: string) {
    return catalogue.labels.find((label) => label.id === id)?.name ?? id;
  }
  function languageName(code: string) {
    return (
      languages.languages.find((language) => language.code === code)?.name ??
      code
    );
  }
  if (wizard.saved)
    return (
      <SetupReadyScreen
        preferences={wizard.saved}
        topicName={topicName}
        isPersistent={wizard.isPersistent}
      />
    );

  const { step, draft } = wizard;
  const copy = stepCopy[step - 1];

  function skipOrCancelSetup() {
    if (wizard.isFirstRun) wizard.skip();
    navigate(returnTo, { replace: true });
  }

  return (
    <div className="ob-screen min-h-[100dvh] bg-canvas">
      <div className="ob">
        <div className="ob-top flex justify-between items-center gap-[16px] flex-wrap">
          <span className="brand">
            <BrandName />
          </span>
          <button
            type="button"
            className="btn-ghost"
            onClick={skipOrCancelSetup}
          >
            {wizard.isFirstRun ? 'Skip setup' : 'Cancel'}
          </button>
        </div>
        {!wizard.isPersistent && (
          <p className="notice">
            Browser storage is unavailable. Your setup will last for this
            session only.
          </p>
        )}
        <SetupProgress currentStep={step} />
        <div className="ob-head flex flex-col gap-[8px]">
          <p className="step-count m-0 text-[13px] text-muted font-semibold">
            Step {step} of {onboardingSteps.length}
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {copy.title}
          </h1>
          <p className="lead">{copy.lead}</p>
        </div>
        {step === 1 && (
          <GoalStep
            goal={draft.goal}
            onChange={(goal) => wizard.update({ goal })}
          />
        )}
        {step === 2 && (
          <SharedTopicCatalogue
            catalogue={catalogue}
            selected={draft.selectedTopics}
            onChange={(selectedTopics) => wizard.update({ selectedTopics })}
            Picker={TopicCards}
          />
        )}
        {step === 3 && (
          <DisplayStep
            draft={draft}
            languages={languages}
            onChange={wizard.update}
          />
        )}
        {step === 4 && (
          <ReviewStep
            draft={{ ...draft, selectedTopics: wizard.availableSelectedTopics }}
            topicName={topicName}
            languageName={languageName}
            onEdit={wizard.goTo}
          />
        )}
        <FormFeedback error={wizard.error} />
      </div>
      <div className="ob-foot">
        <div className="ob-foot-in max-w-[1080px] m-[0_auto] flex gap-[12px] items-center justify-between flex-wrap">
          <div>
            {step > 1 && (
              <button
                type="button"
                className="btn btn-sec"
                onClick={wizard.back}
              >
                Back
              </button>
            )}
          </div>
          <div className="ob-foot-actions flex gap-[12px] items-center flex-wrap justify-end text-[13px]">
            {wizard.blocker && (
              <span id="setup-blocker" className="muted">
                {wizard.blocker}
              </span>
            )}
            <button
              type="button"
              className="btn"
              disabled={Boolean(wizard.blocker)}
              aria-describedby={wizard.blocker ? 'setup-blocker' : undefined}
              onClick={wizard.next}
            >
              {step < 4
                ? 'Continue'
                : wizard.isFirstRun
                  ? 'Create dashboard'
                  : 'Save setup'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
