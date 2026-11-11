import { useEffect, useState } from 'react';
import type { Envelope } from '../../../types/analytics.types';
import { getActivityHourOccurrences } from '../api/activity-hours.api';
import type {
  HourQuery,
  HourCell,
  HourOccurrences,
} from '../types/activity-hours.types';
export function useActivityHourOccurrences({
  query,
  cell,
  reportError,
}: {
  query: HourQuery;
  cell: HourCell;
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
        setData(response);
      })
      .catch(async (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      });
    return () => controller.abort();
  }, [query, cell, reportError, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
