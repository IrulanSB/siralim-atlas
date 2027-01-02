/**
 * Farm board — default Acquisition view (source-first).
 *
 * Slim summary strip + left sidebar (route stages filter, build budget, category bars),
 * Source routes board grouped from claim kinds/locations (route bulk Mark done / Clear,
 * Show done toggle, richer rows) and the full-width full-build Shopping list card.
 */
import { useMemo, useState, type RefObject } from 'react';
import { Check, Printer, Search, X, Copy } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { InfoTip } from '../../components/InfoTip';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import type { BuildGuide } from '../../lib/guide';
import {
  type AcquisitionSourceCounts,
  type AcquisitionTask,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import type {
  AcquisitionRoute,
  AcquisitionRouteId,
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
  CopyMenu,
  ProgressRing,
  ResetControl,
  type AcquisitionCopyKind,
} from './AcquisitionParts';
import {
  BudgetTotals,
  ByCategoryCard,
  PlaybookLink,
  ShoppingFullCard,
} from './AcquisitionCards';

export interface FarmBoardViewProps {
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
  activePhaseId: AcquisitionTask['phase'] | null;
  search: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  onPatchUi: (patch: Partial<AcquisitionUiState>) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
  onToggleTask: (id: string) => void;
  onRouteBulk: (route: AcquisitionRoute, checked: boolean) => void;
  onCopy: (kind: AcquisitionCopyKind) => void;
  confirmReset: boolean;
  onAskReset: () => void;
  onCancelReset: () => void;
  onConfirmReset: () => void;
}

export function FarmBoardView({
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
  onRouteBulk,
  onCopy,
  confirmReset,
  onAskReset,
  onCancelReset,
  onConfirmReset,
}: FarmBoardViewProps) {
  const [showDoneRoutes, setShowDoneRoutes] = useState<Set<AcquisitionRouteId>>(() => new Set());
  const missingCount = tasks.length - progress.done;
  const routesWithMissing = routes.filter((route) => !route.complete);
  const completeRoutes = routes.filter((route) => route.complete);
  const completePhases = progress.phases.filter((phase) => phase.done === phase.total).length;
  const totalShopLines = guide.shopping.reduce((sum, group) => sum + group.items.length, 0);
  const allDone = progress.total > 0 && progress.done === progress.total;

  const filteredIds = useMemo(() => new Set(filteredTasks.map((task) => task.id)), [filteredTasks]);

  const toggleShowDone = (routeId: AcquisitionRouteId) => {
    setShowDoneRoutes((prev) => {
      const next = new Set(prev);
      if (next.has(routeId)) next.delete(routeId);
      else next.add(routeId);
      return next;
    });
  };

  const visibleRoutes = routes.filter((route) => route.tasks.some((task) => filteredIds.has(task.id)));
  const menu = useContextMenu();
  const routeCtx = useContextMenuDelegation(menu, (target, container) => {
    if (target.closest('.acq-task')) return null;
    if (target.closest('input,textarea,select,label')) return null;
    const card = target.closest<HTMLElement>('[data-acq-route-card]');
    if (!card || !container.contains(card)) return null;
    const route = routes.find((item) => item.id === card.dataset.acqRouteCard);
    if (!route) return null;
    const missing = route.tasks.filter((task) => !doneSet.has(task.id));
    return {
      label: `Route actions: ${route.label}`,
      anchor: card,
      items: [
        menuItem('route-mark-done', 'Mark route done', () => onRouteBulk(route, true), { disabled: route.missingCount === 0 }),
        menuItem('route-clear', 'Clear route', () => onRouteBulk(route, false), { disabled: route.doneCount === 0 }),
        menuSeparator('route-sep-1'),
        menuItem('route-copy-name', 'Copy route name', () => { void copyTextToClipboard(route.label); }),
        menuItem('route-copy-missing', 'Copy missing items in route', () => {
          void copyTextToClipboard(missing.map((task) => task.title).join('\n'));
        }, { disabled: missing.length === 0 }),
      ],
    };
  });

  return (
    <div className="acq-farm">
      <section className="acq-panel-head acq-summary" aria-label="Acquisition summary">
        <div
          className="acq-ring acq-ring-sm"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          aria-label={`Acquisition checklist progress: ${progress.done} of ${progress.total} done`}
        >
          <ProgressRing pct={progress.pct} size={72} stroke={6} />
          <div className="acq-ring-c">
            <span className="acq-progress-pct">{progress.pct}%</span>
            <span className="acq-progress-count"><strong>{progress.done}</strong>/{progress.total} done</span>
          </div>
        </div>
        <div className="acq-summary-main">
          <div className="acq-summary-title">
            <strong>Farm run board</strong>
            <span className="acq-chip acq-chip-gold">{missingCount} missing · {routesWithMissing.length} routes</span>
            {remainingCounts.unknown > 0 ? <span className="acq-chip">{remainingCounts.unknown} no-source left</span> : null}
            <InfoTip
              placement="bottom"
              label="About the farm board"
              title="Farm board (source-first default)"
              content={(
                <>
                  <p>The same unified checklist, grouped by the recorded source route instead of route phase. Switch to Route command for the phase-first view with Next up.</p>
                  <p>Grouping only re-buckets tasks for display; task ids and Build.acquisitionDone ticks are unchanged.</p>
                </>
              )}
            />
          </div>
          <div className="acq-summary-stats">
            <span className="acq-chip">Saved with this build</span>
            <span className="acq-chip">Snapshot {data.meta.snapshot}</span>
            <span className="acq-chip">{completePhases}/{progress.phases.length} phases done</span>
            <span className="acq-chip acq-chip-wrap">
              Remaining: Game {remainingCounts.game} · Wiki {remainingCounts.wiki} · Game + Wiki {remainingCounts.both}{remainingCounts.unknown > 0 ? ` · No source recorded ${remainingCounts.unknown}` : ''}
            </span>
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
        <div className="acq-summary-actions">
          <CopyMenu
            missingCount={missingCount}
            shoppingLines={totalShopLines}
            routeCount={routesWithMissing.length}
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
          <ResetControl
            doneCount={progress.done}
            confirming={confirmReset}
            onAsk={onAskReset}
            onCancel={onCancelReset}
            onConfirm={onConfirmReset}
          />
        </div>
      </section>

      <div className="acq-board-cols">
        <aside className="acq-farm-side" aria-label="Route stages, budget and categories">
          <section className="acq-card" aria-label="Route stages">
            <div className="acq-card-head">
              <span className="acq-card-ico" aria-hidden="true"><LayersGlyph /></span>
              <h2 className="acq-card-title">Route stages</h2>
              <span className="acq-card-note">{progress.phases.length} phases</span>
            </div>
            <div className="acq-stage-list">
              {progress.phases.map((phase, i) => {
                const complete = phase.total > 0 && phase.done === phase.total;
                const current = activePhaseId === phase.phase;
                const selected = ui.stage === phase.phase;
                return (
                  <button
                    key={phase.phase}
                    type="button"
                    className={`acq-stage-row${complete ? ' is-done' : ''}${current ? ' is-current' : ''}${selected ? ' is-active' : ''}`}
                    data-stage-filter={phase.phase}
                    aria-pressed={selected}
                    aria-label={`Filter board to ${phase.band} ${phase.title}: ${phase.done} of ${phase.total} done`}
                    onClick={() => onPatchUi({ stage: selected ? 'all' : phase.phase })}
                  >
                    <span className="acq-stage-node" aria-hidden="true">{complete ? <Check size={12} /> : String(i + 1)}</span>
                    <span className="acq-stage-main">
                      <span className="acq-stage-name">
                        <span className="acq-stage-band">{phase.band}</span>
                        <span className="acq-stage-title">{phase.title}</span>
                      </span>
                      <span className={`acq-bar${complete ? ' is-done' : ''}`} aria-hidden="true">
                        <i style={{ width: `${phase.pct}%` }} />
                      </span>
                    </span>
                    <span className="acq-cat-count"><b>{phase.done}</b>/{phase.total}</span>
                  </button>
                );
              })}
            </div>
            <p className="acq-card-sub">
              <button
                type="button"
                className="acq-link-btn"
                data-stage-all=""
                onClick={() => onPatchUi({ stage: 'all' })}
              >
                Show all phases
              </button>
              {' '}· click a phase to filter the board cards.
            </p>
          </section>

          <section className="acq-card" aria-label="Build budget">
            <div className="acq-card-head">
              <span className="acq-card-ico" aria-hidden="true"><CoinsGlyph /></span>
              <h2 className="acq-card-title">Build budget</h2>
              <span className="acq-card-note">full build</span>
              <InfoTip
                placement="top"
                label="About the build budget"
                title="Build budget"
                content="Totals come from the same guide aggregation as the Playbook shopping list and are not reduced by ticks."
              />
            </div>
            <BudgetTotals totals={guide.totals} />
            <p className="acq-card-sub">Full build — not tick-adjusted.</p>
          </section>

          <ByCategoryCard categories={progress.categories} />
        </aside>

        <div className="acq-farm-main">
          <div className="acq-board-head">
            <div className="acq-board-head-top">
              <h2 className="acq-board-title">Source routes</h2>
              <span className="acq-board-sub">
                {missingCount} missing across {routesWithMissing.length} route{routesWithMissing.length === 1 ? '' : 's'} · {completeRoutes.length} complete route{completeRoutes.length === 1 ? '' : 's'} shown last
              </span>
            </div>
            <div className="acq-board-tools">
              <div className="acq-search" role="search">
                <Search size={13} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search routes, items, sources…  ( / )"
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
              <span className="acq-count" data-acq-result="">
                Showing {filteredTasks.length} of {tasks.length} items
              </span>
              {hasActiveFilters ? (
                <button type="button" className="acq-chip acq-clear-filters" onClick={onClearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>
            <div className="acq-subfilters acq-board-subfilters">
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
              {ui.stage !== 'all' ? (
                <span className="acq-chip">Stage: {activeStageLabel(ui.stage)}</span>
              ) : null}
              {ui.route !== 'all' ? (
                <span className="acq-chip">Route: {routes.find((route) => route.id === ui.route)?.label ?? ui.route}</span>
              ) : null}
            </div>
          </div>

          {allDone ? (
            <section className="acq-nextup acq-caught-up acq-complete-card" role="status" aria-label="All caught up">
              <div className="acq-nextup-top">
                <span className="acq-kicker">Route complete</span>
              </div>
              <strong className="acq-nextup-title">All caught up</strong>
              <p className="acq-nextup-line">Every one of {progress.total} acquisition item{progress.total === 1 ? '' : 's'} is ticked off.</p>
            </section>
          ) : null}

          {filteredTasks.length === 0 ? (
            <div className="acq-no-matches">
              {allDone && ui.state === 'missing' ? (
                <p className="acq-all-done">All acquisition items are checked off.</p>
              ) : (
                <p className="acq-all-done">No acquisition items match these filters.</p>
              )}
              {hasActiveFilters ? (
                <button type="button" className="acq-clear-filters acq-clear-btn" onClick={onClearFilters}>
                  Clear search &amp; filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="acq-board-grid" {...routeCtx}>
              {visibleRoutes.map((route) => {
                const routeFiltered = route.tasks.filter((task) => filteredIds.has(task.id));
                if (routeFiltered.length === 0) return null;
                const missingRows = routeFiltered.filter((task) => !doneSet.has(task.id));
                const doneRows = routeFiltered.filter((task) => doneSet.has(task.id));
                const showDone = ui.state === 'done' || showDoneRoutes.has(route.id);
                const toggleExpanded = showDone || doneRows.length === 0;
                const headingId = `acq-route-h-${route.id}`;
                return (
                  <section
                    key={route.id}
                    id={`acq-route-${route.id}`}
                    className={`acq-route-card${route.isUnknown ? ' is-unknown' : ''}${route.complete ? ' is-complete' : ''}`}
                    data-acq-route-card={route.id}
                    data-bucket-card={route.id}
                    tabIndex={0}
                    aria-labelledby={headingId}
                  >
                    <header className="acq-route-card-head">
                      <span className="acq-route-glyph" aria-hidden="true">{route.glyph}</span>
                      <div className="acq-route-card-title">
                        <h3 id={headingId}>{route.label}</h3>
                        <p>{route.sub} · {route.doneCount}/{route.allTotal} done</p>
                      </div>
                      <div className="acq-route-card-right">
                        <span className={`acq-route-card-count${route.complete ? ' is-clear' : ''}`}>
                          {route.complete ? 'Complete' : `${route.missingCount} left`}
                        </span>
                      </div>
                    </header>
                    <div className="acq-route-card-progress">
                      <span className={`acq-bar${route.complete ? ' is-done' : ''}`} aria-hidden="true">
                        <i style={{ width: `${route.pct}%` }} />
                      </span>
                      <div className="acq-route-card-actions">
                        <button
                          type="button"
                          className="acq-bulk-btn acq-bulk-done"
                          data-acq-route-bulk="done"
                          data-acq-route-bulk-id={route.id}
                          onClick={() => onRouteBulk(route, true)}
                          disabled={route.missingCount === 0}
                          aria-label={`Mark route done: ${route.label}`}
                        >
                          Mark route done
                        </button>
                        <button
                          type="button"
                          className="acq-bulk-btn acq-bulk-clear"
                          data-acq-route-bulk="clear"
                          data-acq-route-bulk-id={route.id}
                          onClick={() => onRouteBulk(route, false)}
                          disabled={route.doneCount === 0}
                          aria-label={`Clear route: ${route.label}`}
                        >
                          Clear
                        </button>
                        {route.doneCount > 0 && ui.state !== 'done' ? (
                          <button
                            type="button"
                            className="acq-link-btn acq-done-toggle"
                            data-acq-route-show-done={route.id}
                            aria-expanded={showDone}
                            aria-label={`${showDone ? 'Hide' : 'Show'} done items in ${route.label}`}
                            onClick={() => toggleShowDone(route.id)}
                          >
                            {showDone ? `Hide done (${route.doneCount})` : `Show done (${route.doneCount})`}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {route.isUnknown ? (
                      <div className="acq-unknown-card-bar">
                        <p className="acq-card-sub">
                          No sources recorded — track manually. These tasks stay explicit and never gain invented sources.
                        </p>
                        <button type="button" className="acq-extra-btn" data-acq-copy-direct="unknown" onClick={() => onCopy('unknown')}>
                          <Copy size={12} aria-hidden="true" /> Copy no-source list
                        </button>
                      </div>
                    ) : null}
                    <ul className="acq-list" id={`acq-route-body-${route.id}`}>
                      {missingRows.map((task) => (
                        <AcqTaskRow
                          key={task.id}
                          task={task}
                          checked={false}
                          isNext={nextUp?.id === task.id}
                          onToggle={onToggleTask}
                          data={data}
                          index={index}
                        />
                      ))}
                      {route.complete && ui.state !== 'done' && !toggleExpanded ? (
                        <li className="acq-route-empty">
                          Route complete — all {route.allTotal} item{route.allTotal === 1 ? '' : 's'} ticked.
                        </li>
                      ) : null}
                      {doneRows.map((task) => (
                        <AcqTaskRow
                          key={task.id}
                          task={task}
                          checked
                          isNext={false}
                          onToggle={onToggleTask}
                          data={data}
                          index={index}
                          hidden={!showDone}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ShoppingFullCard guide={guide} buildId={build.id} onCopy={onCopy} />

      <p className="acq-footnote">
        Per-build checklist · ticks save with this build, cloud sync, share codes, backups and shared builds.
        {' '}Snapshot {data.meta.snapshot}. Farm routes group tasks by recorded source claims; task ids and ticks are unchanged.
      </p>
      {menu.menu}
    </div>
  );
}

function activeStageLabel(stage: AcquisitionUiState['stage']): string {
  if (stage === 'all') return 'All';
  const meta = ACQUISITION_STAGE_LABELS[stage];
  return meta ?? stage;
}

const ACQUISITION_STAGE_LABELS: Record<string, string> = {
  unlock: 'Unlock & perks',
  story: 'Story opening',
  campaign: 'Campaign',
  poststory: 'Post-story',
  gate: 'Gate of the Gods',
  guilds: 'Guilds & Anointments',
  ascension: 'Ascension',
};

function LayersGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" />
    </svg>
  );
}

function CoinsGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6" /><path d="M18.09 10.37A6 6 0 1 1 10.34 18" /><path d="M7 6h1v4" /><path d="m16.71 13.88.7.71-2.82 2.82" />
    </svg>
  );
}
