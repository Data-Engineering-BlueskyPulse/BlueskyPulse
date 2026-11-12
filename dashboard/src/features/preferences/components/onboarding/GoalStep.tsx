import { goalOptions, shownFirst, type ViewingGoal } from '../../lib/goals';

export function GoalStep({
  goal,
  onChange,
}: {
  goal: ViewingGoal | null;
  onChange: (goal: ViewingGoal) => void;
}) {
  return (
    <div className="persona-grid grid grid-cols-[repeat(auto-fit,_minmax(min(260px,_100%),_1fr))] gap-[16px]">
      {goalOptions.map((option) => {
        const selected = goal === option.id;
        return (
          <button
            key={option.id}
            type="button"
            className="pcard"
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
          >
            <span
              className="pcard-top flex justify-between items-center w-full text-accent text-[22px] leading-[1]"
              aria-hidden="true"
            >
              <span className="pcard-mark">{option.mark}</span>
              {selected && <span className="pcard-check text-[18px]">✓</span>}
            </span>
            <span className="pcard-title">{option.label}</span>
            <span>{option.description}</span>
            <span className="pcard-order text-[13px] text-muted">
              Shown first: {shownFirst(option.id).join(', ')}
            </span>
          </button>
        );
      })}
    </div>
  );
}
