import { request } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import type {
  LanguageCatalogue,
  LanguageComparison,
  LanguageHashtags,
  LanguageQuery,
  LanguageSeries,
  LanguageSource,
} from '../types/language-analytics.types';
const base = '/analytics/languages';
export const getLanguageMeta = (signal?: AbortSignal) =>
  request<Envelope<LanguageSource>>(`${base}/meta`, 'GET', undefined, signal);
export const getLanguageCatalogue = (signal?: AbortSignal) =>
  request<Envelope<LanguageCatalogue>>(
    `${base}/catalogue`,
    'GET',
    undefined,
    signal,
  );
function parameters(query: LanguageQuery) {
  const values = new URLSearchParams({
    from: query.from,
    to: query.to,
    scope: query.scope,
    timezone: query.timezone,
  });
  if (query.scope === 'topic' && query.label !== null)
    values.set('label', query.label);
  return values;
}
function selectedParameters(query: LanguageQuery) {
  const values = parameters(query);
  query.langs.forEach((lang) => values.append('langs', lang));
  return values;
}
export const getLanguageComparison = (
  query: LanguageQuery,
  signal?: AbortSignal,
) =>
  request<Envelope<LanguageComparison>>(
    `${base}/comparison?${selectedParameters(query)}`,
    'GET',
    undefined,
    signal,
  );
export const getLanguageSeries = (query: LanguageQuery, signal?: AbortSignal) =>
  request<Envelope<LanguageSeries>>(
    `${base}/series?${selectedParameters(query)}`,
    'GET',
    undefined,
    signal,
  );
export function getLanguageHashtags(
  query: LanguageQuery,
  lang: string,
  topN: number,
  signal?: AbortSignal,
) {
  const values = parameters(query);
  values.set('lang', lang);
  values.set('top_n', String(topN));
  return request<Envelope<LanguageHashtags>>(
    `${base}/top-hashtags?${values}`,
    'GET',
    undefined,
    signal,
  );
}
