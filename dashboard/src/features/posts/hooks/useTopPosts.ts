import { useCallback } from 'react';
import {
  requireIanaTimezone,
  useAnalyticsQuery,
  type AnalyticsDefinition,
  type SelectQuery,
} from '../../analytics/hooks/useAnalyticsQuery';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/top-posts.api';
import type {
  PostCatalogue,
  PostRanking,
  PostScope,
  TopPostsQuery,
  TopPostsSource,
} from '../types/top-posts.types';

const topPosts: AnalyticsDefinition<
  TopPostsSource,
  PostCatalogue,
  TopPostsQuery,
  Envelope<PostRanking>
> = {
  fetchMeta: api.getTopPostsMeta,
  isQueryable: (source) => source.available && source.capabilities.top_posts,
  fetchCatalogue: async (_, signal) =>
    (await api.getPostCatalogue(signal)).data,
  fetchResult: api.getPostRanking,
  normalizeQuery: requireIanaTimezone,
};

export function useTopPosts(
  selectedScope: string | null,
  selectedLabel: string | null,
) {
  const selectPostScope = useCallback<
    SelectQuery<TopPostsSource, PostCatalogue, TopPostsQuery>
  >(
    (base, { catalogue }) => {
      const scope = selectedScope ?? 'all';
      const labels = scope === 'topic' ? catalogue.topics : catalogue.hashtags;
      const isValid =
        scope === 'all'
          ? selectedLabel === null
          : (scope === 'topic' || scope === 'hashtag') &&
            labels.some((label) => label.id === selectedLabel);
      if (!isValid)
        throw new Error(
          'The selected post scope is unavailable. Choose a valid scope and label.',
        );
      return {
        ...base,
        scope: scope as PostScope,
        label: scope === 'all' ? null : selectedLabel,
      };
    },
    [selectedScope, selectedLabel],
  );
  const model = useAnalyticsQuery(topPosts, selectPostScope);
  const matchesSelection =
    model.applied?.scope === (selectedScope ?? 'all') &&
    model.applied?.label === selectedLabel;
  return { ...model, result: matchesSelection ? model.result : null };
}
