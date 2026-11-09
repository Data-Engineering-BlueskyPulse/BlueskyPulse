import { useCallback, useEffect, useState } from 'react';
import { getMembers, getWorkspaceInvitations } from '../api/members.api';
import { useInvitationsVersion } from './invitations-version';
import type {
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types/collaboration.types';

type MembersState =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | {
      status: 'ready';
      members: WorkspaceMember[];
      invitations: WorkspaceInvitation[];
    };

export function useWorkspaceMembers() {
  const invitationsVersion = useInvitationsVersion();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<MembersState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getMembers(controller.signal),
      getWorkspaceInvitations(controller.signal),
    ])
      .then(([members, invitations]) =>
        setState({ status: 'ready', members, invitations }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [attempt, invitationsVersion]);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, reload };
}
