import type {
  TopicActivityQuery,
  TopicLabel,
} from '../types/topic-activity.types';
export function PostVolumeFilters({
  value,
  labels,
  isLoading,
  end,
  onChange,
  onChangeKind,
  onApply,
}: {
  value: TopicActivityQuery;
  labels: TopicLabel[];
  isLoading: boolean;
  end: string;
  onChange: (query: TopicActivityQuery) => void;
  onChangeKind: (kind: TopicActivityQuery['kind']) => void;
  onApply: () => void;
}) {
  return (
    <form
      className="post-volume-filters"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <fieldset disabled={isLoading}>
        <label>
          Label type
          <select
            value={value.kind}
            onChange={(event) =>
              onChangeKind(event.target.value as TopicActivityQuery['kind'])
            }
          >
            <option value="topic">Topic</option>
            <option value="hashtag">Hashtag</option>
          </select>
        </label>
        <label>
          Time range
          <select
            value=""
            onChange={(event) => {
              const hours = Number(event.target.value);
              onChange({
                ...value,
                to: end,
                from: new Date(Date.parse(end) - hours * 3600000).toISOString(),
              });
            }}
          >
            <option value="" disabled>
              Custom / quick select
            </option>
            <option value="1">1 hour</option>
            <option value="24">24 hours</option>
            <option value="168">7 days</option>
          </select>
        </label>
        <label>
          From (UTC)
          <input
            value={value.from}
            onChange={(event) =>
              onChange({ ...value, from: event.target.value })
            }
            required
          />
        </label>
        <label>
          To (UTC, exclusive)
          <input
            value={value.to}
            onChange={(event) => onChange({ ...value, to: event.target.value })}
            required
          />
        </label>
        <label>
          Bucket
          <select
            value={value.bucket}
            onChange={(event) =>
              onChange({
                ...value,
                bucket: event.target.value as TopicActivityQuery['bucket'],
              })
            }
          >
            <option value="hour">1 hour</option>
            <option value="minute">1 minute</option>
          </select>
        </label>
        <label>
          Display timezone
          <input
            value={value.timezone}
            onChange={(event) =>
              onChange({ ...value, timezone: event.target.value })
            }
            required
          />
        </label>
        <label>
          Top N
          <select
            value={value.top_n}
            onChange={(event) =>
              onChange({ ...value, top_n: Number(event.target.value) })
            }
          >
            {[5, 10, 20].map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </label>
        <div
          className="topic-label-options col-span-full flex flex-wrap gap-[1rem]"
          role="group"
          aria-label="Compare labels (up to 5)"
        >
          {labels.map((label) => (
            <label key={label.id}>
              <input
                type="checkbox"
                checked={value.labels.includes(label.id)}
                disabled={
                  !value.labels.includes(label.id) && value.labels.length >= 5
                }
                onChange={(event) =>
                  onChange({
                    ...value,
                    labels: event.target.checked
                      ? [...value.labels, label.id]
                      : value.labels.filter((id) => id !== label.id),
                  })
                }
              />
              {label.name}
            </label>
          ))}
        </div>
        <button className="button primary" disabled={!value.labels.length}>
          {isLoading ? 'Loading…' : 'Apply filters'}
        </button>
      </fieldset>
    </form>
  );
}
