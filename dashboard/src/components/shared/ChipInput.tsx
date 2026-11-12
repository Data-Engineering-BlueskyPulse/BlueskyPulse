import { useId, useState, type KeyboardEvent } from 'react';

// Free-text entries shown as chips. Enter or a comma adds the typed text;
// Backspace in an empty field removes the last chip.
export function ChipInput({
  label,
  values,
  onChange,
  placeholder,
  prefix = '',
  describedBy,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  // Shown before each chip, for example "#"; never part of the value.
  prefix?: string;
  describedBy?: string;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState('');

  function addDraft() {
    const entries = draft
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry && !values.includes(entry));
    if (entries.length) onChange([...values, ...entries]);
    setDraft('');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      // Enter must add a chip, not submit the surrounding form.
      event.preventDefault();
      addDraft();
    } else if (event.key === 'Backspace' && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  }

  return (
    <div className="chip-input">
      <label className="lbl" htmlFor={inputId}>
        {label}
      </label>
      <div className="combobox-field">
        {values.map((value) => (
          <span className="tchip" key={value}>
            {prefix}
            {value}
            <button
              type="button"
              aria-label={`Remove ${prefix}${value}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={inputId}
          className="combobox-input"
          autoComplete="off"
          spellCheck={false}
          placeholder={values.length ? '' : placeholder}
          aria-describedby={describedBy}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={addDraft}
        />
      </div>
    </div>
  );
}
