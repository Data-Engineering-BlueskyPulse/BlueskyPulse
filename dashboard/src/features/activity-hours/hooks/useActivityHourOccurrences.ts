import { useCallback } from 'react';
import { useAbortableRequest } from '../../analytics/hooks/useAbortableRequest';
import { getActivityHourOccurrences } from '../api/activity-hours.api';
import type { HourCell, HourQuery } from '../types/activity-hours.types';

export function useActivityHourOccurrences({
  query,
  cell,
  reportError,
}: {
  query: HourQuery;
  cell: HourCell;
  reportError: (error: unknown) => Promise<void>;
}) {
  const loadOccurrences = useCallback(
    (signal: AbortSignal) =>
      getActivityHourOccurrences(query, cell.weekday, cell.hour, signal),
    [query, cell],
  );
  return useAbortableRequest(loadOccurrences, reportError);
}
