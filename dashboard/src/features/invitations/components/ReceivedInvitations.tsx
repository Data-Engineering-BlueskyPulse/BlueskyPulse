import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { ApiError } from '../../../lib/http';
import { displayTime } from '../../../lib/display-time';
import {
  getReceivedInvitations,
  rejectInvitation,
} from '../api/invitations.api';
import type { ReceivedInvitation } from '../../workspace/types/collaboration.types';

// Invitations addressed to the signed-in email, shown before creating a workspace.
export function ReceivedInvitations() {
  const [invitations, setInvitations] = useState<ReceivedInvitation[] | null>(
    null,
  );
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    const controller = new AbortController();
    getReceivedInvitations(controller.signal)
      .then(setInvitations)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, []);
  if (error) return <FormFeedback error={error} />;
  if (!invitations?.length) return null;
  return (
    <section className="received-invitations" aria-labelledby="invites-title">
      <h2 id="invites-title">Pending invitations</h2>
      <p className="note">
        Enter the code from the person who invited you to join their workspace.
        You can also decline and create your own workspace below.
      </p>
      <ul>
        {invitations.map((invitation) => (
          <li key={invitation.id}>
            <InvitationCard
              invitation={invitation}
              onDeclined={() =>
                setInvitations((current) =>
                  (current ?? []).filter((item) => item.id !== invitation.id),
                )
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function InvitationCard({
  invitation,
  onDeclined,
}: {
  invitation: ReceivedInvitation;
  onDeclined: () => void;
}) {
  const auth = useAuth();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    const code = String(new FormData(event.currentTarget).get('code'));
    setIsBusy(true);
    setError(undefined);
    try {
      await auth.acceptInvitation(invitation.id, code);
    } catch (failure) {
      setError(failure);
      // Gone, expired or already used: nothing left to accept.
      if (failure instanceof ApiError && failure.status === 404) onDeclined();
      setIsBusy(false);
    }
  }

  async function decline() {
    setIsBusy(true);
    setError(undefined);
    try {
      await rejectInvitation(invitation.id);
      onDeclined();
    } catch (failure) {
      setError(failure);
      setIsBusy(false);
    }
  }

  return (
    <form className="invitation-card" onSubmit={accept} aria-busy={isBusy}>
      <p>
        <b>{invitation.workspace_name}</b> invited you as{' '}
        {invitation.role === 'ADMIN' ? 'Admin' : 'User'}. Invited by{' '}
        {invitation.invited_by_name}; expires{' '}
        {displayTime(
          invitation.expires_at,
          Intl.DateTimeFormat().resolvedOptions().timeZone,
        )}
        .
      </p>
      <fieldset disabled={isBusy}>
        <label>
          Invitation code
          <input
            name="code"
            required
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX…"
            aria-describedby="error-code"
          />
        </label>
        <FormFeedback error={error} />
        <div className="preference-actions flex flex-wrap gap-[12px] mt-[20px]">
          <button className="btn" type="submit">
            {isBusy ? 'Working…' : 'Accept invitation'}
          </button>
          <button
            className="btn btn-sec"
            type="button"
            onClick={() => void decline()}
          >
            Decline
          </button>
        </div>
      </fieldset>
    </form>
  );
}
