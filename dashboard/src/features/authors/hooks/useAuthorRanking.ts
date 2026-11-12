import { useCallback } from 'react';
import {
  requireDisplayTimezone,
  useAnalyticsQuery,
  type AnalyticsDefinition,
  type SelectQuery,
} from '../../analytics/hooks/useAnalyticsQuery';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/author-analytics.api';
import type {
  AuthorCatalogue,
  AuthorRanking,
  AuthorRankingQuery,
  AuthorSource,
} from '../types/author-analytics.types';

const authorRanking: AnalyticsDefinition<
  AuthorSource,
  AuthorCatalogue,
  AuthorRankingQuery,
  Envelope<AuthorRanking>
> = {
  fetchMeta: api.getAuthorMeta,
  isQueryable: (source) => source.available && source.capabilities.ranking,
  fetchCatalogue: async (_, signal) =>
    (await api.getAuthorCatalogue(signal)).data,
  fetchResult: api.getAuthorRanking,
  normalizeQuery: requireDisplayTimezone,
};

export function useAuthorRanking(parameters: URLSearchParams) {
  const selectionKey = parameters.toString();
  const selectTopic = useCallback<
    SelectQuery<AuthorSource, AuthorCatalogue, AuthorRankingQuery>
  >(
    (base, { defaults, catalogue }) => {
      const selection = new URLSearchParams(selectionKey);
      const topic = selection.has('topic')
        ? selection.get('topic')
        : defaults.topic_id;
      const selectedTopic = catalogue.topics.find((item) => item.id === topic);
      if (selection.getAll('topic').length > 1 || !selectedTopic)
        throw new Error(
          'The selected topic is unavailable. Choose a valid topic.',
        );
      return { ...base, topic_id: selectedTopic.id };
    },
    [selectionKey],
  );
  return useAnalyticsQuery(authorRanking, selectTopic);
}
