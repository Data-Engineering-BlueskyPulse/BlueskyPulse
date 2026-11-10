import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import { Select } from '../../../components/shared/Select';
import type { OverviewSelection, TopicOptions } from '../types/overview.types';
export function OverviewFilters({
  value,
  options,
  error,
  canUseCurrent,
  focusErrors,
  refreshEnabled,
  canRefresh,
  disabledReason,
  onRefreshToggle,
  onChange,
  onApply,
}: {
  value: OverviewSelection;
  options: TopicOptions;
  error: unknown;
  canUseCurrent: boolean;
  focusErrors: boolean;
  refreshEnabled: boolean;
  canRefresh: boolean;
  disabledReason: string | null;
  onRefreshToggle: (enabled: boolean) => void;
  onChange: (selection: OverviewSelection) => void;
  onApply: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const fields = error instanceof ApiError ? error.fields : {};
  useEffect(() => {
    if (!error || !focusErrors) return;
    const target = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    if (target instanceof HTMLFieldSetElement)
      target.querySelector<HTMLElement>('input:not(:disabled)')?.focus();
    else target?.focus();
  }, [error, focusErrors]);
  const field = (name: string) => ({
    'aria-invalid': Boolean(fields[name]),
    'aria-describedby': fields[name] ? `error-${name}` : undefined,
  });
  return (
    <form
      ref={form}
      className="overview-filters"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <fieldset {...field('topics')}>
        <legend>Selected topics (up to 5)</legend>
        <div className="overview-topic-choices">
          {options.labels.map((label) => (
            <label key={label.id}>
              <input
                name="topics"
                type="checkbox"
                checked={value.topics.includes(label.id)}
                disabled={
                  value.topics.length >= 5 && !value.topics.includes(label.id)
                }
                onChange={(event) => {
                  const topics = event.target.checked
                    ? [...value.topics, label.id]
                    : value.topics.filter((id) => id !== label.id);
                  onChange({
                    ...value,
                    topics,
                    activeTopic: topics.includes(value.activeTopic)
                      ? value.activeTopic
                      : (topics[0] ?? ''),
                  });
                }}
              />
              {label.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="overview-filter-grid">
        <label>
          Active topic
          <Select
            name="active_topic"
            value={value.activeTopic}
            {...field('active_topic')}
            onChange={(activeTopic) => onChange({ ...value, activeTopic })}
            options={[
              { value: '', label: 'Select a topic', disabled: true },
              ...options.labels
                .filter((label) => value.topics.includes(label.id))
                .map((label) => ({ value: label.id, label: label.name })),
            ]}
          />
        </label>
        <label>
          Time range
          <Select
            name="range"
            value={value.range}
            {...field('range')}
            onChange={(range) =>
              onChange({ ...value, range: range as OverviewSelection['range'] })
            }
            options={[
              { value: 'custom', label: 'Fixed / custom window' },
              {
                value: 'last24h',
                label: 'Current 24 hours (live)',
                disabled: !canUseCurrent,
              },
            ]}
          />
        </label>
        <label>
          Display timezone
          <input
            name="timezone"
            list="overview-timezones"
            value={value.timezone}
            spellCheck={false}
            {...field('timezone')}
            onChange={(event) =>
              onChange({ ...value, timezone: event.target.value })
            }
          />
          <datalist id="overview-timezones">
            <option value="Asia/Ho_Chi_Minh" />
            <option value="UTC" />
          </datalist>
        </label>
        {value.range === 'custom' &&
          (['from', 'to'] as const).map((name) => (
            <label key={name}>
              {name === 'from' ? 'From (UTC)' : 'To (UTC, exclusive)'}
              <input
                name={name}
                value={value[name]}
                spellCheck={false}
                {...field(name)}
                onChange={(event) =>
                  onChange({ ...value, [name]: event.target.value })
                }
              />
            </label>
          ))}
        <button className="button overview-apply" type="submit">
          Apply overview filters
        </button>
      </div>
      <p className="empty-note">
        Edits stay draft until Apply. Panels use one applied window; focused
        pages open with their own time filters.
      </p>
      <label className="overview-refresh">
        <input
          type="checkbox"
          checked={refreshEnabled}
          disabled={!canRefresh}
          onChange={(event) => onRefreshToggle(event.target.checked)}
        />
        Refresh every 60 seconds
      </label>
      {disabledReason && <p className="empty-note">{disabledReason}</p>}
    </form>
  );
}
