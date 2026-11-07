import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
export function WorkspaceSettingsPage() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  if (auth.state.status !== 'authenticated' || !auth.state.workspace)
    return (
      <p role="alert">You do not have permission to view workspace settings.</p>
    );
  const workspace = auth.state.workspace;
  const editable = workspace.effective_permissions.includes('workspace.update');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await auth.update(
        String(data.get('name')),
        String(data.get('description')),
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-card">
      <h1>Workspace settings</h1>
      <p>
        Your role:{' '}
        <strong>{workspace.role === 'ADMIN' ? 'Admin' : 'User'}</strong>
      </p>
      <p>No data source connected</p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Workspace name
            <input
              name="name"
              defaultValue={workspace.name}
              required
              maxLength={100}
              readOnly={!editable}
              aria-describedby="error-name"
            />
          </label>
          <label htmlFor="workspace-description">Description</label>
          <textarea
            id="workspace-description"
            name="description"
            defaultValue={workspace.description}
            maxLength={500}
            readOnly={!editable}
            rows={4}
            aria-describedby="error-description"
          />
          <FormFeedback error={error} />
          {editable ? (
            <button className="button primary">
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          ) : (
            <p>
              You have view access. Contact an admin to update this workspace.
            </p>
          )}
        </fieldset>
      </form>
    </section>
  );
}
