import { BrandName } from '../../../components/shared/BrandName';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { AuthPreviewChart } from '../components/AuthPreviewChart';
export function AuthPage({ registration = false }: { registration?: boolean }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const credentials = {
        email: String(form.get('email')),
        password: String(form.get('password')),
      };
      // Register: create the account, then direct the user to login.
      if (registration) {
        await auth.register({
          ...credentials,
          display_name: String(form.get('display_name')),
        });
        navigate('/login', { replace: true, state: { registered: true } });
      } else {
        // Login: restore the session and let the route guard handle navigation.
        await auth.login(credentials);
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <Link className="brand" to="/">
          <BrandName />
        </Link>
        <h1>Track Bluesky conversations, with posts as evidence.</h1>
        <p>
          Choose the topics you care about. BlueskyPulse charts new posts, top
          posts, languages, activity hours and authors, and each number links to
          the posts behind it.
        </p>
        <AuthPreviewChart />
        <span className="auth-disclaimer">
          BlueskyPulse analyses public data collected from Bluesky. It is not an
          official Bluesky product. Internal development build.
        </span>
      </section>
      <section className="auth-card">
        <nav className="auth-tabs" aria-label="Account">
          <Link to="/register" aria-current={registration ? 'page' : undefined}>
            Create account
          </Link>
          <Link to="/login" aria-current={!registration ? 'page' : undefined}>
            Sign in
          </Link>
        </nav>
        <h2>{registration ? 'Create account' : 'Sign in'}</h2>
        <p>
          {registration
            ? 'Next, sign in, name your workspace and choose your topics.'
            : 'Open your dashboard with the topics you saved.'}
        </p>
        {!registration && location.state?.registered && (
          <p role="status" className="notice">
            Your account has been created. You can now sign in.
          </p>
        )}
        <form onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={busy}>
            {registration && (
              <label>
                Display name
                <input
                  name="display_name"
                  autoComplete="name"
                  required
                  maxLength={80}
                  aria-describedby="error-display_name"
                />
              </label>
            )}
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                aria-describedby="error-email"
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={
                  registration ? 'new-password' : 'current-password'
                }
                required
                aria-describedby={
                  registration
                    ? 'password-help error-password'
                    : 'error-password'
                }
              />
            </label>
            {registration && (
              <small id="password-help">
                Use 12 to 128 characters. Spaces and Unicode are supported.
              </small>
            )}
            <FormFeedback error={error} />
            <button className="button primary" type="submit">
              {busy
                ? 'Processing…'
                : registration
                  ? 'Create account'
                  : 'Sign in'}
            </button>
          </fieldset>
        </form>
        <p>
          {registration
            ? 'Already have an account? '
            : 'Don’t have an account? '}
          <Link to={registration ? '/login' : '/register'}>
            {registration ? 'Sign in' : 'Sign up'}
          </Link>
        </p>
      </section>
    </main>
  );
}
