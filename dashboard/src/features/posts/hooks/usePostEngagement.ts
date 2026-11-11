import { useCallback } from 'react';
import { useAbortableRequest } from '../../analytics/hooks/useAbortableRequest';
import { getPostDetail } from '../api/top-posts.api';
import type { TopPostsQuery } from '../types/top-posts.types';

export function usePostEngagement(
  query: TopPostsQuery,
  subjectUri: string,
  reportError: (failure: unknown) => Promise<void>,
) {
  const loadDetail = useCallback(
    async (signal: AbortSignal) =>
      (await getPostDetail(query, subjectUri, signal)).data,
    [query, subjectUri],
  );
  return useAbortableRequest(loadDetail, reportError);
}
