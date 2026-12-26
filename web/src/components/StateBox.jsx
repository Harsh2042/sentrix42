import {
  Loader2,
  Inbox,
  CloudOff,
  ClockAlert,
  AlertOctagon,
} from 'lucide-react';

const STATE_CONFIG = {
  loading: {
    label: 'Loading',
    defaultTitle: 'Loading data',
    defaultDescription: 'Waiting for a response.',
    icon: Loader2,
    spin: true,
    role: 'status',
    ariaBusy: true,
    containerClass:
      'bg-loading-bg border-loading-border border-solid text-loading-ink',
    badgeClass: 'bg-surface border-loading-border text-loading-ink',
  },
  empty: {
    label: 'Empty',
    defaultTitle: 'Not built yet',
    defaultDescription: 'No data or content is available here yet.',
    icon: Inbox,
    spin: false,
    role: 'status',
    ariaBusy: false,
    containerClass:
      'bg-empty-bg border-empty-border border-solid text-empty-ink',
    badgeClass: 'bg-surface border-empty-border text-empty-ink',
  },
  unavailable: {
    label: 'Unavailable',
    defaultTitle: 'Unavailable',
    defaultDescription: 'This reading or subsystem is currently unavailable.',
    icon: CloudOff,
    spin: false,
    role: 'status',
    ariaBusy: false,
    containerClass:
      'bg-unavailable-bg border-unavailable-border border-dashed text-unavailable-ink',
    badgeClass: 'bg-surface border-unavailable-border text-unavailable-ink',
  },
  stale: {
    label: 'Stale',
    defaultTitle: 'Data is stale',
    defaultDescription: 'Last update time is Unknown or past the freshness limit.',
    icon: ClockAlert,
    spin: false,
    role: 'status',
    ariaBusy: false,
    containerClass:
      'bg-stale-bg border-stale-border border-solid text-stale-ink',
    badgeClass: 'bg-surface border-stale-border text-stale-ink',
  },
  error: {
    label: 'Error',
    defaultTitle: 'Something went wrong',
    defaultDescription: 'Could not load this section. Details: Unknown.',
    icon: AlertOctagon,
    spin: false,
    role: 'alert',
    ariaBusy: false,
    containerClass:
      'bg-error-bg border-error-border border-solid text-error-ink',
    badgeClass: 'bg-surface border-error-border text-error-ink',
  },
};

/**
 * Reusable status/feedback container supporting:
 * loading | empty | unavailable | stale | error.
 * Always communicates state with both an icon and explicit label text.
 */
export function StateBox({
  state = 'empty',
  title,
  description,
  lastUpdated,
  actionLabel,
  onAction,
  compact = false,
  className = '',
  children,
}) {
  const config = STATE_CONFIG[state] || STATE_CONFIG.empty;
  const Icon = config.icon;
  const resolvedTitle = title ?? config.defaultTitle;
  const resolvedDescription = description ?? config.defaultDescription;

  return (
    <section
      role={config.role}
      aria-live={config.role === 'alert' ? 'assertive' : 'polite'}
      aria-busy={config.ariaBusy || undefined}
      aria-label={`${config.label}: ${resolvedTitle}`}
      className={`rounded-lg border-2 ${compact ? 'p-4' : 'p-6'} ${config.containerClass} ${className}`}
    >
      <div className="flex items-start gap-3">
        <div
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-current/25 bg-surface"
          aria-hidden="true"
        >
          <Icon
            className={`h-5 w-5 ${config.spin ? 'motion-safe:animate-spin' : ''}`}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${config.badgeClass}`}
            >
              {config.label}
            </span>
            <h3 className="text-base font-semibold leading-snug text-ink">
              {resolvedTitle}
            </h3>
          </div>

          <p className="mt-1.5 text-sm leading-relaxed text-current">
            {resolvedDescription}
          </p>

          {(state === 'stale' || lastUpdated !== undefined) && (
            <p className="mt-2 text-xs font-medium text-current">
              Last updated: <span className="font-mono">{lastUpdated ?? 'Unknown'}</span>
            </p>
          )}

          {children && <div className="mt-3">{children}</div>}

          {actionLabel && onAction && (
            <div className="mt-4">
              <button
                type="button"
                onClick={onAction}
                className="inline-flex min-h-9 items-center rounded-md border border-current bg-surface px-3 py-1.5 text-sm font-semibold text-current transition-colors hover:bg-surface-subtle cursor-pointer"
              >
                {actionLabel}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function LoadingBox(props) {
  return <StateBox state="loading" {...props} />;
}

export function EmptyBox(props) {
  return <StateBox state="empty" {...props} />;
}

export function UnavailableBox(props) {
  return <StateBox state="unavailable" {...props} />;
}

export function StaleBox(props) {
  return <StateBox state="stale" {...props} />;
}

export function ErrorBox(props) {
  return <StateBox state="error" {...props} />;
}
