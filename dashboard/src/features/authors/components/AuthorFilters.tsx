import { Select } from '../../../components/shared/Select';
import { useFieldErrors } from '../../../components/shared/useFieldErrors';
import { WindowFields } from '../../../components/shared/WindowFields';
import {
  authorMetrics,
  type AuthorCatalogue,
  type AuthorMetric,
  type AuthorRankingQuery,
} from '../types/author-analytics.types';
const metricOptions = Object.entries(authorMetrics).map(([key, label]) => ({
  value: key,
  label,
}));
const topNOptions = [5, 10, 20].map((size) => ({
  value: String(size),
  label: String(size),
}));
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
  const fields = useFieldErrors(error, 'author-error-');
  return (
    <form
      ref={fields.formRef}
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
              {...fields.describe('topic_id')}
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
          {fields.message('topic_id')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Ranking metric
            <Select
              name="metric"
              {...fields.describe('metric')}
              value={value.metric}
              onChange={(metric) =>
                onChange({ ...value, metric: metric as AuthorMetric })
              }
              options={metricOptions}
            />
          </label>
          {fields.message('metric')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top N
            <Select
              name="top_n"
              {...fields.describe('top_n')}
              value={String(value.top_n)}
              onChange={(size) => onChange({ ...value, top_n: Number(size) })}
              options={topNOptions}
            />
          </label>
          {fields.message('top_n')}
        </div>
        <WindowFields
          value={value}
          end={end}
          fields={fields}
          onChange={onChange}
        />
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
