import type { ReactNode } from 'react';
import { seriesColors } from '../../../../components/charts/series-colors';
import { goalOption, shownFirst } from '../../lib/goals';
import type {
  OnboardingDraft,
  OnboardingStep,
} from '../../hooks/useOnboardingWizard';
import { languageCodes } from '../../lib/language-codes';

export function ReviewStep({
  draft,
  topicName,
  languageName,
  onEdit,
}: {
  draft: OnboardingDraft;
  topicName: (id: string) => string;
  languageName: (code: string) => string;
  onEdit: (step: OnboardingStep) => void;
}) {
  const goal = goalOption(draft.goal ?? 'general');
  const languages = languageCodes(draft.languages);
  return (
    <>
      <div className="review">
        <ReviewRow title="Goal" step={1} onEdit={onEdit}>
          <span>{goal.label}</span>
          <span className="muted">
            Overview shows first: {shownFirst(goal.id).join(', ')}
          </span>
        </ReviewRow>
        <ReviewRow title="Topics" step={2} onEdit={onEdit}>
          {draft.selectedTopics.length ? (
            <span className="terms flex flex-wrap gap-[6px]">
              {draft.selectedTopics.map((id, index) => (
                <span className="tchip tchip-static" key={id}>
                  <i
                    className="dot"
                    style={{ background: seriesColors[index] }}
                  />
                  {topicName(id)}
                </span>
              ))}
            </span>
          ) : (
            <span>Dashboard defaults</span>
          )}
        </ReviewRow>
        <ReviewRow title="Languages" step={3} onEdit={onEdit}>
          <span>
            {languages.length
              ? languages.map(languageName).join(', ')
              : 'Catalogue defaults'}
          </span>
        </ReviewRow>
        <ReviewRow title="Timezone" step={3} onEdit={onEdit}>
          <span>{draft.timezone}</span>
        </ReviewRow>
      </div>
      <p className="note">
        Your choices are saved in this browser for this workspace. They change
        only how your dashboard is displayed; collection and processing rules
        stay the same.
      </p>
    </>
  );
}

function ReviewRow({
  title,
  step,
  onEdit,
  children,
}: {
  title: string;
  step: OnboardingStep;
  onEdit: (step: OnboardingStep) => void;
  children: ReactNode;
}) {
  return (
    <div className="rrow">
      <b>{title}</b>
      <div className="rrow-value flex flex-col gap-[6px] min-w-0 wrap-anywhere">
        {children}
      </div>
      <button
        type="button"
        className="btn-ghost sm"
        aria-label={`Edit ${title.toLowerCase()}`}
        onClick={() => onEdit(step)}
      >
        Edit
      </button>
    </div>
  );
}
