import { useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldAlert, X } from 'lucide-react';
import { ErrorBox } from './StateBox';

export function ResetEmergencyModal({ open, onClose, onConfirmReset }) {
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const checkboxRef = useRef(null);
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Reset confirmation state only when dialog transitions closed -> open (never on parent re-renders).
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setConfirmed(false);
      setReason('');
      setError(null);
      setSubmitting(false);
      checkboxRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const items = Array.from(
          dialogRef.current.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!dialogRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  if (!open) return null;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!confirmed) {
      setError('Please tick the confirmation checkbox before resetting.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const reply = await onConfirmReset(true, reason.trim() || 'Operator confirmed reset to Standby');
      if (reply.status === 'accepted') {
        onClose();
      } else {
        setError(
          `${reply.errorCode ? `${reply.errorCode}: ` : ''}${reply.errorMessage || 'Reset rejected. Emergency remains latched.'}`
        );
      }
    } catch {
      setError('Could not confirm reset with rover. Emergency remains latched.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-estop-title"
    >
      <div ref={dialogRef} className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border-2 border-danger-solid bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="reset-estop-title"
            className="font-display flex items-center gap-2 text-[22px] font-bold text-ink"
          >
            <ShieldAlert className="h-5 w-5 text-danger-ink-strong" aria-hidden="true" />
            Reset Emergency Stop
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reset emergency dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[14px] text-ink-muted">
          Resetting clears the software Emergency lock only if the physical stop is released and the rover confirms. Afterward, the mode will be <strong className="text-ink">Standby</strong> and nothing will move.
        </p>

        {error && <ErrorBox compact title="Reset rejected" description={error} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reset-reason" className="sx-section-label block">
              Reason / Note (optional)
            </label>
            <input
              id="reset-reason"
              type="text"
              maxLength={128}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Area cleared and rover inspected"
              className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink"
            />
          </div>

          <label className="sx-card-pink flex items-start gap-3 p-3.5 text-[14px] font-medium text-ink cursor-pointer">
            <input
              ref={checkboxRef}
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span>
              I confirm the area is clear, the physical stop is released, and the rover should reset to <strong>Standby</strong>.
            </span>
          </label>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmed || submitting}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Resetting...' : 'Confirm Reset to Standby'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
