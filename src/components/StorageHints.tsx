import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Share, Smartphone, X } from 'lucide-react';
import { useBuildsList, useSaveStatuses } from '../lib/store';
import {
  dismissInstallHint, ensureAutoPersistenceBoot, ensureInstallPromptCapture, getInstallHintContent,
  getInstallPromptSnapshot, retryAutoPersistence, shouldShowInstallHintBanner,
} from '../lib/storageHints';

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Global storage hints:
 * - Persistent storage is requested automatically on app boot (once per app load; failures
 *   never block saving) with limited automatic retries after the first user interaction and
 *   the first saved build while the browser has not granted protection yet.
 * - Shows a one-time, dismissible Safari/iOS/macOS install hint after the first saved build
 *   with the explicit "back up or sync FIRST" warning.
 * - Captures `beforeinstallprompt` early so Settings → Storage Health can offer Install app.
 */
export function StorageHintsEffects() {
  const { pathname } = useLocation();
  const builds = useBuildsList();
  const saveStatuses = useSaveStatuses();
  const prevStatusesRef = useRef(saveStatuses);
  const prevLengthRef = useRef(builds.length);
  const [bannerOpen, setBannerOpen] = useState(false);
  const [platform, setPlatform] = useState<'ios-safari' | 'macos-safari' | null>(null);

  useEffect(() => {
    ensureInstallPromptCapture();
    void ensureAutoPersistenceBoot();
  }, []);

  useEffect(() => {
    const prevStatuses = prevStatusesRef.current;
    const prevLength = prevLengthRef.current;
    prevStatusesRef.current = saveStatuses;
    prevLengthRef.current = builds.length;

    const statuses = Object.values(saveStatuses);
    const saving = statuses.some((status) => status.state === 'saving');
    const errored = statuses.some((status) => status.state === 'error');
    if (saving || errored || builds.length === 0) return;
    const hadSaving = Object.values(prevStatuses).some((status) => status.state === 'saving');
    const countGrew = builds.length > prevLength;
    if (!hadSaving && !countGrew) return;

    // Automatic, limited retry after the first saved build while still not protected.
    void retryAutoPersistence('save').catch(() => { /* non-fatal */ });

    const snapshot = getInstallPromptSnapshot();
    if (shouldShowInstallHintBanner(snapshot.platform, safeStorage(), builds.length, snapshot.installed)) {
      setPlatform(snapshot.platform === 'macos-safari' ? 'macos-safari' : 'ios-safari');
      setBannerOpen(true);
    }
  }, [builds.length, saveStatuses]);

  // Defer the hint while inside the full-screen build workspace; show it on the next regular page.
  if (!bannerOpen || !platform || pathname.startsWith('/build/')) return null;
  const hint = getInstallHintContent(platform);
  if (!hint) return null;

  const dismiss = () => {
    dismissInstallHint(safeStorage(), Date.now());
    setBannerOpen(false);
  };

  return (
    <aside className="install-hint-banner" role="note" aria-label="Install app hint" data-install-hint-banner>
      <span className="install-hint-icon" aria-hidden="true">
        {platform === 'ios-safari' ? <Share size={14} /> : <Smartphone size={14} />}
      </span>
      <div className="install-hint-body">
        <div className="install-hint-title">{hint.title}</div>
        <div className="install-hint-steps">{hint.steps.join(' ')}</div>
        <div className="install-hint-warning">{hint.warning}</div>
      </div>
      <button
        type="button"
        className="install-hint-dismiss"
        aria-label="Dismiss install hint"
        onClick={dismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </aside>
  );
}
