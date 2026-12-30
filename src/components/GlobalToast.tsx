import { useEffect, useSyncExternalStore } from 'react';
import {
  dismissGlobalToast, getGlobalToastSnapshot, globalToastDurationMs, subscribeGlobalToast,
} from '../lib/toast';

/** App-wide lightweight toast host (role=status, optional action button, auto-dismiss, no native titles). */
export function GlobalToast() {
  const toast = useSyncExternalStore(subscribeGlobalToast, getGlobalToastSnapshot, getGlobalToastSnapshot);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => dismissGlobalToast(toast.id), globalToastDurationMs(toast));
    return () => window.clearTimeout(timeout);
  }, [toast]);

  if (!toast) return null;
  return (
    <div
      className={`toast global-toast${toast.tone === 'error' ? ' is-error' : ''}`}
      role="status"
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
    >
      <span className="global-toast-text">{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          className="global-toast-action"
          aria-label={toast.action.ariaLabel ?? toast.action.label}
          onClick={() => {
            const action = toast.action;
            dismissGlobalToast(toast.id);
            action?.onClick();
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
    </div>
  );
}
