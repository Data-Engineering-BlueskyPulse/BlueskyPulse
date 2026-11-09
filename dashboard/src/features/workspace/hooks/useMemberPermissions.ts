import { useCallback, useEffect, useState } from 'react';
import { getMemberPermissions } from '../api/members.api';
import type { MemberPermissions } from '../types/collaboration.types';

type State =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; permissions: MemberPermissions };

export function useMemberPermissions(membershipId: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    getMemberPermissions(membershipId, controller.signal)
      .then((permissions) => setState({ status: 'ready', permissions }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [membershipId, attempt]);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  return {
    state,
    reload,
    setReady: (permissions: MemberPermissions) =>
      setState({ status: 'ready', permissions }),
  };
}
