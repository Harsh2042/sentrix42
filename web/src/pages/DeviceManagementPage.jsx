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
import { IS_DEMO_MODE } from '../lib/demoRuntime';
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
  ready: { label: 'Ready', className: 'border-accent bg-surface text-accent', icon: CheckCircle2 },
  online: { label: 'Online', className: 'border-accent bg-surface text-accent', icon: CheckCircle2 },
  ok: { label: 'OK', className: 'border-accent bg-surface text-accent', icon: CheckCircle2 },
  streaming: { label: 'Streaming', className: 'border-accent bg-surface text-accent', icon: CheckCircle2 },
  active: { label: 'Active', className: 'border-accent bg-surface text-accent', icon: CheckCircle2 },
  idle: { label: 'Idle', className: 'border-border-strong bg-surface-subtle text-ink', icon: CheckCircle2 },
  standby: { label: 'Standby', className: 'border-border-strong bg-surface-subtle text-ink', icon: CheckCircle2 },
  stale: { label: 'Stale', className: 'border-stale-border bg-stale-bg text-stale-ink', icon: ClockAlert },
  degraded: { label: 'Degraded', className: 'border-stale-border bg-stale-bg text-stale-ink', icon: ClockAlert },
  fault: { label: 'Fault', className: 'border-error-border bg-error-bg text-error-ink', icon: ClockAlert },
  offline: { label: 'Offline', className: 'border-error-border bg-error-bg text-error-ink', icon: WifiOff },
};

function formatUtc(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Not confirmed';
  return `${new Date(ms).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function DeviceStateBadge({ state }) {
  const cfg = STATE_BADGE[state] || {
    label: state === 'not_confirmed' || !state ? 'Not confirmed' : state,
    className: 'border-unavailable-border bg-unavailable-bg text-unavailable-ink',
    icon: ClockAlert,
  };
  const BadgeIcon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${cfg.className}`}>
      <BadgeIcon className="h-3 w-3" aria-hidden="true" />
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-device-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-xl border-2 border-border-strong bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h2 id="edit-device-title" className="text-lg font-bold text-ink">
            Edit Device: {device.deviceId}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit device dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-strong bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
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
            <label htmlFor="ed-name" className="block text-xs font-semibold text-ink-muted">Name</label>
            <input ref={inputRef} id="ed-name" required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
          </div>
          <div>
            <label htmlFor="ed-type" className="block text-xs font-semibold text-ink-muted">Type</label>
            <select id="ed-type" value={type} onChange={(e) => setType(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink">
              {Object.entries(TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ed-model" className="block text-xs font-semibold text-ink-muted">Model (leave blank for Not confirmed)</label>
            <input id="ed-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Not confirmed" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
          </div>
          <div>
            <label htmlFor="ed-version" className="block text-xs font-semibold text-ink-muted">Version (leave blank to use live or Not confirmed)</label>
            <input id="ed-version" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="Not confirmed" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
          </div>
          <div>
            <label htmlFor="ed-notes" className="block text-xs font-semibold text-ink-muted">Notes</label>
            <input id="ed-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="min-h-9 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="min-h-9 rounded-md bg-accent px-4 py-1.5 text-sm font-bold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-50">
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-del-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-xl border-2 border-danger-solid-hover bg-surface p-6 shadow-lg">
        <h2 id="confirm-del-title" className="text-lg font-bold text-ink">
          Confirm Remove
        </h2>
        <p className="text-sm text-ink-muted">
          Remove <strong>{target.label}</strong>? This action cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="min-h-9 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer">
            Cancel
          </button>
          <button ref={btnRef} type="button" disabled={busy} onClick={onConfirm} className="min-h-9 rounded-md bg-danger-solid px-4 py-1.5 text-sm font-bold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50">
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
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Hardware and software inventory with live states and manual firmware update history.
            </p>
          </div>
        </header>
        <UnavailableBox
          title="Not available in demo"
          description="Not available in demo. Device Management requires the backend server SQLite inventory."
        />
      </div>
    );
  }

  const lastUpdatedText = formatUtc(lastUpdatedAt);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Connected parts update automatically. Unknown models and versions show <strong>Not confirmed</strong>. Last updated: {lastUpdatedText}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchDevices}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {error && <ErrorBox compact title="Device error" description={error} />}
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${
            notice.kind === 'error'
              ? 'border-error-border bg-error-bg text-error-ink'
              : 'border-accent bg-surface text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {!isAdmin && (
        <p className="text-xs text-ink-muted">
          Read-only view for role <strong>{user?.role || 'Unknown'}</strong>. Only Admin can add, edit, remove device records, or record firmware update history.
        </p>
      )}

      <section aria-label="Device inventory" className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <h2 className="text-base font-bold text-ink">
          Devices &amp; Subsystems ({data.devices.length})
        </h2>

        {loading && data.devices.length === 0 ? (
          <LoadingBox compact title="Loading devices" description="Reading device inventory from server." />
        ) : data.devices.length === 0 ? (
          <EmptyBox compact title="No devices registered" description="Add device records below as Admin." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead className="bg-surface-subtle text-xs font-semibold uppercase text-ink-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2">Name</th>
                  <th className="border-b border-border px-3 py-2">Type</th>
                  <th className="border-b border-border px-3 py-2">ID</th>
                  <th className="border-b border-border px-3 py-2">Version</th>
                  <th className="border-b border-border px-3 py-2">State</th>
                  <th className="border-b border-border px-3 py-2">Last Contact</th>
                  {isAdmin && <th className="border-b border-border px-3 py-2">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.devices.map((d) => (
                  <tr key={d.deviceId} className="hover:bg-surface-subtle">
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                        <span>{d.name}</span>
                        {d.simulated && (
                          <span className="rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[10px] font-bold uppercase text-stale-ink">
                            Simulated
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted">Model: {d.model}</p>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{TYPE_LABELS[d.type] || d.type}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-muted">{d.deviceId}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink">{d.version}</td>
                    <td className="px-3 py-2">
                      <DeviceStateBadge state={d.state} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink-muted">
                      {formatUtc(d.lastContactAt)}
                    </td>
                    {isAdmin && (
                      <td className="whitespace-nowrap px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingDevice(d)}
                            className="inline-flex min-h-8 items-center gap-1 rounded border border-border-strong bg-surface px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'device', id: d.deviceId, label: d.name })}
                            className="inline-flex min-h-8 items-center gap-1 rounded border border-error-border bg-error-bg px-2 py-1 text-xs font-semibold text-error-ink cursor-pointer"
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
        )}
      </section>

      {isAdmin && (
        <section aria-label="Add device" className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <Plus className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            Add Device Record
          </h2>
          <form onSubmit={handleAddDevice} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="add-dev-name" className="block text-xs font-semibold text-ink-muted">Name *</label>
              <input id="add-dev-name" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g., Rear Ultrasonic Sensor" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-type" className="block text-xs font-semibold text-ink-muted">Type *</label>
              <select id="add-dev-type" value={newType} onChange={(e) => setNewType(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink">
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="add-dev-id" className="block text-xs font-semibold text-ink-muted">ID (optional)</label>
              <input id="add-dev-id" value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="Auto-generated if blank" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 font-mono text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-model" className="block text-xs font-semibold text-ink-muted">Model (optional)</label>
              <input id="add-dev-model" value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="Not confirmed" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-ver" className="block text-xs font-semibold text-ink-muted">Version (optional)</label>
              <input id="add-dev-ver" value={newVersion} onChange={(e) => setNewVersion(e.target.value)} placeholder="Not confirmed" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 font-mono text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="add-dev-notes" className="block text-xs font-semibold text-ink-muted">Notes (optional)</label>
              <input id="add-dev-notes" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <button type="submit" disabled={busy} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-sm font-bold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-50">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Device
              </button>
            </div>
          </form>
        </section>
      )}

      <section aria-label="Firmware update history" className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">
              Firmware Update History ({data.firmwareHistory.length})
            </h2>
            <p className="text-xs text-ink-muted">
              Manual record only. Firmware upload and remote flashing are disabled in this version.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded border border-border-strong bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink">
            <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            No Firmware Upload
          </span>
        </div>

        {isAdmin && (
          <form onSubmit={handleAddFirmware} className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface-subtle p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="fw-device" className="block text-xs font-semibold text-ink-muted">Device *</label>
              <select id="fw-device" value={fwDeviceId} onChange={(e) => setFwDeviceId(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink">
                {data.devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fw-ver" className="block text-xs font-semibold text-ink-muted">Version *</label>
              <input id="fw-ver" required value={fwVersion} onChange={(e) => setFwVersion(e.target.value)} placeholder="e.g., 0.2.0-rc1" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 font-mono text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="fw-date" className="block text-xs font-semibold text-ink-muted">Date (UTC)</label>
              <input id="fw-date" type="date" value={fwDate} onChange={(e) => setFwDate(e.target.value)} className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink" />
            </div>
            <div>
              <label htmlFor="fw-notes" className="block text-xs font-semibold text-ink-muted">Note</label>
              <input id="fw-notes" value={fwNotes} onChange={(e) => setFwNotes(e.target.value)} placeholder="Reason for update" className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink" />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <button type="submit" disabled={busy} className="inline-flex min-h-9 items-center rounded-md bg-accent px-4 py-1.5 text-sm font-bold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-50">
                Record Firmware Update
              </button>
            </div>
          </form>
        )}

        {data.firmwareHistory.length === 0 ? (
          <EmptyBox compact title="No firmware updates recorded" description="No manual firmware update entries have been logged yet." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead className="bg-surface-subtle font-semibold uppercase text-ink-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2">Date (UTC)</th>
                  <th className="border-b border-border px-3 py-2">Device</th>
                  <th className="border-b border-border px-3 py-2">Version</th>
                  <th className="border-b border-border px-3 py-2">Note</th>
                  <th className="border-b border-border px-3 py-2">Recorded By</th>
                  {isAdmin && <th className="border-b border-border px-3 py-2">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.firmwareHistory.map((f) => (
                  <tr key={f.entryId}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-ink-muted">{f.updatedDateUtc}</td>
                    <td className="px-3 py-2 font-semibold text-ink">{f.deviceName}</td>
                    <td className="px-3 py-2 font-mono text-ink">{f.version}</td>
                    <td className="px-3 py-2 text-ink-muted">{f.notes || '—'}</td>
                    <td className="px-3 py-2 text-ink-muted">{f.recordedBy}</td>
                    {isAdmin && (
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'fw', id: f.entryId, label: `${f.deviceName} ${f.version}` })}
                          className="rounded border border-error-border bg-error-bg px-2 py-0.5 text-[11px] font-semibold text-error-ink cursor-pointer"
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
