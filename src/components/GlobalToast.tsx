import { useEffect, useSyncExternalStore } from 'react';
import { dismissGlobalToast, getGlobalToastSnapshot, subscribeGlobalToast } from '../lib/toast';

/** App-wide lightweight toast host (role=status, auto-dismiss, no native titles). */
export function GlobalToast() {
  const toast = useSyncExternalStore(subscribeGlobalToast, getGlobalToastSnapshot, getGlobalToastSnapshot);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => dismissGlobalToast(toast.id), toast.tone === 'error' ? 8000 : 6000);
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
    </div>
  );
}
