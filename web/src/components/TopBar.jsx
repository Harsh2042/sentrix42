import { memo } from 'react';
import {
  Menu,
  Wifi,
  WifiOff,
  RefreshCw,
  SlidersHorizontal,
  Battery,
  BatteryWarning,
  User,
  Bell,
  OctagonX,
  KeyRound,
  LogOut,
} from 'lucide-react';

const CONNECTION_LABELS = {
  connected: { label: 'Connected', icon: Wifi, tone: 'bg-surface border-accent text-accent' },
  connecting: { label: 'Connecting', icon: RefreshCw, tone: 'bg-loading-bg border-loading-border text-loading-ink', spin: true },
  reconnecting: { label: 'Reconnecting', icon: RefreshCw, tone: 'bg-stale-bg border-stale-border text-stale-ink', spin: true },
  disconnected: { label: 'Disconnected', icon: WifiOff, tone: 'bg-error-bg border-error-border text-error-ink' },
};

function StatusChip({ icon: Icon, label, value, toneClass = 'border-border bg-surface-subtle text-ink', spin = false }) {
  return (
    <div
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${toneClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${spin ? 'motion-safe:animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span className="font-medium">{label}:</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

/**
 * Top bar showing:
 * - Robot name, Simulated badge, and ID
 * - Connection, Mode, Battery, Current operator (with role)
 * - Alert bell, Change Password, Log Out
 * - Emergency stop button (turned off until Phase 6)
 */
export const TopBar = memo(function TopBar({
  robotName = 'Sentrix 2',
  robotId = 'Unknown',
  isSimulated = true,
  connectionState = 'disconnected',
  mode = 'Unknown',
  battery = 'Unknown',
  batteryWarning = false,
  operator = 'Unknown',
  unreadAlerts = 'Unknown',
  mobileMenuOpen,
  onOpenMobileMenu,
  onOpenAlerts,
  onOpenChangePassword,
  disableChangePassword = false,
  onLogout,
  onEmergencyStop,
  emergencyLatched = false,
  mobileTriggerRef,
}) {
  const conn = CONNECTION_LABELS[connectionState] || CONNECTION_LABELS.disconnected;

  return (
    <header
      className="sticky top-0 z-30 border-b border-border bg-surface"
      aria-label="Robot status bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Left: mobile menu toggle + robot identity */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            ref={mobileTriggerRef}
            type="button"
            onClick={onOpenMobileMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="sidebar-nav"
            aria-label="Open navigation menu"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-ink hover:bg-surface-subtle lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-bold leading-tight text-ink sm:text-base">
                {robotName}
              </p>
              {isSimulated && (
                <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
                  Simulated
                </span>
              )}
            </div>
            <p className="truncate text-xs text-ink-muted">
              ID: <span className="font-mono font-medium text-ink">{robotId}</span>
            </p>
          </div>
        </div>

        {/* Center: live status fields */}
        <div
          className="order-3 flex w-full flex-wrap items-center gap-2 xl:order-2 xl:w-auto"
          aria-label="Live status readings"
        >
          <StatusChip
            icon={conn.icon}
            label="Connection"
            value={conn.label}
            toneClass={conn.tone}
            spin={Boolean(conn.spin)}
          />
          <StatusChip
            icon={SlidersHorizontal}
            label="Mode"
            value={mode}
            toneClass={
              emergencyLatched
                ? 'border-danger-solid-active bg-danger-solid text-on-solid font-bold'
                : 'border-border bg-surface-subtle text-ink'
            }
          />
          <StatusChip
            icon={batteryWarning ? BatteryWarning : Battery}
            label="Battery"
            value={battery}
            toneClass={
              batteryWarning
                ? 'border-stale-border bg-stale-bg text-stale-ink'
                : 'border-border bg-surface-subtle text-ink'
            }
          />
          <StatusChip icon={User} label="Operator" value={operator} />
        </div>

        {/* Right: alerts, account actions, disabled E-Stop */}
        <div className="order-2 flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto xl:order-3">
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={`Alerts, unread count: ${unreadAlerts}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <Bell className="h-4.5 w-4.5 shrink-0 text-ink" aria-hidden="true" />
            <span className="hidden sm:inline">Alerts</span>
            <span
              className="inline-flex items-center rounded border border-border-strong bg-canvas px-1.5 py-0.5 text-xs font-mono font-semibold text-ink"
              aria-hidden="true"
            >
              {unreadAlerts}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenChangePassword}
            disabled={disableChangePassword}
            aria-label={disableChangePassword ? 'Change password (disabled in Demo Mode)' : 'Change password'}
            title={disableChangePassword ? 'Password changes are disabled in Demo Mode' : 'Change password'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border-strong bg-surface text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <KeyRound className="h-4.5 w-4.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            title="Log out"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Log out</span>
          </button>

          <button
            type="button"
            onClick={onEmergencyStop}
            aria-label="Emergency Stop — sends control.estop immediately"
            className="inline-flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border-2 border-danger-border-strong bg-danger-solid px-3 py-2 text-sm font-extrabold uppercase tracking-wide text-on-solid shadow-sm transition-colors hover:bg-danger-solid-hover active:bg-danger-solid-active cursor-pointer sm:min-w-44 sm:flex-none sm:px-5"
          >
            <OctagonX className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Emergency Stop</span>
          </button>
        </div>
      </div>
    </header>
  );
});
