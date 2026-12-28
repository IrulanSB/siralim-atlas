/**
 * Unified Acquisition checklist (Workstream G).
 *
 * One cross-tracked list per build covering every needed item; ticks live on the
 * build (`Build.acquisitionDone`) so progress persists locally + cloud sync and
 * travels in share codes, backups and submissions. Sourcing details come from
 * the snapshot claims/rules via `src/lib/acquisition.ts` — nothing invented.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, ExternalLink, ListChecks, RotateCcw, Search, X } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { EVIDENCE_KINDS } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import {
  buildAcquisitionTasks,
  sanitizeAcquisitionDone,
  setAcquisitionDone,
  summarizeAcquisitionTasks,
  type AcquisitionClaimView,
  type AcquisitionSourceSummary,
  type AcquisitionTask,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import {
  defaultAcquisitionUiStorage,
  readAcquisitionUiState,
  writeAcquisitionUiState,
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

function SourceChips({ summary }: { summary: AcquisitionSourceSummary[] }) {
  if (summary.length === 0) return null;
  return (
    <span className="acq-sources" aria-label="Source labels">
      {summary.map((source) => (
        <span key={source.tone} className={`acq-source acq-source-${source.tone}`}>
          {source.label}{source.count > 1 ? ` ×${source.count}` : ''}
        </span>
      ))}
    </span>
  );
}

function ClaimList({ views }: { views: AcquisitionClaimView[] }) {
  if (views.length === 0) {
    return (
      <p className="acq-claim-empty">
        Unknown — no source claim is recorded for this entry in the snapshot. Rules-derived details above come from snapshot rules.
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
  task, checked, onToggle,
}: { task: AcquisitionTask; checked: boolean; onToggle: (id: string) => void }) {
  const claimCount = task.claims.length;
  return (
    <li
      className={`acq-row acq-task${checked ? ' is-done' : ''}`}
      data-acq-id={task.id}
      data-acq-category={task.category}
      data-acq-type={task.type}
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
        </div>
        {task.subtitle ? <p className="acq-row-sub">{task.subtitle}</p> : null}
        {(task.where || task.cost || task.gate) ? (
          <div className="acq-row-meta">
            {task.where ? <span className="acq-meta-where">{task.where}</span> : null}
            {task.cost ? <span className="acq-meta-cost">{task.cost}</span> : null}
            {task.gate ? <span className="acq-meta-gate">{task.gate}</span> : null}
          </div>
        ) : null}
        {task.sourceSummary.length > 0 ? (
          <div className="acq-row-tags"><SourceChips summary={task.sourceSummary} /></div>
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

  const commitDone = useCallback((next: string[]) => {
    const clean = sanitizeAcquisitionDone(next) ?? [];
    setDone(clean);
    onUpdate?.((b) => setAcquisitionDone(b, clean));
  }, [onUpdate]);

  const toggleTask = useCallback((taskId: string) => {
    const next = done.includes(taskId) ? done.filter((id) => id !== taskId) : [...done, taskId];
    commitDone(next);
  }, [commitDone, done]);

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
  useEffect(() => {
    setSearch('');
    setConfirmReset(false);
  }, [build.id]);

  const doneSet = useMemo(() => new Set(done), [done]);
  const tokens = useMemo(() => search.trim().toLowerCase().split(/\s+/).filter(Boolean), [search]);
  const filteredTasks = useMemo(() => tasks.filter((task) => {
    if (ui.category !== 'all' && task.category !== ui.category) return false;
    if (ui.hideDone && doneSet.has(task.id)) return false;
    if (tokens.length > 0 && !tokens.every((token) => task.searchText.includes(token))) return false;
    return true;
  }), [tasks, ui.category, ui.hideDone, doneSet, tokens]);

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

  const hasActiveFilters = ui.category !== 'all' || ui.hideDone || tokens.length > 0;
  const visibleIds = new Set(filteredTasks.map((task) => task.id));
  const visibleDone = done.filter((id) => visibleIds.has(id)).length;
  const onReset = () => {
    commitDone([]);
    setConfirmReset(false);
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
            <span>{progress.categories.length} categor{progress.categories.length === 1 ? 'y' : 'ies'}</span>
          </div>
        </div>
        <div className="acq-panel-actions">
          <button
            type="button"
            className={`acq-toggle-done${ui.hideDone ? ' is-on' : ''}`}
            aria-pressed={ui.hideDone}
            onClick={() => patchUi({ hideDone: !ui.hideDone })}
          >
            {ui.hideDone ? 'Show done' : 'Hide done'}
          </button>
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
            placeholder="Search items, categories, sources, slots…"
            aria-label="Search acquisition items"
            spellCheck={false}
          />
          {search ? (
            <button type="button" className="acq-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <span className="acq-filter-count" role="status">
          Showing {filteredTasks.length} of {progress.total}{visibleDone > 0 ? ` · ${visibleDone} done` : ''}
        </span>
      </div>

      <div className="acq-filters" role="group" aria-label="Filter acquisition by category">
        <button
          type="button"
          className={`acq-chip${ui.category === 'all' ? ' is-active' : ''}`}
          aria-pressed={ui.category === 'all'}
          onClick={() => patchUi({ category: 'all' })}
        >
          All <span className="acq-chip-count">{progress.total}</span>
        </button>
        {progress.categories.map((cat) => (
          <button
            key={cat.category}
            type="button"
            className={`acq-chip${ui.category === cat.category ? ' is-active' : ''}`}
            aria-pressed={ui.category === cat.category}
            onClick={() => patchUi({ category: cat.category })}
          >
            {cat.label} <span className="acq-chip-count">{cat.done}/{cat.total}</span>
          </button>
        ))}
      </div>

      <div className="acq-view">
        {filteredTasks.length === 0 ? (
          <div className="acq-no-matches">
            {ui.hideDone && done.length > 0 && progress.done === progress.total ? (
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
                  patchUi({ category: 'all', hideDone: false });
                }}
              >
                Clear search &amp; filters
              </button>
            ) : null}
          </div>
        ) : (
          progress.categories.map((cat) => {
            const catTasks = filteredTasks.filter((task) => task.category === cat.category);
            if (catTasks.length === 0) return null;
            const headingId = `acq-cat-${cat.category}`;
            return (
              <section className="acq-cat" key={cat.category} aria-labelledby={headingId}>
                <header className="acq-cat-head">
                  <h3 id={headingId}>{cat.label}</h3>
                  <span className="acq-cat-count">{cat.done}/{cat.total} done</span>
                </header>
                <ul className="acq-list">
                  {catTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      checked={doneSet.has(task.id)}
                      onToggle={toggleTask}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}

        {progress.phases.length > 0 ? (
          <details className="acq-route-summary">
            <summary className="acq-details-summary">
              Route summary by phase ({progress.done}/{progress.total})
            </summary>
            <div className="acq-details-body">
              <p className="acq-route-note">
                Generated from this same checklist and ticks — there is no separate route progress.
              </p>
              <ul className="acq-route-list">
                {progress.phases.map((phase) => (
                  <li key={phase.phase} className="acq-route-row">
                    <span className="acq-phase-band">{phase.band}</span>
                    <span className="acq-route-title">{phase.title}</span>
                    <span className="acq-route-count">{phase.done}/{phase.total} · {phase.pct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ) : null}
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
