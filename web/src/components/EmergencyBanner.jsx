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
        className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-accent bg-loading-bg px-4 py-2.5 text-sm text-loading-ink sm:px-6"
      >
        <div className="flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{emergency.resetNotice}</span>
        </div>
        <button
          type="button"
          onClick={onDismissNotice}
          aria-label="Dismiss reset notice"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-accent bg-surface text-loading-ink hover:bg-surface-subtle cursor-pointer"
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
    ? 'Waiting for rover to confirm control.estop. Server is locked in Emergency.'
    : isUnconfirmed
      ? 'No confirmation from the rover. Server remains locked in Emergency and rejects all movement.'
      : 'Rover confirmed Emergency stop. Server and rover are locked in Emergency and reject all movement.';

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`border-b-2 px-4 py-3 sm:px-6 ${
        isUnconfirmed
          ? 'border-danger-border-strong bg-danger-solid-hover text-on-solid'
          : isStopSent
            ? 'border-warning-border-strong bg-warning-bg-soft text-warning-ink-strong'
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
            <p className="text-base font-extrabold leading-tight tracking-tight">
              {headline}
            </p>
            <p className="mt-0.5 text-sm font-medium opacity-95">{detail}</p>
          </div>
        </div>

        {canReset ? (
          <button
            type="button"
            onClick={onOpenReset}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border-2 border-on-solid bg-on-solid px-4 py-2 text-sm font-bold text-danger-ink-strong hover:bg-danger-bg-soft cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset Emergency
          </button>
        ) : (
          <p className="rounded-md border border-current/40 bg-scrim-soft px-3 py-1.5 text-xs font-semibold">
            Only Admin or Operator can reset Emergency.
          </p>
        )}
      </div>
    </div>
  );
});
