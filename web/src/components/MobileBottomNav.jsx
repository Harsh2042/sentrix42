import { memo } from 'react';
import { Bell, Gamepad2, Map, Menu, Video } from 'lucide-react';

const PRIMARY_TABS = [
  { id: 'robot-control', label: 'Drive', icon: Gamepad2 },
  { id: 'live-surveillance', label: 'Camera', icon: Video },
  { id: 'map-navigation', label: 'Map', icon: Map },
  { id: 'alerts', label: 'Alerts', icon: Bell },
];

const PRIMARY_IDS = new Set(PRIMARY_TABS.map((t) => t.id));

/**
 * Fixed mobile/tablet bottom navigation bar (< lg).
 * Exact 5 items: Drive, Camera, Map, Alerts, More.
 * Keeps every touch target at least 44 px tall and respects safe-area insets.
 */
export const MobileBottomNav = memo(function MobileBottomNav({
  activePageId,
  onSelectPage,
  onOpenMore,
  mobileMenuOpen = false,
  unreadAlerts = '0',
}) {
  const numericUnread = Number(unreadAlerts);
  const showBadge =
    unreadAlerts !== '0' &&
    unreadAlerts !== 'Unknown' &&
    (!Number.isNaN(numericUnread) ? numericUnread > 0 : Boolean(unreadAlerts));
  const moreActive = mobileMenuOpen || !PRIMARY_IDS.has(activePageId);

  return (
    <nav
      data-testid="mobile-bottom-nav"
      aria-label="Mobile quick navigation"
      className="no-print landscape-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/98 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-2px_12px_rgb(23_19_16_/_0.06)] backdrop-blur lg:hidden"
    >
      <div className="mx-auto grid max-w-xl grid-cols-5 gap-0.5 px-1 py-1 landscape-bottom-nav-grid">
        {PRIMARY_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activePageId === tab.id && !mobileMenuOpen;
          const isAlerts = tab.id === 'alerts';
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectPage(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={isAlerts && showBadge ? `Alerts, ${unreadAlerts} unread` : tab.label}
              className={[
                'landscape-bottom-nav-btn relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[12px] px-1 py-1 text-[11px] font-semibold leading-tight transition-colors cursor-pointer',
                isActive
                  ? 'bg-sidebar-active text-sidebar-active-ink'
                  : 'text-ink-muted hover:bg-surface-subtle hover:text-ink',
              ].join(' ')}
            >
              <span className="relative inline-flex shrink-0 items-center justify-center">
                <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                {isAlerts && showBadge && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-2.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full border border-surface bg-danger-solid px-1 text-[9px] font-bold leading-4 text-on-solid"
                  >
                    {numericUnread > 99 ? '99+' : unreadAlerts}
                  </span>
                )}
              </span>
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMore}
          aria-expanded={mobileMenuOpen}
          aria-controls="sidebar-nav"
          aria-label="More pages"
          className={[
            'landscape-bottom-nav-btn relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[12px] px-1 py-1 text-[11px] font-semibold leading-tight transition-colors cursor-pointer',
            moreActive
              ? 'bg-sidebar-active text-sidebar-active-ink'
              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink',
          ].join(' ')}
        >
          <Menu className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
          <span className="truncate">More</span>
        </button>
      </div>
    </nav>
  );
});
