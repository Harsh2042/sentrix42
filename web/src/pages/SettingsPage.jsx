import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Camera,
  Database,
  Download,
  Gauge,
  Lock,
  Radar,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRoverConnection } from '../context/RoverConnectionContext';
import { useSettings } from '../context/SettingsContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import { formatSettingDateTime } from '../lib/settingsFormat';
import { ErrorBox, LoadingBox } from '../components/StateBox';

/* global __APP_COMMIT__ */
const APP_COMMIT = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'unknown';

function NotSupportedRow({ label, reason }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border-strong bg-unavailable-bg px-3.5 py-2.5 text-[13px]">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{label}</p>
        {reason && <p className="text-[12px] text-ink-muted">{reason}</p>}
      </div>
      <span className="inline-flex shrink-0 items-center rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-muted">
        Not supported
      </span>
    </div>
  );
}

function SectionFeedback({ okMsg, errMsg }) {
  if (!okMsg && !errMsg) return null;
  return (
    <div className="pt-1">
      {errMsg && <ErrorBox compact title="Could not save" description={errMsg} />}
      {okMsg && (
        <p role="status" className="rounded-xl border border-soft-purple-border bg-soft-purple px-3.5 py-2 text-[13px] font-medium text-ink">
          {okMsg}
        </p>
      )}
    </div>
  );
}

function ConfirmRestoreModal({ open, pendingBackup, onCancel, onConfirm, busy }) {
  const cancelRef = useRef(null);
  const prevFocusRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    prevFocusRef.current = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocusRef.current?.focus?.();
    };
  }, [open, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !pendingBackup) return null;
  const sections = pendingBackup?.settings && typeof pendingBackup.settings === 'object'
    ? Object.keys(pendingBackup.settings)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-settings-title"
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6">
        <h2 id="restore-settings-title" className="font-display text-[22px] font-bold text-ink">
          Restore settings backup?
        </h2>
        <p className="text-[14px] text-ink-muted">
          This validates and replaces these sections in <code className="rounded bg-canvas px-1 py-0.5 text-[12px] font-semibold text-ink">settings.json</code>:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {sections.length === 0 ? (
            <span className="text-[13px] text-error-ink">No sections detected.</span>
          ) : (
            sections.map((s) => (
              <span key={s} className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold capitalize">
                {s}
              </span>
            ))
          )}
        </div>
        <p className="text-[12px] text-ink-muted">
          Passwords, user accounts, and tokens are never part of settings backups.
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="sx-btn-secondary min-h-11 px-5 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || sections.length === 0}
            onClick={onConfirm}
            className="sx-btn-primary min-h-11 px-5 cursor-pointer"
          >
            {busy ? 'Restoring...' : 'Restore Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage({ page, headingRef, onNavigate }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const conn = useRoverConnection();
  const { settings, loaded, refreshSettings } = useSettings();

  const initializedRef = useRef(false);
  const fileInputRef = useRef(null);

  const [generalDraft, setGeneralDraft] = useState({
    robotName: 'Sentrix 2',
    timezone: 'local',
    hourFormat: '24h',
    dateOrder: 'iso',
  });
  const [controlDraft, setControlDraft] = useState({
    maxSpeedLimitPct: '80',
    calibrationFactor: '1',
    stopTimeoutMs: '300',
    joystickSensitivity: '100',
    movementLock: false,
  });
  const [sensorDraft, setSensorDraft] = useState({
    ultrasonicWarnM: '0.5',
    ultrasonicCritM: '0.25',
    tempWarnC: '45',
    tempCritC: '60',
    distanceUnit: 'm',
    tempUnit: 'C',
    lowVoltageV: '11.1',
    criticalVoltageV: '10.5',
  });
  const [camDraft, setCamDraft] = useState({
    cameraUrl: '',
    viewerAllowed: false,
  });
  const [aiDraft, setAiDraft] = useState({
    confidenceThreshold: '0.50',
    alertsEnabled: true,
  });
  const [logsDraft, setLogsDraft] = useState({
    retentionDays: '30',
  });

  const [feedback, setFeedback] = useState({});
  const [busy, setBusy] = useState({});

  const [confirmRestart, setConfirmRestart] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartMsg, setRestartMsg] = useState(null);
  const [restartErr, setRestartErr] = useState(null);

  const [pendingBackup, setPendingBackup] = useState(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState(null);
  const [backupErr, setBackupErr] = useState(null);
  const [previewTick, setPreviewTick] = useState(() => Date.now());

  const syncDraftsFromData = useCallback((d) => {
    if (!d) return;
    setGeneralDraft({
      robotName: d.general?.robotName ?? 'Sentrix 2',
      timezone: d.general?.timezone ?? 'local',
      hourFormat: d.general?.hourFormat ?? '24h',
      dateOrder: d.general?.dateOrder ?? 'iso',
    });
    setControlDraft({
      maxSpeedLimitPct: String(d.motors?.maxSpeedLimitPct ?? 80),
      calibrationFactor: String(d.motors?.calibrationFactor ?? 1),
      stopTimeoutMs: String(d.control?.stopTimeoutMs ?? 300),
      joystickSensitivity: String(d.control?.joystickSensitivity ?? 100),
      movementLock: Boolean(d.control?.movementLock),
    });
    setSensorDraft({
      ultrasonicWarnM: String(d.sensors?.ultrasonicWarnM ?? 0.5),
      ultrasonicCritM: String(d.sensors?.ultrasonicCritM ?? 0.25),
      tempWarnC: String(d.sensors?.tempWarnC ?? 45),
      tempCritC: String(d.sensors?.tempCritC ?? 60),
      distanceUnit: d.sensors?.distanceUnit ?? 'm',
      tempUnit: d.sensors?.tempUnit ?? 'C',
      lowVoltageV: String(d.battery?.lowVoltageV ?? 11.1),
      criticalVoltageV: String(d.battery?.criticalVoltageV ?? 10.5),
    });
    setCamDraft({
      cameraUrl: d.camera?.cameraUrl ?? '',
      viewerAllowed: Boolean(d.camera?.viewerAllowed),
    });
    setAiDraft({
      confidenceThreshold: Number(d.ai?.confidenceThreshold ?? 0.5).toFixed(2),
      alertsEnabled: Boolean(d.ai?.alertsEnabled ?? true),
    });
    setLogsDraft({
      retentionDays: String(d.logs?.retentionDays ?? 30),
    });
  }, []);

  // Load drafts once on mount so live telemetry ticks NEVER wipe user typing.
  useEffect(() => {
    if (initializedRef.current) return;
    let active = true;
    refreshSettings().then((data) => {
      if (!active || !data || initializedRef.current) return;
      initializedRef.current = true;
      syncDraftsFromData(data);
    });
    return () => {
      active = false;
    };
  }, [refreshSettings, syncDraftsFromData]);

  useEffect(() => {
    const id = setInterval(() => setPreviewTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  function setSectionMsg(key, okMsg, errMsg = null) {
    setFeedback((prev) => ({ ...prev, [key]: { okMsg, errMsg } }));
  }

  async function postJson(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      await refreshSession();
      return { ok: false, error: 'Session expired. Please sign in again.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    return { ok: true, data };
  }

  async function saveGeneral(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, general: true }));
    setSectionMsg('general', null, null);
    const r = await postJson('/api/settings/general', generalDraft);
    setBusy((b) => ({ ...b, general: false }));
    if (!r.ok) return setSectionMsg('general', null, r.error);
    await refreshSettings();
    setSectionMsg('general', `Saved general settings for "${r.data.robotName}".`);
  }

  async function saveControlAndMotors(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, control: true }));
    setSectionMsg('control', null, null);
    const rCtrl = await postJson('/api/settings/control', {
      stopTimeoutMs: Number(controlDraft.stopTimeoutMs),
      joystickSensitivity: Number(controlDraft.joystickSensitivity),
      movementLock: Boolean(controlDraft.movementLock),
    });
    if (!rCtrl.ok) {
      setBusy((b) => ({ ...b, control: false }));
      return setSectionMsg('control', null, rCtrl.error);
    }
    const rMot = await postJson('/api/settings/motors', {
      maxSpeedLimitPct: Number(controlDraft.maxSpeedLimitPct),
      calibrationFactor: Number(controlDraft.calibrationFactor),
    });
    setBusy((b) => ({ ...b, control: false }));
    if (!rMot.ok) return setSectionMsg('control', null, rMot.error);
    await refreshSettings();
    setSectionMsg(
      'control',
      `Saved: Speed limit ${rMot.data.maxSpeedLimitPct}%, timeout ${rCtrl.data.stopTimeoutMs} ms, sensitivity ${rCtrl.data.joystickSensitivity}%, movement lock ${rCtrl.data.movementLock ? 'ON' : 'OFF'}.`
    );
  }

  async function saveSensorsAndBattery(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, sensors: true }));
    setSectionMsg('sensors', null, null);
    const rSen = await postJson('/api/settings/sensors', {
      ultrasonicWarnM: Number(sensorDraft.ultrasonicWarnM),
      ultrasonicCritM: Number(sensorDraft.ultrasonicCritM),
      tempWarnC: Number(sensorDraft.tempWarnC),
      tempCritC: Number(sensorDraft.tempCritC),
      distanceUnit: sensorDraft.distanceUnit,
      tempUnit: sensorDraft.tempUnit,
    });
    if (!rSen.ok) {
      setBusy((b) => ({ ...b, sensors: false }));
      return setSectionMsg('sensors', null, rSen.error);
    }
    const rBat = await postJson('/api/settings/battery', {
      lowVoltageV: Number(sensorDraft.lowVoltageV),
      criticalVoltageV: Number(sensorDraft.criticalVoltageV),
    });
    setBusy((b) => ({ ...b, sensors: false }));
    if (!rBat.ok) return setSectionMsg('sensors', null, rBat.error);
    await refreshSettings();
    setSectionMsg(
      'sensors',
      `Saved sensor limits (${rSen.data.distanceUnit}, °${rSen.data.tempUnit}) and battery warnings (${rBat.data.lowVoltageV} V / ${rBat.data.criticalVoltageV} V).`
    );
  }

  async function saveCamera(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, camera: true }));
    setSectionMsg('camera', null, null);
    const r = await postJson('/api/settings/camera', {
      cameraUrl: camDraft.cameraUrl,
      viewerAllowed: Boolean(camDraft.viewerAllowed),
    });
    setBusy((b) => ({ ...b, camera: false }));
    if (!r.ok) return setSectionMsg('camera', null, r.error);
    await refreshSettings();
    setSectionMsg('camera', `Saved camera settings (Viewer access: ${r.data.viewerAllowed ? 'Allowed' : 'Blocked'}).`);
  }

  async function saveAi(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, ai: true }));
    setSectionMsg('ai', null, null);
    const r = await postJson('/api/settings/ai', {
      confidenceThreshold: Number(aiDraft.confidenceThreshold),
      alertsEnabled: Boolean(aiDraft.alertsEnabled),
    });
    setBusy((b) => ({ ...b, ai: false }));
    if (!r.ok) return setSectionMsg('ai', null, r.error);
    await refreshSettings();
    setSectionMsg('ai', `Saved AI settings: confidence ${r.data.confidenceThreshold}, alerts ${r.data.alertsEnabled ? 'ON' : 'OFF'}.`);
  }

  async function saveLogs(event) {
    event.preventDefault();
    setBusy((b) => ({ ...b, logs: true }));
    setSectionMsg('logs', null, null);
    const r = await postJson('/api/settings/logs', {
      retentionDays: Number(logsDraft.retentionDays),
    });
    setBusy((b) => ({ ...b, logs: false }));
    if (!r.ok) return setSectionMsg('logs', null, r.error);
    await refreshSettings();
    setSectionMsg('logs', `Saved log retention: ${r.data.retentionDays} days${r.data.pruned ? ` (${r.data.pruned} old row(s) pruned)` : ''}.`);
  }

  async function handleExportBackup() {
    setBackupMsg(null);
    setBackupErr(null);
    try {
      const res = await fetch('/api/settings/backup', { credentials: 'same-origin' });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setBackupErr(data?.error || `Could not export backup (HTTP ${res.status}).`);
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sentrix-settings-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupMsg('Settings backup downloaded (no passwords, tokens, or user accounts included).');
    } catch {
      setBackupErr('Could not export settings backup.');
    }
  }

  function handleBackupFileChange(event) {
    setBackupMsg(null);
    setBackupErr(null);
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 32768) {
      setBackupErr('Backup file is too large (max 32 KB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        setPendingBackup(parsed);
        setRestoreOpen(true);
      } catch {
        setBackupErr('Selected file is not valid JSON.');
      }
    };
    reader.readAsText(file);
  }

  async function handleConfirmRestore() {
    if (!pendingBackup) return;
    setRestoreBusy(true);
    setBackupMsg(null);
    setBackupErr(null);
    const r = await postJson('/api/settings/restore', pendingBackup);
    setRestoreBusy(false);
    setRestoreOpen(false);
    setPendingBackup(null);
    if (!r.ok) {
      setBackupErr(r.error);
      return;
    }
    const refreshed = await refreshSettings();
    syncDraftsFromData(refreshed || r.data.settings);
    setBackupMsg(`Restored sections: ${(r.data.applied || []).join(', ')}.`);
  }

  async function handleSafeRestart() {
    setRestartMsg(null);
    setRestartErr(null);
    setRestarting(true);
    const r = await postJson('/api/system/restart', {});
    setRestarting(false);
    if (!r.ok) {
      setRestartErr(r.error);
      return;
    }
    setConfirmRestart(false);
    setRestartMsg(
      r.data.estopLatched
        ? `Safe restart completed (count: ${r.data.restartCount ?? 'Unknown'}). Emergency Stop remains latched.`
        : `Safe restart completed (count: ${r.data.restartCount ?? 'Unknown'}). Mode is Standby.`
    );
  }

  const motorMeta = conn.getStreamMeta('motors');
  const sysMeta = conn.getStreamMeta('system');
  const estopLatched = Boolean(conn.emergency?.latched || sysMeta.entry?.data?.estop_latched);
  const fullyConnected =
    conn.connectionState === 'connected' && conn.roverLinkState === 'connected';
  const isRoverStopped =
    fullyConnected &&
    motorMeta.entry &&
    !motorMeta.stale &&
    motorMeta.entry.data?.commanded_speed_pct === 0 &&
    sysMeta.entry &&
    !sysMeta.stale &&
    sysMeta.entry.data?.active_lease_remaining_ms === 0;

  const caps = settings.capabilities || {};
  const versions = settings.versions || {};

  if (!loaded && !settings.versions) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-center gap-3">
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-[28px] font-bold text-ink focus:outline-none">
            {page.title}
          </h1>
        </div>
        <LoadingBox title="Loading settings" description="Reading saved settings from the server." />
      </div>
    );
  }

  const inputCls =
    'mt-1 w-full rounded-[12px] border border-border-strong bg-surface px-3.5 py-2.5 text-[16px] text-ink sm:text-[15px] disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-muted';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <p className="sx-section-label">System</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              {IS_DEMO_MODE && (
                <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                  Simulated
                </span>
              )}
            </div>
            <p className="text-[15px] text-ink-muted">
              One shared copy of robot, safety, sensor, camera, AI, and backup settings.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold ${
            isAdmin ? 'sx-badge-live' : 'sx-badge-lavender'
          }`}
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          {isAdmin ? 'Admin edit access' : `Read-only (${user?.role || 'Unknown'})`}
        </span>
      </div>

      {!isAdmin && (
        <div
          role="note"
          className="rounded-2xl border border-soft-purple-border bg-soft-purple px-4 py-3 text-[14px] text-ink"
        >
          Only <strong>Admin</strong> accounts can change settings, import backups, or trigger a safe restart. You can inspect current saved values below.
        </div>
      )}

      {/* 1. General */}
      <section aria-labelledby="settings-general-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="sx-section-label">General</p>
            <h2 id="settings-general-heading" className="font-display text-[22px] font-bold text-ink">
              Robot Name &amp; Date/Time Format
            </h2>
          </div>
          <p className="text-[12px] text-ink-muted">
            Preview: <strong className="text-ink tabular-nums">{formatSettingDateTime(previewTick, generalDraft)}</strong>
          </p>
        </div>

        <form onSubmit={saveGeneral} className="space-y-4">
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block sm:col-span-2 lg:col-span-1">
              <span className="sx-section-label">Robot Display Name</span>
              <input
                type="text"
                value={generalDraft.robotName}
                disabled={!isAdmin}
                maxLength={40}
                onChange={(e) => setGeneralDraft((d) => ({ ...d, robotName: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Time Zone</span>
              <select
                value={generalDraft.timezone}
                disabled={!isAdmin}
                onChange={(e) => setGeneralDraft((d) => ({ ...d, timezone: e.target.value }))}
                className={inputCls}
              >
                <option value="local">Browser local time</option>
                <option value="utc">UTC</option>
              </select>
            </label>
            <label className="block">
              <span className="sx-section-label">Clock Format</span>
              <select
                value={generalDraft.hourFormat}
                disabled={!isAdmin}
                onChange={(e) => setGeneralDraft((d) => ({ ...d, hourFormat: e.target.value }))}
                className={inputCls}
              >
                <option value="24h">24-hour</option>
                <option value="12h">12-hour (AM/PM)</option>
              </select>
            </label>
            <label className="block">
              <span className="sx-section-label">Date Order</span>
              <select
                value={generalDraft.dateOrder}
                disabled={!isAdmin}
                onChange={(e) => setGeneralDraft((d) => ({ ...d, dateOrder: e.target.value }))}
                className={inputCls}
              >
                <option value="iso">YYYY-MM-DD</option>
                <option value="dmy">DD/MM/YYYY</option>
                <option value="mdy">MM/DD/YYYY</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <NotSupportedRow label="Theme switching" reason="Uses the single approved design theme." />
            <NotSupportedRow label="Language selection" reason="English UI only in this build." />
          </div>

          <SectionFeedback okMsg={feedback.general?.okMsg} errMsg={feedback.general?.errMsg} />

          {isAdmin && (
            <button type="submit" disabled={Boolean(busy.general)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
              {busy.general ? 'Saving...' : 'Save General Settings'}
            </button>
          )}
        </form>
      </section>

      {/* 2. Control & Motion Limits */}
      <section aria-labelledby="settings-control-heading" className="sx-card-purple p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="sx-section-label">Control</p>
            <h2 id="settings-control-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <Gauge className="h-5 w-5 text-accent" aria-hidden="true" />
              Speed, Stop Timeout &amp; Movement Lock
            </h2>
            <p className="text-[13px] text-ink-muted">
              Reuses the same motor speed limit saved by Motor Management. Enforced by server and rover.
            </p>
          </div>
          <button type="button" onClick={() => onNavigate?.('motor-management')} className="sx-link min-h-11 cursor-pointer">
            Motor Management <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={saveControlAndMotors} className="space-y-4">
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="sx-section-label">Max Speed Limit (10–100%)</span>
              <input
                type="number"
                min={10}
                max={100}
                step={1}
                value={controlDraft.maxSpeedLimitPct}
                disabled={!isAdmin}
                onChange={(e) => setControlDraft((d) => ({ ...d, maxSpeedLimitPct: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Motor Calibration (0.5–2.0)</span>
              <input
                type="number"
                min={0.5}
                max={2.0}
                step={0.01}
                value={controlDraft.calibrationFactor}
                disabled={!isAdmin}
                onChange={(e) => setControlDraft((d) => ({ ...d, calibrationFactor: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Stop Timeout (250–500 ms)</span>
              <input
                type="number"
                min={250}
                max={500}
                step={10}
                value={controlDraft.stopTimeoutMs}
                disabled={!isAdmin}
                onChange={(e) => setControlDraft((d) => ({ ...d, stopTimeoutMs: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Joystick Sensitivity (25–150%)</span>
              <input
                type="number"
                min={25}
                max={150}
                step={5}
                value={controlDraft.joystickSensitivity}
                disabled={!isAdmin}
                onChange={(e) => setControlDraft((d) => ({ ...d, joystickSensitivity: e.target.value }))}
                className={inputCls}
              />
            </label>
          </div>

          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-soft-purple-border bg-surface/85 px-4 py-3 text-[14px] text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={controlDraft.movementLock}
              disabled={!isAdmin}
              onChange={(e) => setControlDraft((d) => ({ ...d, movementLock: e.target.checked }))}
              className="h-5 w-5 shrink-0"
            />
            <span>
              <strong>Movement Lock</strong> — Block all movement commands without latching Emergency Stop.
            </span>
          </label>

          <SectionFeedback okMsg={feedback.control?.okMsg} errMsg={feedback.control?.errMsg} />

          {isAdmin && (
            <button type="submit" disabled={Boolean(busy.control)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
              {busy.control ? 'Saving...' : 'Save Control Settings'}
            </button>
          )}
        </form>
      </section>

      {/* 3. Sensors & Battery Warning Limits */}
      <section aria-labelledby="settings-sensors-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="sx-section-label">Sensors &amp; Power</p>
            <h2 id="settings-sensors-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <Radar className="h-5 w-5 text-accent" aria-hidden="true" />
              Warning Limits &amp; Units
            </h2>
            <p className="text-[13px] text-ink-muted">
              Battery limits reuse the same record shown on Battery &amp; Power. Sensor limits apply to Sensor Monitoring immediately.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => onNavigate?.('sensor-monitoring')} className="sx-link min-h-11 cursor-pointer">
              Sensors <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => onNavigate?.('battery-power')} className="sx-link min-h-11 cursor-pointer">
              Battery <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={saveSensorsAndBattery} className="space-y-4">
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="sx-section-label">Ultrasonic Warn (m)</span>
              <input
                type="number"
                min={0.05}
                max={4}
                step={0.05}
                value={sensorDraft.ultrasonicWarnM}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, ultrasonicWarnM: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Ultrasonic Critical (m)</span>
              <input
                type="number"
                min={0.05}
                max={4}
                step={0.05}
                value={sensorDraft.ultrasonicCritM}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, ultrasonicCritM: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Temperature Warn (°C)</span>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                value={sensorDraft.tempWarnC}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, tempWarnC: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Temperature Critical (°C)</span>
              <input
                type="number"
                min={0}
                max={125}
                step={0.5}
                value={sensorDraft.tempCritC}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, tempCritC: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Distance Unit</span>
              <select
                value={sensorDraft.distanceUnit}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, distanceUnit: e.target.value }))}
                className={inputCls}
              >
                <option value="m">Metres (m)</option>
                <option value="cm">Centimetres (cm)</option>
              </select>
            </label>
            <label className="block">
              <span className="sx-section-label">Temperature Unit</span>
              <select
                value={sensorDraft.tempUnit}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, tempUnit: e.target.value }))}
                className={inputCls}
              >
                <option value="C">Celsius (°C)</option>
                <option value="F">Fahrenheit (°F)</option>
              </select>
            </label>
            <label className="block">
              <span className="sx-section-label">Battery Low (V)</span>
              <input
                type="number"
                min={0.5}
                max={100}
                step={0.1}
                value={sensorDraft.lowVoltageV}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, lowVoltageV: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="sx-section-label">Battery Critical (V)</span>
              <input
                type="number"
                min={0.1}
                max={99.9}
                step={0.1}
                value={sensorDraft.criticalVoltageV}
                disabled={!isAdmin}
                onChange={(e) => setSensorDraft((d) => ({ ...d, criticalVoltageV: e.target.value }))}
                className={inputCls}
              />
            </label>
          </div>

          <SectionFeedback okMsg={feedback.sensors?.okMsg} errMsg={feedback.sensors?.errMsg} />

          {isAdmin && (
            <button type="submit" disabled={Boolean(busy.sensors)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
              {busy.sensors ? 'Saving...' : 'Save Sensor & Battery Limits'}
            </button>
          )}
        </form>
      </section>

      {/* 4. Camera & AI (reusing existing endpoints directly) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="settings-camera-heading" className="sx-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="sx-section-label">Camera</p>
              <h2 id="settings-camera-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
                <Camera className="h-5 w-5 text-accent" aria-hidden="true" />
                Camera Source
              </h2>
            </div>
            <button type="button" onClick={() => onNavigate?.('live-surveillance')} className="sx-link min-h-11 cursor-pointer">
              Open <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={saveCamera} className="space-y-4">
            <label className="block">
              <span className="sx-section-label">Camera URL (no passwords)</span>
              <input
                type="text"
                value={isAdmin ? camDraft.cameraUrl : 'Hidden for non-Admin roles'}
                disabled={!isAdmin || IS_DEMO_MODE}
                placeholder="http://127.0.0.1:4002"
                onChange={(e) => setCamDraft((d) => ({ ...d, cameraUrl: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="flex min-h-11 items-center gap-3 text-[14px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={camDraft.viewerAllowed}
                disabled={!isAdmin}
                onChange={(e) => setCamDraft((d) => ({ ...d, viewerAllowed: e.target.checked }))}
                className="h-5 w-5 shrink-0"
              />
              <span>Allow Viewer role to watch Live Surveillance</span>
            </label>

            <div className="space-y-2">
              <NotSupportedRow label="Camera resolution override" reason="Controlled by the camera stream source." />
              <NotSupportedRow label="JPEG stream quality" reason="Controlled by the camera stream source." />
            </div>

            <SectionFeedback okMsg={feedback.camera?.okMsg} errMsg={feedback.camera?.errMsg} />

            {isAdmin && (
              <button type="submit" disabled={Boolean(busy.camera)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
                {busy.camera ? 'Saving...' : 'Save Camera Settings'}
              </button>
            )}
          </form>
        </section>

        <section aria-labelledby="settings-ai-heading" className="sx-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="sx-section-label">AI</p>
              <h2 id="settings-ai-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
                <BrainCircuit className="h-5 w-5 text-accent" aria-hidden="true" />
                AI Detection Settings
              </h2>
            </div>
            <button type="button" onClick={() => onNavigate?.('ai-intelligence')} className="sx-link min-h-11 cursor-pointer">
              Open <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={saveAi} className="space-y-4">
            <label className="block">
              <span className="sx-section-label">Confidence Threshold (0.10–0.99)</span>
              <input
                type="number"
                min={0.1}
                max={0.99}
                step={0.01}
                value={aiDraft.confidenceThreshold}
                disabled={!isAdmin}
                onChange={(e) => setAiDraft((d) => ({ ...d, confidenceThreshold: e.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="flex min-h-11 items-center gap-3 text-[14px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={aiDraft.alertsEnabled}
                disabled={!isAdmin}
                onChange={(e) => setAiDraft((d) => ({ ...d, alertsEnabled: e.target.checked }))}
                className="h-5 w-5 shrink-0"
              />
              <span>Create alerts for new AI detections</span>
            </label>

            <NotSupportedRow label="Model selection" reason="Detector model is configured on the Python AI host." />

            <SectionFeedback okMsg={feedback.ai?.okMsg} errMsg={feedback.ai?.errMsg} />

            {isAdmin && (
              <button type="submit" disabled={Boolean(busy.ai)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
                {busy.ai ? 'Saving...' : 'Save AI Settings'}
              </button>
            )}
          </form>
        </section>
      </div>

      {/* 5. Log Retention */}
      <section aria-labelledby="settings-logs-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="sx-section-label">Records</p>
            <h2 id="settings-logs-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <Database className="h-5 w-5 text-accent" aria-hidden="true" />
              Log Retention
            </h2>
            <p className="text-[13px] text-ink-muted">
              Same retention setting shown on Logs &amp; History (1–365 days).
            </p>
          </div>
          <button type="button" onClick={() => onNavigate?.('logs-history')} className="sx-link min-h-11 cursor-pointer">
            Logs &amp; History <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={saveLogs} className="flex flex-wrap items-end gap-3">
          <label className="block w-full max-w-xs">
            <span className="sx-section-label">Keep Logs For (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              value={logsDraft.retentionDays}
              disabled={!isAdmin}
              onChange={(e) => setLogsDraft({ retentionDays: e.target.value })}
              className={inputCls}
            />
          </label>
          {isAdmin && (
            <button type="submit" disabled={Boolean(busy.logs)} className="sx-btn-primary min-h-11 px-6 cursor-pointer">
              {busy.logs ? 'Saving...' : 'Save Retention'}
            </button>
          )}
        </form>
        <SectionFeedback okMsg={feedback.logs?.okMsg} errMsg={feedback.logs?.errMsg} />
      </section>

      {/* 6. Versions, Capabilities & Backup */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="settings-versions-heading" className="sx-card p-5 sm:p-6 space-y-4">
          <div>
            <p className="sx-section-label">System Info</p>
            <h2 id="settings-versions-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <SlidersHorizontal className="h-5 w-5 text-accent" aria-hidden="true" />
              Versions &amp; Support
            </h2>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">Web Build</dt>
              <dd className="font-semibold text-ink tabular-nums">{APP_COMMIT}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">Server</dt>
              <dd className="font-semibold text-ink">{versions.serverVersion || 'Unknown'}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">Protocol</dt>
              <dd className="font-semibold text-ink tabular-nums">v{versions.protocolVersion || '1.0'}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">Rover Firmware</dt>
              <dd className="font-semibold text-ink">{versions.roverFirmware || 'Unknown'}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">AI Model</dt>
              <dd className="font-semibold text-ink">{versions.aiModel || 'Not reported'}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2">
              <dt className="text-ink-muted">Runtime</dt>
              <dd className="font-semibold text-ink">{versions.nodeVersion || 'Unknown'}</dd>
            </div>
          </dl>

          <div className="space-y-2 pt-1">
            <NotSupportedRow label="Wi-Fi / AP configuration" reason="Set on the ESP32 or host network." />
            <NotSupportedRow label="Firmware upload" reason="Flashing over web is disabled for safety." />
            <NotSupportedRow label="EEPROM / NVS hardware sync" reason="Real ESP32 firmware is not installed yet." />
          </div>
        </section>

        <section aria-labelledby="settings-backup-heading" className="sx-card p-5 sm:p-6 space-y-4">
          <div>
            <p className="sx-section-label">Backup</p>
            <h2 id="settings-backup-heading" className="font-display text-[22px] font-bold text-ink">
              Settings Backup &amp; Restore
            </h2>
            <p className="text-[13px] text-ink-muted">
              Downloads or restores validated JSON settings only. Never includes passwords, tokens, or user accounts.
            </p>
          </div>

          <SectionFeedback okMsg={backupMsg} errMsg={backupErr} />

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!isAdmin}
              onClick={handleExportBackup}
              className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 px-5 cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export Backup JSON
            </button>

            <input
              ref={fileInputRef}
              type="file"
              disabled={!isAdmin}
              accept=".json,application/json"
              onChange={handleBackupFileChange}
              className="hidden"
              aria-label="Choose settings backup JSON file"
            />
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => fileInputRef.current?.click()}
              className="sx-btn-primary inline-flex min-h-11 items-center gap-2 px-5 cursor-pointer"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Import Backup JSON
            </button>
          </div>

          {!caps.remoteRestart && (
            <NotSupportedRow label="Remote hardware restart" reason="Connected rover does not expose remote restart." />
          )}
        </section>
      </div>

      {/* 7. Safe Restart (Admin only, stopped only, preserves Emergency Stop) */}
      <section aria-labelledby="settings-restart-heading" className="sx-card-pink p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="sx-section-label">Maintenance</p>
            <h2 id="settings-restart-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <RotateCw className="h-5 w-5 text-accent" aria-hidden="true" />
              Safe Restart (Stopped Only)
            </h2>
            <p className="text-[13px] text-ink-muted">
              Admin only. Allowed only when fresh telemetry confirms the rover is stopped. Does <strong>not</strong> clear Emergency Stop.
            </p>
          </div>
          {estopLatched && (
            <span className="inline-flex items-center gap-1 rounded-full border border-danger-solid bg-error-bg px-3 py-1 text-[12px] font-semibold text-error-ink">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Emergency Stop stays latched
            </span>
          )}
        </div>

        <SectionFeedback okMsg={restartMsg} errMsg={restartErr} />

        <label className="flex min-h-11 items-center gap-2.5 text-[14px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={confirmRestart}
            disabled={!isAdmin || !isRoverStopped}
            onChange={(e) => setConfirmRestart(e.target.checked)}
            className="h-5 w-5 shrink-0"
          />
          <span>I confirm the rover is stopped and understand Emergency Stop will stay latched if active.</span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!isAdmin || !isRoverStopped || !confirmRestart || restarting}
            onClick={handleSafeRestart}
            className="sx-btn-strong inline-flex min-h-11 items-center gap-2 px-6 cursor-pointer"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            {restarting ? 'Restarting...' : 'Safe Restart'}
          </button>
          {!isRoverStopped && (
            <span className="text-[12px] font-semibold text-badge-stale-ink">
              Blocked: rover must be online with fresh stopped readings.
            </span>
          )}
          {!caps.remoteRestart && (
            <span className="text-[12px] font-semibold text-ink-muted">
              Not supported on current rover connection.
            </span>
          )}
        </div>
      </section>

      <ConfirmRestoreModal
        open={restoreOpen}
        pendingBackup={pendingBackup}
        busy={restoreBusy}
        onCancel={() => {
          setRestoreOpen(false);
          setPendingBackup(null);
        }}
        onConfirm={handleConfirmRestore}
      />
    </div>
  );
}
