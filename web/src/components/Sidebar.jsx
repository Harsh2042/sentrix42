import { memo, useEffect, useRef } from 'react';
import { X, PanelLeftClose, PanelLeftOpen, Bot } from 'lucide-react';
import { NAV_GROUPS } from '../data/pages';

export const Sidebar = memo(function Sidebar({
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
      {/* Backdrop overlay on small screens when drawer is open */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/60 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="sidebar-nav"
        data-theme="dark-nav"
        aria-label="Sidebar"
        className={[
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-sidebar text-sidebar-ink border-r border-sidebar-border transition-transform duration-200 ease-out lg:visible lg:static lg:z-auto lg:h-screen lg:shrink-0 lg:translate-x-0 lg:transition-[width]',
          mobileOpen
            ? 'visible translate-x-0 w-72 max-w-[85vw]'
            : 'invisible -translate-x-full w-72 max-w-[85vw]',
          collapsed ? 'lg:w-18' : 'lg:w-60',
        ].join(' ')}
      >
        {/* Brand header & mobile close */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3">
          <div
            className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'lg:justify-center lg:w-full' : ''}`}
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-active text-on-solid"
              aria-hidden="true"
            >
              <Bot className="h-5 w-5" />
            </div>
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate font-display text-base font-bold leading-tight tracking-tight text-sidebar-ink">
                Sentrix 2
              </p>
              <p className="truncate text-[11px] font-medium text-sidebar-muted">
                Rover Console
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-sidebar-border text-sidebar-ink hover:bg-sidebar-hover lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Grouped navigation: Drive, Monitor, Camera and AI, Records, System */}
        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`nav-group-${group.id}`}>
              <p
                id={`nav-group-${group.id}`}
                className={`mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted ${
                  collapsed ? 'lg:sr-only' : ''
                }`}
              >
                {group.label}
              </p>
              <ul className="space-y-0.5" role="list">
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
                          'group flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors lg:min-h-9 lg:py-1.5',
                          collapsed ? 'lg:justify-center lg:px-2' : '',
                          isActive
                            ? 'bg-sidebar-active text-on-solid shadow-xs'
                            : 'text-sidebar-ink hover:bg-sidebar-hover',
                        ].join(' ')}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-on-solid' : 'text-sidebar-muted group-hover:text-sidebar-ink'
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

        {/* Desktop fold/unfold control */}
        <div className="hidden shrink-0 border-t border-sidebar-border p-2 lg:block">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-controls="sidebar-nav"
            aria-label={collapsed ? 'Expand side menu' : 'Collapse side menu'}
            className={[
              'flex min-h-10 w-full items-center gap-2 rounded-lg border border-sidebar-border px-3 py-2 text-sm font-medium text-sidebar-ink hover:bg-sidebar-hover cursor-pointer',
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
      </aside>
    </>
  );
});
