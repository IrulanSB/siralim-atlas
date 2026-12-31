/**
 * Unified Acquisition checklist (Workstream G, expanded v2).
 *
 * One cross-tracked list per build covering every needed item; ticks live on the
 * build (`Build.acquisitionDone`) so progress persists locally + cloud sync and
 * travels in share codes, backups and submissions. Nothing invented: sourcing
 * details come from the snapshot claims/rules via `src/lib/acquisition.ts`.
 *
 * Two views over the same tasks + ticks:
 * - Farm board (default, source-first): route cards, full-width shopping list,
 *   stage/category sidebar, route bulk Mark done / Clear + show-done toggle.
 * - Route command (phase-first): progress dashboard, Next up spotlight + queue,
 *   collapsible phase sections, per-phase bulk, Unknown group + right rail.
 * Both share search, state/source/category filters, Copy menu, Undo strip and
 * exact-previous-tick single-step Undo.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LayoutGrid, ListChecks } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import {
  applyAcquisitionIdsBulk,
  applyAcquisitionPhaseBulk,
  buildAcquisitionTasks,
  formatAcquisitionRemainingText,
  nextAcquisitionTask,
  sanitizeAcquisitionDone,
  setAcquisitionDone,
  summarizeAcquisitionSourceCounts,
  summarizeAcquisitionTasks,
  undoAcquisitionTicks,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import {
  buildAcquisitionRoutes,
  formatAcquisitionByRouteText,
  formatAcquisitionShoppingText,
  formatAcquisitionUnknownText,
  type AcquisitionRoute,
} from '../../lib/acquisitionRoutes';
import { buildAcquisitionGuide } from '../../lib/guide';
import {
  getTopmostModalDialog,
  hasOpenMenu,
  hasOpenModalDialog,
  isTypingTarget,
} from '../../lib/hotkeys';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  ACQUISITION_VIEWS,
  defaultAcquisitionUiStorage,
  filterAcquisitionTasks,
  readAcquisitionUiState,
  writeAcquisitionUiState,
  type AcquisitionUiState,
  type AcquisitionUiStorage,
  type AcquisitionView,
} from './acquisitionUi';
import {
  CopyFallbackModal,
  UndoStrip,
  type AcquisitionCopyKind,
} from './AcquisitionParts';
import { FarmBoardView } from './FarmBoardView';
import { RouteCommandView } from './RouteCommandView';
import './acquisition.css';
import './acquisitionV2.css';

export interface AcquisitionPanelProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** Persist ticks on the build (store updateBuild). Omit for read-only/local fallback in tests. */
  onUpdate?: (updater: (build: Build) => Build) => void;
  /** Override UI-preference storage (tests); omit for localStorage, null for memory only. */
  storage?: AcquisitionUiStorage | null;
  className?: string;
  /** Fill a fixed-height host and scroll the checklist inside it. */
  fill?: boolean;
  /** Called with the reconciled progress whenever ticks load, toggle or reset. */
  onProgressChange?: (progress: AcquisitionTaskProgress) => void;
}

export interface AcquisitionButtonProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  className?: string;
  label?: string;
  variant?: 'compact' | 'menu';
  onOpen?: () => void;
  storage?: AcquisitionUiStorage | null;
  onUpdate?: (updater: (build: Build) => Build) => void;
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function AcquisitionPanel({
  build,
  data,
  index,
  onUpdate,
  storage,
  className = '',
  fill = false,
  onProgressChange,
}: AcquisitionPanelProps) {
  const tasks = useMemo(() => buildAcquisitionTasks(build, data, index), [build, data, index]);
  const guide = useMemo(() => buildAcquisitionGuide(build, data, index), [build, data, index]);
  const taskIds = useMemo(() => new Set(tasks.map((task) => task.id)), [tasks]);
  const rawDone = build.acquisitionDone;
  const persistedDone = useMemo(() => sanitizeAcquisitionDone(rawDone) ?? [], [rawDone]);
  const validDone = useMemo(() => persistedDone.filter((id) => taskIds.has(id)), [persistedDone, taskIds]);
  const [done, setDone] = useState<string[]>(validDone);
  const [undo, setUndo] = useState<{ label: string; previous: string[] } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDone(validDone);
  }, [validDone]);

  const needsPrune = useMemo(() => {
    if (!Array.isArray(rawDone)) return false;
    if (rawDone.length !== validDone.length) return true;
    return rawDone.some((id, i) => id !== validDone[i]);
  }, [rawDone, validDone]);

  useEffect(() => {
    if (!onUpdate || !needsPrune) return;
    onUpdate((b) => setAcquisitionDone(b, validDone));
  }, [onUpdate, needsPrune, validDone]);

  const commitDone = useCallback((next: string[], undoEntry: { label: string; previous: string[] } | null) => {
    const clean = sanitizeAcquisitionDone(next) ?? [];
    setDone(clean);
    setUndo(undoEntry);
    onUpdate?.((b) => setAcquisitionDone(b, clean));
  }, [onUpdate]);

  const toggleTask = useCallback((taskId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    const checked = done.includes(taskId);
    const next = checked ? done.filter((id) => id !== taskId) : [...done, taskId];
    commitDone(next, {
      label: `${checked ? 'Unticked' : 'Ticked'} ${task?.title ?? 'item'}`,
      previous: done,
    });
  }, [commitDone, done, tasks]);

  const undoLast = useCallback(() => {
    if (!undo) return;
    commitDone(undoAcquisitionTicks(undo), null);
  }, [commitDone, undo]);

  const progress = useMemo(() => summarizeAcquisitionTasks(tasks, done), [tasks, done]);
  const progressRef = useRef(onProgressChange);
  progressRef.current = onProgressChange;
  useEffect(() => {
    progressRef.current?.(progress);
  }, [progress]);

  const activeStorage = storage === undefined ? defaultAcquisitionUiStorage() : storage;
  const [ui, setUi] = useState<AcquisitionUiState>(() => readAcquisitionUiState(build.id, activeStorage));
  useEffect(() => {
    setUi(readAcquisitionUiState(build.id, activeStorage));
  }, [build.id, activeStorage]);

  const patchUi = useCallback((patch: Partial<AcquisitionUiState>) => {
    setUi((prev) => {
      const next = { ...prev, ...patch };
      writeAcquisitionUiState(build.id, next, activeStorage);
      return next;
    });
  }, [build.id, activeStorage]);

  const [search, setSearch] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [fallback, setFallback] = useState<{ text: string; label: string } | null>(null);

  useEffect(() => {
    setSearch('');
    setConfirmReset(false);
    setUndo(null);
    setCopyStatus(null);
    setFallback(null);
  }, [build.id]);

  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(null), 3600);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  // `/` focuses the search input (ignored while typing, in menus or another modal).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (hasOpenMenu()) return;
      if (hasOpenModalDialog()) {
        const top = getTopmostModalDialog();
        if (!top || !rootRef.current || !top.contains(rootRef.current)) return;
      }
      const input = searchInputRef.current;
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const doneSet = useMemo(() => new Set(done), [done]);
  const tokens = useMemo(() => search.trim().toLowerCase().split(/\s+/).filter(Boolean), [search]);
  const sourceCounts = useMemo(() => summarizeAcquisitionSourceCounts(tasks), [tasks]);
  const remainingCounts = useMemo(
    () => summarizeAcquisitionSourceCounts(tasks.filter((task) => !doneSet.has(task.id))),
    [tasks, doneSet],
  );
  const stateCounts = useMemo<Record<AcquisitionUiState['state'], number>>(() => ({
    all: tasks.length,
    missing: tasks.length - progress.done,
    done: progress.done,
    unknown: sourceCounts.unknown,
  }), [tasks.length, progress.done, sourceCounts.unknown]);

  const filteredTasks = useMemo(
    () => filterAcquisitionTasks(tasks, done, ui, search),
    [tasks, done, ui, search],
  );
  const routes = useMemo(
    () => buildAcquisitionRoutes(tasks, done, data),
    [tasks, done, data],
  );
  const nextUp = useMemo(() => nextAcquisitionTask(tasks, done), [tasks, done]);
  const activePhaseId = useMemo(() => {
    const active = progress.phases.find((phase) => phase.done < phase.total);
    return active?.phase ?? null;
  }, [progress.phases]);
  const missingCount = tasks.length - progress.done;
  const unknownMissing = remainingCounts.unknown;
  const totalShopLines = guide.shopping.reduce((sum, group) => sum + group.items.length, 0);

  const hasActiveFilters = ui.state !== 'all' || ui.category !== 'all' || ui.source !== 'all'
    || ui.stage !== 'all' || ui.route !== 'all' || tokens.length > 0;

  const baseClass = `acq-panel${fill ? ' acq-panel-fill' : ''}${className ? ` ${className}` : ''}`.trim();

  if (tasks.length === 0) {
    return (
      <div className={`${baseClass} acq-empty`.trim()} role="region" aria-label="Acquisition checklist">
        <p className="acq-empty-title">Nothing to acquire yet</p>
        <p className="acq-empty-body">
          Add a specialization, creatures, Artifacts, Spell Gems or team targets to the build.
        </p>
      </div>
    );
  }

  const clearFilters = () => {
    setSearch('');
    patchUi({ state: 'all', category: 'all', source: 'all', stage: 'all', route: 'all' });
  };

  const onReset = () => {
    commitDone([], { label: 'Reset progress', previous: done });
    setConfirmReset(false);
  };

  const onRouteBulk = (route: AcquisitionRoute, checked: boolean) => {
    const result = applyAcquisitionIdsBulk(
      tasks,
      done,
      route.tasks.map((task) => task.id),
      checked,
      route.label,
    );
    if (!result) return;
    commitDone(result.done, result.undo);
  };

  const onPhaseBulk = (phase: AcquisitionTaskProgress['phases'][number], checked: boolean) => {
    const result = applyAcquisitionPhaseBulk(tasks, done, phase.phase, checked);
    if (!result) return;
    commitDone(result.done, result.undo);
  };

  const copyPayload = async (kind: AcquisitionCopyKind) => {
    let text = '';
    let label = 'Remaining list';
    let status = '';
    if (kind === 'remaining') {
      text = formatAcquisitionRemainingText(tasks, done, { buildName: build.name });
      label = 'Remaining list';
      status = `Copied ${missingCount} remaining item${missingCount === 1 ? '' : 's'}.`;
    } else if (kind === 'shopping') {
      text = formatAcquisitionShoppingText(guide, build.name);
      label = 'Shopping list';
      status = `Copied shopping list (${totalShopLines} lines · full build).`;
    } else if (kind === 'byRoute') {
      text = formatAcquisitionByRouteText(tasks, done, { buildName: build.name, data });
      label = 'By farm route';
      const routeCount = routes.filter((route) => !route.complete).length;
      status = `Copied ${missingCount} item${missingCount === 1 ? '' : 's'} across ${routeCount} route${routeCount === 1 ? '' : 's'}.`;
    } else {
      text = formatAcquisitionUnknownText(tasks, done, { buildName: build.name, snapshot: data.meta.snapshot });
      label = 'Unknown sources';
      status = `Copied ${unknownMissing} unknown-source item${unknownMissing === 1 ? '' : 's'}.`;
    }
    try {
      const ok = await copyTextToClipboard(text);
      if (ok) {
        setCopyStatus(status);
      } else {
        setCopyStatus('Clipboard blocked — copy from the text box.');
        setFallback({ text, label });
      }
    } catch {
      setCopyStatus('Clipboard blocked — copy from the text box.');
      setFallback({ text, label });
    }
  };

  const jumpToTask = (task: { id: string; phase: AcquisitionUiState['stage'] }) => {
    if (hasActiveFilters) clearFilters();
    if (task.phase !== 'all') {
      patchUi({ phaseCollapsed: { ...ui.phaseCollapsed, [task.phase]: false } });
    }
    window.setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const el = root.querySelector<HTMLElement>(`[data-acq-id="${task.id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      el.classList.add('is-flash');
      window.setTimeout(() => el.classList.remove('is-flash'), 1200);
    }, 40);
  };

  const jumpToPhase = (phaseId: NonNullable<Exclude<AcquisitionUiState['stage'], 'all'>>) => {
    if (hasActiveFilters) clearFilters();
    patchUi({ phaseCollapsed: { ...ui.phaseCollapsed, [phaseId]: false } });
    window.setTimeout(() => {
      const root = rootRef.current;
      const section = root?.querySelector<HTMLElement>(`[data-acq-phase-section="${phaseId}"]`);
      section?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, 40);
  };

  const viewPropsBase = {
    build,
    data,
    index,
    tasks,
    doneSet,
    progress,
    filteredTasks,
    nextUp,
    guide,
    routes,
    sourceCounts,
    remainingCounts,
    stateCounts,
    ui,
    activePhaseId,
    search,
    searchInputRef,
    onSearchChange: setSearch,
    onClearSearch: () => setSearch(''),
    onPatchUi: patchUi,
    onClearFilters: clearFilters,
    hasActiveFilters,
    onToggleTask: toggleTask,
    onCopy: (kind: AcquisitionCopyKind) => void copyPayload(kind),
    confirmReset,
    onAskReset: () => setConfirmReset(true),
    onCancelReset: () => setConfirmReset(false),
    onConfirmReset: onReset,
  };

  return (
    <div className={baseClass} role="region" aria-label="Acquisition checklist" ref={rootRef}>
      <div className="acq-viewbar">
        <div className="acq-view-switch" role="group" aria-label="Acquisition view">
          {ACQUISITION_VIEWS.map((view) => (
            <button
              key={view.id}
              type="button"
              className={`acq-view-btn${ui.view === view.id ? ' is-active' : ''}`}
              data-acq-view={view.id}
              aria-pressed={ui.view === view.id}
              onClick={() => patchUi({ view: view.id as AcquisitionView })}
            >
              {view.id === 'farm' ? <LayoutGrid size={13} aria-hidden="true" /> : <ListChecks size={13} aria-hidden="true" />}
              {view.label}
            </button>
          ))}
        </div>
        <span className="acq-view-hint">
          {ui.view === 'farm' ? 'Source-first farm plan' : 'Phase-first route & Next up'}
        </span>
        <InfoTip
          placement="bottom"
          label="About Acquisition views"
          title="Two views, one checklist"
          content={(
            <>
              <p>Farm board groups the same tasks by recorded source route and leads with the full-build shopping list. Route command keeps the phase-first route map, Next up and collapsible phase checklist.</p>
              <p>Both views share ticks (Build.acquisitionDone), bulk actions, Undo, filters, copy options and the Playbook hand-off.</p>
            </>
          )}
        />
        <span className="acq-kbd-hint" aria-hidden="true"><kbd>/</kbd> search</span>
      </div>

      <UndoStrip undo={undo} onUndo={undoLast} />
      {copyStatus ? (
        <div className="acq-copy-status acq-copy-status-bar" role="status" aria-live="polite">{copyStatus}</div>
      ) : null}

      {ui.view === 'route' ? (
        <RouteCommandView
          {...viewPropsBase}
          onPhaseBulk={onPhaseBulk}
          onJumpTask={(task) => jumpToTask({ id: task.id, phase: task.phase })}
          onJumpPhase={jumpToPhase}
        />
      ) : (
        <FarmBoardView
          {...viewPropsBase}
          onRouteBulk={onRouteBulk}
        />
      )}

      <CopyFallbackModal
        text={fallback?.text ?? null}
        label={fallback?.label ?? ''}
        onClose={() => setFallback(null)}
      />
    </div>
  );
}

export function AcquisitionButton({
  build,
  data,
  index,
  className = '',
  label = 'Acquisition',
  variant = 'compact',
  onOpen,
  storage,
  onUpdate,
}: AcquisitionButtonProps) {
  const [open, setOpen] = useState(false);
  const tasks = useMemo(() => buildAcquisitionTasks(build, data, index), [build, data, index]);
  const done = useMemo(() => sanitizeAcquisitionDone(build.acquisitionDone) ?? [], [build.acquisitionDone]);
  const progress = useMemo(() => summarizeAcquisitionTasks(tasks, done), [tasks, done]);
  const countLabel = progress.total > 0 ? `${progress.done}/${progress.total}` : '';
  const ariaLabel = progress.total > 0
    ? `Open Acquisition checklist for ${build.name || 'Untitled build'}: ${progress.done} of ${progress.total} done`
    : `Open Acquisition checklist for ${build.name || 'Untitled build'}`;

  return (
    <>
      <button
        type="button"
        className={`acq-btn acq-btn-${variant}${className ? ` ${className}` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => { onOpen?.(); setOpen(true); }}
      >
        <ListChecks size={14} aria-hidden="true" />
        <span className="acq-btn-label">{label}</span>
        {progress.total > 0 ? <span className="acq-btn-count" aria-hidden="true">{countLabel}</span> : null}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Acquisition checklist"
        subtitle={`${build.name || 'Untitled build'} · unified checklist`}
        size="lg"
        className="acq-modal"
        bodyClassName="acq-modal-body"
      >
        <AcquisitionPanel
          build={build}
          data={data}
          index={index}
          storage={storage}
          onUpdate={onUpdate}
        />
      </Modal>
    </>
  );
}

export default AcquisitionButton;
