import { goalOptions, shownFirst, type ViewingGoal } from '../../lib/goals';

export function GoalStep({
  goal,
  onChange,
}: {
  goal: ViewingGoal | null;
  onChange: (goal: ViewingGoal) => void;
}) {
  return (
    <div className="persona-grid">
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
            <span className="pcard-top" aria-hidden="true">
              <span className="pcard-mark">{option.mark}</span>
              {selected && <span className="pcard-check">✓</span>}
            </span>
            <span className="pcard-title">{option.label}</span>
            <span>{option.description}</span>
            <span className="pcard-order">
              Shown first: {shownFirst(option.id).join(', ')}
            </span>
          </button>
        );
      })}
    </div>
  );
}
