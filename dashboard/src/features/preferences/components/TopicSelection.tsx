import { availableTopicIds } from '../lib/topic-selection';
import type { TopicLabel } from '../../topics/types/topic-activity.types';

export function TopicSelection({
  labels,
  selected,
  onChange,
}: {
  labels: TopicLabel[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const availableSelection = availableTopicIds(selected, labels);
  return (
    <fieldset className="preference-topics">
      <legend>Topics to follow (up to 5)</legend>
      <p className="empty-note">
        Leave topics unselected to use the dashboard defaults.
      </p>
      {selected.length !== availableSelection.length && (
        <p>Some saved topics are no longer available and will be ignored.</p>
      )}
      {!labels.length && (
        <p>No topics are available in the shared catalogue.</p>
      )}
      {labels.map((label) => (
        <label key={label.id}>
          <input
            type="checkbox"
            checked={availableSelection.includes(label.id)}
            disabled={
              availableSelection.length >= 5 &&
              !availableSelection.includes(label.id)
            }
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...availableSelection, label.id]
                  : availableSelection.filter((id) => id !== label.id),
              )
            }
          />
          {label.name}
        </label>
      ))}
    </fieldset>
  );
}
