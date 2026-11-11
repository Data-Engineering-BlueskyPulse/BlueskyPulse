import { useCallback } from 'react';
import {
  requireIanaTimezone,
  useAnalyticsQuery,
  type AnalyticsDefinition,
  type SelectQuery,
} from '../../analytics/hooks/useAnalyticsQuery';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/watchlist-analytics.api';
import type {
  MentionSeries,
  Watchlist,
  WatchlistQuery,
  WatchlistSource,
} from '../types/watchlist-analytics.types';

const watchlistActivity: AnalyticsDefinition<
  WatchlistSource,
  Watchlist[],
  WatchlistQuery,
  Envelope<MentionSeries>
> = {
  fetchMeta: api.getWatchlistMeta,
  isQueryable: (source) => source.available && source.capabilities.watchlists,
  fetchCatalogue: async (_, signal) =>
    (await api.getWatchlistCatalogue(signal)).data.items,
  fetchResult: api.getWatchlistSeries,
  normalizeQuery: requireIanaTimezone,
  appliesEverySelection: true,
};

export function useWatchlistActivity(selectedId: string | null) {
  const selectWatchlist = useCallback<
    SelectQuery<WatchlistSource, Watchlist[], WatchlistQuery>
  >(
    (base, { catalogue }) => {
      const id = selectedId ?? catalogue[0]?.id;
      if (!id || !catalogue.some((item) => item.id === id))
        throw new Error(
          selectedId !== null
            ? 'The selected watchlist is unavailable. Choose another watchlist.'
            : 'No watchlists are available.',
        );
      return { ...base, watchlistId: id };
    },
    [selectedId],
  );
  const model = useAnalyticsQuery(watchlistActivity, selectWatchlist);
  return {
    ...model,
    catalogue: model.catalogue ?? [],
    draft: model.isSelectionValid ? model.draft : null,
    result:
      selectedId && model.applied?.watchlistId !== selectedId
        ? null
        : model.result,
  };
}
