import { useState } from 'react';
import { Bot, LogIn, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import { ErrorBox } from './StateBox';

const DEMO_TEAMMATES_RAW =
  typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_DEMO_TEAMMATES || '') : '';
const DEMO_PASSWORD_CONFIGURED =
  typeof import.meta !== 'undefined' && Boolean((import.meta.env?.VITE_DEMO_PASSWORD || '').trim());
const DEMO_ROSTER_NAMES = DEMO_PASSWORD_CONFIGURED
  ? [
      'harsh',
      ...DEMO_TEAMMATES_RAW.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ]
  : [];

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
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-ink">
      <main className="sx-card w-full max-w-md space-y-5 p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-on-solid"
            aria-hidden="true"
          >
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-[28px] font-bold leading-tight text-ink">
              Sentrix 2
            </h1>
            <p className="text-[14px] text-ink-muted">
              Sign in for rover control and live readings.
            </p>
          </div>
        </div>

        {IS_DEMO_MODE && !DEMO_PASSWORD_CONFIGURED && (
          <div className="sx-card-purple space-y-3 p-4 text-ink">
            <div className="flex flex-wrap items-center gap-2">
              <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                Demo Mode · Simulated
              </span>
            </div>
            <p className="text-[14px] text-ink-muted">
              This online preview runs in your browser with simulated rover and camera data (no server connected). Choose a role to explore:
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
                  className="sx-btn-primary sx-btn-compact min-h-11 px-3 text-[13px]"
                >
                  {role}
                </button>
              ))}
            </div>
          </div>
        )}

        {IS_DEMO_MODE && DEMO_PASSWORD_CONFIGURED && (
          <div className="sx-card-purple space-y-2 p-3.5 text-[13px] text-ink">
            <span className="sx-badge-lavender inline-flex px-2.5 py-0.5 text-[12px] font-semibold">
              Demo Mode · Simulated
            </span>
            <p className="text-ink-muted">
              Online preview using simulated in-browser data only (never connects to a rover or laptop). Demo usernames:{' '}
              <strong className="text-ink">{DEMO_ROSTER_NAMES.join(', ')}</strong>
            </p>
          </div>
        )}

        {!IS_DEMO_MODE && !initialized && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-2xl border border-stale-border bg-stale-bg p-4 text-[14px] text-stale-ink"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">No Admin account exists yet.</p>
              <p className="mt-1">
                Create the first Admin using the setup command (no default password):{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 text-[12px] font-semibold text-ink">
                  cd server &amp;&amp; npm run setup-admin
                </code>
              </p>
            </div>
          </div>
        )}

        {authNotice && !error && (
          <div
            role="status"
            className="rounded-2xl border border-border bg-surface-subtle p-3.5 text-[14px] font-medium text-ink"
          >
            {authNotice}
          </div>
        )}

        {error && (
          <ErrorBox compact title="Sign-in failed" description={error} />
        )}

        {(!IS_DEMO_MODE || DEMO_PASSWORD_CONFIGURED) && (
          <>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-username" className="sx-section-label block">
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
                  className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink placeholder:text-ink-muted"
                  placeholder="Enter username"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="sx-section-label block">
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
                  className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink placeholder:text-ink-muted"
                  placeholder="Enter password"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="sx-btn-primary min-h-11 w-full gap-2"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <p className="text-[12px] text-ink-muted">
              Sessions expire automatically when idle. Roles (Admin, Operator, Viewer) are checked by the server for every request and message.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
