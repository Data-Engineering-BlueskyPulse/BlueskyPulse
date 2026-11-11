import { useEffect, useState } from 'react';
import type { Envelope } from '../../../types/analytics.types';
import { getAuthorSeries } from '../api/author-analytics.api';
import type {
  AuthorRankingQuery,
  AuthorRow,
  AuthorSeries,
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
  const [data, setData] = useState<Envelope<AuthorSeries> | null>(null);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    void getAuthorSeries(
      { ...query, author_did: row.author_did },
      controller.signal,
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response);
      })
      .catch(async (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      });
    return () => controller.abort();
  }, [query, row, reportError, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
