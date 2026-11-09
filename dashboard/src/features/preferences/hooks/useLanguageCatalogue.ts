import { useEffect, useState } from 'react';
import {
  getLanguageCatalogue,
  getLanguageMeta,
} from '../../languages/api/language-analytics.api';

export type LanguageChoice = { code: string; name: string };
export type LanguageCatalogueState =
  | { status: 'loading' | 'unavailable'; languages: [] }
  | { status: 'available'; languages: LanguageChoice[] };

// Language chips come from the shared catalogue. Anything other than a usable
// catalogue falls back to typed language codes, so setup never blocks on it.
export function useLanguageCatalogue(permissions: string[]) {
  const canRead = permissions.includes('analytics.read');
  const [state, setState] = useState<LanguageCatalogueState>({
    status: canRead ? 'loading' : 'unavailable',
    languages: [],
  });

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    async function load() {
      try {
        const source = await getLanguageMeta(controller.signal);
        if (!source.data?.available) throw new Error('unavailable');
        const catalogue = await getLanguageCatalogue(controller.signal);
        const languages = catalogue.data?.languages;
        if (!Array.isArray(languages)) throw new Error('unavailable');
        if (!controller.signal.aborted)
          setState({
            status: 'available',
            languages: languages.filter(({ code }) => code !== 'unknown'),
          });
      } catch {
        if (!controller.signal.aborted)
          setState({ status: 'unavailable', languages: [] });
      }
    }
    void load();
    return () => controller.abort();
  }, [canRead]);

  return state;
}
