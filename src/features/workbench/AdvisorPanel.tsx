import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, Info, RotateCcw, ShieldCheck, Sparkles, Wrench, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { createEmptyBuild } from '../../lib/build';
import { buildSemanticFingerprint } from '../../lib/buildFingerprint';
import { useEnsureAppDataShards } from '../../lib/data';
import type { SimOptions, SimResult } from '../../lib/sim/types';
import type { OptimizerCandidateResultV2, OptimizerResultV2 } from '../../lib/sim/optimizerTypes';
import { assumptionById } from '../../lib/sim/assumptionRegistry';
import { loadSimOptions } from '../../lib/sim/settings';
import { resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { resolveInstabilityMetadata } from '../../lib/sim/instability';
import {
  ADVICE_CATEGORY_LABELS, ADVICE_CATEGORY_ORDER, ADVICE_PRIORITY_LABELS,
  type AdviceAction, type AdviceItem, type AdvicePickerTarget, type AdvisorCategory, type AdvisorCounts,
  type AdvisorReport, type BuildAdviceOptions,
} from '../../lib/advisor/types';
import { buildAdvisorReport } from '../../lib/advisor/rules';
import { buildTeamProfile } from '../../lib/advisor/profile';
import {
  advisorProfileNeedsArchetypeReadiness, collectAdvisorBuildJobs, collectArchetypeReadinessJobs,
  type AdvisorWarmupJob,
} from '../../lib/advisor/warmup';
import type { TeamProfile } from '../../lib/advisor/types';
import { countAdviceItems } from '../../lib/advisor/util';
import { applyAdviceFix } from '../../lib/advisor/fixes';
import {
  adviceCoverage, adviceFactChips, adviceMetrics, advicePrimaryAction, type AdviceMetricChip,
} from '../../lib/advisor/insights';
import {
  adviceRowMetric, briefAdviceReason, buildAdvisorTriage, type AdvisorTriageGroup,
} from '../../lib/advisor/triage';
import {
  adviceScopeCounts, clearDismissedAdvice, dismissAdviceHash, filterAdviceItems, loadAdvisorPrefs,
  loadDismissedAdvice, pruneDismissedAdvice, undismissAdviceHash,
  type AdvisorScopeFilter,
} from '../../lib/advisor/prefs';
import { measuredAdviceIsStale } from '../../lib/advisor/measured';
import { InfoTip } from '../../components/InfoTip';
import './advisor.css';

// ---------------------------------------------------------------------------
// Hook: report + per-build dismissals (usable for a Workspace tab badge)
// ---------------------------------------------------------------------------

export interface UseAdvisorReportArgs {
  build: Build;
  data: AppData;
  index: DataIndexes;
  simResult?: SimResult | null;
  simOptions?: SimOptions | null;
  optimizeResult?: OptimizerResultV2 | null;
  optimizeCandidate?: OptimizerCandidateResultV2 | null;
  benchmarkName?: string;
  settingsLabel?: string;
  /**
   * Defer static report assembly into short idle slices so first paint and typing stay
   * responsive (Workbench). Cached/ready reports still return synchronously.
   */
  defer?: boolean;
  /** True while the Advisor panel is visible; speeds up pending idle slices. */
  visible?: boolean;
}

export interface UseAdvisorReportResult {
  report: AdvisorReport;
  /** Non-dismissed items in deterministic Fix→Improve→Verify order. */
  items: AdviceItem[];
  /** Counts of non-dismissed items (use `.total` for the tab badge). */
  counts: AdvisorCounts;
  /** Total items before dismissals (report.counts). */
  totalCount: number;
  dismissed: string[];
  dismiss: (itemId: string) => void;
  restore: (itemId?: string) => void;
  clearDismissed: () => void;
  /** True while a deferred report is still warming/assembling. */
  pending?: boolean;
}

const ADVISOR_SCENARIO_SHARDS = ['scenarios'] as const;
const ADVISOR_NON_SEMANTIC_FIELDS = new Set([
  'name', 'notes', 'itemNotes', 'acquisitionDone', 'updatedAt', 'createdAt',
]);

/** Store updates are immutable, so non-semantic edits keep every content field by reference. */
function sameAdvisorContent(prev: Build, next: Build): boolean {
  if (prev === next) return true;
  if (prev.id !== next.id) return false;
  const prevRecord = prev as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(prevRecord), ...Object.keys(nextRecord)]);
  for (const key of keys) {
    if (ADVISOR_NON_SEMANTIC_FIELDS.has(key)) continue;
    if (prevRecord[key] !== nextRecord[key]) return false;
  }
  return true;
}

interface AdvisorReportCacheEntry {
  build: Build;
  data: AppData;
  index: DataIndexes;
  simOptions: SimOptions | null;
  report: AdvisorReport;
}

interface DeferredAdvisorState {
  fingerprint: string;
  report: AdvisorReport | null;
  pending: boolean;
}

interface ModuleReportCacheEntry {
  fingerprint: string;
  data: AppData;
  index: DataIndexes;
  simOptions: SimOptions | null;
  report: AdvisorReport;
}

const MODULE_REPORT_CACHE_LIMIT = 12;
const moduleReportCache: ModuleReportCacheEntry[] = [];

function findCachedReport(
  fingerprint: string,
  data: AppData,
  index: DataIndexes,
  simOptions: SimOptions | null,
): AdvisorReport | null {
  for (let i = moduleReportCache.length - 1; i >= 0; i -= 1) {
    const entry = moduleReportCache[i]!;
    if (
      entry.fingerprint === fingerprint
      && entry.data === data
      && entry.index === index
      && entry.simOptions === simOptions
    ) {
      return entry.report;
    }
  }
  return null;
}

function cacheAdvisorReport(entry: ModuleReportCacheEntry): void {
  const existing = moduleReportCache.findIndex((e) => (
    e.fingerprint === entry.fingerprint && e.data === entry.data && e.index === entry.index && e.simOptions === entry.simOptions
  ));
  if (existing >= 0) moduleReportCache.splice(existing, 1);
  moduleReportCache.push(entry);
  while (moduleReportCache.length > MODULE_REPORT_CACHE_LIMIT) moduleReportCache.shift();
}

const ZERO_ADVISOR_COUNTS: AdvisorCounts = {
  total: 0,
  fix: 0,
  improve: 0,
  verify: 0,
  byCategory: { fix: 0, improve: 0, verify: 0 },
  byConfidence: { rules: 0, modeled: 0, heuristic: 0, measured: 0 },
  high: 0,
  medium: 0,
  low: 0,
};

const placeholderCache = new WeakMap<AppData, { index: DataIndexes; report: AdvisorReport }>();

/** Safe empty report used while a deferred report is still pending (never shows stale advice). */
function placeholderAdvisorReport(buildId: string, data: AppData, index: DataIndexes): AdvisorReport {
  const hit = placeholderCache.get(data);
  let base: AdvisorReport;
  if (hit && hit.index === index) {
    base = hit.report;
  } else {
    const emptyBuild = createEmptyBuild(data.meta?.snapshot ?? '', 'advisor-pending');
    const computed = buildAdvisorReport(emptyBuild, data, index);
    base = { ...computed, items: [], staticItems: [], measuredItems: [], counts: ZERO_ADVISOR_COUNTS };
    placeholderCache.set(data, { index, report: base });
  }
  return base.buildId === buildId ? base : { ...base, buildId };
}

const IDLE_SLICE_MS = 9;
const VISIBLE_SLICE_MS = 12;

export function useAdvisorReport(args: UseAdvisorReportArgs): UseAdvisorReportResult {
  const {
    build, data, index, simResult, simOptions, optimizeResult, optimizeCandidate, benchmarkName, settingsLabel,
    defer = false, visible = false,
  } = args;
  const [dismissed, setDismissed] = useState<string[]>(() => loadDismissedAdvice(build.id));
  const reportCacheRef = useRef<AdvisorReportCacheEntry | null>(null);
  const buildRef = useRef(build);
  buildRef.current = build;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  useEffect(() => {
    setDismissed(loadDismissedAdvice(build.id));
  }, [build.id]);

  // Fall back to saved Numbers settings so static checks (Guild baseline, Instability context)
  // stay contextual even when the host does not pass simOptions.
  const effectiveSimOptions = useMemo<SimOptions | null>(() => {
    if (simOptions) return simOptions;
    try {
      return loadSimOptions();
    } catch {
      return null;
    }
  }, [simOptions]);

  const hasMeasured = !!(simResult || optimizeResult || optimizeCandidate || benchmarkName || settingsLabel);
  const useDeferred = defer && !hasMeasured;

  // Content fingerprint (excludes display-only name/notes/ticks), with an O(1) reference
  // short-circuit so typing a build name never re-serializes the build.
  const fingerprintRef = useRef<{ build: Build; data: AppData; index: DataIndexes; fingerprint: string } | null>(null);
  const fingerprint = useMemo(() => {
    if (!useDeferred) return '';
    const prev = fingerprintRef.current;
    if (prev && prev.data === data && prev.index === index && sameAdvisorContent(prev.build, build)) {
      return prev.fingerprint;
    }
    const next = buildSemanticFingerprint(build, data);
    fingerprintRef.current = { build, data, index, fingerprint: next };
    return next;
  }, [useDeferred, build, data, index]);

  const [deferredState, setDeferredState] = useState<DeferredAdvisorState | null>(() => {
    if (!useDeferred) return null;
    const cached = findCachedReport(fingerprint, data, index, effectiveSimOptions);
    return cached
      ? { fingerprint, report: cached, pending: false }
      : { fingerprint, report: null, pending: true };
  });

  const syncReport = useMemo(() => {
    if (useDeferred) return null;
    const options: BuildAdviceOptions = {
      ...(simResult ? { simResult } : {}),
      ...(effectiveSimOptions ? { simOptions: effectiveSimOptions } : {}),
      ...(optimizeResult ? { optimizeResult } : {}),
      ...(optimizeCandidate ? { optimizeCandidate } : {}),
      ...(benchmarkName ? { benchmarkName } : {}),
      ...(settingsLabel ? { settingsLabel } : {}),
    };
    if (!hasMeasured) {
      // Static advice ignores the build's display-only name/notes fields; reuse the last report
      // (O(1) reference check) while the user types in the name field.
      const cached = reportCacheRef.current;
      if (
        cached
        && cached.data === data
        && cached.index === index
        && cached.simOptions === effectiveSimOptions
        && sameAdvisorContent(cached.build, build)
      ) {
        return cached.report;
      }
      const next = buildAdvisorReport(build, data, index, options);
      reportCacheRef.current = { build, data, index, simOptions: effectiveSimOptions, report: next };
      return next;
    }
    return buildAdvisorReport(build, data, index, options);
  }, [useDeferred, build, data, index, simResult, effectiveSimOptions, optimizeResult, optimizeCandidate, benchmarkName, settingsLabel, hasMeasured]);

  useEffect(() => {
    if (!useDeferred || typeof window === 'undefined') return undefined;
    const fp = fingerprint;
    const cached = findCachedReport(fp, data, index, effectiveSimOptions);
    if (cached) {
      setDeferredState((prev) => (
        prev && prev.fingerprint === fp && !prev.pending && prev.report === cached
          ? prev
          : { fingerprint: fp, report: cached, pending: false }
      ));
      return undefined;
    }
    setDeferredState((prev) => (
      prev && prev.fingerprint === fp && prev.pending
        ? prev
        : { fingerprint: fp, report: prev && prev.fingerprint === fp ? prev.report : null, pending: true }
    ));

    let cancelled = false;
    let cancelScheduled: (() => void) | null = null;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const schedule = (fn: () => void) => {
      cancelScheduled?.();
      if (visibleRef.current) {
        const id = window.setTimeout(fn, 0);
        cancelScheduled = () => window.clearTimeout(id);
        return;
      }
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      });
      if (typeof ric.requestIdleCallback === 'function') {
        const id = ric.requestIdleCallback(() => fn(), { timeout: 120 });
        cancelScheduled = () => ric.cancelIdleCallback?.(id);
      } else {
        const id = window.setTimeout(fn, 16);
        cancelScheduled = () => window.clearTimeout(id);
      }
    };

    const finish = (profile: TeamProfile) => {
      if (cancelled) return;
      const currentBuild = buildRef.current;
      const options: BuildAdviceOptions = {
        ...(effectiveSimOptions ? { simOptions: effectiveSimOptions } : {}),
        profile,
      };
      const report = buildAdvisorReport(currentBuild, data, index, options);
      cacheAdvisorReport({ fingerprint: fp, data, index, simOptions: effectiveSimOptions, report });
      setDeferredState((prev) => (
        prev && prev.fingerprint === fp && !prev.pending && prev.report === report
          ? prev
          : { fingerprint: fp, report, pending: false }
      ));
    };

    const runJobs = (jobs: AdvisorWarmupJob[], onDone: () => void) => {
      if (jobs.length === 0) {
        onDone();
        return;
      }
      let cursor = 0;
      const step = () => {
        if (cancelled) return;
        const budget = visibleRef.current ? VISIBLE_SLICE_MS : IDLE_SLICE_MS;
        const deadline = now() + budget;
        do {
          jobs[cursor]!.run();
          cursor += 1;
        } while (cursor < jobs.length && now() < deadline);
        if (cursor < jobs.length) {
          schedule(step);
          return;
        }
        onDone();
      };
      schedule(step);
    };

    const buildJobs = collectAdvisorBuildJobs(buildRef.current, data, index);
    runJobs(buildJobs, () => {
      if (cancelled) return;
      const currentBuild = buildRef.current;
      const profile = buildTeamProfile(currentBuild, data, index);
      if (advisorProfileNeedsArchetypeReadiness(profile)) {
        const readinessJobs = collectArchetypeReadinessJobs(data, index);
        runJobs(readinessJobs, () => finish(profile));
      } else {
        finish(profile);
      }
    });

    return () => {
      cancelled = true;
      cancelScheduled?.();
    };
  }, [useDeferred, fingerprint, data, index, effectiveSimOptions]);

  let report: AdvisorReport;
  let pending = false;
  if (useDeferred) {
    const cached = findCachedReport(fingerprint, data, index, effectiveSimOptions);
    const stateMatches = !!deferredState && deferredState.fingerprint === fingerprint;
    const stateReport = stateMatches ? deferredState!.report : null;
    if (stateReport) {
      report = stateReport;
      pending = !!deferredState!.pending;
    } else if (cached) {
      report = cached;
    } else {
      report = placeholderAdvisorReport(build.id, data, index);
      pending = true;
    }
  } else {
    report = syncReport ?? placeholderAdvisorReport(build.id, data, index);
  }

  const dismissedSet = useMemo(() => new Set(dismissed), [dismissed]);
  const items = useMemo(() => report.items.filter((i) => !dismissedSet.has(i.evidenceHash)), [report, dismissedSet]);
  const counts = useMemo(() => countAdviceItems(items), [items]);

  useEffect(() => {
    if (pending) return;
    // Drop stale hashes when the build content changes.
    const active = new Set(report.items.map((i) => i.evidenceHash));
    const pruned = pruneDismissedAdvice(build.id, active);
    if (pruned.length !== dismissed.length) setDismissed(pruned);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.fingerprint, build.id, pending]);

  const dismiss = useCallback((itemId: string) => {
    const item = report.items.find((i) => i.id === itemId || i.evidenceHash === itemId);
    if (!item) return;
    setDismissed(dismissAdviceHash(build.id, item.evidenceHash));
  }, [build.id, report.items]);

  const restore = useCallback((itemId?: string) => {
    if (!itemId) {
      clearDismissedAdvice(build.id);
      setDismissed([]);
      return;
    }
    const item = report.items.find((i) => i.id === itemId || i.evidenceHash === itemId);
    const hash = item?.evidenceHash ?? itemId;
    setDismissed(undismissAdviceHash(build.id, hash));
  }, [build.id, report.items]);

  const clearDismissed = useCallback(() => {
    clearDismissedAdvice(build.id);
    setDismissed([]);
  }, [build.id]);

  return useMemo<UseAdvisorReportResult>(() => ({
    report, items, counts, totalCount: report.counts.total, dismissed, dismiss, restore, clearDismissed, pending,
  }), [report, items, counts, dismissed, dismiss, restore, clearDismissed, pending]);
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export interface AdvisorPanelProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  simResult?: SimResult | null;
  simOptions?: SimOptions | null;
  optimizeResult?: OptimizerResultV2 | null;
  optimizeCandidate?: OptimizerCandidateResultV2 | null;
  /** Initial/controlled scope. */
  scope?: AdvisorScopeFilter;
  activeSlot?: number | null;
  /** Apply an additive/repair fix; Workbench is expected to snapshot the previous build for Undo. */
  onApplyBuild: (nextBuild: Build, message: string) => void;
  onGoToSlot?: (slotIndex: number, anchor?: string) => void;
  onGoToTeam?: (section?: string) => void;
  onOpenPicker?: (request: AdvicePickerTarget) => void;
  onOpenCoverage?: () => void;
  onOpenOptimizer?: () => void;
  onOpenNumbers?: () => void;
  onDismiss?: (id: string) => void;
  onUndo?: () => void;
  className?: string;
}

const CONFIDENCE_LABEL: Record<AdviceItem['confidence'], string> = {
  rules: 'Rules',
  modeled: 'Modeled',
  heuristic: 'Heuristic',
  measured: 'Measured',
};

const CATEGORY_SHORT: Record<AdvisorCategory, string> = {
  fix: 'Fix',
  improve: 'Improve',
  verify: 'Verify',
};

function scopeLabel(item: AdviceItem): string {
  if (item.scope === 'slot' && item.slotIndex != null) return `Slot ${String(item.slotIndex + 1).padStart(2, '0')}`;
  return 'Build';
}

function coverageText(c: NonNullable<AdviceItem['evidence']['coverage']>): string {
  return `${c.exact} exact · ${c.approx} approx · ${c.unmodeled} unmodeled · modeled ${c.modeledPct}%`;
}

function pickerLabel(action: Extract<AdviceAction, { kind: 'picker' }>): string {
  const p = action.picker;
  if (p.kind === 'gemSpell') return `Gem ${p.gemIndex != null ? p.gemIndex + 1 : '?'} spell`;
  if (p.kind === 'gemProp') return `Gem ${p.gemIndex != null ? p.gemIndex + 1 : '?'} property`;
  if (p.kind === 'creature') return `Slot ${p.slotIndex + 1}`;
  return p.kind;
}

function CategoryIcon({ category, size = 13 }: { category: AdvisorCategory; size?: number }) {
  const Icon = category === 'fix' ? Wrench : category === 'improve' ? Sparkles : AlertTriangle;
  return <Icon size={size} aria-hidden="true" />;
}

function MetricBar({ metric }: { metric: AdviceMetricChip }) {
  if (metric.pct == null) return null;
  return (
    <div className={`adv-metric is-${metric.tone ?? 'neutral'}`} data-metric={metric.key}>
      <span className="adv-metric-label">{metric.label}</span>
      <span
        className="adv-metric-track"
        role="img"
        aria-label={`${metric.label}: ${metric.value}`}
      >
        <span className="adv-metric-fill" style={{ width: `${metric.pct}%` }} />
      </span>
      <strong className="adv-metric-value">{metric.value}</strong>
    </div>
  );
}

function CoverageBar({ item }: { item: AdviceItem }) {
  const bar = adviceCoverage(item);
  if (!bar) return null;
  return (
    <div className="adv-cov" aria-label={`Model coverage: exact ${bar.exactPct}%, approximate ${bar.approxPct}%, unmodeled ${bar.unmodeledPct}%`}>
      <span className="adv-cov-label">Coverage</span>
      <span className="adv-cov-stack" role="img" aria-label={`Exact ${bar.exactPct}%, approximate ${bar.approxPct}%, unmodeled ${bar.unmodeledPct}%`}>
        <span className="adv-cov-seg is-exact" style={{ width: `${bar.exactPct}%` }} />
        <span className="adv-cov-seg is-approx" style={{ width: `${bar.approxPct}%` }} />
        <span className="adv-cov-seg is-unmodeled" style={{ width: `${bar.unmodeledPct}%` }} />
      </span>
      <span className="adv-cov-value">{bar.exactPct + bar.approxPct}% modeled</span>
    </div>
  );
}

function actionButtonClass(action: AdviceAction, isPrimary: boolean): string {
  if (action.kind === 'apply-fix') {
    return `btn btn-sm ${isPrimary || action.primary ? 'btn-primary' : 'btn-secondary'}`;
  }
  if (action.kind === 'picker') {
    return `btn btn-sm ${isPrimary || action.primary ? 'btn-gold' : 'btn-secondary'}`;
  }
  return `btn btn-sm btn-ghost${isPrimary || action.primary ? ' adv-action-primary' : ''}`;
}

function ActionButton({ item, action, isPrimary, onAction }: {
  item: AdviceItem;
  action: AdviceAction;
  isPrimary: boolean;
  onAction: (item: AdviceItem, action: AdviceAction) => void;
}) {
  return (
    <button
      type="button"
      className={`${actionButtonClass(action, isPrimary)} adv-action`}
      data-action-kind={action.kind}
      data-action-primary={isPrimary ? 'true' : undefined}
      onClick={() => onAction(item, action)}
    >
      {action.label}
      {action.kind === 'picker' ? <span className="sr-only"> — open picker: {pickerLabel(action)}</span> : null}
      {action.kind === 'picker' && <ArrowRight size={12} aria-hidden="true" />}
    </button>
  );
}

function AdviceEvidenceBody({ item }: { item: AdviceItem }) {
  const bench = item.evidence.benchmark;
  const costs = item.evidence.costs ?? [];
  const facts = item.evidence.facts ?? [];
  const rules = item.evidence.rules ?? [];
  const picks = item.evidence.pickIds ?? [];
  return (
    <>
      {bench && (
        <div className="adv-why-bench">
          <strong>{bench.name}</strong>
          {bench.settings && <span>{bench.settings}</span>}
          {bench.summary && <span>{bench.summary}</span>}
          {bench.stale && <em>Settings differ from this result — rerun for current settings.</em>}
        </div>
      )}
      {item.evidence.coverage && (
        <p className="adv-why-line">
          <span className="adv-why-label">Coverage</span> {coverageText(item.evidence.coverage)}
        </p>
      )}
      {costs.length > 0 && (
        <ul className="adv-why-list">
          {costs.map((c, i) => (
            <li key={`cost-${i}`}>
              <span className="adv-why-label">Cost</span> {c.label}
              {c.amount != null ? ` — ${c.amount.toLocaleString('en-US')} ${c.currency ?? ''}`.trimEnd() : ''}
            </li>
          ))}
        </ul>
      )}
      {facts.length > 0 && (
        <ul className="adv-why-list">
          {facts.slice(0, 12).map((f, i) => <li key={`fact-${i}`}>{f}</li>)}
        </ul>
      )}
      {rules.length > 0 && (
        <ul className="adv-why-list adv-why-rules">
          {rules.map((r, i) => <li key={`rule-${i}`}>{r}</li>)}
        </ul>
      )}
      {item.evidence.assumptionIds && item.evidence.assumptionIds.length > 0 && (
        <div className="adv-why-assumptions">
          <span className="adv-why-label">Assumptions</span>
          <ul>
            {item.evidence.assumptionIds.map((id) => {
              const entry = assumptionById(id);
              return (
                <li key={id}>
                  <code>{id}</code>
                  <span>{entry?.headline ?? entry?.text ?? 'Unregistered assumption id'}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {picks.length > 0 && (
        <p className="adv-why-line adv-why-picks">
          <span className="adv-why-label">Picks</span> {picks.join(' · ')}
        </p>
      )}
    </>
  );
}

function AdviceDetailsBody({ item, isStale, actions, primary, onAction, actionsKicker, showTitle = false }: {
  item: AdviceItem;
  isStale: boolean;
  actions: AdviceAction[];
  primary: AdviceAction | null;
  onAction: (item: AdviceItem, action: AdviceAction) => void;
  actionsKicker?: string;
  showTitle?: boolean;
}) {
  const kicker = actionsKicker ?? (item.category === 'verify' ? 'Next step' : 'Fix');
  return (
    <>
      {showTitle && <div className="adv-details-title">{item.title}</div>}
      <div className="adv-why-visible">
        <span className="adv-kicker">Why</span>
        <p className="adv-reason">{item.reason}</p>
      </div>
      {isStale && (
        <p className="adv-why-line">
          <span className="adv-why-label">Stale</span> Settings differ from this result — rerun for current settings.
        </p>
      )}
      <CoverageBar item={item} />
      <AdviceEvidenceBody item={item} />
      {actions.length > 0 && (
        <div className="adv-fix">
          <span className="adv-kicker">{kicker}</span>
          <div className="adv-actions">
            {actions.map((action) => (
              <ActionButton
                key={action.id}
                item={item}
                action={action}
                isPrimary={primary?.id === action.id}
                onAction={onAction}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function TopAdviceCard({ item, available, primary, stale, onAction, onDismiss }: {
  item: AdviceItem;
  available: AdviceAction[];
  primary: AdviceAction | null;
  stale: boolean;
  onAction: (item: AdviceItem, action: AdviceAction) => void;
  onDismiss: (item: AdviceItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const metrics = adviceMetrics(item).slice(0, 2);
  const factChips = metrics.length > 0 ? [] : adviceFactChips(item).slice(0, 3);
  const extraActions = available.filter((action) => action.id !== primary?.id);
  return (
    <li
      className={`adv-card is-${item.category} is-priority-${item.priority}`}
      data-advice-id={item.id}
      data-advice-category={item.category}
      data-advice-confidence={item.confidence}
      data-advice-priority={item.priority}
      data-evidence-hash={item.evidenceHash}
      data-advisor-top="true"
    >
      <span className={`adv-card-icon is-${item.category}`} aria-hidden="true">
        <CategoryIcon category={item.category} size={14} />
      </span>
      <div className="adv-card-main">
        <div className="adv-card-head">
          <span className={`adv-sev-dot is-${item.priority}`} aria-hidden="true" />
          <span className={`adv-cat-tag is-${item.category}`}>{CATEGORY_SHORT[item.category]}</span>
          <span className="adv-scope-tag">{scopeLabel(item)}</span>
          <span className={`adv-conf is-${item.confidence}`}>{CONFIDENCE_LABEL[item.confidence]}</span>
          {stale && <span className="adv-stale">Stale</span>}
          <span className={`adv-sev-text is-${item.priority}`}>{ADVICE_PRIORITY_LABELS[item.priority]}</span>
        </div>
        <div className="adv-title">{item.title}</div>
        <p className="adv-card-summary">{briefAdviceReason(item.reason)}</p>
        {(metrics.length > 0 || factChips.length > 0) && (
          <div className="adv-metrics" aria-label="Key evidence">
            {metrics.map((m) => <MetricBar key={m.key} metric={m} />)}
            {factChips.length > 0 && (
              <div className="adv-fact-chips">
                {factChips.map((chip) => (
                  <span className={`adv-fact-chip${chip.tone === 'bad' ? ' is-bad' : ''}`} key={chip.key}>
                    <em>{chip.label}</em><strong>{chip.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="adv-card-actions">
          {primary && <ActionButton item={item} action={primary} isPrimary onAction={onAction} />}
          <button
            type="button"
            className="adv-details-toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
          >
            <ChevronRight size={12} className="adv-chev" aria-hidden="true" />
            {open ? 'Hide details' : 'Expand details'}
          </button>
        </div>
        <div id={panelId} className="adv-details-panel" hidden={!open}>
          <AdviceDetailsBody
            item={item}
            isStale={stale}
            actions={extraActions}
            primary={primary}
            onAction={onAction}
            actionsKicker="More actions"
          />
        </div>
      </div>
      <button
        type="button"
        className="adv-dismiss"
        aria-label={`Dismiss advice: ${item.title}`}
        onClick={() => onDismiss(item)}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </li>
  );
}

function CompactAdviceRow({ item, available, primary, stale, onAction, onDismiss }: {
  item: AdviceItem;
  available: AdviceAction[];
  primary: AdviceAction | null;
  stale: boolean;
  onAction: (item: AdviceItem, action: AdviceAction) => void;
  onDismiss: (item: AdviceItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const metric = adviceRowMetric(item);
  return (
    <li
      className={`adv-row is-${item.category} is-priority-${item.priority}`}
      data-advice-id={item.id}
      data-advice-category={item.category}
      data-advice-confidence={item.confidence}
      data-advice-priority={item.priority}
      data-evidence-hash={item.evidenceHash}
      data-advisor-row="true"
    >
      <div className="adv-row-line">
        <span className={`adv-sev-dot is-${item.priority}`} aria-hidden="true" />
        <button
          type="button"
          className="adv-row-main"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${item.title} — ${open ? 'hide' : 'show'} details`}
          onClick={() => setOpen((v) => !v)}
        >
          <span className={`adv-row-ico is-${item.category}`} aria-hidden="true">
            <CategoryIcon category={item.category} size={12} />
          </span>
          <span className="adv-row-title">{item.title}</span>
          <span className="adv-scope-tag">{scopeLabel(item)}</span>
          {metric && (
            <span className="adv-row-metric">
              <em>{metric.label}</em><strong>{metric.value}</strong>
            </span>
          )}
          {stale && <span className="adv-stale">Stale</span>}
          <ChevronRight size={12} className="adv-chev" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="adv-dismiss adv-row-dismiss"
          aria-label={`Dismiss advice: ${item.title}`}
          onClick={() => onDismiss(item)}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
      <div id={panelId} className="adv-row-details" hidden={!open}>
        <AdviceDetailsBody
          item={item}
          isStale={stale}
          actions={available}
          primary={primary}
          onAction={onAction}
          showTitle
        />
      </div>
    </li>
  );
}

function AdviceGroupEntry({ group, actionAvailable, onAction, onDismiss, fingerprint }: {
  group: AdvisorTriageGroup;
  actionAvailable: (action: AdviceAction) => boolean;
  onAction: (item: AdviceItem, action: AdviceAction) => void;
  onDismiss: (item: AdviceItem) => void;
  fingerprint: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <li
      className={`adv-group-card is-${group.category} is-priority-${group.priority}`}
      data-advisor-group="true"
      data-advice-template={group.templateId}
      data-advice-category={group.category}
      data-advice-priority={group.priority}
      data-advice-confidence={group.confidence}
      data-advisor-group-count={group.items.length}
    >
      <div className="adv-group-line">
        <span className={`adv-sev-dot is-${group.priority}`} aria-hidden="true" />
        <button
          type="button"
          className="adv-group-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${group.label} — ${group.items.length} item${group.items.length === 1 ? '' : 's'}, ${ADVICE_PRIORITY_LABELS[group.priority]} priority; ${open ? 'hide' : 'show'}`}
          onClick={() => setOpen((v) => !v)}
        >
          <span className={`adv-group-ico is-${group.category}`} aria-hidden="true">
            <CategoryIcon category={group.category} size={13} />
          </span>
          <span className="adv-group-label">{group.label}</span>
          <span className="adv-group-count">×{group.items.length}</span>
          <span className="adv-group-conf">{CONFIDENCE_LABEL[group.confidence]}</span>
          <ChevronRight size={13} className="adv-chev" aria-hidden="true" />
        </button>
      </div>
      <div id={panelId} className="adv-group-panel" hidden={!open}>
        <ul className="adv-list adv-group-items" data-advisor-group-items="true">
          {group.items.map((item) => {
            const available = item.actions.filter(actionAvailable);
            const primary = advicePrimaryAction(item, actionAvailable);
            const stale = item.confidence === 'measured'
              && measuredAdviceIsStale(item, { buildFingerprint: fingerprint });
            return (
              <CompactAdviceRow
                key={item.id}
                item={item}
                available={available}
                primary={primary}
                stale={stale}
                onAction={onAction}
                onDismiss={onDismiss}
              />
            );
          })}
        </ul>
      </div>
    </li>
  );
}

export function AdvisorPanel(props: AdvisorPanelProps) {
  const hook = useAdvisorReport({
    build: props.build,
    data: props.data,
    index: props.index,
    simResult: props.simResult,
    simOptions: props.simOptions,
    optimizeResult: props.optimizeResult,
    optimizeCandidate: props.optimizeCandidate,
  });
  return <AdvisorPanelView {...props} hook={hook} />;
}

/** Advisor panel body driven by a precomputed report hook (avoids duplicate report computation). */
export function AdvisorPanelView({
  build, data, index, simResult, simOptions, optimizeResult, optimizeCandidate,
  scope: scopeProp, activeSlot = null, onApplyBuild, onGoToSlot, onGoToTeam, onOpenPicker,
  onOpenCoverage, onOpenOptimizer, onOpenNumbers, onDismiss, onUndo, className = '', hook,
}: AdvisorPanelProps & { hook: UseAdvisorReportResult }) {
  const { report, items, counts, dismissed, dismiss } = hook;

  const initialPrefs = useMemo(() => loadAdvisorPrefs(), []);
  const [modeledOnly, setModeledOnly] = useState<boolean>(initialPrefs.modeledOnly);
  const [hiddenCategories, setHiddenCategories] = useState<AdvisorCategory[]>(initialPrefs.hiddenCategories);
  const [scope, setScope] = useState<AdvisorScopeFilter>(scopeProp ?? initialPrefs.scope);
  const [highOnly, setHighOnly] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const next = scopeProp ?? 'all';
    if (scopeProp) setScope(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeProp]);

  useEffect(() => {
    if (activeSlot == null) setScope((prev) => (prev === 'slot' ? 'all' : prev));
  }, [activeSlot]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [scope, activeSlot, build.id]);

  // Scenario library is lazy-loaded on demand; the chip shows a loading label until it arrives.
  const scenarioShards = useEnsureAppDataShards(ADVISOR_SCENARIO_SHARDS);

  // Current build + scenario context (honest: saved settings resolved with party depth).
  const context = useMemo(() => {
    try {
      const saved = simOptions ?? loadSimOptions();
      const resolvedInput = resolveDefaultSimOptions(saved, build, data);
      const instability = resolveInstabilityMetadata(resolvedInput.instability ?? 0).level;
      const gear = resolvedInput.gearMode === 'max' ? 'Max gear' : 'Benchmark gear';
      if (!scenarioShards.ready) {
        return {
          scenarioLabel: scenarioShards.error ? 'Scenario library unavailable' : 'Loading scenario…',
          instability,
          gear,
        };
      }
      const summary = describeScenario(resolveSimScenario(resolvedInput, data, index));
      return { scenarioLabel: summary.label, instability, gear };
    } catch {
      return null;
    }
  }, [simOptions, build, data, index, scenarioShards.ready, scenarioShards.error]);

  // Local quick view filters initialized from Settings defaults; never persisted from the panel.
  const toggleCategory = (cat: AdvisorCategory) => {
    setHiddenCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const dismissedSet = useMemo(() => new Set(dismissed), [dismissed]);
  const baseShown = useMemo(() => filterAdviceItems(items, {
    scope,
    activeSlot,
    modeledOnly,
    hiddenCategories,
    dismissed: new Set<string>(),
  }), [items, scope, activeSlot, modeledOnly, hiddenCategories]);
  const shown = useMemo(
    () => (highOnly ? baseShown.filter((item) => item.priority === 'high') : baseShown),
    [baseShown, highOnly],
  );
  const highCount = useMemo(() => baseShown.filter((item) => item.priority === 'high').length, [baseShown]);

  const scopeCounts = useMemo(() => {
    const base = filterAdviceItems(report.items, {
      scope: 'all',
      activeSlot,
      modeledOnly,
      hiddenCategories,
      dismissed: dismissedSet,
    });
    return adviceScopeCounts(base, activeSlot);
  }, [report.items, activeSlot, modeledOnly, hiddenCategories, dismissedSet]);

  const dismissedAmongReport = useMemo(
    () => report.items.filter((i) => dismissedSet.has(i.evidenceHash)).length,
    [report.items, dismissedSet],
  );

  const measuredBenchmark = useMemo(() => {
    for (const item of items) {
      const bench = item.evidence.benchmark;
      if (bench?.name) return bench;
    }
    return null;
  }, [items]);

  const triage = useMemo(() => buildAdvisorTriage(shown), [shown]);
  const moreCount = useMemo(
    () => triage.entries.reduce((sum, entry) => sum + (entry.kind === 'group' ? entry.items.length : 1), 0),
    [triage],
  );

  const handleDismiss = (item: AdviceItem) => {
    dismiss(item.id);
    onDismiss?.(item.id);
  };

  const handleFix = (fix: Extract<AdviceAction, { kind: 'apply-fix' }>['fix']) => {
    const res = applyAdviceFix(build, data, fix);
    setNotice(res.message);
    setApplied(res.changed);
    if (res.changed) onApplyBuild(res.build, res.message);
  };

  const handleAction = (item: AdviceItem, action: AdviceAction) => {
    switch (action.kind) {
      case 'apply-fix':
        handleFix(action.fix);
        return;
      case 'picker':
        onOpenPicker?.(action.picker);
        return;
      case 'navigate':
        if (action.target === 'slot' && action.slotIndex != null) onGoToSlot?.(action.slotIndex, action.anchor);
        else if (action.target === 'team') onGoToTeam?.(action.anchor);
        else if (action.target === 'coverage') onOpenCoverage?.();
        else if (action.target === 'optimizer') onOpenOptimizer?.();
        else if (action.target === 'numbers') onOpenNumbers?.();
        else if (action.target === 'workbench') onGoToTeam?.('overview');
        return;
      default:
        return;
    }
  };

  const actionAvailable = (action: AdviceAction): boolean => {
    switch (action.kind) {
      case 'apply-fix': return true;
      case 'picker': return !!onOpenPicker;
      case 'navigate':
        if (action.target === 'slot') return !!onGoToSlot;
        if (action.target === 'team' || action.target === 'workbench') return !!onGoToTeam;
        if (action.target === 'coverage') return !!onOpenCoverage;
        if (action.target === 'optimizer') return !!onOpenOptimizer;
        if (action.target === 'numbers') return !!onOpenNumbers;
        return false;
      default: return false;
    }
  };

  const resetFilters = () => {
    setModeledOnly(false);
    setHiddenCategories([]);
    setScope('all');
    setHighOnly(false);
  };

  const filledSlots = build.party.filter((s) => !!s.creatureId).length;
  const partySize = report.profile?.partySize ?? 6;
  const specName = report.profile?.spec?.name ?? 'No specialization';
  const profileCoveragePct = report.profile?.coverage?.modeledPct ?? 0;
  const modeledCount = counts.byConfidence.rules + counts.byConfidence.modeled + counts.byConfidence.measured;

  if (hook.pending) {
    return (
      <div className={`advisor-panel ${className}`.trim()} data-advisor-pending="true">
        <div className="adv-head">
          <div className="adv-head-top">
            <span className="eyebrow">Advisor · triage</span>
          </div>
          <p className="adv-lede" role="status">Analyzing build…</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`advisor-panel ${className}`.trim()} data-advisor-fingerprint={report.fingerprint}>
      <div className="adv-head">
        <div className="adv-head-top">
          <span className="eyebrow">Advisor · triage</span>
          <span className="adv-count-total" aria-label={`${counts.total} advisor items`}>
            {counts.total}
          </span>
          <InfoTip label="About coverage" content="Coverage is diagnostic, not strength." />
        </div>
        <div className="adv-stat-chips" role="group" aria-label="Advisor item counts by category">
          {ADVICE_CATEGORY_ORDER.map((cat) => {
            const count = counts.byCategory[cat];
            const off = hiddenCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                className={`adv-stat-chip is-${cat}${off ? ' is-off' : ''}${count === 0 ? ' is-zero' : ''}`}
                aria-pressed={!off}
                aria-label={`${ADVICE_CATEGORY_LABELS[cat]}: ${count} item${count === 1 ? '' : 's'} — toggle visibility`}
                onClick={() => toggleCategory(cat)}
              >
                <CategoryIcon category={cat} size={12} />
                <strong>{count}</strong>
                <span>{CATEGORY_SHORT[cat]}</span>
              </button>
            );
          })}
        </div>
        <div className="adv-context" aria-label="Build and scenario context">
          <span className="adv-context-chip"><em>Party</em><strong>{filledSlots}/{partySize}</strong></span>
          <span className="adv-context-chip"><em>Spec</em><strong>{specName}</strong></span>
          <span className="adv-context-chip"><em>Coverage</em><strong>{profileCoveragePct}%</strong></span>
          {context && (
            <span className="adv-context-chip is-wide" aria-label={`Scenario: ${context.scenarioLabel}`}>
              <em>Scenario</em><strong>{context.scenarioLabel}</strong>
            </span>
          )}
          {context && context.instability > 0 && (
            <span className="adv-context-chip is-warn" aria-label={`Realm Instability ${context.instability} of 5`}>
              <em>Instability</em><strong>{context.instability}/5</strong>
            </span>
          )}
          {context && <span className="adv-context-chip"><em>Gear</em><strong>{context.gear}</strong></span>}
          {measuredBenchmark && (
            <span
              className={`adv-context-chip is-wide${measuredBenchmark.stale ? ' is-warn' : ''}`}
              aria-label={`Benchmark: ${measuredBenchmark.name}${measuredBenchmark.settings ? `, ${measuredBenchmark.settings}` : ''}${measuredBenchmark.stale ? ', stale' : ''}`}
            >
              <em>Benchmark</em><strong>{measuredBenchmark.name}{measuredBenchmark.stale ? ' · stale' : ''}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="chip-row adv-filters" role="group" aria-label="Filter advisor">
        <button type="button" className={`chip${scope === 'all' ? ' is-active' : ''}`} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
          All <span className="chip-count">{scopeCounts.all}</span>
        </button>
        <button
          type="button"
          className={`chip${scope === 'slot' ? ' is-active' : ''}`}
          aria-pressed={scope === 'slot'}
          disabled={activeSlot == null}
          aria-label={activeSlot == null ? 'This slot (open a slot to filter advice to it)' : `Only Slot ${activeSlot + 1}`}
          onClick={() => setScope('slot')}
        >
          This slot <span className="chip-count">{scopeCounts.slot}</span>
        </button>
        <button type="button" className={`chip${scope === 'team' ? ' is-active' : ''}`} aria-pressed={scope === 'team'} onClick={() => setScope('team')}>
          Build <span className="chip-count">{scopeCounts.team}</span>
        </button>
        <button
          type="button"
          className={`chip adv-chip-high${highOnly ? ' is-active' : ''}`}
          aria-pressed={highOnly}
          disabled={highCount === 0 && !highOnly}
          aria-label={`High priority only: ${highCount} item${highCount === 1 ? '' : 's'}`}
          onClick={() => setHighOnly((v) => !v)}
        >
          High <span className="chip-count">{highCount}</span>
        </button>
        <button
          type="button"
          className={`chip${modeledOnly ? ' is-active' : ''}`}
          aria-pressed={modeledOnly}
          aria-label={`Modeled and measured only: ${modeledCount} items — hide heuristic advice`}
          onClick={() => setModeledOnly((v) => !v)}
        >
          Modeled <span className="chip-count">{modeledCount}</span>
        </button>
      </div>

      {notice && (
        <div className="adv-notice" role="status">
          <CheckCircle2 size={13} aria-hidden="true" />
          <span>{notice}</span>
          {applied && onUndo && (
            <button type="button" className="btn btn-sm btn-ghost adv-undo" onClick={() => { onUndo(); setNotice(null); setApplied(false); }}>
              <RotateCcw size={12} aria-hidden="true" /> Undo
            </button>
          )}
        </div>
      )}

      <div ref={bodyRef} className="adv-scroll">
        {report.items.length === 0 ? (
          <div className="adv-empty">
            <ShieldCheck size={20} aria-hidden="true" />
            <strong>No Advisor items</strong>
            <p>No advice.</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="adv-empty">
            <Info size={18} aria-hidden="true" />
            <p>No advice matches these filters.</p>
            <button type="button" className="link-btn" onClick={resetFilters}>Reset filters</button>
          </div>
        ) : (
          <>
            {triage.top.length > 0 && (
              <section className="adv-section" aria-label="Top priorities" data-advisor-section="top">
                <div className="adv-sec-head">
                  <h3>Top priorities</h3>
                  <span className="adv-sec-count">{triage.top.length}</span>
                </div>
                <ul className="adv-top-list">
                  {triage.top.map((item) => {
                    const available = item.actions.filter(actionAvailable);
                    const primary = advicePrimaryAction(item, actionAvailable);
                    const stale = item.confidence === 'measured'
                      && measuredAdviceIsStale(item, { buildFingerprint: report.fingerprint });
                    return (
                      <TopAdviceCard
                        key={item.id}
                        item={item}
                        available={available}
                        primary={primary}
                        stale={stale}
                        onAction={handleAction}
                        onDismiss={handleDismiss}
                      />
                    );
                  })}
                </ul>
              </section>
            )}
            {triage.entries.length > 0 && (
              <section className="adv-section" aria-label="More findings" data-advisor-section="more">
                <div className="adv-sec-head">
                  <h3>More findings</h3>
                  <span className="adv-sec-count">{moreCount}</span>
                </div>
                <ul className="adv-feed">
                  {triage.entries.map((entry) => {
                    if (entry.kind === 'group') {
                      return (
                        <AdviceGroupEntry
                          key={entry.key}
                          group={entry}
                          actionAvailable={actionAvailable}
                          onAction={handleAction}
                          onDismiss={handleDismiss}
                          fingerprint={report.fingerprint}
                        />
                      );
                    }
                    const item = entry.item;
                    const available = item.actions.filter(actionAvailable);
                    const primary = advicePrimaryAction(item, actionAvailable);
                    const stale = item.confidence === 'measured'
                      && measuredAdviceIsStale(item, { buildFingerprint: report.fingerprint });
                    return (
                      <CompactAdviceRow
                        key={entry.key}
                        item={item}
                        available={available}
                        primary={primary}
                        stale={stale}
                        onAction={handleAction}
                        onDismiss={handleDismiss}
                      />
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}

        {dismissedAmongReport > 0 && (
          <div className="adv-dismissed-note">
            <span>{dismissedAmongReport} dismissed.</span>
            <button type="button" className="link-btn" onClick={() => hook.clearDismissed()}>Show dismissed</button>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdvisorPanel;
