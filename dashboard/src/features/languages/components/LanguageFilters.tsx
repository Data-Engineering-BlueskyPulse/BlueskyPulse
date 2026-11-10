import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import { Select } from '../../../components/shared/Select';
import type {
  LanguageCatalogue,
  LanguageQuery,
} from '../types/language-analytics.types';
const textFields = {
  from: 'From (UTC)',
  to: 'To (UTC, exclusive)',
  timezone: 'Display timezone',
} as const;
const scopeOptions = [
  { value: '', label: 'Select a scope', disabled: true },
  { value: 'all', label: 'All posts' },
  { value: 'topic', label: 'One topic' },
];
const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];

export function LanguageFilters({
  value,
  catalogue,
  error,
  isSelectionValid,
  end,
  onChange,
  onSelection,
  onApply,
}: {
  value: LanguageQuery;
  catalogue: LanguageCatalogue;
  error: unknown;
  isSelectionValid: boolean;
  end: string;
  onChange: (query: LanguageQuery) => void;
  onSelection: (query: LanguageQuery) => void;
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
  function accessibility(field: string) {
    return {
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? `language-error-${field}` : undefined,
    };
  }
  function feedback(field: string) {
    return errors[field] ? (
      <small className="form-error" id={`language-error-${field}`}>
        {errors[field]}
      </small>
    ) : null;
  }
  return (
    <form
      ref={form}
      className="post-volume-filters language-filters"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <p className="empty-note">
        Choose one to five languages. Apply filters to update the results. Times
        are UTC; the end is exclusive.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Scope
            <Select
              name="scope"
              {...accessibility('scope')}
              value={isSelectionValid ? value.scope : ''}
              onChange={(scope) =>
                onSelection({
                  ...value,
                  scope: scope as LanguageQuery['scope'],
                  label:
                    scope === 'topic'
                      ? (catalogue.topics[0]?.id ?? null)
                      : null,
                })
              }
              options={scopeOptions}
            />
          </label>
          {feedback('scope')}
        </div>
        {value.scope === 'topic' && (
          <div className="post-filter-field min-w-0">
            <label>
              Topic
              <Select
                name="label"
                {...accessibility('label')}
                value={value.label ?? ''}
                onChange={(label) => onSelection({ ...value, label })}
                options={[
                  { value: '', label: 'Select a topic', disabled: true },
                  ...catalogue.topics.map((topic) => ({
                    value: topic.id,
                    label: topic.name,
                  })),
                ]}
              />
            </label>
            {feedback('label')}
          </div>
        )}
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
              {textFields[field]}
              <input
                name={field}
                required
                {...accessibility(field)}
                value={value[field]}
                onChange={(event) =>
                  onChange({ ...value, [field]: event.target.value })
                }
              />
            </label>
            {feedback(field)}
          </div>
        ))}
      </fieldset>
      <fieldset className="language-selection">
        <legend>Languages</legend>
        {catalogue.languages.map((lang) => (
          <label key={lang.code}>
            <input
              type="checkbox"
              name="langs"
              value={lang.code}
              checked={value.langs.includes(lang.code)}
              disabled={
                !value.langs.includes(lang.code) && value.langs.length >= 5
              }
              {...accessibility('langs')}
              onChange={(event) =>
                onSelection({
                  ...value,
                  langs: event.target.checked
                    ? [...value.langs, lang.code]
                    : value.langs.filter((code) => code !== lang.code),
                })
              }
            />
            {lang.name}
          </label>
        ))}
        {feedback('langs')}
      </fieldset>
      <button
        className="button primary"
        disabled={
          !isSelectionValid || value.langs.length < 1 || value.langs.length > 5
        }
      >
        Apply filters
      </button>
    </form>
  );
}
