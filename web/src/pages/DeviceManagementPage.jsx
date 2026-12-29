import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClockAlert,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  UnavailableBox,
} from '../components/StateBox';

const TYPE_LABELS = {
  esp32: 'ESP32',
  motor_driver: 'Motor Driver',
  motor: 'Motor',
  sensor: 'Sensor',
  camera: 'Camera',
  ai_computer: 'AI Computer',
  other: 'Other',
};

const STATE_BADGE = {
  ready: { label: 'Ready', className: 'sx-badge-live', icon: CheckCircle2 },
  online: { label: 'Online', className: 'sx-badge-live', icon: CheckCircle2 },
  ok: { label: 'OK', className: 'sx-badge-live', icon: CheckCircle2 },
  streaming: { label: 'Streaming', className: 'sx-badge-live', icon: CheckCircle2 },
  active: { label: 'Active', className: 'sx-badge-live', icon: CheckCircle2 },
  idle: { label: 'Idle', className: 'sx-badge-lavender', icon: CheckCircle2 },
  standby: { label: 'Standby', className: 'sx-badge-lavender', icon: CheckCircle2 },
  stale: { label: 'Stale', className: 'sx-badge-stale', icon: ClockAlert },
  degraded: { label: 'Degraded', className: 'sx-badge-stale', icon: ClockAlert },
  fault: { label: 'Fault', className: 'border border-danger-solid bg-error-bg text-danger-ink-strong', icon: ClockAlert },
  offline: { label: 'Offline', className: 'sx-badge-offline', icon: WifiOff },
};

function formatLocalDateTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Not confirmed';
  return new Date(ms).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function DeviceStateBadge({ state }) {
  const cfg = STATE_BADGE[state] || {
    label: state === 'not_confirmed' || !state ? 'Not confirmed' : state,
    className: 'border border-border-strong bg-unavailable-bg text-ink-muted',
    icon: ClockAlert,
  };
  const BadgeIcon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cfg.className}`}>
      <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

function EditDeviceModal({ device, busy, onClose, onSave }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('other');
  const [model, setModel] = useState('');
  const [version, setVersion] = useState('');
  const [notes, setNotes] = useState('');
  const inputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const wasIdRef = useRef(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (device && device.deviceId !== wasIdRef.current) {
      setName(device.name || '');
      setType(device.type || 'other');
      setModel(device.model === 'Not confirmed' ? '' : (device.model || ''));
      setVersion(device.versionSource === 'manual' ? device.version : '');
      setNotes(device.notes || '');
      inputRef.current?.focus();
    }
    wasIdRef.current = device?.deviceId || null;
  }, [device]);

  useEffect(() => {
    if (!device) return;
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [device]);

  if (!device) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-device-title"
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h2 id="edit-device-title" className="font-display text-[22px] font-bold text-ink">
            Edit Device: {device.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit device dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(device.deviceId, { name, type, model, version, notes });
          }}
          className="space-y-3"
        >
          <div>
            <label htmlFor="ed-name" className="sx-section-label block">Name</label>
            <input ref={inputRef} id="ed-name" required value={name} onChange={(e) => setName(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
          </div>
          <div>
            <label htmlFor="ed-type" className="sx-section-label block">Type</label>
            <select id="ed-type" value={type} onChange={(e) => setType(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink">
              {Object.entries(TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ed-model" className="sx-section-label block">Model (blank = Not confirmed)</label>
            <input id="ed-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Not confirmed" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
          </div>
          <div>
            <label htmlFor="ed-version" className="sx-section-label block">Version (blank = live or Not confirmed)</label>
            <input id="ed-version" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="Not confirmed" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
          </div>
          <div>
            <label htmlFor="ed-notes" className="sx-section-label block">Notes</label>
            <input id="ed-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]">
              {busy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ConfirmDeleteModal({ target, busy, onCancel, onConfirm }) {
  const btnRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (target && !wasOpenRef.current) btnRef.current?.focus();
    wasOpenRef.current = Boolean(target);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelRef.current?.();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-del-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl border-2 border-danger-solid bg-surface p-6 shadow-lg">
        <h2 id="confirm-del-title" className="font-display text-[22px] font-bold text-ink">
          Confirm Remove
        </h2>
        <p className="text-[15px] text-ink-muted">
          Remove <strong className="text-ink">{target.label}</strong>? This action cannot be undone.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]">
            Cancel
          </button>
          <button ref={btnRef} type="button" disabled={busy} onClick={onConfirm} className="inline-flex min-h-11 items-center rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50">
            {busy ? 'Removing...' : 'Remove'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DeviceManagementPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';

  const [data, setData] = useState({ devices: [], firmwareHistory: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [busy, setBusy] = useState(false);

  // Admin add-device drafts (never wiped by polling)
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('sensor');
  const [newId, setNewId] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newVersion, setNewVersion] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Admin manual firmware history drafts
  const [fwDeviceId, setFwDeviceId] = useState('dev-esp32');
  const [fwVersion, setFwVersion] = useState('');
  const [fwDate, setFwDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fwNotes, setFwNotes] = useState('');

  const [editingDevice, setEditingDevice] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: 'device'|'fw', id, label }

  const fetchDevices = useCallback(async () => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/devices', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error || `Failed to load devices (HTTP ${res.status}).`);
        return;
      }
      setData({
        devices: Array.isArray(d.devices) ? d.devices : [],
        firmwareHistory: Array.isArray(d.firmwareHistory) ? d.firmwareHistory : [],
      });
      setError(null);
      setLastUpdatedAt(Date.now());
    } catch {
      setError('Could not reach server for Device Management.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    fetchDevices();
    const timer = setInterval(fetchDevices, 3000);
    return () => clearInterval(timer);
  }, [fetchDevices]);

  const handleCloseEdit = useCallback(() => setEditingDevice(null), []);
  const handleCloseDelete = useCallback(() => setDeleteTarget(null), []);

  async function handleAddDevice(e) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          type: newType,
          deviceId: newId.trim() || undefined,
          model: newModel,
          version: newVersion,
          notes: newNotes,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || `Add failed (HTTP ${res.status}).` });
        return;
      }
      setData({ devices: d.devices || [], firmwareHistory: d.firmwareHistory || [] });
      setNewName('');
      setNewId('');
      setNewModel('');
      setNewVersion('');
      setNewNotes('');
      setNotice({ kind: 'ok', text: `Added device "${d.deviceId}".` });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while adding device.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(deviceId, patch) {
    if (!isAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || `Update failed (HTTP ${res.status}).` });
        return;
      }
      setData({ devices: d.devices || [], firmwareHistory: d.firmwareHistory || [] });
      setEditingDevice(null);
      setNotice({ kind: 'ok', text: `Updated device "${deviceId}".` });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while updating device.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!isAdmin || !deleteTarget) return;
    setBusy(true);
    setNotice(null);
    const url =
      deleteTarget.kind === 'fw'
        ? `/api/devices/firmware-history/${encodeURIComponent(deleteTarget.id)}`
        : `/api/devices/${encodeURIComponent(deleteTarget.id)}`;
    try {
      const res = await fetch(url, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || `Remove failed (HTTP ${res.status}).` });
        return;
      }
      setData({ devices: d.devices || [], firmwareHistory: d.firmwareHistory || [] });
      setDeleteTarget(null);
      setNotice({ kind: 'ok', text: `Removed "${deleteTarget.label}".` });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while removing record.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddFirmware(e) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/devices/firmware-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: fwDeviceId,
          version: fwVersion,
          updatedDate: fwDate,
          notes: fwNotes,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || `Save failed (HTTP ${res.status}).` });
        return;
      }
      setData({ devices: d.devices || [], firmwareHistory: d.firmwareHistory || [] });
      setFwVersion('');
      setFwNotes('');
      setNotice({ kind: 'ok', text: 'Firmware history entry saved.' });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while saving firmware history.' });
    } finally {
      setBusy(false);
    }
  }

  if (IS_DEMO_MODE) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-start gap-3 border-b border-border pb-4">
          <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-[15px] text-ink-muted">
              Hardware and software list with live status and manual firmware update history.
            </p>
          </div>
        </header>
        <UnavailableBox
          title="Not available in demo"
          description="Not available in demo. Device Management requires the local server inventory."
        />
      </div>
    );
  }

  const lastUpdatedText = formatLocalDateTime(lastUpdatedAt);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-[15px] text-ink-muted">
              Connected parts update automatically. Unknown models and versions show <strong className="text-ink">Not confirmed</strong>. Last updated: {lastUpdatedText}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchDevices}
          className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {error && <ErrorBox compact title="Device error" description={error} />}
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-[14px] font-medium ${
            notice.kind === 'error'
              ? 'border-danger-solid bg-error-bg text-error-ink'
              : 'border-accent bg-soft-purple text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {!isAdmin && (
        <p className="text-[13px] text-ink-muted">
          Read-only view for role <strong className="text-ink">{user?.role || 'Unknown'}</strong>. Only Admin can add, edit, remove device records, or record firmware update history.
        </p>
      )}

      <section aria-label="Device inventory" className="sx-card space-y-4 p-6">
        <h2 className="font-display text-[22px] font-bold text-ink">
          Devices &amp; Parts ({data.devices.length})
        </h2>

        {loading && data.devices.length === 0 ? (
          <LoadingBox compact title="Loading devices" description="Reading device list from server." />
        ) : data.devices.length === 0 ? (
          <EmptyBox compact title="No devices registered" description="Add device records below as Admin." />
        ) : (
          <>
            <div className="space-y-3 md:hidden" aria-label="Device cards">
              {data.devices.map((d) => (
                <article key={d.deviceId} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-2 text-[13px]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                        <span className="break-words">{d.name}</span>
                        {d.simulated && (
                          <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">
                            Simulated
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-ink-muted">{TYPE_LABELS[d.type] || d.type} · Model: {d.model}</p>
                    </div>
                    <DeviceStateBadge state={d.state} />
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
                    <div className="min-w-0"><dt className="text-ink-muted">ID</dt><dd className="truncate text-ink">{d.deviceId}</dd></div>
                    <div><dt className="text-ink-muted">Version</dt><dd className="text-ink tabular-nums">{d.version}</dd></div>
                    <div className="col-span-2"><dt className="text-ink-muted">Last Contact</dt><dd className="text-ink tabular-nums">{formatLocalDateTime(d.lastContactAt)}</dd></div>
                  </dl>
                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingDevice(d)}
                        className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'device', id: d.deviceId, label: d.name })}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-solid bg-error-bg px-4 py-1.5 text-[13px] font-semibold text-danger-ink-strong cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
              <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  <tr>
                    <th className="border-b border-border px-3 py-2.5">Name</th>
                    <th className="border-b border-border px-3 py-2.5">Type</th>
                    <th className="border-b border-border px-3 py-2.5">ID</th>
                    <th className="border-b border-border px-3 py-2.5">Version</th>
                    <th className="border-b border-border px-3 py-2.5">State</th>
                    <th className="border-b border-border px-3 py-2.5">Last Contact</th>
                    {isAdmin && <th className="border-b border-border px-3 py-2.5">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.devices.map((d) => (
                    <tr key={d.deviceId} className="hover:bg-surface-subtle">
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                          <span>{d.name}</span>
                          {d.simulated && (
                            <span className="sx-badge-lavender px-2 py-0.5 text-[12px] font-semibold">
                              Simulated
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-ink-muted">Model: {d.model}</p>
                      </td>
                      <td className="px-3 py-2.5 text-ink">{TYPE_LABELS[d.type] || d.type}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{d.deviceId}</td>
                      <td className="px-3 py-2.5 text-ink tabular-nums">{d.version}</td>
                      <td className="px-3 py-2.5">
                        <DeviceStateBadge state={d.state} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted tabular-nums">
                        {formatLocalDateTime(d.lastContactAt)}
                      </td>
                      {isAdmin && (
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingDevice(d)}
                              className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'device', id: d.deviceId, label: d.name })}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-solid bg-error-bg px-4 py-1.5 text-[13px] font-semibold text-danger-ink-strong cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {isAdmin && (
        <section aria-label="Add device" className="sx-card-pink space-y-4 p-6">
          <h2 className="font-display flex items-center gap-2 text-[22px] font-bold text-ink">
            <Plus className="h-5 w-5 text-accent" aria-hidden="true" />
            Add Device Record
          </h2>
          <form onSubmit={handleAddDevice} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="add-dev-name" className="sx-section-label block">Name *</label>
              <input id="add-dev-name" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g., Rear Ultrasonic Sensor" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-type" className="sx-section-label block">Type *</label>
              <select id="add-dev-type" value={newType} onChange={(e) => setNewType(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink">
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="add-dev-id" className="sx-section-label block">ID (optional)</label>
              <input id="add-dev-id" value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="Auto-generated if blank" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-model" className="sx-section-label block">Model (optional)</label>
              <input id="add-dev-model" value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="Not confirmed" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-ver" className="sx-section-label block">Version (optional)</label>
              <input id="add-dev-ver" value={newVersion} onChange={(e) => setNewVersion(e.target.value)} placeholder="Not confirmed" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-notes" className="sx-section-label block">Notes (optional)</label>
              <input id="add-dev-notes" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 pt-1">
              <button type="submit" disabled={busy} className="sx-btn-primary min-h-11 gap-2">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Device
              </button>
            </div>
          </form>
        </section>
      )}

      <section aria-label="Firmware update history" className="sx-card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-[22px] font-bold text-ink">
              Firmware Update History ({data.firmwareHistory.length})
            </h2>
            <p className="text-[14px] text-ink-muted">
              Manual record only. Firmware upload and remote flashing are turned off in this version.
            </p>
          </div>
          <span className="sx-badge-lavender inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            No Firmware Upload
          </span>
        </div>

        {isAdmin && (
          <form onSubmit={handleAddFirmware} className="sx-card-purple grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="fw-device" className="sx-section-label block">Device *</label>
              <select id="fw-device" value={fwDeviceId} onChange={(e) => setFwDeviceId(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink">
                {data.devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fw-ver" className="sx-section-label block">Version *</label>
              <input id="fw-ver" required value={fwVersion} onChange={(e) => setFwVersion(e.target.value)} placeholder="e.g., 0.2.0-rc1" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="fw-date" className="sx-section-label block">Date (UTC)</label>
              <input id="fw-date" type="date" value={fwDate} onChange={(e) => setFwDate(e.target.value)} className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div>
              <label htmlFor="fw-notes" className="sx-section-label block">Note</label>
              <input id="fw-notes" value={fwNotes} onChange={(e) => setFwNotes(e.target.value)} placeholder="Reason for update" className="border border-border-strong bg-surface mt-1 w-full px-3 py-2 text-[14px] text-ink" />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 pt-1">
              <button type="submit" disabled={busy} className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]">
                Record Firmware Update
              </button>
            </div>
          </form>
        )}

        {data.firmwareHistory.length === 0 ? (
          <EmptyBox compact title="No firmware updates recorded" description="No manual firmware update entries have been logged yet." />
        ) : (
          <>
            <div className="space-y-3 md:hidden" aria-label="Firmware history cards">
              {data.firmwareHistory.map((f) => (
                <article key={f.entryId} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-1.5 text-[13px]">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-ink break-words">{f.deviceName}</p>
                    <span className="sx-badge-lavender shrink-0 px-2 py-0.5 text-[11px] font-semibold tabular-nums">{f.version}</span>
                  </div>
                  <p className="text-[12px] text-ink-muted tabular-nums">{f.updatedDateUtc} · By {f.recordedBy}</p>
                  {f.notes && <p className="text-[12px] text-ink break-words">{f.notes}</p>}
                  {isAdmin && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'fw', id: f.entryId, label: `${f.deviceName} ${f.version}` })}
                        className="inline-flex min-h-11 items-center rounded-full border border-danger-solid bg-error-bg px-4 py-1 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
              <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  <tr>
                    <th className="border-b border-border px-3 py-2.5">Date</th>
                    <th className="border-b border-border px-3 py-2.5">Device</th>
                    <th className="border-b border-border px-3 py-2.5">Version</th>
                    <th className="border-b border-border px-3 py-2.5">Note</th>
                    <th className="border-b border-border px-3 py-2.5">Recorded By</th>
                    {isAdmin && <th className="border-b border-border px-3 py-2.5">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.firmwareHistory.map((f) => (
                    <tr key={f.entryId}>
                      <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted tabular-nums">{f.updatedDateUtc}</td>
                      <td className="px-3 py-2.5 font-semibold text-ink">{f.deviceName}</td>
                      <td className="px-3 py-2.5 text-ink tabular-nums">{f.version}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{f.notes || '—'}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{f.recordedBy}</td>
                      {isAdmin && (
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'fw', id: f.entryId, label: `${f.deviceName} ${f.version}` })}
                            className="inline-flex min-h-11 items-center rounded-full border border-danger-solid bg-error-bg px-4 py-1 text-[12px] font-semibold text-danger-ink-strong cursor-pointer"
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <EditDeviceModal
        device={editingDevice}
        busy={busy}
        onClose={handleCloseEdit}
        onSave={handleSaveEdit}
      />
      <ConfirmDeleteModal
        target={deleteTarget}
        busy={busy}
        onCancel={handleCloseDelete}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
