/**
 * Route command — phase-first Acquisition view (also reachable via view toggle).
 *
 * Progress dashboard (donut, 7-phase route map, KPI tiles, source mix), Next up spotlight
 * (still `nextAcquisitionTask` = first missing in canonical route order) + next-3 queue,
 * collapsible phase checklist with per-phase bulk Mark done/Clear + exact Undo, a
 * no-source group, and a right rail (Shopping & budget, Where to find filter, By category,
 * Sources). Phase collapse choices persist per build in `atlas.acquisition.ui.<id>.v1`.
 */
import { useMemo, type RefObject } from 'react';
import {
  Check, ChevronDown, Copy, ExternalLink, LockKeyhole, MapPin, Printer, Search, Target, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import type { BuildGuide, GuidePhaseId } from '../../lib/guide';
import { GUIDE_PHASES } from '../../lib/guide';
import { InfoTip } from '../../components/InfoTip';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, useContextMenuTrigger,
  type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  ACQUISITION_CATEGORY_LABELS,
  acquisitionTaskSource,
  acquisitionTaskSourceLines,
  isAcquisitionUnknownSourceTask,
  type AcquisitionSourceCounts,
  type AcquisitionTask,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import {
  ACQUISITION_SORT_OPTIONS,
  acquisitionTaskVisual,
  sortAcquisitionTasks,
  type AcquisitionRoute,
  type AcquisitionSort,
} from '../../lib/acquisitionRoutes';
import {
  ACQUISITION_SOURCE_FILTERS,
  ACQUISITION_STATE_FILTERS,
  type AcquisitionSourceFilter,
  type AcquisitionStateFilter,
  type AcquisitionUiState,
} from './acquisitionUi';
import {
  AcqTaskRow,
  AcqTile,
  CopyMenu,
  ProgressRing,
  ResetControl,
  SourceMix,
  TaskSourceChip,
  acqAssetUrl,
  type AcquisitionCopyKind,
} from './AcquisitionParts';
import {
  ByCategoryCard,
  PlaybookLink,
  ShoppingBudgetRailCard,
  SourcesCard,
  WhereToFindCard,
} from './AcquisitionCards';

export interface RouteCommandViewProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  tasks: AcquisitionTask[];
  doneSet: Set<string>;
  progress: AcquisitionTaskProgress;
  filteredTasks: AcquisitionTask[];
  nextUp: AcquisitionTask | null;
  guide: Pick<BuildGuide, 'shopping' | 'totals'>;
  routes: AcquisitionRoute[];
  sourceCounts: AcquisitionSourceCounts;
  remainingCounts: AcquisitionSourceCounts;
  stateCounts: Record<AcquisitionStateFilter, number>;
  ui: AcquisitionUiState;
  activePhaseId: GuidePhaseId | null;
  search: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  onPatchUi: (patch: Partial<AcquisitionUiState>) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
  onToggleTask: (id: string) => void;
  onPhaseBulk: (phase: AcquisitionPhaseProgress, checked: boolean) => void;
  onCopy: (kind: AcquisitionCopyKind) => void;
  onJumpTask: (task: AcquisitionTask) => void;
  onJumpPhase: (phase: GuidePhaseId) => void;
  confirmReset: boolean;
  onAskReset: () => void;
  onCancelReset: () => void;
  onConfirmReset: () => void;
}

type AcquisitionPhaseProgress = AcquisitionTaskProgress['phases'][number];

export function RouteCommandView({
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
  onSearchChange,
  onClearSearch,
  onPatchUi,
  onClearFilters,
  hasActiveFilters,
  onToggleTask,
  onPhaseBulk,
  onCopy,
  onJumpTask,
  onJumpPhase,
  confirmReset,
  onAskReset,
  onCancelReset,
  onConfirmReset,
}: RouteCommandViewProps) {
  const missingCount = tasks.length - progress.done;
  const completePhases = progress.phases.filter((phase) => phase.done === phase.total).length;
  const activePhase = progress.phases.find((phase) => phase.phase === activePhaseId) ?? null;
  const totalShopLines = guide.shopping.reduce((sum, group) => sum + group.items.length, 0);
  const unknownMissing = tasks.filter((task) => isAcquisitionUnknownSourceTask(task) && !doneSet.has(task.id)).length;
  const allDone = progress.total > 0 && progress.done === progress.total;
  const nextVisual = nextUp ? acquisitionTaskVisual(nextUp, data, index) : null;
  const nextPhase = nextUp ? progress.phases.find((phase) => phase.phase === nextUp.phase) ?? null : null;
  const sourceLines = nextUp ? acquisitionTaskSourceLines(nextUp, 2) : [];

  const missingQueue = useMemo(() => tasks.filter((task) => !doneSet.has(task.id)).slice(1, 4), [tasks, doneSet]);
  const phaseMetaById = useMemo(() => new Map(GUIDE_PHASES.map((phase) => [phase.id, phase])), []);

  const unknownVisible = useMemo(
    () => filteredTasks.filter((task) => isAcquisitionUnknownSourceTask(task)),
    [filteredTasks],
  );
  const filtersActive = hasActiveFilters;

  const nextMenu = useContextMenu();
  const nextTrigger = useContextMenuTrigger(nextMenu, () => {
    if (!nextUp) return [];
    const items: ContextMenuEntry[] = [
      menuItem('next-done', 'Mark done', () => onToggleTask(nextUp.id)),
      menuItem('next-show', 'Show in list', () => onJumpTask(nextUp)),
      menuItem('next-copy', 'Copy item name', () => { void copyTextToClipboard(nextUp.title); }),
    ];
    if (nextVisual?.codexUrl) {
      items.push(menuItem('next-codex', 'Open in Codex', () => {
        window.location.hash = nextVisual.codexUrl as string;
      }));
    }
    return items;
  });

  const queueMenu = useContextMenu();
  const queueCtx = useContextMenuDelegation(queueMenu, (target) => {
    const btn = target.closest<HTMLElement>('[data-acq-queue-task]');
    if (!btn) return null;
    const task = tasks.find((item) => item.id === btn.dataset.acqQueueTask);
    if (!task) return null;
    return {
      label: `Queue actions: ${task.title}`,
      anchor: btn,
      items: [
        menuItem('queue-jump', 'Jump to task', () => onJumpTask(task)),
        menuItem('queue-done', 'Mark done', () => onToggleTask(task.id)),
        menuItem('queue-copy', 'Copy item name', () => { void copyTextToClipboard(task.title); }),
      ],
    };
  });

  const mapMenu = useContextMenu();
  const mapCtx = useContextMenuDelegation(mapMenu, (target) => {
    const node = target.closest<HTMLElement>('[data-acq-route-node]');
    const phase = node ? progress.phases.find((item) => item.phase === node.dataset.acqRouteNode) : null;
    if (!phase) return null;
    return {
      label: `Phase actions: ${phase.title}`,
      anchor: node,
      items: [
        menuItem('phase-jump', 'Jump to phase', () => onJumpPhase(phase.phase)),
        menuItem('phase-mark-done', 'Mark phase done', () => onPhaseBulk(phase, true), { disabled: phase.done >= phase.total }),
        menuItem('phase-clear', 'Clear phase', () => onPhaseBulk(phase, false), { disabled: phase.done === 0 }),
        menuSeparator('phase-sep'),
        menuItem('phase-copy-name', 'Copy phase name', () => { void copyTextToClipboard(`${phase.band} · ${phase.title}`); }),
      ],
    };
  });

  const phaseMenu = useContextMenu();
  const phaseCtx = useContextMenuDelegation(phaseMenu, (target) => {
    if (target.closest('.acq-task')) return null;
    if (target.closest('input,textarea,select,label')) return null;
    const section = target.closest<HTMLElement>('[data-acq-phase-section]');
    if (section) {
      const phase = progress.phases.find((item) => item.phase === section.dataset.acqPhaseSection);
      if (!phase) return null;
      return {
        label: `Phase actions: ${phase.title}`,
        anchor: section,
        items: [
          menuItem('phase-section-done', 'Mark phase done', () => onPhaseBulk(phase, true), { disabled: phase.done >= phase.total }),
          menuItem('phase-section-clear', 'Clear phase', () => onPhaseBulk(phase, false), { disabled: phase.done === 0 }),
          menuSeparator('phase-section-sep'),
          menuItem('phase-section-copy', 'Copy phase name', () => { void copyTextToClipboard(`${phase.band} · ${phase.title}`); }),
        ],
      };
    }
    const group = target.closest<HTMLElement>('[data-acq-unknown-group]');
    if (group) {
      return {
        label: 'No-source items',
        anchor: group,
        items: [
          menuItem('nosource-copy-list', 'Copy no-source list', () => onCopy('unknown')),
        ],
      };
    }
    return null;
  });

  const toggleCollapse = (phaseId: GuidePhaseId, defaultCollapsed: boolean) => {
    const current = ui.phaseCollapsed[phaseId] ?? defaultCollapsed;
    onPatchUi({ phaseCollapsed: { ...ui.phaseCollapsed, [phaseId]: !current } });
  };

  return (
    <div className="acq-route">
      <section className="acq-dash" aria-label="Acquisition progress overview">
        <div className="acq-ring acq-ring-lg">
          <ProgressRing pct={progress.pct} size={136} stroke={10} />
          <div className="acq-ring-c">
            <span className="acq-ring-pct">{progress.pct}%</span>
            <span className="acq-ring-lbl"><b>{progress.done}</b> / {progress.total} done</span>
          </div>
        </div>
        <div className="acq-routed">
          <div className="acq-routed-head">
            <span className="acq-kicker">Route map</span>
            <span className="acq-routed-sub">
              {completePhases} of {progress.phases.length} phases done · next: {activePhase ? activePhase.title : 'complete'}
            </span>
            <InfoTip
              placement="bottom"
              label="About the route map"
              title="Route phases"
              content={(
                <>
                  <p>Items are grouped by the snapshot route: Start → Story → Campaign → Post-story → Gate of the Gods → Guilds &amp; Anointments → Ascension.</p>
                  <p>Phase order and counts come straight from the acquisition task model; ticking a phase never reorders items.</p>
                </>
              )}
            />
          </div>
          <div className="acq-rnodes" {...mapCtx}>
            {progress.phases.map((phase) => {
              const complete = phase.total > 0 && phase.done === phase.total;
              const active = activePhaseId === phase.phase;
              return (
                <button
                  key={phase.phase}
                  type="button"
                  className={`acq-rnode${complete ? ' is-done' : ''}${active ? ' is-active' : ''}`}
                  data-acq-route-node={phase.phase}
                  aria-label={`${phase.band} ${phase.title}: ${phase.done} of ${phase.total} done`}
                  onClick={() => onJumpPhase(phase.phase)}
                >
                  <span className="acq-rnode-band">{phase.band}</span>
                  <span className="acq-rnode-title">{phase.title}</span>
                  <span className="acq-rnode-foot">
                    <span className="acq-rnode-count"><b>{phase.done}</b>/{phase.total}</span>
                    {complete ? <Check size={12} aria-hidden="true" /> : null}
                  </span>
                  <span className={`acq-bar${complete ? ' is-done' : ''}`} aria-hidden="true">
                    <i style={{ width: `${phase.pct}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="acq-kpis">
          <div className="acq-kpi-row">
            <div className="acq-kpi">
              <div className="acq-kpi-n">{missingCount}</div>
              <div className="acq-kpi-l">left to farm</div>
            </div>
            {remainingCounts.unknown > 0 ? (
              <div className="acq-kpi">
                <div className="acq-kpi-n is-warn">{remainingCounts.unknown}</div>
                <div className="acq-kpi-l">no-source left</div>
              </div>
            ) : null}
            <div className="acq-kpi">
              <div className="acq-kpi-n">{completePhases}/{progress.phases.length}</div>
              <div className="acq-kpi-l">phases done</div>
            </div>
          </div>
          <SourceMix counts={sourceCounts} total={tasks.length} showAllLabel={false} />
        </div>
      </section>

      {nextUp && nextVisual ? (
        <section className="acq-nextup acq-spot" aria-label="Next up" data-acq-nextup={nextUp.id} tabIndex={0} {...nextTrigger}>
          <div className="acq-spot-tile">
            <AcqTile visual={nextVisual} size="lg" />
          </div>
          <div className="acq-spot-main">
            <div className="acq-nextup-top">
              <span className="acq-kicker">Next up</span>
              {nextPhase ? <span className="acq-chip acq-chip-gold">{nextPhase.band} · {nextPhase.title}</span> : null}
              <span className="acq-nextup-cat">{ACQUISITION_CATEGORY_LABELS[nextUp.category]}</span>
              {nextUp.uses[0] ? <span className="acq-spot-why">{nextUp.uses[0]}</span> : null}
            </div>
            <div className="acq-nextup-main">
              <strong className="acq-nextup-title">{nextUp.title}</strong>
              {nextUp.qty ? <span className="acq-qty">{nextUp.qty}</span> : null}
              <TaskSourceChip task={nextUp} />
              <span className="acq-claim-count">
                {acquisitionTaskSource(nextUp).claimCount} claim{acquisitionTaskSource(nextUp).claimCount === 1 ? '' : 's'}
              </span>
            </div>
            {!acquisitionTaskSource(nextUp).hasClaims ? (
              <p className="acq-nextup-line is-unknown">No sources recorded — track manually</p>
            ) : null}
            {nextUp.subtitle ? <p className="acq-nextup-sub">{nextUp.subtitle}</p> : null}
            <div className="acq-spot-lines">
              {sourceLines.map((line) => (
                <p className="acq-nextup-line" key={line}>
                  <MapPin size={11} aria-hidden="true" />
                  <span>{line}</span>
                </p>
              ))}
              {nextUp.gate ? (
                <p className="acq-nextup-line">
                  <LockKeyhole size={11} aria-hidden="true" />
                  <span>{nextUp.gate}</span>
                </p>
              ) : null}
            </div>
          </div>
          <div className="acq-spot-actions">
            <button
              type="button"
              className="acq-extra-btn acq-nextup-done"
              data-acq-nextup-done=""
              onClick={() => onToggleTask(nextUp.id)}
            >
              <Check size={13} aria-hidden="true" /> Mark done
            </button>
            <button
              type="button"
              className="acq-extra-btn"
              data-acq-jump-task={nextUp.id}
              onClick={() => onJumpTask(nextUp)}
            >
              <Target size={13} aria-hidden="true" /> Show in list
            </button>
            {nextVisual.codexUrl ? (
              <a
                className="acq-extra-link"
                href={nextVisual.codexUrl}
                data-acq-nextup-codex=""
                aria-label={`Open ${nextUp.title} in Codex`}
              >
                <ExternalLink size={12} aria-hidden="true" /> Open in Codex
              </a>
            ) : null}
          </div>
        </section>
      ) : allDone ? (
        <section className="acq-nextup acq-caught-up acq-complete-card" role="status" aria-label="All caught up">
          <div className="acq-complete-seal" aria-hidden="true"><ProgressRing pct={100} size={48} stroke={5} /></div>
          <div className="acq-complete-main">
            <div className="acq-nextup-top">
              <span className="acq-kicker">Route complete</span>
            </div>
            <strong className="acq-nextup-title">All caught up</strong>
            <p className="acq-nextup-line">Every one of {progress.total} acquisition item{progress.total === 1 ? '' : 's'} is ticked off.</p>
          </div>
        </section>
      ) : null}

      {missingQueue.length > 0 ? (
        <div className="acq-queue" aria-label="Then next in route order" {...queueCtx}>
          <span className="acq-queue-k">Then in route order</span>
          {missingQueue.map((task) => {
            const visual = acquisitionTaskVisual(task, data, index);
            const meta = phaseMetaById.get(task.phase);
            return (
              <button
                key={task.id}
                type="button"
                className="acq-queue-item"
                data-acq-queue-task={task.id}
                aria-label={`Jump to ${task.title}`}
                onClick={() => onJumpTask(task)}
              >
                <span className="acq-q-ico" aria-hidden="true">
                  {visual.image ? <img src={acqAssetUrl(visual.image)} width={18} height={18} alt="" loading="lazy" decoding="async" /> : visual.glyph}
                </span>
                <span className="acq-q-name">{task.title}</span>
                {task.qty ? <span className="acq-q-qty">{task.qty}</span> : null}
                {meta ? <span className="acq-q-band">{meta.band}</span> : null}
              </button>
            );
          })}
          <InfoTip
            placement="top"
            label="About the queue"
            title="Up next queue"
            content="Next up stays the first missing item in phase-first route order. The queue previews the next three missing items without changing that rule."
          />
        </div>
      ) : null}

      <div className="acq-cols">
        <div className="acq-main">
          <section className="acq-panel-head acq-check-head" aria-label="Checklist summary">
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
                {sourceCounts.unknown > 0 ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{sourceCounts.unknown} no-source</span>
                  </>
                ) : null}
              </div>
            </div>
            <div className="acq-panel-actions">
              <ResetControl
                doneCount={progress.done}
                confirming={confirmReset}
                onAsk={onAskReset}
                onCancel={onCancelReset}
                onConfirm={onConfirmReset}
              />
            </div>
          </section>

          <div className="acq-toolbar">
            <div className="acq-search" role="search">
              <Search size={13} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search items, sources, locations…  ( / )"
                aria-label="Search acquisition items"
                spellCheck={false}
              />
              {search ? (
                <button type="button" className="acq-search-clear" onClick={onClearSearch} aria-label="Clear search">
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
                  onClick={() => onPatchUi({ state: filter.id })}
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
              onChange={(e) => onPatchUi({ category: e.target.value as AcquisitionUiState['category'] })}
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
              onChange={(e) => onPatchUi({ source: e.target.value as AcquisitionSourceFilter })}
            >
              {ACQUISITION_SOURCE_FILTERS.map((filter) => (
                <option key={filter.id} value={filter.id}>
                  {filter.id === 'all'
                    ? filter.label
                    : `${filter.label} (${sourceCounts[filter.id]})`}
                </option>
              ))}
            </select>
            <select
              className="acq-select acq-sort-select"
              aria-label="Sort acquisition items within phase"
              value={ui.sort}
              onChange={(e) => onPatchUi({ sort: e.target.value as AcquisitionSort })}
            >
              {ACQUISITION_SORT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  Sort: {option.label}
                </option>
              ))}
            </select>
            <span className="acq-count" data-acq-result="">
              Showing {filteredTasks.length} of {tasks.length} items
            </span>
            {filtersActive && filteredTasks.length > 0 ? (
              <button type="button" className="acq-chip acq-clear-filters" onClick={onClearFilters}>
                Clear filters
              </button>
            ) : null}
            <div className="acq-extras">
              <CopyMenu
                missingCount={missingCount}
                shoppingLines={totalShopLines}
                routeCount={routes.filter((route) => !route.complete).length}
                unknownMissing={remainingCounts.unknown}
                onCopy={onCopy}
              />
              <PlaybookLink buildId={build.id} />
              <Link
                to={`/build/${encodeURIComponent(build.id)}/playbook`}
                className="acq-extra-btn acq-print-btn"
                data-acq-print=""
                aria-label="Print checklist via Playbook"
              >
                <Printer size={12} aria-hidden="true" /> Print
              </Link>
            </div>
          </div>

          <div className="acq-view" {...phaseCtx}>
            {filteredTasks.length === 0 ? (
              <div className="acq-no-matches">
                {allDone && ui.state === 'missing' ? (
                  <p className="acq-all-done">All acquisition items are checked off.</p>
                ) : (
                  <p className="acq-all-done">No acquisition items match these filters.</p>
                )}
                {filtersActive ? (
                  <button type="button" className="acq-clear-filters acq-clear-btn" onClick={onClearFilters}>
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
                  const complete = phase.total > 0 && phase.done === phase.total;
                  const active = activePhaseId === phase.phase;
                  const defaultCollapsed = complete || !active;
                  const stored = ui.phaseCollapsed[phase.phase];
                  const collapsed = filtersActive ? false : (stored ?? defaultCollapsed);
                  const visibleSorted = sortAcquisitionTasks(phaseVisible, ui.sort);
                  const headingId = `acq-phase-${phase.phase}`;
                  return (
                    <section
                      className={`acq-phase${complete ? ' is-complete' : ''}`}
                      key={phase.phase}
                      id={`acq-phase-section-${phase.phase}`}
                      aria-labelledby={headingId}
                      data-acq-phase={phase.phase}
                      data-acq-phase-section={phase.phase}
                      tabIndex={0}
                    >
                      <header className={`acq-phase-head${complete ? ' is-complete' : ''}${active ? ' is-active' : ''}`}>
                        <button
                          type="button"
                          className="acq-collapse"
                          aria-expanded={!collapsed}
                          aria-controls={`acq-phase-body-${phase.phase}`}
                          data-acq-phase-collapse={phase.phase}
                          aria-label={`${collapsed ? 'Show' : 'Hide'} ${phase.band} ${phase.title} items`}
                          onClick={() => toggleCollapse(phase.phase, defaultCollapsed)}
                        >
                          <ChevronDown size={14} aria-hidden="true" />
                        </button>
                        <span className="acq-phase-band">{phase.band}</span>
                        <h3 id={headingId}>{phase.title}</h3>
                        <span className="acq-phase-count">{phase.done}/{phase.total}</span>
                        <span className="acq-phase-bar" aria-hidden="true">
                          <i style={{ width: `${phase.pct}%` }} />
                        </span>
                        <span className="acq-phase-state">
                          {complete ? 'Complete' : active ? `Next · ${phaseMissingCount} left` : `${phaseMissingCount} left`}
                        </span>
                        <div className="acq-phase-actions">
                          <button
                            type="button"
                            className="acq-bulk-btn acq-bulk-done"
                            onClick={() => onPhaseBulk(phase, true)}
                            disabled={phaseMissingCount === 0}
                            aria-label={`Mark done: ${phase.title}`}
                          >
                            Mark done
                          </button>
                          <button
                            type="button"
                            className="acq-bulk-btn acq-bulk-clear"
                            onClick={() => onPhaseBulk(phase, false)}
                            disabled={phaseDoneCount === 0}
                            aria-label={`Clear: ${phase.title}`}
                          >
                            Clear
                          </button>
                        </div>
                      </header>
                      <ul
                        className="acq-list"
                        id={`acq-phase-body-${phase.phase}`}
                        hidden={collapsed || undefined}
                      >
                        {visibleSorted.map((task) => (
                          <AcqTaskRow
                            key={task.id}
                            task={task}
                            checked={doneSet.has(task.id)}
                            isNext={nextUp?.id === task.id}
                            onToggle={onToggleTask}
                            data={data}
                            index={index}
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
                    tabIndex={0}
                  >
                    <header className="acq-unknown-head">
                      <span className="acq-unknown-title-row">
                        <h3 id="acq-unknown-heading">No source recorded</h3>
                        <span className="acq-phase-count">
                          {unknownVisible.length} item{unknownVisible.length === 1 ? '' : 's'} · {unknownMissing} left
                        </span>
                      </span>
                      <div className="acq-unknown-bar">
                        <p className="acq-unknown-sub">No sources recorded — track manually</p>
                        <button
                          type="button"
                          className="acq-extra-btn"
                          data-acq-copy-direct="unknown"
                          onClick={() => onCopy('unknown')}
                        >
                          <Copy size={12} aria-hidden="true" /> Copy no-source list
                        </button>
                      </div>
                    </header>
                    <ul className="acq-list">
                      {unknownVisible.map((task) => (
                        <AcqTaskRow
                          key={task.id}
                          task={task}
                          checked={doneSet.has(task.id)}
                          isNext={nextUp?.id === task.id}
                          onToggle={onToggleTask}
                          data={data}
                          index={index}
                        />
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>

        <aside className="acq-rail" aria-label="Budget, farm routes and sources">
          <ShoppingBudgetRailCard guide={guide} buildId={build.id} onCopy={onCopy} />
          <WhereToFindCard
            routes={routes}
            activeRoute={ui.route}
            missingCount={missingCount}
            snapshot={data.meta.snapshot}
            onFilter={(route) => onPatchUi({ route })}
          />
          <ByCategoryCard categories={progress.categories} />
          <SourcesCard
            counts={sourceCounts}
            total={tasks.length}
            remainingCounts={remainingCounts}
            remainingTotal={missingCount}
            unknownMissing={remainingCounts.unknown}
            snapshot={data.meta.snapshot}
            onCopyUnknown={() => onCopy('unknown')}
          />
        </aside>
      </div>

      <p className="acq-footnote">
        Per-build checklist · ticks save with this build, cloud sync, share codes, backups and shared builds.
        {' '}Snapshot {data.meta.snapshot}.
      </p>
      {nextMenu.menu}
      {queueMenu.menu}
      {mapMenu.menu}
      {phaseMenu.menu}
    </div>
  );
}
