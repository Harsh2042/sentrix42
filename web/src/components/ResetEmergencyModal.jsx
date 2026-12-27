import { useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldAlert, X } from 'lucide-react';
import { ErrorBox } from './StateBox';

export function ResetEmergencyModal({ open, onClose, onConfirmReset }) {
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const checkboxRef = useRef(null);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-estop-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-xl border-2 border-danger-solid-hover bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="reset-estop-title"
            className="flex items-center gap-2 text-lg font-bold text-ink"
          >
            <ShieldAlert className="h-5 w-5 text-danger-solid" aria-hidden="true" />
            Reset Emergency Stop
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reset emergency dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-strong text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm text-ink-muted">
          Resetting clears the software Emergency lock only if the physical E-stop is released and the rover confirms. Afterward, the mode will be <strong>Standby</strong> and nothing will move.
        </p>

        {error && <ErrorBox compact title="Reset rejected" description={error} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reset-reason" className="block text-sm font-semibold text-ink">
              Reason / Note (optional)
            </label>
            <input
              id="reset-reason"
              type="text"
              maxLength={128}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Area cleared and rover inspected"
              className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-border-strong bg-surface-subtle p-3 text-sm font-medium text-ink cursor-pointer">
            <input
              ref={checkboxRef}
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-red-700"
            />
            <span>
              I confirm the area is clear, the physical stop is released, and the rover should reset to <strong>Standby</strong>.
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-10 items-center rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmed || submitting}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-danger-solid px-4 py-2 text-sm font-bold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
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
