import { memo } from 'react';
import { AlertOctagon, CheckCircle2, RotateCcw, ShieldAlert, X } from 'lucide-react';

/**
 * Sticky Emergency status banner displayed on every authenticated page.
 * Shows exact Phase 6 feedback strings:
 * - "Stop sent"
 * - "Stopped"
 * - "Not confirmed. Use the physical stop."
 */
export const EmergencyBanner = memo(function EmergencyBanner({ emergency, userRole, onOpenReset, onDismissNotice }) {
  const canReset = userRole === 'Admin' || userRole === 'Operator';

  if (!emergency?.latched && emergency?.resetNotice) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-between gap-2 border-b border-accent bg-soft-purple px-3 py-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] text-[13px] text-ink sm:px-6 sm:py-2.5 sm:text-[14px]"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0">{emergency.resetNotice}</span>
        </div>
        <button
          type="button"
          onClick={onDismissNotice}
          aria-label="Dismiss reset notice"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!emergency?.latched) return null;

  const isUnconfirmed = emergency.status === 'unconfirmed';
  const isStopSent = emergency.status === 'stop_sent';

  const headline = isStopSent
    ? 'Stop sent'
    : isUnconfirmed
      ? 'Not confirmed. Use the physical stop.'
      : 'Stopped';

  const detail = isStopSent
    ? 'Waiting for rover to confirm stop. Server is locked in Emergency.'
    : isUnconfirmed
      ? 'No confirmation from the rover. Server remains locked in Emergency and rejects all movement.'
      : 'Rover confirmed Emergency stop. Server and rover are locked in Emergency and reject all movement.';

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`border-b-2 px-4 py-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 ${
        isUnconfirmed
          ? 'border-danger-border-strong bg-danger-solid-hover text-on-solid'
          : isStopSent
            ? 'border-stale-border bg-stale-bg text-stale-ink'
            : 'border-danger-border-strong bg-danger-solid text-on-solid'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {isUnconfirmed ? (
            <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          ) : (
            <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          )}
          <div>
            <p className="font-display text-[18px] font-bold leading-tight tracking-tight">
              {headline}
            </p>
            <p className="mt-0.5 text-[14px] font-medium opacity-95">{detail}</p>
          </div>
        </div>

        {canReset ? (
          <button
            type="button"
            onClick={onOpenReset}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-surface px-5 py-2 text-[14px] font-semibold text-danger-ink-strong hover:bg-danger-bg-soft cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset Emergency
          </button>
        ) : (
          <p className="rounded-full border border-current/40 bg-scrim-soft px-3.5 py-1.5 text-[12px] font-semibold">
            Only Admin or Operator can reset Emergency.
          </p>
        )}
      </div>
    </div>
  );
});
