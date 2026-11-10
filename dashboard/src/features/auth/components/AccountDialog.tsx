import { useState, type FormEvent } from 'react';
import { ModalDialog } from '../../../components/shared/ModalDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useToast } from '../../../components/shared/toast-context';
import { errorMessage } from '../../../lib/error-message';
import { useAuth } from '../hooks/auth-context';
import type { User } from '../types/auth.types';

// Email is the sign-in identity and cannot be changed here; only the display name can.
export function AccountDialog({
  user,
  roleName,
  onClose,
}: {
  user: User;
  roleName?: string;
  onClose: () => void;
}) {
  const auth = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user.display_name);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const trimmed = displayName.trim();
  const isDirty = trimmed !== user.display_name;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || !isDirty) return;
    setIsBusy(true);
    setError(undefined);
    try {
      await auth.updateProfile(trimmed);
      toast.success('Display name updated.');
      onClose();
    } catch (failure) {
      setError(failure);
      toast.error(errorMessage(failure));
      setIsBusy(false);
    }
  }

  return (
    <ModalDialog title="Your account" onClose={onClose}>
      <form className="modal-dialog-body" onSubmit={submit} aria-busy={isBusy}>
        <fieldset disabled={isBusy}>
          <label>
            Email
            <input
              value={user.email}
              readOnly
              aria-describedby="account-email-help"
            />
          </label>
          <p id="account-email-help" className="empty-note">
            Your email is your sign-in identity and cannot be changed.
          </p>
          <label>
            Display name
            <input
              name="display_name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              minLength={2}
              maxLength={80}
              required
              autoFocus
            />
          </label>
          {roleName && (
            <p className="empty-note">
              Workspace role: <b>{roleName}</b>. Roles are managed by an Admin
              in Roles &amp; permissions.
            </p>
          )}
        </fieldset>
        <FormFeedback error={error} />
        <div className="modal-dialog-actions">
          <button type="button" className="btn btn-sec" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn"
            disabled={isBusy || !isDirty || trimmed.length < 2}
          >
            {isBusy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
