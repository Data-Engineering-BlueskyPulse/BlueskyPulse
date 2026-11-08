import { useEffect, useState } from 'react';
import type { Envelope, Meta } from '../../../types/analytics.types';
import { getAuthorSeries } from '../api/author-analytics.api';
import { assertAuthorActivityContext } from '../lib/author-context';
import type {
  AuthorRankingQuery,
  AuthorRow,
  AuthorSeries,
} from '../types/author-analytics.types';
export function useAuthorActivity({
  query,
  row,
  expectedMeta,
  reportError,
}: {
  query: AuthorRankingQuery;
  row: AuthorRow;
  expectedMeta: Meta;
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
        assertAuthorActivityContext(response, {
          meta: expectedMeta,
          query,
          row,
        });
        setData(response);
      })
      .catch(async (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      });
    return () => controller.abort();
  }, [query, row, expectedMeta, reportError, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
