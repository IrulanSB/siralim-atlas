import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { setupPwaUpdates, type PwaServiceWorkerContainerLike, type PwaUpdateController } from '../lib/pwaUpdate';

const DISMISS_KEY_PREFIX = 'siralim.atlas.pwa.updateDismissed.v1';

function dismissStorageKey(swUrl: string): string {
  return `${DISMISS_KEY_PREFIX}:${swUrl}`;
}

function readSessionDismissed(key: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSessionDismissed(key: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, '1');
  } catch {
    // Storage can be blocked (private mode); dismissal still applies to this page load.
  }
}

/**
 * Prompt-style PWA update affordance. A waiting service worker never reloads open tabs
 * on its own; this tab reloads only after the user clicks Reload (SKIP_WAITING message).
 * First-time installs never show the prompt, and Dismiss remembers the choice for this
 * browser session so it never nags permanently.
 */
export function UpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [reloading, setReloading] = useState(false);
  const controllerRef = useRef<PwaUpdateController | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof document === 'undefined') {
      return undefined;
    }
    const swUrl = new URL('sw.js', document.baseURI).href;
    const key = dismissStorageKey(swUrl);
    const controller = setupPwaUpdates({
      container: navigator.serviceWorker as unknown as PwaServiceWorkerContainerLike,
      swUrl,
      suppressPrompt: readSessionDismissed(key),
      onNeedRefresh: () => setNeedRefresh(true),
      onDismiss: () => writeSessionDismissed(key),
      reloadPage: () => window.location.reload(),
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, []);

  if (!needRefresh) return null;

  const applyUpdate = () => {
    if (reloading) return;
    setReloading(true);
    controllerRef.current?.applyUpdate();
  };

  const dismiss = () => {
    if (reloading) return;
    controllerRef.current?.dismiss();
    setNeedRefresh(false);
  };

  return (
    <div className="toast update-toast" role="status" aria-live="polite">
      <span className="update-toast-text">Update available</span>
      <button
        type="button"
        className="btn btn-sm btn-primary update-toast-btn"
        onClick={applyUpdate}
        disabled={reloading}
      >
        <RefreshCw size={12} aria-hidden="true" />
        {reloading ? 'Reloading…' : 'Reload'}
      </button>
      <button
        type="button"
        className="icon-btn update-toast-dismiss"
        onClick={dismiss}
        aria-label="Dismiss update notification"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
