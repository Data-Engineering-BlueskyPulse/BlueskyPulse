import { Select } from '../../../components/shared/Select';
import { useFieldErrors } from '../../../components/shared/useFieldErrors';
import { WindowFields } from '../../../components/shared/WindowFields';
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
  const fields = useFieldErrors(error, 'post-filter-error-');
  const labels =
    value.scope === 'topic' ? catalogue.topics : catalogue.hashtags;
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
        Edits take effect after Apply. Counts reflect interactions received in
        the selected window, including engagement on older posts.
      </p>
      <fieldset>
        <div className="post-filter-field min-w-0">
          <label>
            Scope
            <Select
              {...fields.describe('scope')}
              name="scope"
              value={isSelectionValid ? value.scope : ''}
              onChange={(scope) => onSelectScope(scope as PostScope)}
              options={scopeOptions}
            />
          </label>
          {fields.message('scope')}
        </div>
        {value.scope !== 'all' && (
          <div className="post-filter-field min-w-0">
            <label>
              Label
              <Select
                {...fields.describe('label')}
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
            {fields.message('label')}
          </div>
        )}
        <WindowFields
          value={value}
          end={end}
          fields={fields}
          onChange={onChange}
        />
        <div className="post-filter-field min-w-0">
          <label>
            Top N
            <Select
              {...fields.describe('top_n')}
              name="top_n"
              value={String(value.top_n)}
              onChange={(size) => onChange({ ...value, top_n: Number(size) })}
              options={topNOptions}
            />
          </label>
          {fields.message('top_n')}
        </div>
        {interactionTypes.map((type) => (
          <div className="post-filter-field min-w-0" key={type}>
            <label>
              {type[0].toUpperCase() + type.slice(1)} weight
              <input
                {...fields.describe(`weight_${type}`)}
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
            {fields.message(`weight_${type}`)}
          </div>
        ))}
        <button className="button primary" disabled={!isSelectionValid}>
          Apply filters
        </button>
      </fieldset>
    </form>
  );
}
