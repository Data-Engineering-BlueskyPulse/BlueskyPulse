import { useId, useState } from 'react';

const timezonePresets = [
  'Asia/Ho_Chi_Minh',
  'UTC',
  'America/New_York',
  'Europe/London',
];
export function TimezoneChoice({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const inputId = useId();
  const [isOther, setIsOther] = useState(
    () => !timezonePresets.includes(value),
  );
  return (
    <section className="setup-panel" aria-labelledby="setup-timezone">
      <h2 id="setup-timezone">Display timezone</h2>
      <div className="seg" role="group" aria-labelledby="setup-timezone">
        {timezonePresets.map((timezone) => (
          <button
            key={timezone}
            type="button"
            aria-pressed={!isOther && value === timezone}
            onClick={() => {
              setIsOther(false);
              onChange(timezone);
            }}
          >
            {timezone}
            {timezone === 'Asia/Ho_Chi_Minh' ? ' (default)' : ''}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={isOther}
          onClick={() => setIsOther(true)}
        >
          Other
        </button>
      </div>
      {isOther && (
        <div className="timezone-other max-w-[360px]">
          <label className="lbl" htmlFor={inputId}>
            IANA timezone
          </label>
          <input
            id={inputId}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Europe/Berlin…"
            autoComplete="off"
            spellCheck={false}
            maxLength={128}
          />
        </div>
      )}
      <p className="note">
        Times on charts and the weekday and hour grid use this timezone.
      </p>
    </section>
  );
}
