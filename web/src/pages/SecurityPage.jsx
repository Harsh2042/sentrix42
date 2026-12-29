import { useCallback, useEffect, useState } from 'react';
import { KeyRound, LogOut, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import { EmptyBox, ErrorBox, LoadingBox, UnavailableBox } from '../components/StateBox';

const ROLES = ['Viewer', 'Operator', 'Admin'];

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatLocalDateTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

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
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
          >
            {page.title}
          </h1>
          <p className="text-[15px] text-ink-muted">
            Session timeout, password management, role access (Admin, Operator, Viewer), and security log.
          </p>
        </div>
      </div>

      {/* Active Session Card */}
      <section aria-labelledby="session-heading" className="sx-card-purple p-6 space-y-4">
        <h2 id="session-heading" className="font-display text-[22px] font-bold text-ink">
          Your Active Session
        </h2>
        <dl className="grid grid-cols-1 gap-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Username</dt>
            <dd className="mt-1 font-semibold text-ink">{user?.username || 'Unknown'}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Role</dt>
            <dd className="mt-1 font-semibold text-ink">{user?.role || 'Unknown'}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Idle Timeout</dt>
            <dd className="mt-1 font-semibold text-ink tabular-nums">
              {user?.idleTimeoutMs ? `${Math.round(user.idleTimeoutMs / 60000)} min` : 'Unknown'}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Session Expires</dt>
            <dd className="mt-1 font-semibold text-ink tabular-nums">
              {user?.expiresAt ? formatLocalTime(user.expiresAt) : 'Unknown'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenChangePassword}
            disabled={IS_DEMO_MODE}
            title={IS_DEMO_MODE ? 'Password changes are disabled in Demo Mode' : undefined}
            className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {IS_DEMO_MODE ? 'Change Password (Disabled in Demo)' : 'Change Password'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log Out
          </button>
          {!isAdmin && (
            <button
              type="button"
              onClick={testAdminEndpoint}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Test Admin Access
            </button>
          )}
        </div>

        {roleTestResult && (
          <div
            role="status"
            className="rounded-xl border border-border bg-surface p-3 text-[14px] text-ink"
          >
            Admin check result (status {roleTestResult.status}): {roleTestResult.message}
          </div>
        )}
      </section>

      {/* Admin: Users & Create User */}
      <section aria-labelledby="users-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="users-heading" className="font-display text-[22px] font-bold text-ink">
            Users (Admin only)
          </h2>
          {isAdmin && (
            <button
              type="button"
              onClick={loadAdminData}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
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
            description="Only Admin accounts can view or create users. The server enforces this."
          />
        )}
        {usersState === 'loading' && <LoadingBox compact title="Loading users" />}
        {usersState === 'error' && (
          <ErrorBox compact title="Could not load users" description={usersError || 'Unknown error'} />
        )}
        {usersState === 'ready' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="sx-card p-5">
              <div className="space-y-2.5 md:hidden" aria-label="User account cards">
                {users.map((u) => (
                  <article key={u.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink break-words">{u.username}</span>
                      <span className="sx-badge-lavender shrink-0 px-2.5 py-0.5 text-[11px] font-semibold">
                        {u.role}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink-muted tabular-nums">
                      Password changed: {u.passwordChangedAt ? formatLocalDateTime(u.passwordChangedAt) : 'Unknown'}
                    </p>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                      <th className="py-2.5 pr-3 font-semibold">Username</th>
                      <th className="py-2.5 pr-3 font-semibold">Role</th>
                      <th className="py-2.5 font-semibold">Password Changed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3 font-semibold text-ink">{u.username}</td>
                        <td className="py-2.5 pr-3">
                          <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                            {u.role}
                          </span>
                        </td>
                        <td className="py-2.5 text-ink-muted tabular-nums">
                          {u.passwordChangedAt ? formatLocalDateTime(u.passwordChangedAt) : 'Unknown'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <form
              onSubmit={handleCreateUser}
              className="sx-card-pink p-5 space-y-3"
            >
              <h3 className="font-display flex items-center gap-2 text-[18px] font-bold text-ink">
                <UserPlus className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
                Create User
              </h3>

              {createErr && <ErrorBox compact title="Create failed" description={createErr} />}
              {createMsg && (
                <div role="status" className="rounded-xl border border-accent bg-surface p-3 text-[13px] font-medium text-ink">
                  {createMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="new-user-name" className="sx-section-label block">
                    Username
                  </label>
                  <input
                    id="new-user-name"
                    type="text"
                    required
                    aria-describedby="new-user-name-hint"
                    placeholder="e.g., operator.01"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
                  />
                  <p id="new-user-name-hint" className="text-[12px] text-ink-muted">
                    3–32 characters: letters, numbers, ., _, -
                  </p>
                </div>
                <div className="space-y-1">
                  <label htmlFor="new-user-role" className="sx-section-label block">
                    Role
                  </label>
                  <select
                    id="new-user-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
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
                <label htmlFor="new-user-pw" className="sx-section-label block">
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
                  className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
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
        <h2 id="audit-heading" className="font-display text-[22px] font-bold text-ink">
          Security Audit Log (Failed Logins & Rejected Actions)
        </h2>

        {auditState === 'forbidden' && (
          <UnavailableBox
            compact
            title="Admin role required"
            description="Only Admin accounts can read the security audit log."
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
          <div className="sx-card p-5">
            <div className="space-y-2.5 md:hidden" aria-label="Security audit cards">
              {auditEntries.map((entry, idx) => (
                <article key={`${entry.epochMs}-${idx}`} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        entry.event === 'login_failed' || entry.event === 'rejected_action' || entry.event === 'password_change_failed'
                          ? 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                          : entry.event === 'session_expired'
                            ? 'sx-badge-stale'
                            : 'sx-badge-lavender'
                      }`}
                    >
                      {entry.event}
                    </span>
                    <span className="text-[12px] text-ink-muted tabular-nums">{formatLocalDateTime(entry.epochMs)}</span>
                  </div>
                  <p className="text-[12px] text-ink">
                    {entry.username ?? '—'} ({entry.role ?? '—'}) · {entry.channel}
                    {entry.action ? ` · ${entry.action}` : ''}
                  </p>
                  {entry.reason && <p className="text-[12px] text-ink-muted break-words">{entry.reason}</p>}
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                    <th className="py-2.5 pr-3 font-semibold">Time</th>
                    <th className="py-2.5 pr-3 font-semibold">Event</th>
                    <th className="py-2.5 pr-3 font-semibold">User</th>
                    <th className="py-2.5 pr-3 font-semibold">Role</th>
                    <th className="py-2.5 pr-3 font-semibold">Channel</th>
                    <th className="py-2.5 pr-3 font-semibold">Action</th>
                    <th className="py-2.5 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {auditEntries.map((entry, idx) => (
                    <tr key={`${entry.epochMs}-${idx}`}>
                      <td className="py-2.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">{formatLocalDateTime(entry.epochMs)}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                            entry.event === 'login_failed' || entry.event === 'rejected_action' || entry.event === 'password_change_failed'
                              ? 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                              : entry.event === 'session_expired'
                                ? 'sx-badge-stale'
                                : 'sx-badge-lavender'
                          }`}
                        >
                          {entry.event}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-ink">{entry.username ?? '—'}</td>
                      <td className="py-2.5 pr-3 text-ink">{entry.role ?? '—'}</td>
                      <td className="py-2.5 pr-3 text-ink-muted">{entry.channel}</td>
                      <td className="py-2.5 pr-3 text-ink">{entry.action ?? '—'}</td>
                      <td className="py-2.5 text-ink-muted">{entry.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
