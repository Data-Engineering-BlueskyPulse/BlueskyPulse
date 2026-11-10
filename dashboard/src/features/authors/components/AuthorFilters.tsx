import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import { Select } from '../../../components/shared/Select';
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
const metricOptions = Object.entries(authorMetrics).map(([key, label]) => ({
  value: key,
  label,
}));
const topNOptions = [5, 10, 20].map((size) => ({
  value: String(size),
  label: String(size),
}));
const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];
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
            <Select
              name="topic_id"
              {...fieldAccessibility('topic_id')}
              value={isSelectionValid ? value.topic_id : ''}
              onChange={onTopic}
              options={[
                { value: '', label: 'Select a topic', disabled: true },
                ...catalogue.topics.map((topic) => ({
                  value: topic.id,
                  label: topic.name,
                })),
              ]}
            />
          </label>
          {renderFieldError('topic_id')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Ranking metric
            <Select
              name="metric"
              {...fieldAccessibility('metric')}
              value={value.metric}
              onChange={(metric) =>
                onChange({ ...value, metric: metric as AuthorMetric })
              }
              options={metricOptions}
            />
          </label>
          {renderFieldError('metric')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top N
            <Select
              name="top_n"
              {...fieldAccessibility('top_n')}
              value={String(value.top_n)}
              onChange={(size) => onChange({ ...value, top_n: Number(size) })}
              options={topNOptions}
            />
          </label>
          {renderFieldError('top_n')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Time range
            <Select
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
