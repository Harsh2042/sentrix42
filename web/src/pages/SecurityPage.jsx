import { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserX,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EmptyBox, ErrorBox, LoadingBox, UnavailableBox } from '../components/StateBox';

const ALL_ROLES = ['Viewer', 'Operator', 'Admin'];
const TEAMMATE_ROLES = ['Viewer', 'Operator'];

const AUDIT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'auth', label: 'Logins & Sign-outs' },
  { id: 'failed', label: 'Failed & Rejected' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'settings', label: 'Settings' },
];

function classifyAuditEvent(ev = '') {
  if (ev === 'login_failed' || ev === 'rejected_action' || ev === 'password_change_failed') return 'failed';
  if (ev === 'login_success' || ev === 'logout' || ev === 'session_expired' || ev === 'session_revoked' || ev === 'control_auto_released') return 'auth';
  if (ev.startsWith('user_') || ev === 'admin_setup' || ev.startsWith('password_')) return 'accounts';
  if (ev.includes('settings') || ev.includes('limits') || ev === 'safe_restart' || ev === 'log_retention_updated') return 'settings';
  return 'other';
}

function canRevokeSession(actor, ses) {
  if (!actor || actor.role !== 'Admin') return false;
  if (ses.isCurrent) return false;
  if (ses.isRoot) return false;
  if (ses.role === 'Admin' && !actor.isRoot) return false;
  return true;
}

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

function canManageUser(actor, target) {
  if (!actor || actor.role !== 'Admin') return false;
  if (target.isRoot) return false;
  if (target.id && actor.id && target.id === actor.id) return false;
  if (target.username?.toLowerCase() === actor.username?.toLowerCase()) return false;
  if (target.role === 'Admin' && !actor.isRoot) return false;
  return true;
}

function ResetUserPasswordModal({ target, busy, onCancel, onSubmit }) {
  const [newPassword, setNewPassword] = useState('');
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (target) {
      setNewPassword('');
      setErr(null);
    }
  }, [target]);

  if (!target) return null;

  async function handleForm(event) {
    event.preventDefault();
    if (newPassword.length < 8) {
      setErr('Password must be at least 8 characters.');
      return;
    }
    setErr(null);
    const errorText = await onSubmit(target.id, newPassword);
    if (errorText) setErr(errorText);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-user-pw-title"
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h3 id="reset-user-pw-title" className="font-display text-[20px] font-bold text-ink">
            Reset Password: {target.username}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close reset password dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>
        {err && <ErrorBox compact title="Reset failed" description={err} />}
        <form onSubmit={handleForm} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="reset-target-pw" className="sx-section-label block">
              New password (min 8 chars, stored hashed)
            </label>
            <input
              id="reset-target-pw"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]"
            >
              {busy ? 'Resetting...' : 'Reset Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ConfirmDeleteUserModal({ target, busy, onCancel, onConfirm }) {
  if (!target) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-user-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl border-2 border-danger-solid bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h3 id="delete-user-title" className="font-display text-[20px] font-bold text-ink">
            Delete Account?
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close delete dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>
        <p className="text-[14px] text-ink-muted">
          Permanently remove <strong className="text-ink">{target.username}</strong> ({target.role}) and sign out all active sessions?
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(target.id)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Deleting...' : 'Delete Account'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmRevokeSessionModal({ target, busy, onCancel, onConfirm }) {
  useEffect(() => {
    if (!target) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revoke-session-title"
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6 shadow-lg">
        <h3 id="revoke-session-title" className="font-display text-[20px] font-bold text-ink">
          Sign out session?
        </h3>
        <p className="text-[14px] text-ink-muted">
          Sign out <strong className="text-ink">{target.username}</strong> ({target.role}) on{' '}
          <strong className="text-ink">{target.browser}</strong>? If they hold control, control will be released and the rover stopped.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(target.sessionId)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Signing out...' : 'Sign out session'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SecurityPage({ page, headingRef, onOpenChangePassword }) {
  const Icon = page.icon;
  const { user, logout, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const isRoot = Boolean(user?.isRoot);
  const allowedCreateRoles = isRoot ? ALL_ROLES : TEAMMATE_ROLES;

  const [users, setUsers] = useState([]);
  const [usersState, setUsersState] = useState('idle');
  const [usersError, setUsersError] = useState(null);

  const [sessions, setSessions] = useState([]);
  const [sessionsState, setSessionsState] = useState('idle');
  const [sessionsError, setSessionsError] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);

  const [auditEntries, setAuditEntries] = useState([]);
  const [auditState, setAuditState] = useState('idle');
  const [auditError, setAuditError] = useState(null);
  const [auditFilter, setAuditFilter] = useState('all');
  const [auditQuery, setAuditQuery] = useState('');

  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('Operator');
  const [createMsg, setCreateMsg] = useState(null);
  const [createErr, setCreateErr] = useState(null);
  const [creating, setCreating] = useState(false);

  const [actionMsg, setActionMsg] = useState(null);
  const [actionErr, setActionErr] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [roleTestResult, setRoleTestResult] = useState(null);

  const loadAdminData = useCallback(async () => {
    setUsersState('loading');
    setSessionsState('loading');
    setAuditState('loading');
    setUsersError(null);
    setSessionsError(null);
    setAuditError(null);

    try {
      const [uRes, sRes, aRes] = await Promise.all([
        fetch('/api/users', { credentials: 'same-origin' }),
        fetch('/api/sessions', { credentials: 'same-origin' }),
        fetch('/api/audit?limit=150', { credentials: 'same-origin' }),
      ]);

      if (uRes.status === 401 || sRes.status === 401 || aRes.status === 401) {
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

      if (sRes.status === 403) {
        setSessionsState('forbidden');
      } else if (sRes.ok) {
        const sData = await sRes.json();
        setSessions(sData.sessions || []);
        setSessionsState('ready');
      } else {
        setSessionsState('error');
        setSessionsError(`HTTP ${sRes.status}`);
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
      setSessionsState('error');
      setAuditState('error');
      setUsersError('Server unreachable.');
      setSessionsError('Server unreachable.');
      setAuditError('Server unreachable.');
    }
  }, [refreshSession]);

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    } else {
      setUsersState('forbidden');
      setSessionsState('forbidden');
      setAuditState('forbidden');
    }
  }, [isAdmin, loadAdminData]);

  useEffect(() => {
    if (!isRoot && newRole === 'Admin') {
      setNewRole('Operator');
    }
  }, [isRoot, newRole]);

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

  async function handleUpdateUser(target, patch) {
    setActionMsg(null);
    setActionErr(null);
    setActionBusy(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setActionErr(data.error || `HTTP ${res.status}`);
        return;
      }
      setActionMsg(`Updated account "${target.username}".`);
      loadAdminData();
    } catch {
      setActionErr('Server unreachable.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResetUserPassword(targetId, password) {
    setActionMsg(null);
    setActionErr(null);
    setActionBusy(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(targetId)}/reset-password`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await refreshSession();
        return null;
      }
      if (!res.ok) {
        return data.error || `HTTP ${res.status}`;
      }
      setResetTarget(null);
      setActionMsg(`Password reset for "${data.user?.username || targetId}".`);
      loadAdminData();
      return null;
    } catch {
      return 'Server unreachable.';
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteUser(targetId) {
    setActionMsg(null);
    setActionErr(null);
    setActionBusy(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setActionErr(data.error || `HTTP ${res.status}`);
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      setActionMsg(`Deleted account "${data.deleted?.username || targetId}".`);
      loadAdminData();
    } catch {
      setActionErr('Server unreachable.');
      setDeleteTarget(null);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRevokeSession(sessionId) {
    setActionMsg(null);
    setActionErr(null);
    setActionBusy(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setActionErr(data.error || `HTTP ${res.status}`);
        setRevokeTarget(null);
        return;
      }
      setRevokeTarget(null);
      setActionMsg(`Signed out "${data.revoked?.username || sessionId}" and released any held control.`);
      loadAdminData();
    } catch {
      setActionErr('Server unreachable.');
      setRevokeTarget(null);
    } finally {
      setActionBusy(false);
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
            Session timeout, password management, role access (Root Admin, Admin, Operator, Viewer), and security log.
          </p>
        </div>
      </div>

      <div
        role="note"
        className="rounded-2xl border border-stale-border bg-stale-bg px-4 py-3 text-[13px] text-stale-ink"
      >
        <strong>Local HTTP is not encrypted.</strong> Keep local runs on <code className="rounded bg-surface px-1 py-0.5 text-[12px] font-semibold text-ink">127.0.0.1</code> or a trusted private demo network. Use HTTPS/WSS before running over shared Wi-Fi or the internet.
      </div>

      {/* Active Session Card */}
      <section aria-labelledby="session-heading" className="sx-card-purple p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="session-heading" className="font-display text-[22px] font-bold text-ink">
            Your Active Session
          </h2>
          <span className="text-[12px] text-ink-muted">
            Idle sign-out releases control and stops the rover. Active drive holds are protected.
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Username</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-1.5 font-semibold text-ink">
              <span>{user?.username || 'Unknown'}</span>
              {isRoot && (
                <span className="sx-badge-live inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Root
                </span>
              )}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="sx-section-label">Role</dt>
            <dd className="mt-1 font-semibold text-ink">
              {user?.role || 'Unknown'}
              {isRoot ? ' (Root Owner)' : ''}
            </dd>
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
            className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Change Password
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

        {actionErr && <ErrorBox compact title="Action rejected" description={actionErr} />}
        {actionMsg && (
          <div role="status" className="rounded-xl border border-accent bg-soft-purple p-3 text-[14px] font-medium text-ink">
            {actionMsg}
          </div>
        )}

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
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="sx-card p-5 xl:col-span-7">
              <div className="space-y-3 md:hidden" aria-label="User account cards">
                {users.map((u) => {
                  const manageable = canManageUser(user, u);
                  return (
                    <article key={u.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink break-words">{u.username}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {u.isRoot && (
                            <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Root</span>
                          )}
                          <span className="sx-badge-lavender shrink-0 px-2.5 py-0.5 text-[11px] font-semibold">
                            {u.role}
                          </span>
                          {u.disabled && (
                            <span className="sx-badge-offline px-2 py-0.5 text-[11px] font-semibold">Disabled</span>
                          )}
                        </div>
                      </div>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        Password changed: {u.passwordChangedAt ? formatLocalDateTime(u.passwordChangedAt) : 'Unknown'}
                      </p>
                      {manageable ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <select
                            aria-label={`Role for ${u.username}`}
                            disabled={actionBusy}
                            value={u.role}
                            onChange={(e) => handleUpdateUser(u, { role: e.target.value })}
                            className="border border-border-strong bg-surface min-h-11 px-3 py-1.5 text-[13px] text-ink"
                          >
                            {(isRoot ? ALL_ROLES : TEAMMATE_ROLES).map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleUpdateUser(u, { disabled: !u.disabled })}
                            className="sx-btn-secondary sx-btn-compact min-h-11 gap-1 px-3 text-[12px]"
                          >
                            {u.disabled ? <UserCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <UserX className="h-3.5 w-3.5" aria-hidden="true" />}
                            {u.disabled ? 'Enable' : 'Disable'}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setResetTarget(u)}
                            className="sx-btn-secondary sx-btn-compact min-h-11 gap-1 px-3 text-[12px]"
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            Reset PW
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setDeleteTarget(u)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-danger-solid bg-error-bg px-3 py-1.5 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      ) : (
                        <p className="text-[12px] text-ink-muted">
                          {u.isRoot
                            ? 'Protected root account'
                            : u.username?.toLowerCase() === user?.username?.toLowerCase()
                              ? 'Your account (use Change Password above)'
                              : 'Protected Admin account'}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                      <th className="py-2.5 pr-3 font-semibold">Username</th>
                      <th className="py-2.5 pr-3 font-semibold">Role</th>
                      <th className="py-2.5 pr-3 font-semibold">Password Changed</th>
                      <th className="py-2.5 font-semibold">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {users.map((u) => {
                      const manageable = canManageUser(user, u);
                      return (
                        <tr key={u.id}>
                          <td className="py-2.5 pr-3 font-semibold text-ink">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>{u.username}</span>
                              {u.isRoot && (
                                <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Root</span>
                              )}
                              {u.disabled && (
                                <span className="sx-badge-offline px-2 py-0.5 text-[11px] font-semibold">Disabled</span>
                              )}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            {manageable ? (
                              <select
                                aria-label={`Role for ${u.username}`}
                                disabled={actionBusy}
                                value={u.role}
                                onChange={(e) => handleUpdateUser(u, { role: e.target.value })}
                                className="border border-border-strong bg-surface px-2.5 py-1 text-[12px] text-ink"
                              >
                                {(isRoot ? ALL_ROLES : TEAMMATE_ROLES).map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                                {u.role}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">
                            {u.passwordChangedAt ? formatLocalDateTime(u.passwordChangedAt) : 'Unknown'}
                          </td>
                          <td className="py-2.5">
                            {manageable ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => handleUpdateUser(u, { disabled: !u.disabled })}
                                  className="sx-btn-secondary sx-btn-compact px-3 py-1 text-[12px]"
                                >
                                  {u.disabled ? 'Enable' : 'Disable'}
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => setResetTarget(u)}
                                  className="sx-btn-secondary sx-btn-compact px-3 py-1 text-[12px]"
                                >
                                  Reset PW
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => setDeleteTarget(u)}
                                  className="inline-flex min-h-8 items-center rounded-full border border-danger-solid bg-error-bg px-3 py-1 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : (
                              <span className="text-[12px] text-ink-muted">
                                {u.isRoot ? 'Protected root' : u.username?.toLowerCase() === user?.username?.toLowerCase() ? 'You' : 'Protected Admin'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <form
              onSubmit={handleCreateUser}
              className="sx-card-pink p-5 space-y-3 xl:col-span-5"
            >
              <h3 className="font-display flex items-center gap-2 text-[18px] font-bold text-ink">
                <UserPlus className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
                Create User
              </h3>

              <p className="text-[12px] text-ink-muted">
                {isRoot
                  ? 'As root, you can create Admin, Operator, or Viewer accounts.'
                  : 'Teammate Admins can create Operator or Viewer accounts. Only the root Admin account can create or modify Admins.'}
              </p>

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
                    {allowedCreateRoles.map((r) => (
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

      {/* Admin: Active Sessions */}
      <section aria-labelledby="active-sessions-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="active-sessions-heading" className="font-display text-[22px] font-bold text-ink">
            Active Sessions (Admin only)
          </h2>
          {isAdmin && (
            <button
              type="button"
              onClick={loadAdminData}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          )}
        </div>

        {sessionsState === 'forbidden' && (
          <UnavailableBox
            compact
            title="Admin role required"
            description="Only Admin accounts can inspect active browser sessions."
          />
        )}
        {sessionsState === 'loading' && <LoadingBox compact title="Loading active sessions" />}
        {sessionsState === 'error' && (
          <ErrorBox compact title="Could not load sessions" description={sessionsError || 'Unknown error'} />
        )}
        {sessionsState === 'ready' && sessions.length === 0 && (
          <EmptyBox compact title="No active sessions" description="Signed-in sessions appear here." />
        )}
        {sessionsState === 'ready' && sessions.length > 0 && (
          <div className="sx-card p-5 space-y-3">
            <p className="text-[12px] text-ink-muted">
              Only the root Admin account can sign out another Admin session. Signing out a controlling session releases control and stops the rover.
            </p>
            <div className="space-y-2.5 md:hidden" aria-label="Active session cards">
              {sessions.map((s) => {
                const revokable = canRevokeSession(user, s);
                return (
                  <article key={s.sessionId} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {s.username} ({s.role})
                        {s.isCurrent ? ' · You' : ''}
                      </span>
                      <span className={s.holdingDrive ? 'sx-badge-stale px-2 py-0.5 text-[11px] font-semibold' : s.holdingControl ? 'sx-badge-live px-2 py-0.5 text-[11px] font-semibold' : 'sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold'}>
                        {s.holdingDrive ? 'Holding drive' : s.holdingControl ? 'Holding control' : 'Active'}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink">{s.browser}</p>
                    <p className="text-[12px] text-ink-muted tabular-nums">
                      Last activity: {formatLocalDateTime(s.lastActivityAt)}
                    </p>
                    {revokable ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setRevokeTarget(s)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-solid bg-error-bg px-4 py-2 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Sign out
                      </button>
                    ) : (
                      <p className="text-[12px] text-ink-muted">
                        {s.isCurrent ? 'Current session' : s.isRoot ? 'Protected root' : 'Protected Admin'}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                    <th className="py-2.5 pr-3 font-semibold">User</th>
                    <th className="py-2.5 pr-3 font-semibold">Browser</th>
                    <th className="py-2.5 pr-3 font-semibold">Last Activity</th>
                    <th className="py-2.5 pr-3 font-semibold">Control</th>
                    <th className="py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sessions.map((s) => {
                    const revokable = canRevokeSession(user, s);
                    return (
                      <tr key={s.sessionId}>
                        <td className="py-2.5 pr-3 font-semibold text-ink">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span>{s.username}</span>
                            <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">{s.role}</span>
                            {s.isRoot && <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Root</span>}
                            {s.isCurrent && <span className="text-[11px] text-ink-muted">(You)</span>}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-ink">{s.browser}</td>
                        <td className="py-2.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">{formatLocalDateTime(s.lastActivityAt)}</td>
                        <td className="py-2.5 pr-3">
                          <span className={s.holdingDrive ? 'sx-badge-stale px-2 py-0.5 text-[11px] font-semibold' : s.holdingControl ? 'sx-badge-live px-2 py-0.5 text-[11px] font-semibold' : 'text-ink-muted'}>
                            {s.holdingDrive ? 'Holding drive' : s.holdingControl ? 'Holding control' : 'Watching'}
                          </span>
                        </td>
                        <td className="py-2.5">
                          {revokable ? (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => setRevokeTarget(s)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-danger-solid bg-error-bg px-3 py-1 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                            >
                              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                              Sign out
                            </button>
                          ) : (
                            <span className="text-[12px] text-ink-muted">
                              {s.isCurrent ? 'Current session' : s.isRoot ? 'Protected root' : 'Protected Admin'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Admin: Access History */}
      <section aria-labelledby="audit-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="audit-heading" className="font-display text-[22px] font-bold text-ink">
              Access History
            </h2>
            <p className="text-[13px] text-ink-muted">
              Logins, failed logins, sign-outs, account changes, and settings changes. No passwords or tokens are ever stored or shown.
            </p>
          </div>
        </div>

        {auditState === 'forbidden' && (
          <UnavailableBox
            compact
            title="Admin role required"
            description="Only Admin accounts can read access history."
          />
        )}
        {auditState === 'loading' && <LoadingBox compact title="Loading access history" />}
        {auditState === 'error' && (
          <ErrorBox compact title="Could not load access history" description={auditError || 'Unknown error'} />
        )}
        {auditState === 'ready' && (() => {
          const q = auditQuery.trim().toLowerCase();
          const filtered = auditEntries.filter((entry) => {
            if (auditFilter !== 'all' && classifyAuditEvent(entry.event) !== auditFilter) return false;
            if (!q) return true;
            return `${entry.event || ''} ${entry.username || ''} ${entry.role || ''} ${entry.action || ''} ${entry.reason || ''}`
              .toLowerCase()
              .includes(q);
          });
          return (
            <div className="sx-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter access history">
                  {AUDIT_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={auditFilter === f.id}
                      onClick={() => setAuditFilter(f.id)}
                      className={`min-h-11 rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer ${
                        auditFilter === f.id
                          ? 'bg-accent text-on-solid'
                          : 'border border-border bg-canvas text-ink hover:bg-soft-purple/50'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  aria-label="Search access history"
                  placeholder="Search user, event, or action..."
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  className="min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:w-64 sm:text-[14px]"
                />
              </div>

              {filtered.length === 0 ? (
                <EmptyBox compact title="No matching events" description="Adjust the filter or search text to see access history." />
              ) : (
                <>
                  <div className="space-y-2.5 md:hidden" aria-label="Access history cards">
                    {filtered.map((entry, idx) => (
                      <article key={`${entry.epochMs}-${idx}`} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              entry.event === 'login_failed' || entry.event === 'rejected_action' || entry.event === 'password_change_failed'
                                ? 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                                : entry.event === 'session_expired' || entry.event === 'session_revoked'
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
                        {filtered.map((entry, idx) => (
                          <tr key={`${entry.epochMs}-${idx}`}>
                            <td className="py-2.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">{formatLocalDateTime(entry.epochMs)}</td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                                  entry.event === 'login_failed' || entry.event === 'rejected_action' || entry.event === 'password_change_failed'
                                    ? 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                                    : entry.event === 'session_expired' || entry.event === 'session_revoked'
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
                </>
              )}
            </div>
          );
        })()}
      </section>

      <ResetUserPasswordModal
        target={resetTarget}
        busy={actionBusy}
        onCancel={() => setResetTarget(null)}
        onSubmit={handleResetUserPassword}
      />
      <ConfirmDeleteUserModal
        target={deleteTarget}
        busy={actionBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteUser}
      />
      <ConfirmRevokeSessionModal
        target={revokeTarget}
        busy={actionBusy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleRevokeSession}
      />
    </div>
  );
}
