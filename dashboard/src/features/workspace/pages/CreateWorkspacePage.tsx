import { BrandName } from '../../../components/shared/BrandName';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { ReceivedInvitations } from '../../invitations/components/ReceivedInvitations';
export function CreateWorkspacePage() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = String(new FormData(event.currentTarget).get('name'));
    setBusy(true);
    setError(undefined);
    try {
      // Workspace creation: update the session after onboarding succeeds.
      await auth.create(name);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <span className="brand">
          <BrandName />
        </span>
        <h1>Name your workspace, then choose what to follow.</h1>
        <p>
          Your workspace keeps your dashboard and access settings. After this
          step, a short setup asks for your goal, topics and display options.
        </p>
      </section>
      <section className="auth-card">
        <ReceivedInvitations />
        <h2>Create workspace</h2>
        <p>Each account has one workspace. You are its admin.</p>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>
              Workspace name
              <input
                name="name"
                required
                maxLength={100}
                aria-describedby="error-name"
              />
            </label>
            <FormFeedback error={error} />
            <button className="button primary">
              {busy ? 'Creating…' : 'Create workspace'}
            </button>
          </fieldset>
        </form>
        <p className="empty-note">
          A data source will be connected in a later phase.
        </p>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void auth
              .logout()
              .catch(setError)
              .finally(() => setBusy(false));
          }}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}
