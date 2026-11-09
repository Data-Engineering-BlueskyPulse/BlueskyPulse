import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import { createScope, scopeLabels } from '../lib/activity-hours-route';
import {
  hourMetrics,
  type HourQuery,
  type Scope,
  type ScopeKind,
  type HourMetric,
  type HourCatalogue,
} from '../types/activity-hours.types';
export function ActivityHourFilters({
  value,
  catalogue,
  zones,
  error,
  valid,
  onChange,
  onScope,
  onApply,
}: {
  value: HourQuery;
  catalogue: HourCatalogue;
  zones: string[];
  error: unknown;
  valid: boolean;
  onChange: (q: HourQuery) => void;
  onScope: (scope: Scope) => void;
  onApply: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const errors = error instanceof ApiError ? error.fields : {};
  useEffect(() => {
    if (error)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [error]);
  const access = (field: string) => ({
    'aria-invalid': Boolean(errors[field]),
    'aria-describedby': errors[field] ? `hours-field-${field}` : undefined,
  });
  const feedback = (field: string) =>
    errors[field] ? (
      <small className="form-error" id={`hours-field-${field}`}>
        {errors[field]}
      </small>
    ) : null;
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
      <p>
        Edits take effect after Apply. Each scope is observed independently.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Scope
            <select
              name="kind"
              value={value.kind}
              onChange={(event) => {
                const kind = event.target.value as ScopeKind;
                onScope(
                  createScope(kind, scopeLabels(catalogue, kind)[0]?.id ?? ''),
                );
              }}
            >
              <option value="all">All activity</option>
              <option value="topic">Topic</option>
              <option value="language">Language</option>
              <option value="hashtag">Hashtag</option>
            </select>
          </label>
        </div>
        {value.kind !== 'all' && (
          <div className="post-filter-field min-w-0">
            <label>
              Scope value
              <select
                name="value"
                value={valid ? value.value : ''}
                {...access('value')}
                onChange={(event) =>
                  onScope(createScope(value.kind, event.target.value))
                }
              >
                <option value="" disabled>
                  Select a value
                </option>
                {scopeLabels(catalogue, value.kind).map((label) => (
                  <option key={label.id} value={label.id}>
                    {label.name}
                  </option>
                ))}
              </select>
            </label>
            {feedback('value')}
          </div>
        )}
        {(['from', 'to'] as const).map((field) => (
          <div className="post-filter-field min-w-0" key={field}>
            <label>
              {field === 'from' ? 'From (UTC)' : 'To (UTC, exclusive)'}
              <input
                name={field}
                type="text"
                spellCheck={false}
                value={value[field]}
                {...access(field)}
                onChange={(event) =>
                  onChange({ ...value, [field]: event.target.value })
                }
              />
            </label>
            {feedback(field)}
          </div>
        ))}
        <div className="post-filter-field min-w-0">
          <label>
            Display timezone
            <select
              name="timezone"
              value={value.timezone}
              {...access('timezone')}
              onChange={(event) =>
                onChange({ ...value, timezone: event.target.value })
              }
            >
              {zones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
          </label>
          {feedback('timezone')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Activity metric
            <select
              name="metric"
              value={value.metric}
              onChange={(event) =>
                onChange({ ...value, metric: event.target.value as HourMetric })
              }
            >
              {Object.entries(hourMetrics).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top slots
            <select
              name="top_n"
              value={value.top_n}
              onChange={(event) =>
                onChange({ ...value, top_n: Number(event.target.value) })
              }
            >
              <option value="5">5</option>
              <option value="10">10</option>
            </select>
          </label>
        </div>
        <button
          className="button hours-filter-submit [align-self:end]"
          type="submit"
          disabled={!valid}
        >
          Apply filters
        </button>
      </fieldset>
    </form>
  );
}
