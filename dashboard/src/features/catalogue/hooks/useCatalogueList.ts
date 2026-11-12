import { useCallback, useEffect, useState } from 'react';

export type CatalogueListState<T> =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; items: T[] };

// `load` must be a stable function, such as one of the catalogue API readers.
export function useCatalogueList<T>(
  load: (signal?: AbortSignal) => Promise<T[]>,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CatalogueListState<T>>({
    status: 'loading',
  });
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((items) => setState({ status: 'ready', items }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [load, attempt]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  // Refreshes after a save while the current rows stay on screen.
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, retry, reload };
}
