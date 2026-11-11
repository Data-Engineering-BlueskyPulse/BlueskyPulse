import { Select } from '../../../components/shared/Select';
import { useFieldErrors } from '../../../components/shared/useFieldErrors';
import { createScope, scopeLabels } from '../lib/activity-hours-route';
import {
  hourMetrics,
  type HourQuery,
  type Scope,
  type ScopeKind,
  type HourMetric,
  type HourCatalogue,
} from '../types/activity-hours.types';
const kindOptions = [
  { value: 'all', label: 'All activity' },
  { value: 'topic', label: 'Topic' },
  { value: 'language', label: 'Language' },
  { value: 'hashtag', label: 'Hashtag' },
];
const metricOptions = Object.entries(hourMetrics).map(([id, name]) => ({
  value: id,
  label: name,
}));
const topSlotOptions = [
  { value: '5', label: '5' },
  { value: '10', label: '10' },
];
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
  const fields = useFieldErrors(error, 'hours-field-');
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
      <p>
        Edits take effect after Apply. Each scope is observed independently.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Scope
            <Select
              name="kind"
              value={value.kind}
              onChange={(next) => {
                const kind = next as ScopeKind;
                onScope(
                  createScope(kind, scopeLabels(catalogue, kind)[0]?.id ?? ''),
                );
              }}
              options={kindOptions}
            />
          </label>
        </div>
        {value.kind !== 'all' && (
          <div className="post-filter-field min-w-0">
            <label>
              Scope value
              <Select
                name="value"
                value={valid ? value.value : ''}
                {...fields.describe('value')}
                onChange={(next) => onScope(createScope(value.kind, next))}
                options={[
                  { value: '', label: 'Select a value', disabled: true },
                  ...scopeLabels(catalogue, value.kind).map((label) => ({
                    value: label.id,
                    label: label.name,
                  })),
                ]}
              />
            </label>
            {fields.message('value')}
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
                {...fields.describe(field)}
                onChange={(event) =>
                  onChange({ ...value, [field]: event.target.value })
                }
              />
            </label>
            {fields.message(field)}
          </div>
        ))}
        <div className="post-filter-field min-w-0">
          <label>
            Display timezone
            <Select
              name="timezone"
              value={value.timezone}
              {...fields.describe('timezone')}
              onChange={(timezone) => onChange({ ...value, timezone })}
              options={zones.map((zone) => ({ value: zone, label: zone }))}
            />
          </label>
          {fields.message('timezone')}
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Activity metric
            <Select
              name="metric"
              value={value.metric}
              onChange={(metric) =>
                onChange({ ...value, metric: metric as HourMetric })
              }
              options={metricOptions}
            />
          </label>
        </div>
        <div className="post-filter-field min-w-0">
          <label>
            Top slots
            <Select
              name="top_n"
              value={String(value.top_n)}
              onChange={(size) => onChange({ ...value, top_n: Number(size) })}
              options={topSlotOptions}
            />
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
