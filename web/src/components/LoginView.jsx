import { useState } from 'react';
import { Bot, LogIn, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoRuntime';
import { ErrorBox } from './StateBox';

export function LoginView() {
  const { login, initialized, authNotice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(username, password);
      if (!result.ok) {
        setError(result.error);
        setPassword('');
      }
    } catch {
      setError('Could not reach the server. Check that server/ is running.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 text-ink">
      <main className="w-full max-w-md space-y-5 rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-on-solid"
            aria-hidden="true"
          >
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold leading-tight text-ink">
              Sentrix 2 — Sign In
            </h1>
            <p className="text-sm text-ink-muted">
              Authentication required for control and telemetry.
            </p>
          </div>
        </div>

        {IS_DEMO_MODE && (
          <div className="space-y-3 rounded-lg border-2 border-stale-border bg-stale-bg p-4 text-stale-ink">
            <p className="text-xs font-extrabold uppercase tracking-wide">
              Demo Mode · Simulated (No Backend Server)
            </p>
            <p className="text-xs">
              This online preview runs entirely in your browser with simulated rover and camera data. Choose a role to explore:
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {['Admin', 'Operator', 'Viewer'].map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setError(null);
                    setSubmitting(true);
                    try {
                      const res = await login(`demo_${role.toLowerCase()}`, 'demo');
                      if (!res.ok) setError(res.error);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="min-h-10 rounded-md bg-accent px-3 py-2 text-xs font-bold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
                >
                  Enter as {role}
                </button>
              ))}
            </div>
          </div>
        )}

        {!IS_DEMO_MODE && !initialized && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border-2 border-stale-border bg-stale-bg p-3 text-sm text-stale-ink"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">No Admin account exists yet.</p>
              <p className="mt-1">
                Create the first Admin using the setup command (no default password):{' '}
                <code className="rounded bg-surface px-1 py-0.5 font-mono text-xs font-semibold text-ink">
                  cd server &amp;&amp; npm run setup-admin
                </code>
              </p>
            </div>
          </div>
        )}

        {authNotice && !error && (
          <div
            role="status"
            className="rounded-lg border border-border-strong bg-surface-subtle p-3 text-sm font-medium text-ink"
          >
            {authNotice}
          </div>
        )}

        {error && (
          <ErrorBox compact title="Sign-in failed" description={error} />
        )}

        {!IS_DEMO_MODE && (
          <>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-username" className="block text-sm font-semibold text-ink">
                  Username
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted"
                  placeholder="Enter username"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-sm font-semibold text-ink">
                  Password
                </label>
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted"
                  placeholder="Enter password"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <p className="text-xs text-ink-muted">
              Sessions use an <span className="font-mono">HttpOnly</span> cookie and expire automatically after inactivity. Roles (Admin, Operator, Viewer) are enforced on the server for every request and message.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
