import { useEffect, useRef } from 'react';
import { ApiError } from '../../../lib/http';
import type {
  LanguageCatalogue,
  LanguageQuery,
} from '../types/language-analytics.types';
const textFields = {
  from: 'From (UTC)',
  to: 'To (UTC, exclusive)',
  timezone: 'Display timezone',
} as const;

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
            <select
              name="scope"
              {...accessibility('scope')}
              value={isSelectionValid ? value.scope : ''}
              onChange={(event) =>
                onSelection({
                  ...value,
                  scope: event.target.value as LanguageQuery['scope'],
                  label:
                    event.target.value === 'topic'
                      ? (catalogue.topics[0]?.id ?? null)
                      : null,
                })
              }
            >
              <option value="" disabled>
                Select a scope
              </option>
              <option value="all">All posts</option>
              <option value="topic">One topic</option>
            </select>
          </label>
          {feedback('scope')}
        </div>
        {value.scope === 'topic' && (
          <div className="post-filter-field min-w-0">
            <label>
              Topic
              <select
                name="label"
                {...accessibility('label')}
                value={value.label ?? ''}
                onChange={(event) =>
                  onSelection({ ...value, label: event.target.value })
                }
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
            {feedback('label')}
          </div>
        )}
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
