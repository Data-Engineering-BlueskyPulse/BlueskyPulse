import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export type ComboboxOption = {
  id: string;
  label: string;
  detail?: string;
  hint?: string;
};

// ARIA combobox with a listbox of unselected options; chosen options are removable chips.
export function MultiSelectCombobox({
  label,
  options,
  selectedIds,
  onChange,
  placeholder = 'Search…',
  emptyText = 'No matches.',
  disabled = false,
  lockedIds = [],
}: {
  label: string;
  options: ComboboxOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  // Chips that cannot be removed here (for example people the User role keeps).
  lockedIds?: string[];
}) {
  const baseId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const byId = useMemo(
    () => new Map(options.map((option) => [option.id, option])),
    [options],
  );
  const chosen = selectedIds
    .map((id) => byId.get(id))
    .filter((option): option is ComboboxOption => Boolean(option));
  const needle = query.trim().toLowerCase();
  const visible = options.filter(
    (option) =>
      !selectedIds.includes(option.id) &&
      `${option.label} ${option.detail ?? ''}`.toLowerCase().includes(needle),
  );
  const listId = `${baseId}-list`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const activeOption = isOpen ? visible[activeIndex] : undefined;

  function choose(option: ComboboxOption) {
    onChange([...selectedIds, option.id]);
    setQuery('');
    setActiveIndex(0);
    input.current?.focus();
  }

  function remove(id: string) {
    onChange(selectedIds.filter((selected) => selected !== id));
    input.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.min(index + 1, visible.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && isOpen && activeOption) {
      event.preventDefault();
      choose(activeOption);
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setIsOpen(false);
    } else if (event.key === 'Backspace' && !query) {
      const removable = selectedIds.filter((id) => !lockedIds.includes(id));
      if (removable.length) remove(removable[removable.length - 1]);
    }
  }

  return (
    <div className="combobox relative">
      <label className="lbl" htmlFor={`${baseId}-input`}>
        {label}
      </label>
      <div className="combobox-field">
        {chosen.map((option) => (
          <span className="tchip" key={option.id}>
            {option.label}
            {!lockedIds.includes(option.id) && (
              <button
                type="button"
                aria-label={`Remove ${option.label}`}
                disabled={disabled}
                onClick={() => remove(option.id)}
              >
                ×
              </button>
            )}
          </span>
        ))}
        <input
          ref={input}
          id={`${baseId}-input`}
          className="combobox-input"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeOption ? optionId(activeIndex) : undefined
          }
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={chosen.length ? '' : placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => setIsOpen(false)}
          onKeyDown={handleKeyDown}
        />
      </div>
      {isOpen && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="combobox-list"
          // Keep focus in the input while an option is clicked.
          onMouseDown={(event) => event.preventDefault()}
        >
          {visible.length ? (
            visible.map((option, index) => (
              <li
                key={option.id}
                id={optionId(index)}
                role="option"
                aria-selected={false}
                className={index === activeIndex ? 'is-active' : undefined}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                {option.detail && (
                  <span className="combobox-detail">{option.detail}</span>
                )}
                {option.hint && (
                  <span className="combobox-hint">{option.hint}</span>
                )}
              </li>
            ))
          ) : (
            <li role="presentation" className="combobox-empty">
              {emptyText}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
