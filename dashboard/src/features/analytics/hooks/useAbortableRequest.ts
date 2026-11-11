import { useEffect, useState } from 'react';

// Loads `load` whenever it changes or `retry` is called, discarding the answer of a request
// that was replaced or left. Wrap `load` in useCallback with the inputs it reads.
export function useAbortableRequest<T>(
  load: (signal: AbortSignal) => Promise<T>,
  reportError: (failure: unknown) => Promise<void>,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(undefined);
    void load(controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setData(response);
      })
      .catch(async (failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure);
        await reportError(failure);
      });
    return () => controller.abort();
  }, [load, reportError, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}
