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
      'bg-soft-purple border-accent/35 border-solid text-ink',
    badgeClass: 'sx-badge-lavender',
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
      'bg-surface border-border border-solid text-ink',
    badgeClass: 'bg-surface-subtle border border-border text-ink-muted',
  },
  unavailable: {
    label: 'Unavailable',
    defaultTitle: 'Unavailable',
    defaultDescription: 'This reading or part is currently unavailable.',
    icon: CloudOff,
    spin: false,
    role: 'status',
    ariaBusy: false,
    containerClass:
      'bg-unavailable-bg border-border-strong border-dashed text-ink-muted',
    badgeClass: 'bg-surface border border-border-strong text-ink-muted',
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
    badgeClass: 'sx-badge-stale',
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
      'bg-error-bg border-danger-solid border-solid text-error-ink',
    badgeClass: 'border border-danger-solid bg-surface text-danger-ink-strong',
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
  badgeLabel,
  lastUpdated,
  actionLabel,
  onAction,
  compact = false,
  className = '',
  children,
}) {
  const config = STATE_CONFIG[state] || STATE_CONFIG.empty;
  const Icon = config.icon;
  const resolvedLabel = badgeLabel ?? config.label;
  const resolvedTitle = title ?? config.defaultTitle;
  const resolvedDescription = description ?? config.defaultDescription;

  return (
    <section
      role={config.role}
      aria-live={config.role === 'alert' ? 'assertive' : 'polite'}
      aria-busy={config.ariaBusy || undefined}
      aria-label={`${resolvedLabel}: ${resolvedTitle}`}
      className={`rounded-2xl border shadow-[0_2px_10px_rgb(23_19_16_/_0.04)] ${compact ? 'p-4' : 'p-6'} ${config.containerClass} ${className}`}
    >
      <div className="flex items-start gap-3">
        <div
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-current"
          aria-hidden="true"
        >
          <Icon
            className={`h-5 w-5 ${config.spin ? 'motion-safe:animate-spin' : ''}`}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${config.badgeClass}`}
            >
              {resolvedLabel}
            </span>
            <h3 className="font-display text-[18px] font-bold leading-snug text-ink">
              {resolvedTitle}
            </h3>
          </div>

          <p className="mt-1.5 text-[14px] leading-relaxed text-current">
            {resolvedDescription}
          </p>

          {(state === 'stale' || lastUpdated !== undefined) && (
            <p className="mt-2 text-[12px] font-medium text-current tabular-nums">
              Last updated: <span>{lastUpdated ?? 'Unknown'}</span>
            </p>
          )}

          {children && <div className="mt-3">{children}</div>}

          {actionLabel && onAction && (
            <div className="mt-4">
              <button
                type="button"
                onClick={onAction}
                className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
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
