import { useCallback, useEffect, useState } from 'react';
import { getRole } from '../api/roles.api';
import type { RoleDetail } from '../types/collaboration.types';

type State =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; detail: RoleDetail };

export function useRoleDetail(roleId: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    getRole(roleId, controller.signal)
      .then((detail) => setState({ status: 'ready', detail }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [roleId, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, retry };
}
