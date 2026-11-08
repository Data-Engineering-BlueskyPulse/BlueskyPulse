import { useEffect, useState } from 'react';
import { getPostDetail } from '../api/top-posts.api';
import type { PostDetail, TopPostsQuery } from '../types/top-posts.types';
export function usePostEngagement(
  query: TopPostsQuery,
  subjectUri: string,
  reportError: (failure: unknown) => Promise<void>,
) {
  const [data, setData] = useState<PostDetail | null>(null);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    void getPostDetail(query, subjectUri, controller.signal)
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
  }, [query, subjectUri, attempt, reportError]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
