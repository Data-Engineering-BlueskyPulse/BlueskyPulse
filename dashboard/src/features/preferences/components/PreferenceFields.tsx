import { goalOptions } from '../lib/goals';
import type { PreferencesFormValues } from '../types/preferences.types';

export function PreferenceFields({
  value,
  onChange,
}: {
  value: PreferencesFormValues;
  onChange: (changes: Partial<PreferencesFormValues>) => void;
}) {
  return (
    <div className="preference-fields grid gap-[14px] max-w-[600px]">
      <label>
        Viewing goal
        <select
          value={value.goal}
          onChange={(event) =>
            onChange({
              goal: event.target.value as PreferencesFormValues['goal'],
            })
          }
        >
          {goalOptions.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Preferred content languages
        <input
          value={value.languages}
          onChange={(event) => onChange({ languages: event.target.value })}
          placeholder="en, vi, ja"
          maxLength={650}
          aria-describedby="language-preference-help"
        />
      </label>
      <p id="language-preference-help" className="empty-note">
        Optional BCP47 language codes, separated by commas. This preference does
        not filter analytics yet. The interface remains in English.
      </p>
      <label>
        Display timezone
        <input
          value={value.timezone}
          onChange={(event) => onChange({ timezone: event.target.value })}
          list="preference-timezones"
          required
          maxLength={128}
        />
      </label>
      <datalist id="preference-timezones">
        <option value="Asia/Ho_Chi_Minh" />
        <option value="UTC" />
        <option value="America/New_York" />
        <option value="Europe/London" />
      </datalist>
    </div>
  );
}
