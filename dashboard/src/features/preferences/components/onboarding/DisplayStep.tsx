import { useId } from 'react';
import { TimezoneChoice } from './TimezoneChoice';
import type { LanguageCatalogueState } from '../../hooks/useLanguageCatalogue';
import type { OnboardingDraft } from '../../hooks/useOnboardingWizard';
import { languageCodes } from '../../lib/language-codes';

const maximumLanguages = 10;

export function DisplayStep({
  draft,
  languages,
  onChange,
}: {
  draft: OnboardingDraft;
  languages: LanguageCatalogueState;
  onChange: (changes: Partial<OnboardingDraft>) => void;
}) {
  return (
    <>
      <section className="setup-panel" aria-labelledby="setup-languages">
        <h2 id="setup-languages">Content languages</h2>
        {languages.status === 'available' ? (
          <LanguageChips
            value={draft.languages}
            choices={languages.languages}
            onChange={(value) => onChange({ languages: value })}
          />
        ) : languages.status === 'loading' ? (
          <p role="status">Loading language catalogue…</p>
        ) : (
          <LanguageCodesInput
            value={draft.languages}
            onChange={(value) => onChange({ languages: value })}
          />
        )}
        <p className="note">
          Languages are the codes each post declares, not detected languages or
          countries. Overview compares up to four of them, plus posts with no
          declared language as Unknown. Leave this empty to use the catalogue
          defaults.
        </p>
      </section>
      <TimezoneChoice
        value={draft.timezone}
        onChange={(timezone) => onChange({ timezone })}
      />
      <section className="setup-panel" aria-labelledby="setup-shared">
        <h2 id="setup-shared">Hashtags and watchlists</h2>
        <p>
          Tracked hashtags and watchlists belong to the shared analytics
          catalogue, so they are not changed during setup. You can view their
          activity on the Topics &amp; hashtags and Watchlist pages.
        </p>
        <p className="note">
          Your setup only changes what you see. It does not change collection or
          processing rules.
        </p>
      </section>
    </>
  );
}

function LanguageChips({
  value,
  choices,
  onChange,
}: {
  value: string;
  choices: { code: string; name: string }[];
  onChange: (value: string) => void;
}) {
  const selected = languageCodes(value);
  const isFull = selected.length >= maximumLanguages;
  const toggle = (code: string) =>
    onChange(
      (selected.includes(code)
        ? selected.filter((item) => item !== code)
        : [...selected, code]
      ).join(', '),
    );
  return (
    <>
      <div
        className="terms flex flex-wrap gap-[6px]"
        role="group"
        aria-label="Content languages"
      >
        {choices.map((language) => {
          const isOn = selected.includes(language.code);
          return (
            <button
              key={language.code}
              type="button"
              className="chip"
              aria-pressed={isOn}
              disabled={isFull && !isOn}
              onClick={() => toggle(language.code)}
            >
              {isOn && <span aria-hidden="true">✓</span>}
              {language.name}
            </button>
          );
        })}
      </div>
      <p className="note num">
        Selected {selected.length}/{maximumLanguages}
      </p>
    </>
  );
}

function LanguageCodesInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label className="lbl" htmlFor={id}>
        Preferred content languages
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="en, vi, ja…"
        autoComplete="off"
        spellCheck={false}
        maxLength={650}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="note">
        The language catalogue is not available. Enter BCP47 codes separated by
        commas.
      </p>
    </div>
  );
}
