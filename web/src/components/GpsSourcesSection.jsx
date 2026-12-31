import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClockAlert,
  CloudOff,
  KeyRound,
  Navigation,
  Pencil,
  PlugZap,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { EmptyBox, ErrorBox } from './StateBox';
import { formatFixType } from '../lib/geo';

const STATE_STYLES = {
  online: { label: 'Online', className: 'sx-badge-live', icon: CheckCircle2 },
  no_fix: { label: 'No fix', className: 'sx-badge-stale', icon: AlertTriangle },
  stale: { label: 'Stale', className: 'sx-badge-stale', icon: ClockAlert },
  offline: { label: 'Offline', className: 'sx-badge-offline', icon: CloudOff },
  error: { label: 'Error', className: 'border border-danger-solid bg-error-bg text-danger-ink-strong', icon: AlertTriangle },
  unavailable: { label: 'Unavailable', className: 'border border-border-strong bg-unavailable-bg text-ink-muted', icon: CloudOff },
};

function formatTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Unavailable';
  return new Date(ms).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatCoord(val) {
  return typeof val === 'number' && Number.isFinite(val) ? `${val.toFixed(6)}°` : 'Unavailable';
}

function GpsStateBadge({ state }) {
  const cfg = STATE_STYLES[state] || STATE_STYLES.unavailable;
  const BadgeIcon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cfg.className}`}>
      <BadgeIcon className="h-3 w-3" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

/**
 * Admin-only GPS Source & Google Maps Key setup section inside Device Management.
 * - Never rendered for Operator or Viewer (and server enforces 403 on every /api/gps/* route).
 * - External API tokens are stored server-side only, shown masked, never returned in full.
 * - Google Maps API key is browser-visible by Google Maps design; includes restriction guide.
 */
export function GpsSourcesSection() {
  const [sources, setSources] = useState([]);
  const [mapsKeyInfo, setMapsKeyInfo] = useState({ configured: false, masked: '', updatedBy: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [busy, setBusy] = useState(false);

  // Add / edit source form state.
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [type, setType] = useState('external_api');
  const [apiUrl, setApiUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [clearApiToken, setClearApiToken] = useState(false);
  const [updateIntervalMs, setUpdateIntervalMs] = useState('2000');
  const [enableNow, setEnableNow] = useState(false);

  // Separate Google Maps API key form state.
  const [mapsKeyInput, setMapsKeyInput] = useState('');
  const [mapsKeyBusy, setMapsKeyBusy] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);

  const loadSources = useCallback(async () => {
    try {
      const res = await fetch('/api/gps/sources', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error || `Could not load GPS sources (HTTP ${res.status}).`);
        return;
      }
      setSources(Array.isArray(d.sources) ? d.sources : []);
      setMapsKeyInfo({
        configured: Boolean(d.googleMapsKeyConfigured),
        masked: d.googleMapsKeyMasked || '',
        updatedBy: d.googleMapsKeyUpdatedBy || null,
      });
      setError(null);
    } catch {
      setError('Could not reach server for GPS settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSources();
    const timer = setInterval(loadSources, 4000);
    return () => clearInterval(timer);
  }, [loadSources]);

  function applyServerPayload(d) {
    setSources(Array.isArray(d.sources) ? d.sources : []);
    setMapsKeyInfo({
      configured: Boolean(d.googleMapsKeyConfigured),
      masked: d.googleMapsKeyMasked || '',
      updatedBy: d.googleMapsKeyUpdatedBy || null,
    });
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setType('external_api');
    setApiUrl('');
    setApiToken('');
    setClearApiToken(false);
    setUpdateIntervalMs('2000');
    setEnableNow(false);
  }

  function startEdit(src) {
    setEditingId(src.id);
    setName(src.name);
    setType(src.type);
    setApiUrl(src.apiUrl || '');
    setApiToken('');
    setClearApiToken(false);
    setUpdateIntervalMs(String(src.updateIntervalMs || 2000));
    setEnableNow(Boolean(src.enabled));
    setNotice(null);
  }

  async function handleSubmitSource(e) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const intervalNum = Number(updateIntervalMs);
    const payload = {
      name: name.trim(),
      type,
      apiUrl: type === 'external_api' ? apiUrl.trim() : '',
      updateIntervalMs: intervalNum,
      enabled: enableNow,
    };
    if (type === 'external_api') {
      if (clearApiToken) payload.clearApiToken = true;
      else if (apiToken.trim()) payload.apiToken = apiToken.trim();
    }

    try {
      const url = editingId
        ? `/api/gps/sources/${encodeURIComponent(editingId)}`
        : '/api/gps/sources';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || `Save failed (HTTP ${res.status}).` });
        return;
      }
      applyServerPayload(d);
      setNotice({
        kind: 'ok',
        text: editingId ? `Updated GPS source "${name.trim()}".` : `Added GPS source "${name.trim()}".`,
      });
      resetForm();
    } catch {
      setNotice({ kind: 'error', text: 'Network error while saving GPS source.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable(id) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/gps/sources/${encodeURIComponent(id)}/enable`, {
        method: 'POST',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || 'Could not enable GPS source.' });
        return;
      }
      applyServerPayload(d);
      setNotice({ kind: 'ok', text: 'Enabled GPS source updated. Map & Navigation will use it automatically.' });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while enabling GPS source.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(src) {
    setBusy(true);
    setNotice(null);
    setPendingDeleteId(null);
    try {
      const res = await fetch(`/api/gps/sources/${encodeURIComponent(src.id)}`, {
        method: 'DELETE',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || 'Could not delete GPS source.' });
        return;
      }
      applyServerPayload(d);
      if (editingId === src.id) resetForm();
      setNotice({ kind: 'ok', text: `Deleted GPS source "${src.name}".` });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while deleting GPS source.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestSource(src) {
    setBusy(true);
    setTestResult({ sourceName: src.name, pending: true });
    try {
      const res = await fetch(`/api/gps/sources/${encodeURIComponent(src.id)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      setTestResult({ sourceName: src.name, ...d });
    } catch {
      setTestResult({ sourceName: src.name, ok: false, state: 'offline', message: 'Network error while testing connection.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestDraft() {
    setBusy(true);
    setTestResult({ sourceName: name.trim() || 'Draft GPS source', pending: true });
    try {
      const targetId = editingId || 'draft';
      const payload = {
        type,
        apiUrl: type === 'external_api' ? apiUrl.trim() : '',
      };
      if (type === 'external_api' && apiToken.trim()) payload.apiToken = apiToken.trim();
      const res = await fetch(`/api/gps/sources/${encodeURIComponent(targetId)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      setTestResult({ sourceName: name.trim() || 'Draft GPS source', ...d });
    } catch {
      setTestResult({ sourceName: name.trim() || 'Draft GPS source', ok: false, state: 'offline', message: 'Network error while testing connection.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMapsKey(e) {
    e.preventDefault();
    setMapsKeyBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/gps/google-maps-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleMapsApiKey: mapsKeyInput.trim() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || 'Could not save Google Maps API key.' });
        return;
      }
      applyServerPayload(d);
      setMapsKeyInput('');
      setNotice({ kind: 'ok', text: 'Google Maps API key saved. Reload Map & Navigation to apply.' });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while saving Google Maps API key.' });
    } finally {
      setMapsKeyBusy(false);
    }
  }

  async function handleClearMapsKey() {
    setMapsKeyBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/gps/google-maps-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleMapsApiKey: '' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: d.error || 'Could not clear Google Maps API key.' });
        return;
      }
      applyServerPayload(d);
      setMapsKeyInput('');
      setNotice({ kind: 'ok', text: 'Cleared saved Google Maps API key (falls back to web/.env or plain grid).' });
    } catch {
      setNotice({ kind: 'error', text: 'Network error while clearing Google Maps API key.' });
    } finally {
      setMapsKeyBusy(false);
    }
  }

  const activeSource = sources.find((s) => s.enabled) || null;
  const envHasMapsKey = Boolean(
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_MAPS_API_KEY
  );

  return (
    <section
      aria-label="GPS configuration (Admin only)"
      data-testid="device-gps-section"
      className="sx-card space-y-5 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="sx-section-label">Admin Only · Map &amp; Location</p>
          <h2 className="font-display flex items-center gap-2 text-[22px] font-bold text-ink">
            <Navigation className="h-5 w-5 text-accent" aria-hidden="true" />
            GPS Sources &amp; Google Maps
          </h2>
          <p className="text-[14px] text-ink-muted">
            Configure where Map &amp; Navigation reads location data. Only one source can be enabled. GPS data never moves the rover.
          </p>
        </div>
        {activeSource && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="sx-badge-live px-2.5 py-1 text-[12px] font-semibold">
              Active: {activeSource.name}
            </span>
            {activeSource.simulated && (
              <span className="sx-badge-lavender px-2.5 py-1 text-[12px] font-semibold">
                Simulated
              </span>
            )}
          </div>
        )}
      </div>

      {error && <ErrorBox compact title="GPS settings error" description={error} />}
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-[14px] font-medium ${
            notice.kind === 'error'
              ? 'border-danger-solid bg-error-bg text-error-ink'
              : 'border-accent bg-soft-purple text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {testResult && (
        <div
          data-testid="gps-test-result"
          role="status"
          className={`rounded-xl border px-4 py-3 text-[13px] ${
            testResult.pending
              ? 'border-border bg-surface-subtle text-ink-muted'
              : testResult.ok
                ? 'border-badge-live-border bg-badge-live-bg text-badge-live-ink'
                : 'border-danger-solid bg-error-bg text-error-ink'
          }`}
        >
          <p className="font-semibold">
            Test connection — {testResult.sourceName}:{' '}
            {testResult.pending ? 'Testing…' : testResult.ok ? 'Success' : 'Failed'}
          </p>
          {!testResult.pending && (
            <p className="mt-1 break-words tabular-nums">
              {testResult.message || testResult.error || 'No details returned.'}
            </p>
          )}
        </div>
      )}

      {/* Sources list */}
      {loading && sources.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Loading GPS sources…</p>
      ) : sources.length === 0 ? (
        <EmptyBox compact title="No GPS sources configured" description="Add Rover ESP32 or an External API source below." />
      ) : (
        <>
          <div className="space-y-3 md:hidden" aria-label="GPS source cards">
            {sources.map((s) => (
              <article key={s.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-2 text-[13px]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                      <span className="break-words">{s.name}</span>
                      {s.enabled && <span className="sx-badge-live px-2 py-0.5 text-[10px] font-semibold">Enabled</span>}
                      {s.simulated && <span className="sx-badge-lavender px-2 py-0.5 text-[10px] font-semibold">Simulated</span>}
                    </p>
                    <p className="text-[12px] text-ink-muted">
                      {s.type === 'esp32' ? 'Rover ESP32' : 'External API'} · Every {s.updateIntervalMs} ms · Token: {s.hasApiToken ? s.apiTokenMasked : 'None'}
                    </p>
                  </div>
                  <GpsStateBadge state={s.state} />
                </div>
                {s.apiUrl && <p className="truncate text-[12px] text-ink-muted">{s.apiUrl}</p>}
                <dl className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
                  <div><dt className="text-ink-muted">Latitude</dt><dd className="text-ink">{formatCoord(s.lat_deg)}</dd></div>
                  <div><dt className="text-ink-muted">Longitude</dt><dd className="text-ink">{formatCoord(s.lon_deg)}</dd></div>
                  <div><dt className="text-ink-muted">Fix</dt><dd className="text-ink">{s.fix_type ? formatFixType(s.fix_type) : 'Unavailable'}</dd></div>
                  <div><dt className="text-ink-muted">Last update</dt><dd className="text-ink">{formatTime(s.lastUpdatedAt)}</dd></div>
                </dl>
                {s.error && <p className="text-[12px] text-error-ink break-words">{s.error}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!s.enabled && (
                    <button type="button" disabled={busy} onClick={() => handleEnable(s.id)} className="sx-btn-primary sx-btn-compact min-h-11 px-4 text-[13px]">
                      Enable
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => handleTestSource(s)} className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-3 text-[13px]">
                    <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    Test connection
                  </button>
                  <button type="button" disabled={busy} onClick={() => startEdit(s)} className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-3 text-[13px]">
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  {pendingDeleteId === s.id ? (
                    <>
                      <button type="button" disabled={busy} onClick={() => handleDelete(s)} className="inline-flex min-h-11 items-center rounded-full bg-danger-solid px-3 py-1.5 text-[13px] font-semibold text-on-solid cursor-pointer">
                        Confirm Delete
                      </button>
                      <button type="button" onClick={() => setPendingDeleteId(null)} className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[13px]">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => setPendingDeleteId(s.id)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-solid bg-error-bg px-3 py-1.5 text-[13px] font-semibold text-danger-ink-strong cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
            <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
              <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2.5">Source</th>
                  <th className="border-b border-border px-3 py-2.5">State</th>
                  <th className="border-b border-border px-3 py-2.5">Position / Fix</th>
                  <th className="border-b border-border px-3 py-2.5">Last Update</th>
                  <th className="border-b border-border px-3 py-2.5">Token</th>
                  <th className="border-b border-border px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {sources.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2.5">
                      <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                        <span>{s.name}</span>
                        {s.enabled && <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Enabled</span>}
                        {s.simulated && <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">Simulated</span>}
                      </p>
                      <p className="text-[12px] text-ink-muted">
                        {s.type === 'esp32' ? 'Rover ESP32' : 'External API'} · {s.updateIntervalMs} ms
                        {s.apiUrl ? ` · ${s.apiUrl}` : ''}
                      </p>
                      {s.error && <p className="text-[12px] text-error-ink">{s.error}</p>}
                    </td>
                    <td className="px-3 py-2.5"><GpsStateBadge state={s.state} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink">
                      <p>
                        {s.lat_deg == null && s.lon_deg == null
                          ? 'Unavailable'
                          : `${formatCoord(s.lat_deg)}, ${formatCoord(s.lon_deg)}`}
                      </p>
                      <p className="text-[12px] text-ink-muted">{s.fix_type ? formatFixType(s.fix_type) : 'Unavailable'}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{formatTime(s.lastUpdatedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{s.hasApiToken ? s.apiTokenMasked : 'None'}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!s.enabled && (
                          <button type="button" disabled={busy} onClick={() => handleEnable(s.id)} className="sx-btn-primary sx-btn-compact min-h-11 px-3 text-[12px]">
                            Enable
                          </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => handleTestSource(s)} className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[12px]">
                          Test connection
                        </button>
                        <button type="button" disabled={busy} onClick={() => startEdit(s)} className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[12px]">
                          Edit
                        </button>
                        {pendingDeleteId === s.id ? (
                          <>
                            <button type="button" disabled={busy} onClick={() => handleDelete(s)} className="inline-flex min-h-11 items-center rounded-full bg-danger-solid px-3 py-1 text-[12px] font-semibold text-on-solid cursor-pointer">
                              Confirm
                            </button>
                            <button type="button" onClick={() => setPendingDeleteId(null)} className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[12px]">
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button type="button" disabled={busy} onClick={() => setPendingDeleteId(s.id)} className="inline-flex min-h-11 items-center rounded-full border border-danger-solid bg-error-bg px-3 py-1 text-[12px] font-semibold text-danger-ink-strong cursor-pointer">
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Add / Edit GPS Source Form */}
      <form onSubmit={handleSubmitSource} className="sx-card-pink space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-[18px] font-bold text-ink">
            {editingId ? 'Edit GPS Source' : 'Add GPS Source'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="gps-src-name" className="sx-section-label block">Name *</label>
            <input
              id="gps-src-name"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., External GNSS Feed"
              className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="gps-src-type" className="sx-section-label block">Type *</label>
            <select
              id="gps-src-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
            >
              <option value="esp32">Rover ESP32</option>
              <option value="external_api">External API</option>
            </select>
          </div>
          <div>
            <label htmlFor="gps-src-interval" className="sx-section-label block">Update Interval (ms)</label>
            <input
              id="gps-src-interval"
              type="number"
              min={1000}
              max={60000}
              step={100}
              required
              value={updateIntervalMs}
              onChange={(e) => setUpdateIntervalMs(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
            />
          </div>
          {type === 'external_api' && (
            <>
              <div className="sm:col-span-2">
                <label htmlFor="gps-src-url" className="sx-section-label block">API URL (http/https only; redirects &amp; local IPs blocked) *</label>
                <input
                  id="gps-src-url"
                  type="url"
                  required
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="https://example.com/api/gps"
                  className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                />
              </div>
              <div>
                <label htmlFor="gps-src-token" className="sx-section-label block">
                  API Token (server only, masked)
                </label>
                <input
                  id="gps-src-token"
                  type="password"
                  autoComplete="off"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder={editingId ? 'Blank keeps saved token' : 'Optional bearer token'}
                  className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                />
                {editingId && (
                  <label className="mt-1 inline-flex items-center gap-2 text-[12px] text-ink-muted">
                    <input
                      type="checkbox"
                      checked={clearApiToken}
                      onChange={(e) => setClearApiToken(e.target.checked)}
                      className="h-4 w-4 accent-accent"
                    />
                    Clear saved token
                  </label>
                )}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <input
              type="checkbox"
              checked={enableNow}
              onChange={(e) => setEnableNow(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            Enable this source (disables others)
          </label>
          <button type="submit" disabled={busy} className="sx-btn-primary sx-btn-compact min-h-11 gap-1.5 px-5 text-[14px]">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {editingId ? 'Save GPS Source' : 'Add GPS Source'}
          </button>
          <button type="button" disabled={busy} onClick={handleTestDraft} className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]">
            <PlugZap className="h-4 w-4" aria-hidden="true" />
            Test connection
          </button>
        </div>
        <p className="text-[12px] text-ink-muted">
          External API JSON fields (same as docs/messages.md): <code>fix_type</code> (<code>none|2d|3d|dgps|rtk_float|rtk_fixed</code>), <code>lat_deg</code>, <code>lon_deg</code>, optional <code>alt_m</code>, <code>speed_mps</code>, <code>heading_deg</code>, <code>hdop</code>, <code>satellites</code>, <code>fix_age_ms</code>, <code>updated_at_ms</code>, <code>simulated</code>. Server polls this API directly — never the browser.
        </p>
      </form>

      {/* Separate Google Maps API Key card */}
      <form onSubmit={handleSaveMapsKey} className="sx-card-purple space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-display flex items-center gap-2 text-[18px] font-bold text-ink">
              <KeyRound className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Google Maps API Key
            </h3>
            <p className="text-[13px] text-ink-muted">
              Status:{' '}
              <strong className="text-ink">
                {mapsKeyInfo.configured
                  ? `Configured (${mapsKeyInfo.masked})`
                  : envHasMapsKey
                    ? 'Using web/.env'
                    : 'Not configured (plain grid fallback)'}
              </strong>
            </p>
          </div>
          <span className="sx-badge-stale inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            Browser-visible key
          </span>
        </div>
        <p className="text-[12px] text-ink-muted">
          Unlike the External GPS API token above, Google Maps JavaScript API keys are visible in the browser by design. Restrict the key in Google Cloud Console: <strong>Application restrictions → HTTP referrers</strong> (only your localhost / Vercel URL) and <strong>API restrictions → Maps JavaScript API</strong> only.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            autoComplete="off"
            value={mapsKeyInput}
            onChange={(e) => setMapsKeyInput(e.target.value)}
            placeholder="Paste restricted Google Maps JS API key"
            aria-label="Google Maps API key"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
          />
          <button type="submit" disabled={mapsKeyBusy || !mapsKeyInput.trim()} className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]">
            Save Key
          </button>
          {mapsKeyInfo.configured && (
            <button type="button" disabled={mapsKeyBusy} onClick={handleClearMapsKey} className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]">
              Clear Key
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
