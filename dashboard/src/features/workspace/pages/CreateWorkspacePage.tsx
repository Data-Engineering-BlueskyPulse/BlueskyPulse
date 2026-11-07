import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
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
    <main className="session-screen">
      <section className="auth-card">
        <span className="availability">FIRST STEP</span>
        <h1>Create workspace</h1>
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
