/**
 * Unified Acquisition checklist (Workstream G).
 *
 * One cross-tracked list per build covering every needed item; ticks live on the
 * build (`Build.acquisitionDone`) so progress persists locally + cloud sync and
 * travels in share codes, backups and submissions. Sourcing details come from
 * the snapshot claims/rules via `src/lib/acquisition.ts` — nothing invented.
 *
 * Default view is the phase-first farm route: Next up, phase progress strip,
 * phase sections in route order with per-phase bulk Mark done / Clear + one-step
 * Undo, and an explicit Unknown sources group for claim-less tasks.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import {
  Check, Copy, ExternalLink, FileText, ListChecks, LockKeyhole, MapPin, RotateCcw, Search, Undo2, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { EVIDENCE_KINDS } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import { SourcesBlock } from '../../components/SourceCard';
import {
  ACQUISITION_CATEGORY_LABELS,
  acquisitionTaskSource,
  acquisitionTaskSourceLines,
  applyAcquisitionPhaseBulk,
  buildAcquisitionTasks,
  formatAcquisitionRemainingText,
  isAcquisitionUnknownSourceTask,
  nextAcquisitionTask,
  sanitizeAcquisitionDone,
  setAcquisitionDone,
  summarizeAcquisitionSourceCounts,
  summarizeAcquisitionTasks,
  undoAcquisitionTicks,
  type AcquisitionCategory,
  type AcquisitionClaimView,
  type AcquisitionPhaseProgress,
  type AcquisitionTask,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  ACQUISITION_SOURCE_FILTERS,
  ACQUISITION_STATE_FILTERS,
  defaultAcquisitionUiStorage,
  filterAcquisitionTasks,
  readAcquisitionUiState,
  writeAcquisitionUiState,
  type AcquisitionSourceFilter,
  type AcquisitionStateFilter,
  type AcquisitionUiState,
  type AcquisitionUiStorage,
} from './acquisitionUi';
import './acquisition.css';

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

function categoryLabel(category: AcquisitionCategory): string {
  return ACQUISITION_CATEGORY_LABELS[category];
}

/** Aggregate source badge (Game / Wiki / Game + Wiki / Unknown) opening shared SourcesBlock in an InfoTip dialog. */
function TaskSourceChip({ task }: { task: AcquisitionTask }) {
  const info = acquisitionTaskSource(task);
  return (
    <InfoTip
      plain
      variant="dialog"
      hoverOpen
      placement="top"
      maxWidth={380}
      contentClassName="wb-source-tip-pop acq-source-tip-pop"
      triggerClassName="acq-source-trigger"
      label={`Sources for ${task.title}: ${info.label}`}
      content={(
        <SourcesBlock
          claims={task.claims}
          title={task.title}
          subtitle={task.subtitle || undefined}
          emptyText="No sources recorded for this item."
          compact
        />
      )}
    >
      <span className={`acq-source acq-source-${info.tone}`} data-acq-source={info.label}>
        {info.label}
      </span>
    </InfoTip>
  );
}

function ClaimList({ views }: { views: AcquisitionClaimView[] }) {
  if (views.length === 0) {
    return (
      <p className="acq-claim-empty">
        No sources recorded — track manually. Rules-derived details above come from snapshot rules.
      </p>
    );
  }
  return (
    <ul className="acq-claims">
      {views.map((view, i) => {
        const { claim } = view;
        const kindLabel = EVIDENCE_KINDS[claim.kind] ?? claim.kind;
        return (
          <li key={`${claim.kind}-${claim.label}-${i}`} className="acq-claim">
            <div className="acq-claim-head">
              <span className="acq-claim-kind">{kindLabel}</span>
              <span className={`acq-source acq-source-${view.tone}`}>{view.label}</span>
            </div>
            <div className="acq-claim-label">{claim.label}</div>
            {claim.detail ? <p className="acq-claim-note">{claim.detail}</p> : null}
            {(claim.location || claim.cost || claim.prerequisites) ? (
              <dl className="acq-claim-meta">
                {claim.location ? <div><dt>Where</dt><dd>{claim.location}</dd></div> : null}
                {claim.cost ? <div><dt>Cost</dt><dd>{claim.cost}</dd></div> : null}
                {claim.prerequisites ? <div><dt>Requires</dt><dd>{claim.prerequisites}</dd></div> : null}
              </dl>
            ) : null}
            {view.url ? (
              <a className="acq-claim-link" href={view.url} target="_blank" rel="noreferrer noopener">
                {view.url} <ExternalLink size={11} aria-hidden="true" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function TaskRow({
  task, checked, isNext, onToggle,
}: {
  task: AcquisitionTask;
  checked: boolean;
  isNext: boolean;
  onToggle: (id: string) => void;
}) {
  const info = acquisitionTaskSource(task);
  const claimCount = info.claimCount;
  return (
    <li
      className={`acq-row acq-task${checked ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
      data-acq-id={task.id}
      data-acq-category={task.category}
      data-acq-type={task.type}
      data-acq-phase={task.phase}
      data-acq-source={info.label}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${checked ? 'Uncheck' : 'Check'} ${task.title}${task.qty ? ` (${task.qty})` : ''}`}
        className={`acq-check${checked ? ' is-done' : ''}`}
        onClick={() => onToggle(task.id)}
      >
        {checked ? <Check size={13} aria-hidden="true" /> : null}
      </button>
      <div className="acq-row-main">
        <div className="acq-row-title">
          <strong>{task.title}</strong>
          {task.qty ? <span className="acq-qty">{task.qty}</span> : null}
          {isNext ? <span className="acq-next-tag">Next</span> : null}
          <TaskSourceChip task={task} />
          <span className="acq-claim-count" aria-label={`${claimCount} source claim${claimCount === 1 ? '' : 's'}`}>
            {claimCount} claim{claimCount === 1 ? '' : 's'}
          </span>
        </div>
        {task.subtitle ? <p className="acq-row-sub">{task.subtitle}</p> : null}
        {(task.where || task.cost || task.gate) ? (
          <div className="acq-row-meta">
            {task.where ? <span className="acq-meta-where">{task.where}</span> : null}
            {task.cost ? <span className="acq-meta-cost">{task.cost}</span> : null}
            {task.gate ? <span className="acq-meta-gate">{task.gate}</span> : null}
          </div>
        ) : null}
        <details className="acq-details">
          <summary className="acq-details-summary">
            How to get &amp; sources{claimCount > 0 ? ` (${claimCount})` : ' · unknown source'}
          </summary>
          <div className="acq-details-body">
            {task.uses.length > 0 ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">Needed for</span>
                <ul className="acq-bullets">
                  {task.uses.map((use) => <li key={use}>{use}</li>)}
                </ul>
              </div>
            ) : null}
            {task.steps.length > 0 ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">How to get</span>
                <ul className="acq-bullets">
                  {task.steps.map((step) => <li key={step}>{step}</li>)}
                </ul>
              </div>
            ) : null}
            {(task.prerequisites.length > 0 || task.notes.length > 0) ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">Requirements &amp; notes</span>
                <ul className="acq-bullets">
                  {task.prerequisites.map((prereq) => <li key={`req-${prereq}`}>{prereq}</li>)}
                  {task.notes.map((note) => <li key={`note-${note}`}>{note}</li>)}
                </ul>
              </div>
            ) : null}
            <div className="acq-detail-group">
              <span className="acq-detail-kicker">Source claims</span>
              <ClaimList views={task.claimViews} />
            </div>
          </div>
        </details>
      </div>
    </li>
  );
}

function NextUpCard({ task, phase }: { task: AcquisitionTask; phase: AcquisitionPhaseProgress | null }) {
  const info = acquisitionTaskSource(task);
  const sourceLines = acquisitionTaskSourceLines(task, 2);
  return (
    <section className="acq-nextup" aria-label="Next up" data-acq-nextup={task.id}>
      <div className="acq-nextup-top">
        <span className="acq-kicker">Next up</span>
        {phase ? <span className="acq-nextup-phase">{phase.band} · {phase.title}</span> : null}
        <span className="acq-nextup-cat">{categoryLabel(task.category)}</span>
      </div>
      <div className="acq-nextup-main">
        <strong className="acq-nextup-title">{task.title}</strong>
        {task.qty ? <span className="acq-qty">{task.qty}</span> : null}
        <TaskSourceChip task={task} />
        <span className="acq-claim-count">
          {info.claimCount} claim{info.claimCount === 1 ? '' : 's'}
        </span>
      </div>
      {!info.hasClaims ? (
        <p className="acq-nextup-line is-unknown">No sources recorded — track manually</p>
      ) : null}
      {sourceLines.map((line) => (
        <p className="acq-nextup-line" key={line}>
          <MapPin size={11} aria-hidden="true" />
          <span>{line}</span>
        </p>
      ))}
      {task.gate ? (
        <p className="acq-nextup-line">
          <LockKeyhole size={11} aria-hidden="true" />
          <span>{task.gate}</span>
        </p>
      ) : null}
    </section>
  );
}

function AllDoneCard({ total }: { total: number }) {
  return (
    <section className="acq-nextup acq-caught-up" role="status" aria-label="All caught up">
      <div className="acq-nextup-top">
        <span className="acq-kicker">Route complete</span>
      </div>
      <strong className="acq-nextup-title">All caught up</strong>
      <p className="acq-nextup-line">Every one of {total} acquisition item{total === 1 ? '' : 's'} is ticked off.</p>
    </section>
  );
}

function PhaseStrip({
  phases, activePhaseId,
}: {
  phases: AcquisitionPhaseProgress[];
  activePhaseId: AcquisitionTask['phase'] | null;
}) {
  return (
    <ol className="acq-phase-strip" aria-label="Route phases">
      {phases.map((phase) => {
        const complete = phase.total > 0 && phase.done === phase.total;
        const active = activePhaseId === phase.phase;
        return (
          <li
            key={phase.phase}
            className={`acq-phase-chip${complete ? ' is-done' : ''}${active ? ' is-active' : ''}`}
            aria-label={`${phase.band} ${phase.title}: ${phase.done} of ${phase.total} done`}
            data-acq-phase-chip={phase.phase}
          >
            {complete ? <Check size={10} aria-hidden="true" /> : null}
            <span>{phase.band}</span>
            <b>{phase.done}/{phase.total}</b>
          </li>
        );
      })}
    </ol>
  );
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
  const taskIds = useMemo(() => new Set(tasks.map((task) => task.id)), [tasks]);
  const rawDone = build.acquisitionDone;
  const persistedDone = useMemo(() => sanitizeAcquisitionDone(rawDone) ?? [], [rawDone]);
  const validDone = useMemo(() => persistedDone.filter((id) => taskIds.has(id)), [persistedDone, taskIds]);
  const [done, setDone] = useState<string[]>(validDone);
  const [undo, setUndo] = useState<{ label: string; previous: string[] } | null>(null);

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
  useEffect(() => {
    setSearch('');
    setConfirmReset(false);
    setUndo(null);
    setCopyStatus(null);
  }, [build.id]);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(null), 3200);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const doneSet = useMemo(() => new Set(done), [done]);
  const tokens = useMemo(() => search.trim().toLowerCase().split(/\s+/).filter(Boolean), [search]);
  const sourceCounts = useMemo(() => summarizeAcquisitionSourceCounts(tasks), [tasks]);
  const stateCounts = useMemo<Record<AcquisitionStateFilter, number>>(() => ({
    all: tasks.length,
    missing: tasks.length - progress.done,
    done: progress.done,
    unknown: sourceCounts.unknown,
  }), [tasks.length, progress.done, sourceCounts.unknown]);

  const filteredTasks = useMemo(
    () => filterAcquisitionTasks(tasks, done, ui, search),
    [tasks, done, ui, search],
  );

  const nextUp = useMemo(() => nextAcquisitionTask(tasks, done), [tasks, done]);
  const nextUpPhase = useMemo(
    () => (nextUp ? progress.phases.find((phase) => phase.phase === nextUp.phase) ?? null : null),
    [nextUp, progress.phases],
  );
  const missingCount = tasks.length - progress.done;
  const unknownVisible = useMemo(
    () => filteredTasks.filter((task) => isAcquisitionUnknownSourceTask(task)),
    [filteredTasks],
  );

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

  const hasActiveFilters = ui.state !== 'all' || ui.category !== 'all' || ui.source !== 'all' || tokens.length > 0;
  const allDone = progress.total > 0 && progress.done === progress.total;

  const onReset = () => {
    commitDone([], { label: 'Reset progress', previous: done });
    setConfirmReset(false);
  };

  const markPhaseDone = (phase: AcquisitionPhaseProgress) => {
    const result = applyAcquisitionPhaseBulk(tasks, done, phase.phase, true);
    if (!result) return;
    commitDone(result.done, result.undo);
  };

  const clearPhase = (phase: AcquisitionPhaseProgress) => {
    const result = applyAcquisitionPhaseBulk(tasks, done, phase.phase, false);
    if (!result) return;
    commitDone(result.done, result.undo);
  };

  const copyRemaining = async () => {
    const text = formatAcquisitionRemainingText(tasks, done, { buildName: build.name });
    try {
      const ok = await copyTextToClipboard(text);
      setCopyStatus(ok
        ? `Copied ${missingCount} remaining item${missingCount === 1 ? '' : 's'}.`
        : 'Clipboard blocked — copy unavailable.');
    } catch {
      setCopyStatus('Clipboard blocked — copy unavailable.');
    }
  };

  return (
    <div className={baseClass} role="region" aria-label="Acquisition checklist">
      <div className="acq-panel-head">
        <div className="acq-progress-block">
          <div className="acq-progress-top">
            <span className="acq-progress-count" role="status" aria-live="polite">
              <strong>{progress.done}</strong>/{progress.total} done
            </span>
            <span className="acq-progress-pct">{progress.pct}%</span>
            <InfoTip
              placement="bottom"
              label="About the Acquisition checklist"
              content={`One unified checklist for ${build.name || 'this build'}, derived from the 2.0 snapshot acquisition claims and rules. Ticks are saved with the build, cloud sync, share codes, backups and submissions.`}
            />
          </div>
          <div
            className="acq-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            aria-label={`Acquisition checklist progress: ${progress.done} of ${progress.total} done`}
          >
            <span className="acq-progress-fill" style={{ width: `${progress.pct}%` }} aria-hidden="true" />
          </div>
          <div className="acq-progress-sub">
            <span>Saved with this build</span>
            <span aria-hidden="true"> · </span>
            <span>Snapshot {data.meta.snapshot}</span>
            <span aria-hidden="true"> · </span>
            <span>{missingCount} left</span>
            <span aria-hidden="true"> · </span>
            <span>{sourceCounts.unknown} unknown source{sourceCounts.unknown === 1 ? '' : 's'}</span>
          </div>
        </div>
        <div className="acq-panel-actions">
          {undo ? (
            <span className="acq-undo-wrap">
              <button
                type="button"
                className="acq-undo-btn"
                onClick={undoLast}
                aria-label={`Undo: ${undo.label}`}
                data-acq-undo=""
              >
                <Undo2 size={12} aria-hidden="true" /> Undo
              </button>
              <span className="acq-undo-label" role="status" aria-live="polite">{undo.label}</span>
            </span>
          ) : null}
          {confirmReset ? (
            <span className="acq-reset-confirm" role="group" aria-label="Confirm reset acquisition progress">
              <span className="acq-reset-q">Clear {progress.done} tick{progress.done === 1 ? '' : 's'}?</span>
              <button type="button" className="acq-reset acq-reset-yes" onClick={onReset}>Confirm reset</button>
              <button type="button" className="acq-reset" onClick={() => setConfirmReset(false)}>Cancel</button>
            </span>
          ) : (
            <button
              type="button"
              className="acq-reset"
              onClick={() => setConfirmReset(true)}
              disabled={progress.done === 0}
              aria-label="Reset acquisition progress"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset progress
            </button>
          )}
        </div>
      </div>

      <div className="acq-toolbar">
        <div className="acq-search" role="search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items, sources…"
            aria-label="Search acquisition items"
            spellCheck={false}
          />
          {search ? (
            <button type="button" className="acq-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="acq-filters" role="group" aria-label="Filter acquisition by state">
          {ACQUISITION_STATE_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`acq-chip${ui.state === filter.id ? ' is-active' : ''}`}
              aria-pressed={ui.state === filter.id}
              onClick={() => patchUi({ state: filter.id })}
              data-acq-state-filter={filter.id}
            >
              {filter.label} <span className="acq-chip-count">{stateCounts[filter.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="acq-subfilters">
        <select
          className="acq-select"
          aria-label="Filter acquisition by category"
          value={ui.category}
          onChange={(e) => patchUi({ category: e.target.value as AcquisitionUiState['category'] })}
        >
          <option value="all">All categories</option>
          {progress.categories.map((cat) => (
            <option key={cat.category} value={cat.category}>
              {cat.label} ({cat.done}/{cat.total})
            </option>
          ))}
        </select>
        <select
          className="acq-select"
          aria-label="Filter acquisition by source"
          value={ui.source}
          onChange={(e) => patchUi({ source: e.target.value as AcquisitionSourceFilter })}
        >
          {ACQUISITION_SOURCE_FILTERS.map((filter) => (
            <option key={filter.id} value={filter.id}>
              {filter.id === 'all'
                ? filter.label
                : `${filter.label} (${sourceCounts[filter.id]})`}
            </option>
          ))}
        </select>
        <div className="acq-extras">
          <button
            type="button"
            className="acq-extra-btn"
            onClick={() => void copyRemaining()}
            disabled={missingCount === 0}
          >
            <Copy size={12} aria-hidden="true" /> Copy remaining
          </button>
          <Link to={`/build/${encodeURIComponent(build.id)}/playbook`} className="acq-extra-link">
            <FileText size={12} aria-hidden="true" /> Playbook
          </Link>
          {copyStatus ? <span className="acq-copy-status" role="status">{copyStatus}</span> : null}
        </div>
      </div>

      <div className="acq-view">
        {nextUp ? (
          <NextUpCard task={nextUp} phase={nextUpPhase} />
        ) : allDone ? (
          <AllDoneCard total={progress.total} />
        ) : null}

        {progress.phases.length > 0 ? (
          <PhaseStrip phases={progress.phases} activePhaseId={nextUp?.phase ?? null} />
        ) : null}

        {filteredTasks.length === 0 ? (
          <div className="acq-no-matches">
            {allDone && ui.state === 'missing' ? (
              <p className="acq-all-done">All acquisition items are checked off.</p>
            ) : (
              <p className="acq-all-done">No acquisition items match these filters.</p>
            )}
            {hasActiveFilters ? (
              <button
                type="button"
                className="acq-clear-filters"
                onClick={() => {
                  setSearch('');
                  patchUi({ state: 'all', category: 'all', source: 'all' });
                }}
              >
                Clear search &amp; filters
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {progress.phases.map((phase) => {
              const phaseVisible = filteredTasks.filter(
                (task) => task.phase === phase.phase && !isAcquisitionUnknownSourceTask(task),
              );
              if (phaseVisible.length === 0) return null;
              const phaseAll = tasks.filter((task) => task.phase === phase.phase);
              const phaseDoneCount = phaseAll.reduce((sum, task) => sum + (doneSet.has(task.id) ? 1 : 0), 0);
              const phaseMissingCount = phaseAll.length - phaseDoneCount;
              const headingId = `acq-phase-${phase.phase}`;
              return (
                <section
                  className="acq-phase"
                  key={phase.phase}
                  aria-labelledby={headingId}
                  data-acq-phase={phase.phase}
                  data-acq-phase-section={phase.phase}
                >
                  <header className="acq-phase-head">
                    <span className="acq-phase-band">{phase.band}</span>
                    <h3 id={headingId}>{phase.title}</h3>
                    <span className="acq-phase-count">{phase.done}/{phase.total}</span>
                    <span className="acq-phase-bar" aria-hidden="true">
                      <i style={{ width: `${phase.pct}%` }} />
                    </span>
                    <div className="acq-phase-actions">
                      <button
                        type="button"
                        className="acq-bulk-btn acq-bulk-done"
                        onClick={() => markPhaseDone(phase)}
                        disabled={phaseMissingCount === 0}
                        aria-label={`Mark done: ${phase.title}`}
                      >
                        Mark done
                      </button>
                      <button
                        type="button"
                        className="acq-bulk-btn acq-bulk-clear"
                        onClick={() => clearPhase(phase)}
                        disabled={phaseDoneCount === 0}
                        aria-label={`Clear: ${phase.title}`}
                      >
                        Clear
                      </button>
                    </div>
                  </header>
                  <ul className="acq-list">
                    {phaseVisible.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        checked={doneSet.has(task.id)}
                        isNext={nextUp?.id === task.id}
                        onToggle={toggleTask}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}

            {unknownVisible.length > 0 ? (
              <section
                className="acq-phase acq-unknown-group"
                aria-labelledby="acq-unknown-heading"
                data-acq-unknown-group=""
              >
                <header className="acq-unknown-head">
                  <span className="acq-unknown-title-row">
                    <h3 id="acq-unknown-heading">Unknown sources</h3>
                    <span className="acq-phase-count">
                      {unknownVisible.length} item{unknownVisible.length === 1 ? '' : 's'}
                    </span>
                  </span>
                  <p className="acq-unknown-sub">No sources recorded — track manually</p>
                </header>
                <ul className="acq-list">
                  {unknownVisible.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      checked={doneSet.has(task.id)}
                      isNext={nextUp?.id === task.id}
                      onToggle={toggleTask}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>

      <p className="acq-footnote">
        Per-build checklist · ticks save with this build, cloud sync, share codes, backups and shared builds.
        {' '}Snapshot {data.meta.snapshot}.
      </p>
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
