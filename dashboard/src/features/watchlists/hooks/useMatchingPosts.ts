import { useEffect, useState } from 'react';
import {
  getMatchingPosts,
  MATCHING_POSTS_PAGE_SIZE,
} from '../api/watchlist-analytics.api';
import type {
  MatchingPosts,
  WatchlistQuery,
} from '../types/watchlist-analytics.types';

export function useMatchingPosts(
  query: WatchlistQuery,
  reportError: (error: unknown) => Promise<void>,
) {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<MatchingPosts | null>(null);
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    void getMatchingPosts(query, offset, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setData(response.data);
      })
      .catch(async (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      });
    return () => controller.abort();
  }, [query, offset, attempt, reportError]);

  return {
    data,
    error,
    canGoBack: offset > 0,
    previousPage: () => setOffset((value) => value - MATCHING_POSTS_PAGE_SIZE),
    nextPage: () => setOffset((value) => value + MATCHING_POSTS_PAGE_SIZE),
    retry: () => setAttempt((value) => value + 1),
  };
}
