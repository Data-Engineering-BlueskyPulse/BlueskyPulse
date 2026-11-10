import { Select } from '../../../components/shared/Select';
import type {
  TopicActivityQuery,
  TopicLabel,
} from '../types/topic-activity.types';
const kindOptions = [
  { value: 'topic', label: 'Topic' },
  { value: 'hashtag', label: 'Hashtag' },
];
const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];
const bucketOptions = [
  { value: 'hour', label: '1 hour' },
  { value: 'minute', label: '1 minute' },
];
const topNOptions = [5, 10, 20].map((size) => ({
  value: String(size),
  label: String(size),
}));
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
          <Select
            value={value.kind}
            onChange={(kind) =>
              onChangeKind(kind as TopicActivityQuery['kind'])
            }
            options={kindOptions}
          />
        </label>
        <label>
          Time range
          <Select
            value=""
            onChange={(hours) =>
              onChange({
                ...value,
                to: end,
                from: new Date(
                  Date.parse(end) - Number(hours) * 3600000,
                ).toISOString(),
              })
            }
            options={quickRanges}
          />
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
          <Select
            value={value.bucket}
            onChange={(bucket) =>
              onChange({
                ...value,
                bucket: bucket as TopicActivityQuery['bucket'],
              })
            }
            options={bucketOptions}
          />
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
          <Select
            value={String(value.top_n)}
            onChange={(size) => onChange({ ...value, top_n: Number(size) })}
            options={topNOptions}
          />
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
