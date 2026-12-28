import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { setupPwaUpdates, type PwaServiceWorkerContainerLike, type PwaUpdateController } from '../lib/pwaUpdate';

/**
 * Prompt-style PWA update affordance. A waiting service worker never reloads open tabs
 * on its own; this tab reloads only after the user clicks Reload (SKIP_WAITING message).
 */
export function UpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [reloading, setReloading] = useState(false);
  const controllerRef = useRef<PwaUpdateController | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof document === 'undefined') {
      return undefined;
    }
    const controller = setupPwaUpdates({
      container: navigator.serviceWorker as unknown as PwaServiceWorkerContainerLike,
      swUrl: new URL('sw.js', document.baseURI).href,
      onNeedRefresh: () => setNeedRefresh(true),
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
    </div>
  );
}
