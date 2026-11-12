import type {
  LanguageCatalogue,
  LanguageQuery,
} from '../types/language-analytics.types';

const invalidSelectionMessage =
  'The selected scope or languages are unavailable. Choose a valid scope and one to five languages.';

export function parseLanguageSelection(
  parameters: URLSearchParams,
  defaults: LanguageQuery,
  catalogue: LanguageCatalogue,
): Pick<LanguageQuery, 'scope' | 'label' | 'langs'> {
  for (const key of ['scope', 'label'])
    if (parameters.getAll(key).length > 1)
      throw new Error('Choose one scope and one topic.');
  const scope = parameters.get('scope') ?? defaults.scope;
  if (scope !== 'all' && scope !== 'topic')
    throw new Error(invalidSelectionMessage);
  const label = parameters.get('label');
  const langs = parameters.has('lang')
    ? parameters.getAll('lang')
    : defaults.langs;
  if (
    (scope === 'all'
      ? label !== null
      : !catalogue.topics.some((topic) => topic.id === label)) ||
    langs.length < 1 ||
    langs.length > 5 ||
    new Set(langs).size !== langs.length ||
    langs.some(
      (code) => !catalogue.languages.some((lang) => lang.code === code),
    )
  )
    throw new Error(invalidSelectionMessage);
  return { scope, label, langs };
}
