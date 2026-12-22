import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertTriangle, BookOpen, Database, Download, FileJson, FlaskConical, GitCompare, Keyboard, Lightbulb,
  RefreshCw, Settings, Sparkles, Trash2, Upload, Wrench, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { Modal } from '../../components/ui';
import {
  APP_VERSION, applyBackup, downloadBackup, exportBackup, resetLocalData, summarizeBackup,
  validateBackup, type BackupSummary, type BackupV1,
} from '../../lib/backup';
import {
  backupSummaryLine, buildNamesPreview, formatBackupDate, formatBytes, pluralize, readLocalStats,
} from './settingsUtils';
import { SETTINGS_SECTIONS, settingsSectionDomId, type SettingsSectionId } from './settingsSections';
import { SimDefaultsSection } from './SimDefaultsSection';
import { OptimizerDefaultsSection } from './OptimizerDefaultsSection';
import { PlaybookDefaultsSection } from './PlaybookDefaultsSection';
import { AdvisorDefaultsSection } from './AdvisorDefaultsSection';
import { CompareDefaultsSection } from './CompareDefaultsSection';
import { DataToolsSection } from './DataToolsSection';
import { ShortcutsSection } from './ShortcutsSection';
import './settingsSheet.css';

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
}

interface ImportPreview {
  fileName: string;
  backup: BackupV1;
  summary: BackupSummary;
}

const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

const SECTION_ICONS: Record<SettingsSectionId, typeof Database> = {
  backup: Database,
  sim: FlaskConical,
  optimizer: Sparkles,
  playbook: BookOpen,
  advisor: Lightbulb,
  compare: GitCompare,
  tools: Wrench,
  shortcuts: Keyboard,
  app: RefreshCw,
};

function reloadHome(): void {
  try {
    window.location.hash = '#/';
  } catch {
    // Ignore; reload still lands on the current hash.
  }
  window.location.reload();
}

/**
 * Settings drawer: central hub for non-visual behavior defaults (Sim & replay, Optimizer,
 * Playbook, Advisor, Compare), data backup/tools, shortcut reference and app updates.
 * Mounted once in App; opened by Ctrl/Cmd+, the topbar gear, or the command palette.
 */
export function SettingsSheet({ open, onClose }: SettingsSheetProps) {
  const { data } = useAppData();
  const { builds, saveStatuses } = useBuilds();

  const [render, setRender] = useState(open);
  const [stats, setStats] = useState({ prefCount: 0, bytes: 0 });
  const [storageTick, setStorageTick] = useState(0);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('backup');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [applying, setApplying] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const saveStatusesRef = useRef(saveStatuses);
  onCloseRef.current = onClose;
  saveStatusesRef.current = saveStatuses;

  const rawId = useId();
  const titleId = `settings-title-${rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'sheet'}`;
  const bumpStorage = useCallback(() => setStorageTick((n) => n + 1), []);

  /* Keep the drawer mounted briefly for the slide-out transition. */
  useEffect(() => {
    if (open) {
      setRender(true);
      return;
    }
    if (!render) return;
    const timer = window.setTimeout(() => setRender(false), 200);
    return () => window.clearTimeout(timer);
  }, [open, render]);

  /* Reset transient UI when opening; restore focus when closing. */
  useEffect(() => {
    if (!open) return undefined;
    setNotice(null);
    setError(null);
    setImportPreview(null);
    setUpdateMessage(null);
    setApplying(false);
    setActiveSection('backup');
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      sheetRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      const restore = restoreRef.current;
      restoreRef.current = null;
      if (restore && document.contains(restore)) {
        window.setTimeout(() => {
          if (document.contains(restore)) restore.focus({ preventScroll: true });
        }, 0);
      }
    };
  }, [open]);

  /* Scroll back to the top when the sheet content first mounts. */
  useEffect(() => {
    if (!open || !render) return;
    const body = bodyRef.current;
    if (body) body.scrollTop = 0;
    setActiveSection('backup');
  }, [open, render]);

  /* Keep the local-data summary fresh while the drawer is open. */
  useEffect(() => {
    if (!open) return;
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    setStats(readLocalStats(storage));
  }, [open, builds, storageTick]);

  /* Lock page scroll while open. */
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  /* Escape closes the drawer unless the reset confirmation dialog is on top. */
  useEffect(() => {
    if (!open || resetOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, resetOpen]);

  /* Wait for the builds store's debounced write to finish so it cannot overwrite import/reset. */
  const waitForPendingSaves = useCallback(async () => {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const pending = Object.values(saveStatusesRef.current).some((status) => status.state === 'saving');
      if (!pending) break;
      await new Promise<void>((resolve) => { window.setTimeout(resolve, 50); });
    }
    await new Promise<void>((resolve) => { window.setTimeout(resolve, 30); });
  }, []);

  const summary = useMemo(
    () => ({ builds: builds.length, prefCount: stats.prefCount }),
    [builds.length, stats.prefCount],
  );

  const handleExport = () => {
    setError(null);
    setNotice(null);
    try {
      const backup = exportBackup(window.localStorage, builds, { appVersion: APP_VERSION });
      downloadBackup(backup);
      const exported = summarizeBackup(backup);
      setNotice(`Backup exported: ${backupSummaryLine(exported)}.`);
    } catch {
      setError('Could not create the backup file on this device.');
    }
  };

  const openFilePicker = () => {
    setError(null);
    setNotice(null);
    fileInputRef.current?.click();
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setImportPreview(null);
    let text: string;
    try {
      text = await file.text();
    } catch {
      setError('That file could not be read.');
      return;
    }
    const result = validateBackup(text);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setImportPreview({ fileName: file.name, backup: result.backup, summary: result.summary });
  };

  const cancelImport = () => {
    if (applying) return;
    setImportPreview(null);
    setError(null);
  };

  const confirmImport = async () => {
    if (!importPreview || applying) return;
    setApplying(true);
    setError(null);
    try {
      await waitForPendingSaves();
      applyBackup(window.localStorage, importPreview.backup);
      reloadHome();
    } catch {
      setApplying(false);
      setError('Could not write the backup to local storage. Free some space and try again.');
    }
  };

  const openReset = () => {
    setError(null);
    setNotice(null);
    setResetOpen(true);
  };

  const closeReset = () => {
    if (applying) return;
    setResetOpen(false);
  };

  const confirmReset = async () => {
    if (applying) return;
    setApplying(true);
    setError(null);
    try {
      await waitForPendingSaves();
      resetLocalData(window.localStorage);
      reloadHome();
    } catch {
      setApplying(false);
      setResetOpen(false);
      setError('Could not clear local storage on this device.');
    }
  };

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
    }
  };

  const jumpToSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    const body = bodyRef.current;
    const target = document.getElementById(settingsSectionDomId(id));
    if (!body || !target) return;
    const top = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 6;
    body.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  };

  const handleBodyScroll = () => {
    const body = bodyRef.current;
    if (!body) return;
    const sections = Array.from(body.querySelectorAll<HTMLElement>('[data-section-id]'));
    if (sections.length === 0) return;
    if (body.scrollTop + body.clientHeight >= body.scrollHeight - 2) {
      const last = sections[sections.length - 1]?.dataset.sectionId as SettingsSectionId | undefined;
      if (last) setActiveSection((prev) => (prev === last ? prev : last));
      return;
    }
    const bodyTop = body.getBoundingClientRect().top;
    const marker = 44;
    let current = sections[0].dataset.sectionId as SettingsSectionId;
    for (const el of sections) {
      const top = el.getBoundingClientRect().top - bodyTop + body.scrollTop;
      if (top <= body.scrollTop + marker) current = el.dataset.sectionId as SettingsSectionId;
      else break;
    }
    setActiveSection((prev) => (prev === current ? prev : current));
  };

  const onSheetKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab' || resetOpen) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const items = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
    if (items.length === 0) {
      e.preventDefault();
      sheet.focus({ preventScroll: true });
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const inside = !!active && sheet.contains(active);
    if (e.shiftKey) {
      if (!inside || active === first || active === sheet) {
        e.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const shown = open || render;
  const closing = !open && render;
  if (!shown) return null;

  const importDate = importPreview ? formatBackupDate(importPreview.summary.exportedAt) : '';
  const importNames = importPreview ? buildNamesPreview(importPreview.summary.buildNames, 3) : '';
  const snapshotLabel = `${data.meta.snapshot} · build ${data.meta.steamBuildId || 'unknown'}`;

  return (
    <>
      <div
        className={`settings-layer${closing ? ' is-closing' : ''}`}
        role="presentation"
        data-state={closing ? 'closing' : 'open'}
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <aside
          ref={sheetRef}
          className="settings-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={onSheetKeyDown}
        >
          <header className="settings-head">
            <span className="settings-head-ico" aria-hidden="true"><Settings size={14} /></span>
            <div className="settings-head-text">
              <div className="obs-kicker">Local workspace</div>
              <h2 id={titleId} className="settings-title">Settings</h2>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
              <X size={15} />
            </button>
          </header>

          <div className="settings-shell">
            <nav className="settings-nav" aria-label="Settings sections">
              {SETTINGS_SECTIONS.map((section) => {
                const Icon = SECTION_ICONS[section.id];
                const active = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    className={`settings-nav-btn${active ? ' is-active' : ''}`}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => jumpToSection(section.id)}
                    title={section.label}
                  >
                    <Icon size={12} aria-hidden="true" />
                    <span>{section.label}</span>
                  </button>
                );
              })}
            </nav>

            <div
              ref={bodyRef}
              className="settings-body"
              onScroll={handleBodyScroll}
            >
              <section
                className="settings-section"
                id={settingsSectionDomId('backup')}
                data-section-id="backup"
                aria-labelledby={`${titleId}-data`}
              >
                <div className="settings-section-head">
                  <Database size={13} aria-hidden="true" />
                  <h3 id={`${titleId}-data`}>Data backup</h3>
                </div>
                <p className="settings-note">
                  {pluralize(summary.builds, 'saved build')} · {pluralize(summary.prefCount, 'preference')} · about {formatBytes(stats.bytes)} on this device
                </p>
                <div className="settings-actions">
                  <button type="button" className="btn btn-sm btn-gold" onClick={handleExport}>
                    <Download size={13} aria-hidden="true" /> Export backup
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={openFilePicker} disabled={applying}>
                    <Upload size={13} aria-hidden="true" /> Import backup
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Choose backup file"
                    onChange={(e) => { void onImportFile(e); }}
                  />
                </div>
                <p className="settings-hint">
                  Backups include saved builds and every local preference/default key. Session-only picks and the sprite cache are excluded.
                </p>

                {notice ? <p className="settings-status" role="status">{notice}</p> : null}
                {error ? (
                  <p className="settings-error" role="alert">
                    <AlertTriangle size={13} aria-hidden="true" /> <span>{error}</span>
                  </p>
                ) : null}

                {importPreview ? (
                  <div className="settings-preview" role="group" aria-label="Import preview">
                    <div className="settings-preview-head">
                      <FileJson size={14} aria-hidden="true" />
                      <strong>{importPreview.fileName}</strong>
                    </div>
                    <p className="settings-preview-meta">
                      {backupSummaryLine(importPreview.summary)} · exported {importDate}
                      {importPreview.summary.appVersion ? ` · app ${importPreview.summary.appVersion}` : ''}
                    </p>
                    {importNames ? <p className="settings-preview-names">{importNames}</p> : null}
                    <p className="settings-warn">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>Importing replaces all local builds and preferences on this device.</span>
                    </p>
                    <div className="settings-actions">
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmImport(); }} disabled={applying}>
                        {applying ? 'Replacing…' : 'Replace local data'}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={cancelImport} disabled={applying}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="settings-danger-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">Reset local data</div>
                    <div className="settings-row-sub">Clear saved builds and preferences on this device.</div>
                  </div>
                  <button type="button" className="btn btn-sm btn-danger" onClick={openReset} disabled={applying}>
                    <Trash2 size={13} aria-hidden="true" /> Reset…
                  </button>
                </div>
              </section>

              <SimDefaultsSection refreshKey={storageTick} />
              <OptimizerDefaultsSection refreshKey={storageTick} />
              <PlaybookDefaultsSection refreshKey={storageTick} />
              <AdvisorDefaultsSection refreshKey={storageTick} />
              <CompareDefaultsSection refreshKey={storageTick} />
              <DataToolsSection refreshKey={storageTick} onDataChanged={bumpStorage} />
              <ShortcutsSection />

              <section
                className="settings-section"
                id={settingsSectionDomId('app')}
                data-section-id="app"
                aria-labelledby={`${titleId}-app`}
              >
                <div className="settings-section-head">
                  <RefreshCw size={13} aria-hidden="true" />
                  <h3 id={`${titleId}-app`}>App &amp; updates</h3>
                </div>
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
                <div className="settings-update-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">App updates</div>
                    <div className="settings-row-sub">Offline-ready after the first visit. Check for a newer app shell now.</div>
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
                {updateMessage ? <p className="settings-status" role="status">{updateMessage}</p> : null}
                <div className="settings-foot">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
                </div>
              </section>
            </div>
          </div>
        </aside>
      </div>

      <Modal
        open={resetOpen}
        onClose={closeReset}
        title="Reset local data?"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeReset} disabled={applying}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => { void confirmReset(); }} disabled={applying}>
              {applying ? 'Clearing…' : 'Delete local data'}
            </button>
          </>
        )}
      >
        <p className="settings-confirm-lead">Delete all local builds and preferences on this device?</p>
        <p className="settings-confirm-detail">
          This clears saved builds, Codex favorites and recents, upgrade targets, simulation, optimizer,
          Playbook, Advisor and compare settings, and other local preferences. This cannot be undone.
        </p>
      </Modal>
    </>
  );
}

export default SettingsSheet;
