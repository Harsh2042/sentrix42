import { useCallback, useEffect, useState } from 'react';
import { KeyRound, LogOut, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoRuntime';
import { EmptyBox, ErrorBox, LoadingBox, UnavailableBox } from '../components/StateBox';

const ROLES = ['Viewer', 'Operator', 'Admin'];

export function SecurityPage({ page, headingRef, onOpenChangePassword }) {
  const Icon = page.icon;
  const { user, logout, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';

  const [users, setUsers] = useState([]);
  const [usersState, setUsersState] = useState('idle'); // idle | loading | ready | forbidden | error
  const [usersError, setUsersError] = useState(null);

  const [auditEntries, setAuditEntries] = useState([]);
  const [auditState, setAuditState] = useState('idle');
  const [auditError, setAuditError] = useState(null);

  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('Operator');
  const [createMsg, setCreateMsg] = useState(null);
  const [createErr, setCreateErr] = useState(null);
  const [creating, setCreating] = useState(false);

  const [roleTestResult, setRoleTestResult] = useState(null);

  const loadAdminData = useCallback(async () => {
    setUsersState('loading');
    setAuditState('loading');
    setUsersError(null);
    setAuditError(null);

    try {
      const [uRes, aRes] = await Promise.all([
        fetch('/api/users', { credentials: 'same-origin' }),
        fetch('/api/audit?limit=50', { credentials: 'same-origin' }),
      ]);

      if (uRes.status === 401 || aRes.status === 401) {
        await refreshSession();
        return;
      }

      if (uRes.status === 403) {
        setUsersState('forbidden');
      } else if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(uData.users || []);
        setUsersState('ready');
      } else {
        setUsersState('error');
        setUsersError(`HTTP ${uRes.status}`);
      }

      if (aRes.status === 403) {
        setAuditState('forbidden');
      } else if (aRes.ok) {
        const aData = await aRes.json();
        setAuditEntries(aData.entries || []);
        setAuditState('ready');
      } else {
        setAuditState('error');
        setAuditError(`HTTP ${aRes.status}`);
      }
    } catch {
      setUsersState('error');
      setAuditState('error');
      setUsersError('Server unreachable.');
      setAuditError('Server unreachable.');
    }
  }, [refreshSession]);

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    } else {
      setUsersState('forbidden');
      setAuditState('forbidden');
    }
  }, [isAdmin, loadAdminData]);

  async function handleCreateUser(event) {
    event.preventDefault();
    setCreateMsg(null);
    setCreateErr(null);
    setCreating(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername,
          password: newPassword,
          role: newRole,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setCreateErr(data.error || `HTTP ${res.status}`);
        return;
      }
      setCreateMsg(`Created ${data.user.role} account "${data.user.username}".`);
      setNewUsername('');
      setNewPassword('');
      loadAdminData();
    } catch {
      setCreateErr('Server unreachable.');
    } finally {
      setCreating(false);
    }
  }

  async function testAdminEndpoint() {
    setRoleTestResult(null);
    try {
      const res = await fetch('/api/audit?limit=5', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      setRoleTestResult({
        status: res.status,
        message: data.error || `Allowed (${data.entries?.length ?? 0} entries returned).`,
      });
    } catch {
      setRoleTestResult({ status: 0, message: 'Server unreachable.' });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent"
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
          >
            {page.title}
          </h1>
          <p className="text-sm text-ink-muted">
            Session timeout, password management, role enforcement (Admin, Operator, Viewer), and security audit log.
          </p>
        </div>
      </div>

      {/* Active Session Card */}
      <section aria-labelledby="session-heading" className="rounded-lg border border-border bg-surface p-5 space-y-4">
        <h2 id="session-heading" className="text-lg font-semibold text-ink">
          Your Active Session
        </h2>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Username</dt>
            <dd className="mt-0.5 font-mono font-bold text-ink">{user?.username || 'Unknown'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Role</dt>
            <dd className="mt-0.5 font-mono font-bold text-ink">{user?.role || 'Unknown'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Idle Timeout</dt>
            <dd className="mt-0.5 font-mono font-semibold text-ink">
              {user?.idleTimeoutMs ? `${Math.round(user.idleTimeoutMs / 60000)} min` : 'Unknown'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Session Expires</dt>
            <dd className="mt-0.5 font-mono font-semibold text-ink">
              {user?.expiresAt ? new Date(user.expiresAt).toLocaleTimeString() : 'Unknown'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenChangePassword}
            disabled={IS_DEMO_MODE}
            title={IS_DEMO_MODE ? 'Password changes are disabled in Demo Mode' : undefined}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-accent bg-surface px-3 py-2 text-sm font-semibold text-accent hover:bg-loading-bg cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {IS_DEMO_MODE ? 'Change Password (Disabled in Demo)' : 'Change Password'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log Out
          </button>
          {!isAdmin && (
            <button
              type="button"
              onClick={testAdminEndpoint}
              className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Test Admin-Only API (Expect 403)
            </button>
          )}
        </div>

        {roleTestResult && (
          <div
            role="status"
            className="rounded-md border border-border-strong bg-surface-subtle p-3 text-sm font-mono text-ink"
          >
            GET /api/audit → HTTP {roleTestResult.status}: {roleTestResult.message}
          </div>
        )}
      </section>

      {/* Admin: Users & Create User */}
      <section aria-labelledby="users-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="users-heading" className="text-lg font-semibold text-ink">
            Users (Admin only)
          </h2>
          {isAdmin && (
            <button
              type="button"
              onClick={loadAdminData}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </button>
          )}
        </div>

        {usersState === 'forbidden' && (
          <UnavailableBox
            compact
            title="Admin role required"
            description="Only Admin accounts can view or create users. The server enforces this on /api/users."
          />
        )}
        {usersState === 'loading' && <LoadingBox compact title="Loading users" />}
        {usersState === 'error' && (
          <ErrorBox compact title="Could not load users" description={usersError || 'Unknown error'} />
        )}
        {usersState === 'ready' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface p-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-ink-muted">
                    <th className="py-2 pr-3 font-semibold">Username</th>
                    <th className="py-2 pr-3 font-semibold">Role</th>
                    <th className="py-2 font-semibold">Password Changed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2 pr-3 font-semibold text-ink">{u.username}</td>
                      <td className="py-2 pr-3 text-ink">{u.role}</td>
                      <td className="py-2 text-ink-muted">
                        {u.passwordChangedAt ? new Date(u.passwordChangedAt).toLocaleString() : 'Unknown'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={handleCreateUser}
              className="rounded-lg border border-border bg-surface p-4 space-y-3"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                <UserPlus className="h-4 w-4 text-accent" aria-hidden="true" />
                Create User
              </h3>

              {createErr && <ErrorBox compact title="Create failed" description={createErr} />}
              {createMsg && (
                <div role="status" className="rounded border border-accent bg-loading-bg p-2.5 text-xs font-medium text-loading-ink">
                  {createMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="new-user-name" className="block text-xs font-semibold text-ink">
                    Username
                  </label>
                  <input
                    id="new-user-name"
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="new-user-role" className="block text-xs font-semibold text-ink">
                    Role
                  </label>
                  <select
                    id="new-user-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="new-user-pw" className="block text-xs font-semibold text-ink">
                  Password (min 8 chars, stored hashed)
                </label>
                <input
                  id="new-user-pw"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="inline-flex min-h-9 items-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {creating ? 'Creating...' : 'Create User'}
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Admin: Audit Log */}
      <section aria-labelledby="audit-heading" className="space-y-3">
        <h2 id="audit-heading" className="text-lg font-semibold text-ink">
          Security Audit Log (Failed Logins & Rejected Actions)
        </h2>

        {auditState === 'forbidden' && (
          <UnavailableBox
            compact
            title="Admin role required"
            description="Only Admin accounts can read the security audit log (/api/audit)."
          />
        )}
        {auditState === 'loading' && <LoadingBox compact title="Loading audit log" />}
        {auditState === 'error' && (
          <ErrorBox compact title="Could not load audit log" description={auditError || 'Unknown error'} />
        )}
        {auditState === 'ready' && auditEntries.length === 0 && (
          <EmptyBox compact title="No audit events yet" description="Events will appear here as logins and requests occur." />
        )}
        {auditState === 'ready' && auditEntries.length > 0 && (
          <div className="rounded-lg border border-border bg-surface p-4 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 pr-3 font-semibold">Event</th>
                  <th className="py-2 pr-3 font-semibold">User</th>
                  <th className="py-2 pr-3 font-semibold">Role</th>
                  <th className="py-2 pr-3 font-semibold">Channel</th>
                  <th className="py-2 pr-3 font-semibold">Action</th>
                  <th className="py-2 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {auditEntries.map((entry, idx) => (
                  <tr key={`${entry.epochMs}-${idx}`}>
                    <td className="py-2 pr-3 text-ink">{new Date(entry.epochMs).toLocaleString()}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded border px-1.5 py-0.5 font-bold ${
                          entry.event === 'login_failed' || entry.event === 'rejected_action' || entry.event === 'password_change_failed'
                            ? 'border-error-border bg-error-bg text-error-ink'
                            : entry.event === 'session_expired'
                              ? 'border-stale-border bg-stale-bg text-stale-ink'
                              : 'border-border bg-surface-subtle text-ink'
                        }`}
                      >
                        {entry.event}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-ink">{entry.username ?? '—'}</td>
                    <td className="py-2 pr-3 text-ink">{entry.role ?? '—'}</td>
                    <td className="py-2 pr-3 text-ink-muted">{entry.channel}</td>
                    <td className="py-2 pr-3 text-ink">{entry.action ?? '—'}</td>
                    <td className="py-2 text-ink-muted">{entry.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
