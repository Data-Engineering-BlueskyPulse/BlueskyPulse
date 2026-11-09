import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import {
  authorMetrics,
  type AuthorCatalogue,
  type AuthorMetric,
  type AuthorRankingQuery,
} from '../types/author-analytics.types';
const labels = {
  from: 'From (UTC)',
  to: 'To (UTC, exclusive)',
  timezone: 'Display timezone',
};
export function AuthorFilters({
  value,
  catalogue,
  error,
  isSelectionValid,
  end,
  onChange,
  onTopic,
  onApply,
}: {
  value: AuthorRankingQuery;
  catalogue: AuthorCatalogue;
  error: unknown;
  isSelectionValid: boolean;
  end: string;
  onChange: (query: AuthorRankingQuery) => void;
  onTopic: (topic: string) => void;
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
  function fieldAccessibility(field: string) {
    return {
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? `author-error-${field}` : undefined,
    };
  }
  function renderFieldError(field: string) {
    return errors[field] ? (
      <small className="form-error" id={`author-error-${field}`}>
        {errors[field]}
      </small>
    ) : null;
  }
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
        Edits take effect after Apply. Choose one topic and rank recipient
        authors in the selected window.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Topic
            <select
              name="topic_id"
              {...fieldAccessibility('topic_id')}
              value={isSelectionValid ? value.topic_id : ''}
              onChange={(event) => onTopic(event.target.value)}
            >
              <option value="" disabled>
                Select a topic
              </option>
              {catalogue.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
          </label>
          {renderFieldError('topic_id')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Ranking metric
            <select
              name="metric"
              {...fieldAccessibility('metric')}
              value={value.metric}
              onChange={(event) =>
                onChange({
                  ...value,
                  metric: event.target.value as AuthorMetric,
                })
              }
            >
              {Object.entries(authorMetrics).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {renderFieldError('metric')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top N
            <select
              name="top_n"
              {...fieldAccessibility('top_n')}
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
          {renderFieldError('top_n')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Time range
            <select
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
        </div>
        {(['from', 'to', 'timezone'] as const).map((field) => (
          <div className="post-filter-field min-w-0" key={field}>
            <label>
              {labels[field]}
              <input
                name={field}
                required
                {...fieldAccessibility(field)}
                value={value[field]}
                onChange={(event) =>
                  onChange({ ...value, [field]: event.target.value })
                }
              />
            </label>
            {renderFieldError(field)}
          </div>
        ))}
        <button
          className="button primary author-filter-submit [align-self:end]"
          disabled={!isSelectionValid}
        >
          Apply filters
        </button>
      </fieldset>
    </form>
  );
}
