import { Select } from '../../../components/shared/Select';
import { useFieldErrors } from '../../../components/shared/useFieldErrors';
import { WindowFields } from '../../../components/shared/WindowFields';
import type {
  LanguageCatalogue,
  LanguageQuery,
} from '../types/language-analytics.types';
const scopeOptions = [
  { value: '', label: 'Select a scope', disabled: true },
  { value: 'all', label: 'All posts' },
  { value: 'topic', label: 'One topic' },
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
  const fields = useFieldErrors(error, 'language-error-');
  return (
    <form
      ref={fields.formRef}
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
              {...fields.describe('scope')}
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
          {fields.message('scope')}
        </div>
        {value.scope === 'topic' && (
          <div className="post-filter-field min-w-0">
            <label>
              Topic
              <Select
                name="label"
                {...fields.describe('label')}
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
            {fields.message('label')}
          </div>
        )}
        <WindowFields
          value={value}
          end={end}
          fields={fields}
          onChange={onChange}
        />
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
              {...fields.describe('langs')}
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
        {fields.message('langs')}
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
