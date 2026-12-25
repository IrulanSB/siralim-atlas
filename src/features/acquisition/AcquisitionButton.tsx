/**
 * In-app Acquisition checklist — interactive, non-print companion to the
 * Playbook's Acquisition route + Shopping list.
 *
 * Exports:
 *   <AcquisitionButton ... />  compact trigger + modal (header actions)
 *   <AcquisitionPanel ... />   panel body for a drawer or tabbed bottom panel
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Check, ExternalLink, ListChecks, RotateCcw } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { EVIDENCE_KINDS } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import {
  buildAcquisitionChecklist,
  summarizeAcquisitionProgress,
  type AcquisitionChecklist,
  type AcquisitionClaimView,
  type AcquisitionProgressSummary,
  type AcquisitionShopItemView,
  type AcquisitionSourceSummary,
  type AcquisitionStepView,
} from './acquisitionModel';
import {
  defaultAcquisitionStorage,
  loadAcquisitionProgress,
  resetAcquisitionProgress,
  subscribeAcquisitionProgress,
  toggleAcquisitionKey,
  writeAcquisitionProgress,
  type AcquisitionProgress,
  type StorageLike,
} from './acquisitionStore';
import './acquisition.css';

export type AcquisitionTab = 'route' | 'shopping';

export interface AcquisitionPanelProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** Override storage (tests); omit to use window.localStorage, null to keep ticks in memory only. */
  storage?: StorageLike | null;
  className?: string;
  /** Initial tab; defaults to Route unless the build has no route steps. */
  initialTab?: AcquisitionTab;
  /** Fill a fixed-height host (tabbed bottom panel / drawer) and scroll the list inside it. */
  fill?: boolean;
  /** Called with the reconciled progress whenever ticks load, toggle or reset. */
  onProgressChange?: (progress: AcquisitionProgress) => void;
}

export interface AcquisitionButtonProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  className?: string;
  /** Visible label (default "Acquisition"). */
  label?: string;
  /** "compact" header button or "menu" row for an actions popover. */
  variant?: 'compact' | 'menu';
  /** Optional hook fired before the checklist modal opens (e.g. close a parent actions menu). */
  onOpen?: () => void;
  storage?: StorageLike | null;
}

function useChecklist(build: Build, data: AppData, index: DataIndexes): AcquisitionChecklist {
  return useMemo(() => buildAcquisitionChecklist(build, data, index), [build, data, index]);
}

function useChecklistProgress(
  buildId: string,
  checklist: AcquisitionChecklist,
  storage: StorageLike | null,
  onProgressChange?: (progress: AcquisitionProgress) => void,
): {
  progress: AcquisitionProgress;
  summary: AcquisitionProgressSummary;
  toggle: (kind: keyof AcquisitionProgress, key: string) => void;
  reset: () => void;
} {
  const validity = useMemo(() => ({
    steps: checklist.stepKeys,
    shop: checklist.shopKeys,
    legacyStepMap: checklist.legacyStepMap,
  }), [checklist]);
  const [progress, setProgress] = useState<AcquisitionProgress>(() => loadAcquisitionProgress(
    buildId, validity, checklist.contentHash, storage,
  ).progress);
  const onChangeRef = useRef(onProgressChange);
  onChangeRef.current = onProgressChange;

  useEffect(() => {
    const load = () => loadAcquisitionProgress(buildId, validity, checklist.contentHash, storage).progress;
    const loaded = load();
    setProgress(loaded);
    onChangeRef.current?.(loaded);
    return subscribeAcquisitionProgress((changedId) => {
      if (changedId !== buildId) return;
      const next = load();
      setProgress(next);
      onChangeRef.current?.(next);
    });
  }, [buildId, checklist.contentHash, validity, storage]);

  const toggle = useCallback((kind: keyof AcquisitionProgress, key: string) => {
    const next = toggleAcquisitionKey(progress, kind, key);
    setProgress(next);
    writeAcquisitionProgress(buildId, next, checklist.contentHash, storage);
    onChangeRef.current?.(next);
  }, [progress, buildId, checklist.contentHash, storage]);

  const reset = useCallback(() => {
    resetAcquisitionProgress(buildId, storage);
    const next: AcquisitionProgress = { steps: [], shop: [] };
    setProgress(next);
    onChangeRef.current?.(next);
  }, [buildId, storage]);

  const summary = useMemo(() => summarizeAcquisitionProgress(checklist, progress), [checklist, progress]);
  return { progress, summary, toggle, reset };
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
    return <p className="acq-claim-empty">No source claim recorded for this entry in the snapshot.</p>;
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
                {view.linkLabel ?? view.url} <ExternalLink size={11} aria-hidden="true" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function StepDetails({ step }: { step: AcquisitionStepView }) {
  const hasBullets = step.bullets.length > 0;
  const hasItems = step.items.length > 0;
  const hasClaims = step.claimViews.length > 0;
  if (!hasBullets && !hasItems && !hasClaims) return null;
  const partCount = step.bullets.length + step.items.length;
  const summaryLabel = partCount > 0
    ? `How-to${hasClaims ? ` & sources (${step.claimViews.length})` : ''}`
    : `Sources (${step.claimViews.length})`;
  return (
    <details className="acq-details">
      <summary className="acq-details-summary">{summaryLabel}</summary>
      <div className="acq-details-body">
        {hasBullets ? (
          <ul className="acq-bullets">
            {step.bullets.map((bullet, i) => <li key={i}>{bullet}</li>)}
          </ul>
        ) : null}
        {hasItems ? (
          <ul className="acq-items">
            {step.items.map((item, i) => (
              <li key={i} className="acq-item">
                <span className="acq-item-label">{item.label}</span>
                {item.detail ? <span className="acq-item-detail">{item.detail}</span> : null}
                {item.stat ? <span className="acq-item-stat">{item.stat}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {hasClaims ? <ClaimList views={step.claimViews} /> : null}
      </div>
    </details>
  );
}

function StepRow({
  step, checked, onToggle,
}: { step: AcquisitionStepView; checked: boolean; onToggle: (key: string) => void }) {
  const hasMeta = !!(step.where || step.cost || step.gate);
  return (
    <li className={`acq-row acq-step${checked ? ' is-done' : ''}`} data-acq-key={step.key}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${checked ? 'Uncheck' : 'Check'} step ${step.number}: ${step.title}`}
        className={`acq-check${checked ? ' is-done' : ''}`}
        onClick={() => onToggle(step.key)}
      >
        {checked ? <Check size={13} aria-hidden="true" /> : null}
      </button>
      <div className="acq-row-main">
        <div className="acq-row-title">
          <span className="acq-step-no" aria-hidden="true">{step.number}</span>
          <strong>{step.title}</strong>
        </div>
        {hasMeta ? (
          <div className="acq-row-meta">
            {step.where ? <span className="acq-meta-where">{step.where}</span> : null}
            {step.cost ? <span className="acq-meta-cost">{step.cost}</span> : null}
            {step.gate ? <span className="acq-meta-gate">{step.gate}</span> : null}
          </div>
        ) : null}
        {step.sourceSummary.length > 0 ? (
          <div className="acq-row-tags"><SourceChips summary={step.sourceSummary} /></div>
        ) : null}
        <StepDetails step={step} />
      </div>
    </li>
  );
}

function ShopRow({
  item, checked, onToggle,
}: { item: AcquisitionShopItemView; checked: boolean; onToggle: (key: string) => void }) {
  return (
    <li className={`acq-row acq-shop${checked ? ' is-done' : ''}`} data-acq-key={item.key}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${checked ? 'Uncheck' : 'Check'} shopping item ${item.name} (${item.qty})`}
        className={`acq-check${checked ? ' is-done' : ''}`}
        onClick={() => onToggle(item.key)}
      >
        {checked ? <Check size={13} aria-hidden="true" /> : null}
      </button>
      <div className="acq-row-main">
        <div className="acq-shop-line">
          <strong className="acq-shop-name">{item.name}</strong>
          <span className="acq-qty">{item.qty}</span>
        </div>
        <div className="acq-row-meta">
          <span className="acq-meta-where">{item.where}</span>
          {item.cost ? <span className="acq-meta-cost">{item.cost}</span> : null}
        </div>
        {item.note ? <p className="acq-note">{item.note}</p> : null}
        {item.sourceSummary.length > 0 ? (
          <div className="acq-row-tags"><SourceChips summary={item.sourceSummary} /></div>
        ) : null}
        {item.claimViews.length > 0 ? (
          <details className="acq-details">
            <summary className="acq-details-summary">Source claims ({item.claimViews.length})</summary>
            <div className="acq-details-body"><ClaimList views={item.claimViews} /></div>
          </details>
        ) : null}
      </div>
    </li>
  );
}

export function AcquisitionPanel({
  build,
  data,
  index,
  storage,
  className = '',
  initialTab,
  fill = false,
  onProgressChange,
}: AcquisitionPanelProps) {
  const checklist = useChecklist(build, data, index);
  const activeStorage = storage === undefined ? defaultAcquisitionStorage() : storage;
  const { progress, summary, toggle, reset } = useChecklistProgress(build.id, checklist, activeStorage, onProgressChange);
  const [tab, setTab] = useState<AcquisitionTab>(() => (
    initialTab ?? (checklist.route.length === 0 && checklist.shopping.length > 0 ? 'shopping' : 'route')
  ));
  const [hideDone, setHideDone] = useState(false);
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const routeTabId = `${baseId}-tab-route`;
  const shopTabId = `${baseId}-tab-shopping`;
  const routePanelId = `${baseId}-panel-route`;
  const shopPanelId = `${baseId}-panel-shopping`;

  const checkedSteps = useMemo(() => new Set(progress.steps), [progress.steps]);
  const checkedShop = useMemo(() => new Set(progress.shop), [progress.shop]);

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let next: AcquisitionTab = tab;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') next = tab === 'route' ? 'shopping' : 'route';
    else if (e.key === 'Home') next = 'route';
    else next = 'shopping';
    setTab(next);
    const id = next === 'route' ? routeTabId : shopTabId;
    document.getElementById(id)?.focus();
  };

  if (checklist.empty) {
    return (
      <div className={`acq-panel acq-empty${fill ? ' acq-panel-fill' : ''} ${className}`.trim()} role="region" aria-label="Acquisition checklist">
        <p className="acq-empty-title">Nothing to acquire yet</p>
        <p className="acq-empty-body">
          Add a specialization, creatures, Artifacts, Spell Gems or team targets to the build.
        </p>
      </div>
    );
  }

  const visibleRoute = checklist.route
    .map((phase) => ({
      phase,
      steps: hideDone ? phase.steps.filter((s) => !checkedSteps.has(s.key)) : phase.steps,
    }))
    .filter((entry) => entry.steps.length > 0);
  const visibleShopping = checklist.shopping
    .map((group) => ({
      group,
      items: hideDone ? group.items.filter((item) => !checkedShop.has(item.key)) : group.items,
    }))
    .filter((entry) => entry.items.length > 0);

  return (
    <div className={`acq-panel${fill ? ' acq-panel-fill' : ''} ${className}`.trim()} role="region" aria-label="Acquisition checklist">
      <div className="acq-panel-head">
        <div className="acq-progress-block">
          <div className="acq-progress-top">
            <span className="acq-progress-count" role="status" aria-live="polite">
              <strong>{summary.done}</strong>/{summary.total} done
            </span>
            <span className="acq-progress-pct">{summary.pct}%</span>
            <InfoTip
              placement="bottom"
              label="About the Acquisition checklist"
              content={`Interactive checklist for ${checklist.buildName || 'this build'}, derived from the same 2.0 snapshot acquisition route and shopping list as the Playbook.`}
            />
          </div>
          <div
            className="acq-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={summary.total}
            aria-valuenow={summary.done}
            aria-label={`Acquisition checklist progress: ${summary.done} of ${summary.total} done`}
          >
            <span className="acq-progress-fill" style={{ width: `${summary.pct}%` }} aria-hidden="true" />
          </div>
          <div className="acq-progress-sub">
            <span>Route {summary.stepsDone}/{summary.stepsTotal}</span>
            <span aria-hidden="true"> · </span>
            <span>Shopping {summary.shopDone}/{summary.shopTotal}</span>
            <span aria-hidden="true"> · </span>
            <span>Snapshot {checklist.snapshot}</span>
          </div>
        </div>
        <div className="acq-panel-actions">
          <button
            type="button"
            className={`acq-toggle-done${hideDone ? ' is-on' : ''}`}
            aria-pressed={hideDone}
            onClick={() => setHideDone((v) => !v)}
          >
            {hideDone ? 'Show done' : 'Hide done'}
          </button>
          <button
            type="button"
            className="acq-reset"
            onClick={reset}
            disabled={summary.done === 0}
            aria-label="Reset acquisition checklist"
          >
            <RotateCcw size={12} aria-hidden="true" /> Reset
          </button>
        </div>
      </div>

      <div className="acq-tabs" role="tablist" aria-label="Acquisition checklist views">
        <button
          type="button"
          id={routeTabId}
          role="tab"
          aria-selected={tab === 'route'}
          aria-controls={routePanelId}
          tabIndex={tab === 'route' ? 0 : -1}
          className={`acq-tab${tab === 'route' ? ' is-active' : ''}`}
          onClick={() => setTab('route')}
          onKeyDown={onTabKeyDown}
        >
          <span>Route</span>
          <span className="acq-tab-count">{summary.stepsDone}/{summary.stepsTotal}</span>
        </button>
        <button
          type="button"
          id={shopTabId}
          role="tab"
          aria-selected={tab === 'shopping'}
          aria-controls={shopPanelId}
          tabIndex={tab === 'shopping' ? 0 : -1}
          className={`acq-tab${tab === 'shopping' ? ' is-active' : ''}`}
          onClick={() => setTab('shopping')}
          onKeyDown={onTabKeyDown}
        >
          <span>Shopping list</span>
          <span className="acq-tab-count">{summary.shopDone}/{summary.shopTotal}</span>
        </button>
      </div>

      {tab === 'route' ? (
        <div
          id={routePanelId}
          role="tabpanel"
          aria-labelledby={routeTabId}
          className="acq-view"
        >
          {visibleRoute.length === 0 ? (
            <p className="acq-all-done">All acquisition route steps are checked off.</p>
          ) : visibleRoute.map(({ phase, steps }) => {
            const phaseProgress = summary.phases.find((p) => p.phaseId === phase.meta.id);
            return (
              <section className="acq-phase" key={phase.meta.id} aria-labelledby={`${baseId}-phase-${phase.meta.id}`}>
                <div className="acq-phase-head">
                  <div className="acq-phase-title-row">
                    <span className="acq-phase-band">{phase.meta.band}</span>
                    <h3 id={`${baseId}-phase-${phase.meta.id}`}>{phase.meta.title}</h3>
                    {phaseProgress ? (
                      <span className="acq-phase-count">{phaseProgress.done}/{phaseProgress.total} done</span>
                    ) : null}
                  </div>
                  <p className="acq-phase-summary">{phase.meta.summary}</p>
                  {phase.meta.milestones.length > 0 ? (
                    <p className="acq-milestones">{phase.meta.milestones.join(' · ')}</p>
                  ) : null}
                </div>
                <ol className="acq-list">
                  {steps.map((step) => (
                    <StepRow
                      key={step.key}
                      step={step}
                      checked={checkedSteps.has(step.key)}
                      onToggle={(key) => toggle('steps', key)}
                    />
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <div
          id={shopPanelId}
          role="tabpanel"
          aria-labelledby={shopTabId}
          className="acq-view"
        >
          {visibleShopping.length === 0 ? (
            <p className="acq-all-done">All shopping list items are checked off.</p>
          ) : visibleShopping.map(({ group, items }) => (
            <section className="acq-shop-group" key={group.category} aria-label={`${group.category} shopping items`}>
              <h3 className="acq-shop-cat">
                <span>{group.category}</span>
                <span className="acq-shop-cat-count">{group.items.length} item{group.items.length === 1 ? '' : 's'}</span>
              </h3>
              <ul className="acq-list">
                {items.map((item) => (
                  <ShopRow
                    key={item.key}
                    item={item}
                    checked={checkedShop.has(item.key)}
                    onToggle={(key) => toggle('shop', key)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="acq-footnote">
        Saved on this device · separate from the printed Playbook. Totals: {checklist.totals.creatures} creature{checklist.totals.creatures === 1 ? '' : 's'}
        {checklist.totals.fusions > 0 ? ` · ${checklist.totals.fusions} fusion${checklist.totals.fusions === 1 ? '' : 's'}` : ''}
        {checklist.totals.relics > 0 ? ` · ${checklist.totals.relics} relic${checklist.totals.relics === 1 ? '' : 's'}` : ''}
        {checklist.totals.anointments > 0 ? ` · ${checklist.totals.anointments} anointment${checklist.totals.anointments === 1 ? '' : 's'}` : ''}
        {checklist.totals.guildTargets > 0 ? ` · ${checklist.totals.guildTargets} guild target${checklist.totals.guildTargets === 1 ? '' : 's'}` : ''}
        {checklist.totals.cards > 0 ? ` · ${checklist.totals.cards} cards` : ''}.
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
}: AcquisitionButtonProps) {
  const checklist = useChecklist(build, data, index);
  const activeStorage = storage === undefined ? defaultAcquisitionStorage() : storage;
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<AcquisitionProgress>(() => loadAcquisitionProgress(
    build.id,
    { steps: checklist.stepKeys, shop: checklist.shopKeys, legacyStepMap: checklist.legacyStepMap },
    checklist.contentHash,
    activeStorage,
  ).progress);

  useEffect(() => {
    const validity = { steps: checklist.stepKeys, shop: checklist.shopKeys, legacyStepMap: checklist.legacyStepMap };
    const load = () => loadAcquisitionProgress(build.id, validity, checklist.contentHash, activeStorage).progress;
    setProgress(load());
    return subscribeAcquisitionProgress((changedId) => {
      if (changedId === build.id) setProgress(load());
    });
  }, [build.id, checklist.contentHash, checklist.stepKeys, checklist.shopKeys, checklist.legacyStepMap, activeStorage]);

  const summary = summarizeAcquisitionProgress(checklist, progress);
  const countLabel = summary.total > 0 ? `${summary.done}/${summary.total}` : '';
  const ariaLabel = summary.total > 0
    ? `Open Acquisition checklist for ${build.name || 'Untitled build'}: ${summary.done} of ${summary.total} done`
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
        {summary.total > 0 ? <span className="acq-btn-count" aria-hidden="true">{countLabel}</span> : null}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Acquisition checklist"
        subtitle={`${build.name || 'Untitled build'} · in-game checklist`}
        size="lg"
        className="acq-modal"
        bodyClassName="acq-modal-body"
      >
        <AcquisitionPanel
          build={build}
          data={data}
          index={index}
          storage={storage}
          onProgressChange={setProgress}
        />
      </Modal>
    </>
  );
}

export default AcquisitionButton;
