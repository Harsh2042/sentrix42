import { memo, useEffect, useRef } from 'react';
import { X, PanelLeftClose, PanelLeftOpen, Bot } from 'lucide-react';
import { PAGES } from '../data/pages';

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

  // Allow closing the mobile drawer with Escape without re-subscribing every 250ms tick.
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
          collapsed ? 'lg:w-18' : 'lg:w-64',
        ].join(' ')}
      >
        {/* Brand header & collapse controls */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3">
          <div
            className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'lg:justify-center lg:w-full' : ''}`}
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-sidebar-active text-on-solid"
              aria-hidden="true"
            >
              <Bot className="h-5 w-5" />
            </div>
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-sm font-bold leading-tight tracking-tight text-sidebar-ink">
                Sentrix 2
              </p>
              <p className="truncate text-xs text-sidebar-muted">
                Rover Console
              </p>
            </div>
          </div>

          {/* Mobile close button */}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-sidebar-border text-sidebar-ink hover:bg-sidebar-hover lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation list (exact 19 pages in requested order) */}
        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto px-2 py-3"
        >
          <ul className="space-y-0.5" role="list">
            {PAGES.map((page) => {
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
                      'group flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      collapsed ? 'lg:justify-center lg:px-2' : '',
                      isActive
                        ? 'bg-sidebar-active text-on-solid'
                        : 'text-sidebar-ink hover:bg-sidebar-hover',
                    ].join(' ')}
                  >
                    <Icon
                      className="h-4.5 w-4.5 shrink-0"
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
              'flex min-h-10 w-full items-center gap-2 rounded-md border border-sidebar-border px-3 py-2 text-sm font-medium text-sidebar-ink hover:bg-sidebar-hover cursor-pointer',
              collapsed ? 'justify-center px-2' : '',
            ].join(' ')}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span>Fold menu</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
});
