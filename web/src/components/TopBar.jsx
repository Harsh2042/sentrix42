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
    tone: 'sx-badge-live',
  },
  connecting: {
    label: 'Connecting',
    icon: RefreshCw,
    tone: 'sx-badge-lavender',
    spin: true,
  },
  reconnecting: {
    label: 'Reconnecting',
    icon: RefreshCw,
    tone: 'sx-badge-stale',
    spin: true,
  },
  disconnected: {
    label: 'Offline',
    icon: WifiOff,
    tone: 'sx-badge-offline',
  },
};

function StatusChip({
  icon: Icon,
  label,
  value,
  toneClass = 'border border-border bg-canvas text-ink rounded-full',
  spin = false,
  maxWidthClass = '',
}) {
  return (
    <div
      title={`${label}: ${value}`}
      className={`relative inline-flex min-h-8 min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap ${toneClass} ${maxWidthClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${spin ? 'motion-safe:animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span className="sr-only 2xl:not-sr-only opacity-75 font-medium">{label}:</span>
      <span className="truncate">{value}</span>
    </div>
  );
}

/**
 * Top bar following docs/DESIGN.md:
 * - White surface, 1px #E9E3D6 bottom border, pill buttons and badges
 * - Emergency Stop stays red #B3261E and acts immediately on pointerdown (two-finger safe)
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
      className="sticky top-0 z-30 border-b border-border bg-surface pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      aria-label="Robot status bar"
    >
      <div className="landscape-topbar-row flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1 sm:gap-y-1 sm:px-4 sm:py-2 xl:flex-nowrap xl:gap-2">
        {/* Left: mobile menu button + robot name */}
        <div className="order-1 flex min-w-0 shrink-0 items-center gap-2">
          <button
            ref={mobileTriggerRef}
            type="button"
            onClick={onOpenMobileMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="sidebar-nav"
            aria-label="Open navigation menu"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-secondary-bg text-ink hover:bg-secondary-hover lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="landscape-brand-name whitespace-nowrap font-display text-[15px] font-bold leading-tight text-ink">
                {robotName}
              </p>
              {isSimulated && (
                <span className="sx-badge-lavender inline-flex shrink-0 items-center px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide sm:px-2 sm:text-[11px]">
                  <span className="landscape-sim-short sm:hidden">Sim</span>
                  <span className="landscape-sim-long hidden sm:inline">Simulated</span>
                </span>
              )}
            </div>
            <p className="landscape-hide-id whitespace-nowrap text-[11px] leading-tight text-ink-muted sm:text-[12px]">
              ID: <span className="font-medium text-ink">{robotId}</span>
            </p>
          </div>
        </div>

        {/* Center: compact scrollable status strip on phones, wrapping on tablet, inline on desktop */}
        <div
          className="no-scrollbar landscape-topbar-chips order-4 flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:order-3 sm:flex-wrap sm:overflow-visible sm:pb-0 xl:order-2 xl:w-auto xl:flex-nowrap"
          aria-label="Live status readings"
        >
          <StatusChip
            icon={conn.icon}
            label="Link"
            value={conn.label}
            toneClass={`landscape-topbar-chip shrink-0 ${conn.tone}`}
            spin={Boolean(conn.spin)}
          />
          <StatusChip
            icon={SlidersHorizontal}
            label="Mode"
            value={mode}
            toneClass={`landscape-topbar-chip shrink-0 ${
              emergencyLatched
                ? 'border border-danger-solid bg-danger-solid text-on-solid rounded-full'
                : 'border border-soft-purple-border bg-soft-purple text-ink rounded-full'
            }`}
          />
          <StatusChip
            icon={batteryWarning ? BatteryWarning : Battery}
            label="Battery"
            value={battery}
            toneClass={`landscape-topbar-chip shrink-0 ${
              batteryWarning
                ? 'sx-badge-stale'
                : 'border border-border bg-canvas text-ink rounded-full'
            }`}
          />
          <StatusChip
            icon={User}
            label="User"
            value={operator}
            maxWidthClass="landscape-hide-chip shrink-0 xl:max-w-[138px] 2xl:max-w-none"
          />
        </div>

        {/* Utility buttons: compact right side of row 1 on mobile */}
        <div className="landscape-topbar-utils order-2 flex shrink-0 items-center gap-1 sm:gap-1.5 xl:order-3">
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={`Alerts, unread count: ${unreadAlerts}`}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-2 text-[13px] font-semibold text-ink hover:bg-secondary-bg sm:gap-1.5 sm:px-3 cursor-pointer"
          >
            <Bell className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
            <span className="hidden 2xl:inline">Alerts</span>
            <span
              className={`inline-flex min-w-5 items-center justify-center rounded-full px-1 py-0.5 text-[11px] font-bold sm:px-1.5 ${
                unreadAlerts !== '0' && unreadAlerts !== 'Unknown'
                  ? 'sx-badge-blush'
                  : 'bg-canvas text-ink'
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
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-secondary-bg cursor-pointer disabled:cursor-not-allowed disabled:bg-accent-disabled-bg disabled:text-accent-disabled-ink"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            title="Log out"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-surface text-[13px] font-semibold text-ink hover:bg-secondary-bg cursor-pointer 2xl:w-auto 2xl:px-4"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">Log out</span>
          </button>
        </div>

        {/* Emergency Stop: full-width thumb-accessible bar on phones, compact inline pill on tablet/desktop */}
        <button
          type="button"
          onPointerDown={handleEstopPointerDown}
          onPointerCancel={handleEstopPointerCancel}
          onClick={handleEstopClick}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Emergency Stop"
          className="drive-hold-control landscape-topbar-estop order-3 inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 rounded-full border border-danger-border-strong bg-danger-solid px-4 py-2 text-[13px] font-semibold text-on-solid shadow-xs transition-colors hover:bg-danger-solid-hover active:bg-danger-solid-active cursor-pointer sm:order-2 sm:w-auto xl:order-4"
        >
          <OctagonX className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Emergency Stop</span>
        </button>
      </div>
    </header>
  );
});
