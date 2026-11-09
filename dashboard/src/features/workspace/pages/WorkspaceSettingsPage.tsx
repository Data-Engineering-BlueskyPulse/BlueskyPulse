import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { MembersSection } from '../components/MembersSection';
import { RolesSection } from '../components/RolesSection';
export function WorkspaceSettingsPage() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  if (auth.state.status !== 'authenticated' || !auth.state.workspace)
    return (
      <p role="alert">You do not have permission to view workspace settings.</p>
    );
  const workspace = auth.state.workspace;
  const permissions = workspace.effective_permissions;
  const editable = permissions.includes('workspace.update');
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
    <div className="settings-page flex flex-col gap-[20px] max-w-[980px]">
      <header className="page-heading">
        <h1>Workspace settings</h1>
        <p>
          Your role:{' '}
          <strong>{workspace.role === 'ADMIN' ? 'Admin' : 'User'}</strong>. No
          data source is connected.
        </p>
      </header>
      <section
        className="card settings-section"
        aria-labelledby="basic-information-title"
      >
        <h2 id="basic-information-title">Basic information</h2>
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
      {permissions.includes('members.read') && (
        <MembersSection permissions={permissions} />
      )}
      <RolesSection />
    </div>
  );
}
