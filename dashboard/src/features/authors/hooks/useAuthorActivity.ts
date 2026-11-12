import { useCallback } from 'react';
import { useAbortableRequest } from '../../analytics/hooks/useAbortableRequest';
import { getAuthorSeries } from '../api/author-analytics.api';
import type {
  AuthorRankingQuery,
  AuthorRow,
} from '../types/author-analytics.types';

export function useAuthorActivity({
  query,
  row,
  reportError,
}: {
  query: AuthorRankingQuery;
  row: AuthorRow;
  reportError: (failure: unknown) => Promise<void>;
}) {
  const loadSeries = useCallback(
    (signal: AbortSignal) =>
      getAuthorSeries({ ...query, author_did: row.author_did }, signal),
    [query, row],
  );
  return useAbortableRequest(loadSeries, reportError);
}
