import { useCallback, useEffect, useState } from 'react';
import { getRoleCatalogue } from '../api/roles.api';
import type { RoleCatalogue } from '../types/collaboration.types';

type State =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; catalogue: RoleCatalogue };

export function useRoleCatalogue() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    getRoleCatalogue(controller.signal)
      .then((catalogue) => setState({ status: 'ready', catalogue }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [attempt]);
  // Keeps showing the current list while it refreshes in the background.
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, reload };
}
