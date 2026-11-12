import {
  onboardingSteps,
  type OnboardingStep,
} from '../../hooks/useOnboardingWizard';

export function SetupProgress({
  currentStep,
}: {
  currentStep: OnboardingStep;
}) {
  return (
    <ol className="steps" aria-label="Setup progress">
      {onboardingSteps.map((name, index) => {
        const number = index + 1;
        return (
          <li
            key={name}
            className={
              number === currentStep
                ? 'on'
                : number < currentStep
                  ? 'done'
                  : undefined
            }
            aria-current={number === currentStep ? 'step' : undefined}
          >
            <b aria-hidden="true">{number < currentStep ? '✓' : number}</b>
            {name}
            {number < currentStep && <span className="sr-only"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}
