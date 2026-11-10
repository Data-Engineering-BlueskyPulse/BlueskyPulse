import { useEffect, useState, type FormEvent } from 'react';
import { ModalDialog } from '../../../components/shared/ModalDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useToast } from '../../../components/shared/toast-context';
import { Select } from '../../../components/shared/Select';
import { errorMessage } from '../../../lib/error-message';
import { displayTime } from '../../../lib/display-time';
import { createInvitation } from '../api/members.api';
import { getRoleCatalogue } from '../api/roles.api';
import type {
  CreatedInvitation,
  RoleSummary,
} from '../types/collaboration.types';

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function InviteUserDialog({
  onClose,
  onInvited,
}: {
  onClose: () => void;
  onInvited?: () => void;
}) {
  const toast = useToast();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [roles, setRoles] = useState<RoleSummary[] | null>(null);
  const [roleId, setRoleId] = useState('');
  const [rolesError, setRolesError] = useState<unknown>();
  useEffect(() => {
    const controller = new AbortController();
    getRoleCatalogue(controller.signal)
      .then((catalogue) => {
        setRoles(catalogue.roles);
        setRoleId(
          catalogue.roles.find((r) => r.kind === 'USER')?.id ??
            catalogue.roles[0]?.id ??
            '',
        );
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setRolesError(failure);
      });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    const form = new FormData(event.currentTarget);
    setIsBusy(true);
    setError(undefined);
    try {
      const result = await createInvitation(
        String(form.get('email')),
        String(form.get('role_id')),
      );
      setCreated(result);
      toast.success(`Invitation created for ${result.invitation.email}.`);
      onInvited?.();
    } catch (failure) {
      setError(failure);
      toast.error(errorMessage(failure));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <ModalDialog title="Invite user" onClose={onClose}>
      {created ? (
        <InvitationCode created={created} />
      ) : (
        <form className="modal-form" onSubmit={submit} aria-busy={isBusy}>
          <fieldset disabled={isBusy}>
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                autoComplete="off"
                spellCheck={false}
                placeholder="name@example.com…"
                aria-describedby="error-email"
              />
            </label>
            <label>
              Role
              <Select
                name="role_id"
                disabled={!roles}
                value={roleId}
                onChange={setRoleId}
                aria-describedby="error-role_id"
                options={(roles ?? []).map((role) => ({
                  value: role.id,
                  label: role.name,
                }))}
              />
            </label>
            <FormFeedback error={rolesError} />
            <p className="note">
              The person must sign in with this email and enter a one-time code
              that you share with them.
            </p>
            <FormFeedback error={error} />
            <button className="btn" type="submit" disabled={!roles}>
              {isBusy ? 'Creating…' : 'Create invitation'}
            </button>
          </fieldset>
        </form>
      )}
    </ModalDialog>
  );
}

function InvitationCode({ created }: { created: CreatedInvitation }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const { invitation, code } = created;
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }
  return (
    <div className="invite-result flex flex-col gap-[12px] items-start">
      <p role="status">
        Invitation created for <b>{invitation.email}</b> as{' '}
        {invitation.role_name}.
      </p>
      <p className="invite-code num" aria-label="Invitation code">
        {code}
      </p>
      <button type="button" className="btn btn-sec" onClick={() => void copy()}>
        {copyState === 'copied' ? 'Code copied' : 'Copy code'}
      </button>
      {copyState === 'failed' && (
        <p className="note">
          Copy failed. Select the code and copy it manually.
        </p>
      )}
      <p className="note">
        No email is sent. Share this code with the person. They accept it after
        signing in with this email. The code is shown only once and expires on{' '}
        {displayTime(invitation.expires_at, browserTimezone())}.
      </p>
    </div>
  );
}
