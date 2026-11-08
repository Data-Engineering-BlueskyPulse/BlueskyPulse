import { useEffect, useState } from 'react';
import type { Envelope, Meta } from '../../../types/analytics.types';
import { getActivityHourOccurrences } from '../api/activity-hours.api';
import { assertActivityOccurrences } from '../lib/activity-hours-context';
import type {
  HourQuery,
  HourCell,
  HourOccurrences,
} from '../types/activity-hours.types';
export function useActivityHourOccurrences({
  query,
  cell,
  expectedMeta,
  reportError,
}: {
  query: HourQuery;
  cell: HourCell;
  expectedMeta: Meta;
  reportError: (error: unknown) => Promise<void>;
}) {
  const [data, setData] = useState<Envelope<HourOccurrences> | null>(null),
    [error, setError] = useState<unknown>(),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    void getActivityHourOccurrences(
      query,
      cell.weekday,
      cell.hour,
      controller.signal,
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        assertActivityOccurrences(response, expectedMeta, query, cell);
        setData(response);
      })
      .catch(async (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      });
    return () => controller.abort();
  }, [query, cell, expectedMeta, reportError, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
