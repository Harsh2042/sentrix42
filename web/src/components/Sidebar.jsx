import { memo, useEffect, useRef } from 'react';
import { X, PanelLeftClose, PanelLeftOpen, Bot } from 'lucide-react';
import { NAV_GROUPS } from '../data/pages';

/* global __APP_COMMIT__ */
const APP_COMMIT = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'unknown';

export const Sidebar = memo(function Sidebar({
  robotName = 'Sentrix 2',
  activePageId,
  onSelectPage,
  mobileOpen,
  onCloseMobile,
  collapsed,
  onToggleCollapse,
  mobileTriggerRef,
}) {
  const closeButtonRef = useRef(null);
  const wasOpenRef = useRef(false);
  const onCloseMobileRef = useRef(onCloseMobile);

  useEffect(() => {
    onCloseMobileRef.current = onCloseMobile;
  }, [onCloseMobile]);

  // Move focus into the drawer when opened on small screens, restore on close.
  useEffect(() => {
    if (mobileOpen && !wasOpenRef.current) {
      closeButtonRef.current?.focus();
    } else if (!mobileOpen && wasOpenRef.current) {
      mobileTriggerRef?.current?.focus();
    }
    wasOpenRef.current = mobileOpen;
  }, [mobileOpen, mobileTriggerRef]);

  // Allow closing the mobile drawer with Escape without re-subscribing on parent ticks.
  useEffect(() => {
    if (!mobileOpen) return;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseMobileRef.current?.();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  function handleNavigate(event, pageId) {
    event.preventDefault();
    onSelectPage(pageId);
    if (mobileOpen) onCloseMobile();
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="sidebar-nav"
        aria-label="Sidebar"
        className={[
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-sidebar text-sidebar-ink border-r border-sidebar-border pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] transition-transform duration-200 ease-out lg:visible lg:static lg:z-auto lg:h-screen lg:shrink-0 lg:translate-x-0 lg:pt-0 lg:pl-0 lg:transition-[width]',
          mobileOpen
            ? 'visible translate-x-0 w-72 max-w-[85vw]'
            : 'invisible -translate-x-full w-72 max-w-[85vw]',
          collapsed ? 'lg:w-18' : 'lg:w-60',
        ].join(' ')}
      >
        {/* Brand header & mobile close */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-4 lg:h-12 lg:px-3">
          <div
            className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'lg:justify-center lg:w-full' : ''}`}
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-solid lg:h-7 lg:w-7"
              aria-hidden="true"
            >
              <Bot className="h-5 w-5 lg:h-4 lg:w-4" />
            </div>
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate font-display text-base font-bold leading-tight tracking-tight text-ink lg:text-sm">
                {robotName}
              </p>
              <p className="truncate text-[12px] font-medium text-ink-muted lg:text-[11px] lg:leading-tight">
                Rover Console
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-secondary-bg lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Cream menu with #E5E0F7 active pill and purple #5E4FA3 text */}
        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto overscroll-y-contain px-3 py-4 space-y-4 lg:px-2 lg:py-1.5 lg:space-y-1.5"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`nav-group-${group.id}`}>
              <p
                id={`nav-group-${group.id}`}
                className={`sx-section-label mb-1 px-3 lg:mb-0.5 lg:px-2.5 lg:text-[10px] lg:leading-tight ${
                  collapsed ? 'lg:sr-only' : ''
                }`}
              >
                {group.label}
              </p>
              <ul className="space-y-1 lg:space-y-0" role="list">
                {group.pages.map((page) => {
                  const Icon = page.icon;
                  const isActive = page.id === activePageId;
                  return (
                    <li key={page.id}>
                      <a
                        href={`#/${page.id}`}
                        onClick={(event) => handleNavigate(event, page.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? page.title : undefined}
                        aria-label={page.title}
                        className={[
                          'group flex min-h-11 items-center gap-2.5 rounded-full px-3 py-2 text-[15px] transition-colors lg:min-h-[25px] lg:gap-2 lg:px-2.5 lg:py-0.5 lg:text-[12.5px] lg:leading-tight',
                          collapsed ? 'lg:justify-center lg:px-2' : '',
                          isActive
                            ? 'bg-sidebar-active font-semibold text-sidebar-active-ink'
                            : 'font-medium text-sidebar-ink hover:bg-sidebar-hover',
                        ].join(' ')}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 lg:h-3.5 lg:w-3.5 ${
                            isActive ? 'text-sidebar-active-ink' : 'text-sidebar-muted group-hover:text-ink'
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${collapsed ? 'lg:hidden' : ''}`}
                        >
                          {page.title}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Commit build version (always visible on mobile & desktop) + desktop fold control */}
        <div className="shrink-0 border-t border-sidebar-border px-3 py-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:p-2 lg:pb-2 space-y-1.5">
          <div className="hidden lg:block">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!collapsed}
              aria-controls="sidebar-nav"
              aria-label={collapsed ? 'Expand side menu' : 'Collapse side menu'}
              className={[
                'flex min-h-10 w-full items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-secondary-bg lg:min-h-8 lg:px-3 lg:py-1 lg:text-[12.5px] cursor-pointer',
                collapsed ? 'justify-center px-2' : '',
              ].join(' ')}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <>
                  <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Fold menu</span>
                </>
              )}
            </button>
          </div>
          <p
            data-testid="sidebar-commit"
            title={`Build commit ${APP_COMMIT}`}
            className={`text-[11px] font-medium text-ink-muted tabular-nums ${
              collapsed ? 'lg:text-center lg:text-[10px]' : 'px-1.5'
            }`}
          >
            {collapsed ? (
              <span className="font-mono">{APP_COMMIT.slice(0, 4)}</span>
            ) : (
              <>
                Build <span className="font-mono font-semibold text-ink">{APP_COMMIT}</span>
              </>
            )}
          </p>
        </div>
      </aside>
    </>
  );
});
