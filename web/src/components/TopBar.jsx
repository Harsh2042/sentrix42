import { memo, useRef } from 'react';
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
  connected: {
    label: 'Connected',
    icon: Wifi,
    tone: 'border-accent bg-soft-lavender text-ink',
  },
  connecting: {
    label: 'Connecting',
    icon: RefreshCw,
    tone: 'border-loading-border bg-loading-bg text-loading-ink',
    spin: true,
  },
  reconnecting: {
    label: 'Reconnecting',
    icon: RefreshCw,
    tone: 'border-stale-border bg-stale-bg text-stale-ink',
    spin: true,
  },
  disconnected: {
    label: 'Disconnected',
    icon: WifiOff,
    tone: 'border-error-border bg-error-bg text-error-ink',
  },
};

function StatusChip({
  icon: Icon,
  label,
  value,
  toneClass = 'border-border bg-surface-subtle text-ink',
  spin = false,
  maxWidthClass = '',
}) {
  return (
    <div
      title={`${label}: ${value}`}
      className={`inline-flex min-h-8 min-w-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] whitespace-nowrap ${toneClass} ${maxWidthClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${spin ? 'motion-safe:animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span className="sr-only 2xl:not-sr-only opacity-80">{label}:</span>
      <span className="truncate font-semibold">{value}</span>
    </div>
  );
}

/**
 * Top bar: robot identity, Simulated tag, live connection/mode/battery/operator,
 * alert count, account actions, and red Emergency Stop button.
 * Red is reserved strictly for Emergency Stop, emergency mode, and disconnected errors.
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
  const estopPointerRef = useRef(false);

  function handleEstopPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    estopPointerRef.current = true;
    onEmergencyStop();
  }

  function handleEstopPointerCancel() {
    estopPointerRef.current = false;
  }

  function handleEstopClick(event) {
    if (event.detail > 0 && estopPointerRef.current) {
      estopPointerRef.current = false;
      return;
    }
    estopPointerRef.current = false;
    onEmergencyStop();
  }

  return (
    <header
      className="sticky top-0 z-30 border-b border-border bg-surface"
      aria-label="Robot status bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 xl:flex-nowrap">
        {/* Left: mobile menu toggle + robot identity */}
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          <button
            ref={mobileTriggerRef}
            type="button"
            onClick={onOpenMobileMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="sidebar-nav"
            aria-label="Open navigation menu"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-surface text-ink hover:bg-surface-subtle lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="whitespace-nowrap font-display text-sm font-bold leading-tight text-ink">
                {robotName}
              </p>
              {isSimulated && (
                <span className="sx-badge-blush inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                  Simulated
                </span>
              )}
            </div>
            <p className="whitespace-nowrap text-[11px] text-ink-muted">
              ID: <span className="font-medium text-ink">{robotId}</span>
            </p>
          </div>
        </div>

        {/* Center: live status chips */}
        <div
          className="order-3 flex w-full min-w-0 flex-wrap items-center gap-1.5 xl:order-2 xl:w-auto xl:flex-nowrap"
          aria-label="Live status readings"
        >
          <StatusChip
            icon={conn.icon}
            label="Link"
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
          <StatusChip
            icon={User}
            label="User"
            value={operator}
            maxWidthClass="xl:max-w-[148px] 2xl:max-w-none"
          />
        </div>

        {/* Right: alerts, account buttons, and Emergency Stop */}
        <div className="order-2 flex w-full max-w-full shrink-0 flex-wrap items-center gap-1.5 sm:w-auto sm:flex-nowrap xl:order-3">
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={`Alerts, unread count: ${unreadAlerts}`}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-2.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <Bell className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
            <span className="hidden 2xl:inline">Alerts</span>
            <span
              className={`inline-flex min-w-5 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                unreadAlerts !== '0' && unreadAlerts !== 'Unknown'
                  ? 'sx-badge-blush'
                  : 'border border-border bg-surface-subtle text-ink'
              }`}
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
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-surface text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            title="Log out"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-surface text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer 2xl:w-auto 2xl:px-3"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">Log out</span>
          </button>

          <button
            type="button"
            onPointerDown={handleEstopPointerDown}
            onPointerCancel={handleEstopPointerCancel}
            onClick={handleEstopClick}
            aria-label="Emergency Stop"
            className="inline-flex min-h-11 min-w-0 flex-1 shrink-0 touch-none items-center justify-center gap-1.5 rounded-lg border-2 border-danger-border-strong bg-danger-solid px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-on-solid shadow-xs transition-colors hover:bg-danger-solid-hover active:bg-danger-solid-active cursor-pointer sm:flex-none"
          >
            <OctagonX className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Emergency Stop</span>
          </button>
        </div>
      </div>
    </header>
  );
});
