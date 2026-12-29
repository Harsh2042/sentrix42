import { useEffect, useRef, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ErrorBox } from './StateBox';

export function ChangePasswordModal({ open, onClose }) {
  const { changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const firstInputRef = useRef(null);
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Reset fields only when dialog transitions closed -> open (never on parent re-renders).
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccess(false);
      firstInputRef.current?.focus();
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
    setError(null);
    setSuccess(false);

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await changePassword(currentPassword, newPassword);
      if (!result.ok) {
        setError(result.error);
      } else {
        setSuccess(true);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch {
      setError('Could not reach the server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-title"
    >
      <div ref={dialogRef} className="sx-card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-6 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="change-password-title" className="font-display flex items-center gap-2 text-[22px] font-bold text-ink">
            <KeyRound className="h-5 w-5 text-accent" aria-hidden="true" />
            Change Password
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close change password dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {error && <ErrorBox compact title="Password update failed" description={error} />}

        {success && (
          <div
            role="status"
            className="rounded-2xl border border-accent bg-soft-purple p-3.5 text-[14px] font-medium text-ink"
          >
            Password changed successfully. Your other active sessions have been signed out.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="cp-current" className="sx-section-label block">
              Current password
            </label>
            <input
              ref={firstInputRef}
              id="cp-current"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-new" className="sx-section-label block">
              New password (min 8 chars)
            </label>
            <input
              id="cp-new"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-confirm" className="sx-section-label block">
              Confirm new password
            </label>
            <input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]"
            >
              {submitting ? 'Saving...' : 'Update password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
