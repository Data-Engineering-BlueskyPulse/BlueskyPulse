import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import { Select } from '../../../components/shared/Select';
import {
  interactionTypes,
  type PostCatalogue,
  type PostScope,
  type TopPostsQuery,
} from '../types/top-posts.types';
const scopeOptions = [
  { value: '', label: 'Select a scope', disabled: true },
  { value: 'all', label: 'All posts' },
  { value: 'topic', label: 'One topic' },
  { value: 'hashtag', label: 'One hashtag' },
];
const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];
const topNOptions = [5, 10, 20].map((size) => ({
  value: String(size),
  label: String(size),
}));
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
            <Select
              {...fieldAccessibility('scope')}
              name="scope"
              value={isSelectionValid ? value.scope : ''}
              onChange={(scope) => onSelectScope(scope as PostScope)}
              options={scopeOptions}
            />
          </label>
          <PostFilterError field={'scope'} errors={fieldErrors} />
        </div>
        {value.scope !== 'all' && (
          <div className="post-filter-field min-w-0">
            <label>
              Label
              <Select
                {...fieldAccessibility('label')}
                name="label"
                value={value.label ?? ''}
                onChange={onSelectLabel}
                options={[
                  { value: '', label: 'Select a label', disabled: true },
                  ...labels.map((label) => ({
                    value: label.id,
                    label: label.name,
                  })),
                ]}
              />
            </label>
            <PostFilterError field={'label'} errors={fieldErrors} />
          </div>
        )}
        <div className="post-filter-field min-w-0">
          <label>
            Time range
            <Select
              {...fieldAccessibility('time_range')}
              name="time_range"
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
            <Select
              {...fieldAccessibility('top_n')}
              name="top_n"
              value={String(value.top_n)}
              onChange={(size) => onChange({ ...value, top_n: Number(size) })}
              options={topNOptions}
            />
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
