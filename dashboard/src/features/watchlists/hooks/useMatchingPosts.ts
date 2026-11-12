import { useCallback, useState } from 'react';
import { useAbortableRequest } from '../../analytics/hooks/useAbortableRequest';
import {
  getMatchingPosts,
  MATCHING_POSTS_PAGE_SIZE,
} from '../api/watchlist-analytics.api';
import type { WatchlistQuery } from '../types/watchlist-analytics.types';

export function useMatchingPosts(
  query: WatchlistQuery,
  reportError: (error: unknown) => Promise<void>,
) {
  const [offset, setOffset] = useState(0);
  const loadPage = useCallback(
    async (signal: AbortSignal) =>
      (await getMatchingPosts(query, offset, signal)).data,
    [query, offset],
  );
  return {
    ...useAbortableRequest(loadPage, reportError),
    canGoBack: offset > 0,
    previousPage: () => setOffset((value) => value - MATCHING_POSTS_PAGE_SIZE),
    nextPage: () => setOffset((value) => value + MATCHING_POSTS_PAGE_SIZE),
  };
}
