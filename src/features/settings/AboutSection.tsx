import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ExternalLink, FileText, Github, RefreshCw, Tag } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { APP_VERSION } from '../../lib/backup';
import { EXTERNAL_LINKS } from '../tutorial/tutorialData';
import { readAppShellCacheNames } from './settingsDataTools';
import { InfoTip, SettingsSectionHeader } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

const DOCS_URL = `${EXTERNAL_LINKS.github.href}/tree/main/docs`;

type OfflineCacheState = 'checking' | 'ready' | 'uncached' | 'unsupported';

interface OfflineInfo {
  state: OfflineCacheState;
  cacheCount: number | null;
}

async function inspectOfflineCache(): Promise<OfflineInfo> {
  const cacheNames = await readAppShellCacheNames().catch(() => null);
  const cacheCount = cacheNames ? cacheNames.length : null;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { state: 'unsupported', cacheCount };
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return { state: 'unsupported', cacheCount };
    return { state: cacheCount && cacheCount > 0 ? 'ready' : 'uncached', cacheCount };
  } catch {
    return { state: 'unsupported', cacheCount };
  }
}

export function AboutSection() {
  const { data } = useAppData();
  const [online, setOnline] = useState<boolean>(() => (
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  ));
  const [offline, setOffline] = useState<OfflineInfo>({ state: 'checking', cacheCount: null });
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  const refreshOffline = useCallback(async () => {
    const info = await inspectOfflineCache();
    setOffline(info);
  }, []);

  useEffect(() => {
    void refreshOffline();
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshOffline]);

  const checkForUpdates = async () => {
    if (updateChecking) return;
    setUpdateChecking(true);
    setUpdateMessage(null);
    try {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        setUpdateMessage('Updates are not available in this browser.');
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        setUpdateMessage('Offline cache is not active in this session.');
        return;
      }
      await registration.update();
      const pending = Boolean(registration.installing || registration.waiting);
      setUpdateMessage(pending ? 'Update found. It installs in the background.' : 'Up to date.');
    } catch {
      setUpdateMessage('Could not check for updates right now.');
    } finally {
      setUpdateChecking(false);
      void refreshOffline();
    }
  };

  const snapshotLabel = `${data.meta.snapshot} · build ${data.meta.steamBuildId || 'unknown'}`;
  const offlineLabel = offline.state === 'checking'
    ? 'Checking offline cache…'
    : offline.state === 'ready'
      ? `Offline cache ready · app shell cached${offline.cacheCount ? ` (${offline.cacheCount})` : ''}.`
      : offline.state === 'uncached'
        ? 'Offline cache not filled yet.'
        : 'Offline cache is not active in this browser.';

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('about')}
      data-section-id="about"
      aria-labelledby="settings-about-heading"
    >
      <SettingsSectionHeader
        icon={<Tag size={14} />}
        title="About & updates"
        titleId="settings-about-heading"
        helper="Version, data snapshot, links and offline status."
        tip="Atlas is an offline-capable fan-made build planner. The app shell is cached for offline use; the service worker checks for updates when you ask."
      />

      <dl className="settings-facts">
        <div>
          <dt>Version</dt>
          <dd>{APP_VERSION}</dd>
        </div>
        <div>
          <dt>Data snapshot</dt>
          <dd>{snapshotLabel}</dd>
        </div>
        <div>
          <dt>Ruleset</dt>
          <dd>{data.meta.ruleset || 'Siralim Ultimate 2.0'}</dd>
        </div>
      </dl>

      <div className="settings-subblock">
        <div className="settings-sub-label">Updates &amp; offline</div>
        <div className="settings-update-row">
          <div className="settings-row-text">
            <div className="settings-row-title">App updates</div>
            <div className="settings-row-sub">
              {online ? 'Online' : 'Offline'} · {offlineLabel}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => { void checkForUpdates(); }}
            disabled={updateChecking}
          >
            <RefreshCw size={13} aria-hidden="true" className={updateChecking ? 'is-spinning' : undefined} />
            {updateChecking ? 'Checking…' : 'Check for updates'}
          </button>
        </div>
        {updateMessage ? <p className="settings-action-note" role="status">{updateMessage}</p> : null}
        <p className="settings-hint">
          App-shell cache: clear it with your browser&apos;s site-data controls; Atlas rebuilds it on the next visit.
          <InfoTip label="App-shell cache">
            The service worker stores the app shell for offline use. Clearing site data removes it along with local builds and preferences, so export a backup first.
          </InfoTip>
        </p>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Links</div>
        <div className="settings-link-list">
          <a className="settings-link-row" href={EXTERNAL_LINKS.changelog.href} target="_blank" rel="noreferrer noopener">
            <span className="settings-link-main"><Tag size={14} aria-hidden="true" /> Changelog</span>
            <span className="settings-link-meta">Version notes <ExternalLink size={12} aria-hidden="true" /></span>
          </a>
          <a className="settings-link-row" href={DOCS_URL} target="_blank" rel="noreferrer noopener">
            <span className="settings-link-main"><FileText size={14} aria-hidden="true" /> Documentation</span>
            <span className="settings-link-meta">Usage and data notes <ExternalLink size={12} aria-hidden="true" /></span>
          </a>
          <a className="settings-link-row" href={EXTERNAL_LINKS.github.href} target="_blank" rel="noreferrer noopener">
            <span className="settings-link-main"><Github size={14} aria-hidden="true" /> GitHub</span>
            <span className="settings-link-meta">Source and issues <ExternalLink size={12} aria-hidden="true" /></span>
          </a>
          <Link className="settings-link-row" to="/tutorial">
            <span className="settings-link-main"><BookOpen size={14} aria-hidden="true" /> Tutorial</span>
            <span className="settings-link-meta">Walkthrough and lessons</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
