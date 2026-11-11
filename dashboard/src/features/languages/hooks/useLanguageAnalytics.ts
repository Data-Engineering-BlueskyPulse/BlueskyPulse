import { useCallback } from 'react';
import {
  requireDisplayTimezone,
  useAnalyticsQuery,
  type AnalyticsDefinition,
  type SelectQuery,
} from '../../analytics/hooks/useAnalyticsQuery';
import * as api from '../api/language-analytics.api';
import { parseLanguageSelection } from '../lib/language-selection';
import type {
  LanguageCatalogue,
  LanguageQuery,
  LanguageResults,
  LanguageSource,
} from '../types/language-analytics.types';

const languageAnalytics: AnalyticsDefinition<
  LanguageSource,
  LanguageCatalogue,
  LanguageQuery,
  LanguageResults
> = {
  fetchMeta: api.getLanguageMeta,
  isQueryable: (source) =>
    source.available &&
    source.capabilities.comparison &&
    source.capabilities.series,
  fetchCatalogue: async (_, signal) =>
    (await api.getLanguageCatalogue(signal)).data,
  fetchResult: async (query, signal) => {
    const [comparison, series] = await Promise.all([
      api.getLanguageComparison(query, signal),
      api.getLanguageSeries(query, signal),
    ]);
    return { comparison, series };
  },
  normalizeQuery: requireDisplayTimezone,
};

export function useLanguageAnalytics(parameters: URLSearchParams) {
  const selectionKey = parameters.toString();
  const selectLanguages = useCallback<
    SelectQuery<LanguageSource, LanguageCatalogue, LanguageQuery>
  >(
    (base, { defaults, catalogue }) => ({
      ...base,
      ...parseLanguageSelection(
        new URLSearchParams(selectionKey),
        defaults,
        catalogue,
      ),
    }),
    [selectionKey],
  );
  const { result, ...model } = useAnalyticsQuery(
    languageAnalytics,
    selectLanguages,
  );
  return { ...model, results: result };
}
