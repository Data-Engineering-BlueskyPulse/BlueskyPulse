import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

// Single-choice select rendered as an ARIA combobox trigger with a themed listbox popup.
// Controlled only: `value` must be one of `options`, or '' when nothing is chosen yet.
export function Select({
  id,
  name,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = '',
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const baseId = useId();
  const triggerId = id ?? `${baseId}-trigger`;
  const listId = `${baseId}-list`;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];
  const optionId = (index: number) => `${baseId}-option-${index}`;

  useEffect(() => {
    if (!isOpen) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [isOpen]);

  useEffect(() => {
    if (disabled) setIsOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    list.current
      ?.querySelector<HTMLElement>('.is-active')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, activeIndex]);

  function firstEnabled(from: number, step: 1 | -1) {
    for (
      let index = from;
      index >= 0 && index < options.length;
      index += step
    ) {
      if (!options[index].disabled) return index;
    }
    return -1;
  }

  function open() {
    if (disabled) return;
    const start =
      selectedIndex >= 0 && !options[selectedIndex].disabled
        ? selectedIndex
        : firstEnabled(0, 1);
    setActiveIndex(start);
    setIsOpen(true);
  }

  function close() {
    setIsOpen(false);
    trigger.current?.focus();
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close();
  }

  function moveActive(step: 1 | -1) {
    const from =
      activeIndex < 0
        ? step === 1
          ? 0
          : options.length - 1
        : activeIndex + step;
    const next = firstEnabled(from, step);
    if (next >= 0) setActiveIndex(next);
  }

  function jumpToLetter(letter: string) {
    const needle = letter.toLowerCase();
    const count = options.length;
    for (let offset = 1; offset <= count; offset += 1) {
      const index = (activeIndex + offset + count) % count;
      const option = options[index];
      if (!option.disabled && option.label.toLowerCase().startsWith(needle)) {
        setActiveIndex(index);
        return;
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const { key } = event;
    if (!isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        open();
      }
      return;
    }
    if (key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (key === 'Home') {
      event.preventDefault();
      setActiveIndex(firstEnabled(0, 1));
    } else if (key === 'End') {
      event.preventDefault();
      setActiveIndex(firstEnabled(options.length - 1, -1));
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (key === 'Escape') {
      event.preventDefault();
      close();
    } else if (key === 'Tab') {
      setIsOpen(false);
    } else if (
      key.length === 1 &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      jumpToLetter(key);
    }
  }

  function handleOptionClick(event: MouseEvent<HTMLLIElement>, index: number) {
    // A wrapping <label> would otherwise forward this click to the trigger and reopen the list.
    event.preventDefault();
    choose(index);
  }

  const activeOption = isOpen && activeIndex >= 0 ? options[activeIndex] : null;
  return (
    <div
      ref={root}
      className={['select relative', className].filter(Boolean).join(' ')}
    >
      <button
        ref={trigger}
        type="button"
        id={triggerId}
        className="select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={activeOption ? optionId(activeIndex) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={() => (isOpen ? setIsOpen(false) : open())}
        onKeyDown={handleKeyDown}
      >
        <span
          className={
            selected ? 'select-value' : 'select-value select-placeholder'
          }
        >
          {selected ? selected.label : placeholder}
        </span>
        <span className="select-chevron" aria-hidden="true" />
      </button>
      {name !== undefined && <input type="hidden" name={name} value={value} />}
      {isOpen && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-labelledby={ariaLabelledBy}
          aria-label={ariaLabel}
          className="select-list"
          // Keep focus on the trigger while an option is clicked.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={index === selectedIndex}
              aria-disabled={option.disabled || undefined}
              className={[
                index === activeIndex ? 'is-active' : '',
                index === selectedIndex ? 'is-selected' : '',
                option.disabled ? 'is-disabled' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onMouseEnter={() => {
                if (!option.disabled) setActiveIndex(index);
              }}
              onClick={(event) => handleOptionClick(event, index)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
