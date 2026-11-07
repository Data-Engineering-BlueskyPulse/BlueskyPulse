import type {
  TopicActivityQuery,
  TopicLabel,
} from '../types/topic-activity.types';
export function PostVolumeFilters({
  value,
  labels,
  busy,
  end,
  change,
  kind,
  apply,
}: {
  value: TopicActivityQuery;
  labels: TopicLabel[];
  busy: boolean;
  end: string;
  change: (q: TopicActivityQuery) => void;
  kind: (k: TopicActivityQuery['kind']) => void;
  apply: () => void;
}) {
  return (
    <form
      className="post-volume-filters"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <fieldset disabled={busy}>
        <label>
          Label type
          <select
            value={value.kind}
            onChange={(e) => kind(e.target.value as TopicActivityQuery['kind'])}
          >
            <option value="topic">Topic</option>
            <option value="hashtag">Hashtag</option>
          </select>
        </label>
        <label>
          Time range
          <select
            value=""
            onChange={(e) => {
              const hours = Number(e.target.value);
              change({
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
            onChange={(e) => change({ ...value, from: e.target.value })}
            required
          />
        </label>
        <label>
          To (UTC, exclusive)
          <input
            value={value.to}
            onChange={(e) => change({ ...value, to: e.target.value })}
            required
          />
        </label>
        <label>
          Bucket
          <select
            value={value.bucket}
            onChange={(e) =>
              change({
                ...value,
                bucket: e.target.value as TopicActivityQuery['bucket'],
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
            onChange={(e) => change({ ...value, timezone: e.target.value })}
            required
          />
        </label>
        <label>
          Top N
          <select
            value={value.top_n}
            onChange={(e) =>
              change({ ...value, top_n: Number(e.target.value) })
            }
          >
            {[5, 10, 20].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <div
          className="topic-label-options"
          role="group"
          aria-label="Compare labels (up to 5)"
        >
          {labels.map((l) => (
            <label key={l.id}>
              <input
                type="checkbox"
                checked={value.labels.includes(l.id)}
                disabled={
                  !value.labels.includes(l.id) && value.labels.length >= 5
                }
                onChange={(e) =>
                  change({
                    ...value,
                    labels: e.target.checked
                      ? [...value.labels, l.id]
                      : value.labels.filter((id) => id !== l.id),
                  })
                }
              />
              {l.name}
            </label>
          ))}
        </div>
        <button className="button primary" disabled={!value.labels.length}>
          {busy ? 'Loading…' : 'Apply filters'}
        </button>
      </fieldset>
    </form>
  );
}
