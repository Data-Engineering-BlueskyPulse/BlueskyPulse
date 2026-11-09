import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import {
  interactionTypes,
  type PostCatalogue,
  type PostScope,
  type TopPostsQuery,
} from '../types/top-posts.types';
export function TopPostsFilters({
  value,
  error,
  catalogue,
  end,
  isSelectionValid,
  onChange,
  onSelectScope,
  onSelectLabel,
  onApply,
}: {
  value: TopPostsQuery;
  error?: unknown;
  catalogue: PostCatalogue;
  end: string;
  isSelectionValid: boolean;
  onChange: (query: TopPostsQuery) => void;
  onSelectScope: (scope: PostScope) => void;
  onSelectLabel: (label: string) => void;
  onApply: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const fieldErrors = error instanceof ApiError ? error.fields : {};
  useEffect(() => {
    if (error)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [error]);
  function fieldAccessibility(field: string) {
    return {
      'aria-invalid': Boolean(fieldErrors[field]),
      'aria-describedby': fieldErrors[field]
        ? `post-filter-error-${field}`
        : undefined,
    };
  }
  const labels =
    value.scope === 'topic' ? catalogue.topics : catalogue.hashtags;
  return (
    <form
      ref={form}
      className="post-volume-filters"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <p className="empty-note">
        Edits take effect after Apply. Counts reflect interactions received in
        the selected window, including engagement on older posts.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Scope
            <select
              {...fieldAccessibility('scope')}
              name="scope"
              value={isSelectionValid ? value.scope : ''}
              onChange={(event) =>
                onSelectScope(event.target.value as PostScope)
              }
            >
              <option value="" disabled>
                Select a scope
              </option>
              <option value="all">All posts</option>
              <option value="topic">One topic</option>
              <option value="hashtag">One hashtag</option>
            </select>
          </label>
          <PostFilterError field={'scope'} errors={fieldErrors} />
        </div>
        {value.scope !== 'all' && (
          <div className="post-filter-field min-w-0">
            <label>
              Label
              <select
                {...fieldAccessibility('label')}
                name="label"
                value={value.label ?? ''}
                onChange={(event) => onSelectLabel(event.target.value)}
              >
                <option value="" disabled>
                  Select a label
                </option>
                {labels.map((label) => (
                  <option value={label.id} key={label.id}>
                    {label.name}
                  </option>
                ))}
              </select>
            </label>
            <PostFilterError field={'label'} errors={fieldErrors} />
          </div>
        )}
        <div className="post-filter-field min-w-0">
          <label>
            Time range
            <select
              {...fieldAccessibility('time_range')}
              name="time_range"
              value=""
              onChange={(event) =>
                onChange({
                  ...value,
                  to: end,
                  from: new Date(
                    Date.parse(end) - Number(event.target.value) * 3600000,
                  ).toISOString(),
                })
              }
            >
              <option value="" disabled>
                Custom / quick select
              </option>
              <option value="1">1 hour</option>
              <option value="24">24 hours</option>
              <option value="168">7 days</option>
            </select>
          </label>
          <PostFilterError field={'time_range'} errors={fieldErrors} />
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            From (UTC)
            <input
              {...fieldAccessibility('from')}
              required
              name="from"
              value={value.from}
              onChange={(event) =>
                onChange({ ...value, from: event.target.value })
              }
            />
          </label>
          <PostFilterError field={'from'} errors={fieldErrors} />
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            To (UTC, exclusive)
            <input
              {...fieldAccessibility('to')}
              required
              name="to"
              value={value.to}
              onChange={(event) =>
                onChange({ ...value, to: event.target.value })
              }
            />
          </label>
          <PostFilterError field={'to'} errors={fieldErrors} />
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Display timezone
            <input
              {...fieldAccessibility('timezone')}
              required
              name="timezone"
              value={value.timezone}
              onChange={(event) =>
                onChange({ ...value, timezone: event.target.value })
              }
            />
          </label>
          <PostFilterError field={'timezone'} errors={fieldErrors} />
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top N
            <select
              {...fieldAccessibility('top_n')}
              name="top_n"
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
          <PostFilterError field={'top_n'} errors={fieldErrors} />
        </div>
        {interactionTypes.map((type) => (
          <div className="post-filter-field min-w-0" key={type}>
            <label>
              {type[0].toUpperCase() + type.slice(1)} weight
              <input
                {...fieldAccessibility(`weight_${type}`)}
                required
                type="number"
                name={`weight_${type}`}
                inputMode="numeric"
                min="0"
                max="100"
                step="1"
                value={
                  Number.isNaN(value.weights[type]) ? '' : value.weights[type]
                }
                onChange={(event) =>
                  onChange({
                    ...value,
                    weights: {
                      ...value.weights,
                      [type]:
                        event.target.value === ''
                          ? NaN
                          : Number(event.target.value),
                    },
                  })
                }
              />
            </label>
            <PostFilterError field={`weight_${type}`} errors={fieldErrors} />
          </div>
        ))}
        <button className="button primary" disabled={!isSelectionValid}>
          Apply filters
        </button>
      </fieldset>
    </form>
  );
}

function PostFilterError({
  field,
  errors,
}: {
  field: string;
  errors: Record<string, string>;
}) {
  return errors[field] ? (
    <small className="form-error" id={`post-filter-error-${field}`}>
      {errors[field]}
    </small>
  ) : null;
}
