import {
  Fragment, useEffect, useId, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowLeftRight, BarChart3, CheckCircle2, ChevronDown, Copy, Download,
  ExternalLink, FileText, FlaskConical, Info, Layers, Link2, Loader2, Play, Plus, Printer, RotateCcw, Scale, Search,
  Share2, ShieldCheck, Sparkles, Trash2, Trophy, Undo2, Upload, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import {
  clearComparePicks,
  coverageOptionsSignature,
  defaultSharedAnchors,
  formatCompareKey,
  initialCompareSelection,
  loadComparePicks,
  myBuildEntry,
  normalizeCompareKeys,
  parseCompareKey,
  recordCoverageCacheKey,
  resolveCompareEntries,
  resolveCompareEntriesDetailed,
  savedBuildCoverageCacheKey,
  savedBuildKeysForCompare,
  saveComparePicks,
  sharedEntry,
  suggestRelevantLibrary,
  type CompareEntry,
  type ComparePickDiagnostic,
  type LibrarySuggestion,
} from '../../lib/compare';
import {
  buildCompareSearch,
  buildCompareShareLink,
  clearCompareScenarioSet,
  loadCompareScenarioSet,
  parseCompareShareLocation,
  saveCompareScenarioSet,
} from '../../lib/compareShare';
import {
  buildCompareCsv,
  buildCompareMarkdown,
  buildSourceComparison,
  coverageCaution,
  coverageInfoFromSummary,
  coverageSummaryText,
  diffBuilds,
  diffChangedLines,
  missingPlanItems,
  sourceKindLabel,
  type CompareColumn,
  type CompareReportInput,
  type CoverageInfo,
  type LoadoutDiff,
  type SourceComparison,
} from '../../lib/compareReport';
import {
  COMPARE_STATUS_DEFINITIONS,
  type CompareScenarioReportOverview,
  type CompareScenarioReportScenario,
} from '../../lib/compareScenarioReport';
import { sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel } from '../../lib/sharedBuilds';
import { deriveParty } from '../../lib/sim/derive';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import type { SimOptions, SimResult } from '../../lib/sim/types';
import { resolveCompareDefaults, type ResolvedCompareDefaults } from '../settings/settingsDefaults';
import {
  COMPARE_MAX_SCENARIO_PICKS,
  COMPARE_SCENARIO_SET_VERSION,
  DEFAULT_GATE_DIFFICULTY,
  classifyCurrentScenario,
  extractCompareBuildSignal,
  findCompareScenarioDef,
  getCompareScenarioLibrary,
  pickKeyOf,
  resolveCompareScenarioPlan,
  scenarioDefBlockedReason,
  scenarioDefIsSimulatable,
  typeLabelForScenarioDef,
  type CompareBuildSignal,
  type CompareScenarioDiagnostic,
  type CompareScenarioPickSpec,
  type CompareScenarioPlan,
  type CurrentScenarioClassification,
  type ResolvedCompareScenarioPick,
  type ResolvedCompareScenarioPlan,
} from '../../lib/sim/compareScenarios';
import {
  COMPARE_OUTCOME_LABELS,
  MECHANISM_FIELDS,
  compareEvalCacheKey,
  buildCompareOverview,
  evaluateCompareBuild,
  evaluateScenarioOutcome,
  getCachedCompareEvaluation,
  losingMetricsForIndex,
  type CompareEvalOutcome,
  type CompareMetricView,
  type CompareOutcomeCell,
  type CompareOverview,
  type CompareScenarioOutcome,
} from '../../lib/sim/compareEvaluate';
import { buildStaticAdvice, type AdviceItem } from '../../lib/advisor';
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan, ScenarioDef, SharedBuildRecord } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState, Modal } from '../../components/ui';
import {
  Accordion, Chip, EmberField, EmptyDiorama, Panel, RuneCorners, SectionHead, StatTile,
} from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { copyTextToClipboard } from '../../lib/submissions';
import { renderStatusText } from '../../lib/statusText';
import { ReplayModal } from './replay';
import { ArenaBoard } from './compare/ArenaBoard';
import { ScenarioTabs } from './compare/ScenarioTabs';
import { ScenarioMatrix } from './compare/ScenarioMatrix';
import { ScenarioSetEditor } from './compare/ScenarioSetEditor';
import { ScenarioAddModal } from './compare/ScenarioAddModal';
import { NextUpgradesDetails } from './compare/NextUpgrades';
import { PartyStrip } from './compare/PartyStrip';
import { CompareDrawer } from './compare/CompareDrawer';
import {
  CoverageDetail, EnemyCoverageList, MechanismChips, MetricComparisonTable, SingleBuildMetricTable, SlotDetails, SourceComparisonTable,
} from './compare/CompareBits';
import {
  activeScenarioLeader, buildArenaInsights, numbersHandoffForPick, replayCacheKey, scenarioReplayOptions,
} from './compare/arenaModel';
import type {
  CompareDrawerState, ReplayLoadingState, ReplayViewState, ScenarioPanelData,
} from './compare/types';
import '../sim/sim.css';
import './compare.css';


const MAX_COMPARE = 3;
const COVERAGE_SHORTLIST = 32;
const LIB_PAGE_SIZE = 40;
const SOURCE_ROW_LIMIT = 10;
const SCENARIO_SOURCE_TOP = 5;
const MAX_SUGGESTION_REASONS = 6;

type PickTab = 'suggested' | 'library' | 'mine';
type PickerState = { mode: 'add' } | { mode: 'swap'; index: number };
type ScenarioModalState = { mode: 'add' } | { mode: 'replace'; index: number };

interface NoticeState {
  text: string;
  undo?: { keys: string[]; pathname: string };
  link?: { to: string; label: string };
}


type ScenarioJob = {
  jobKey: string;
  entryKey: string;
  pickKey: string;
  build: Build;
  options: SimOptions;
  cacheKey: string;
};

type JobEvalState = CompareEvalOutcome | { pending: true };

interface InitialCompareState {
  picks: string[];
  diagnostics: ComparePickDiagnostic[];
  embeddedBuilds: Build[];
  linkSnapshot: SimOptions | null;
  useLinkSettings: boolean;
  settingsInvalid: boolean;
  scenarioPlanInitial: CompareScenarioPlan;
  scenarioDiagnosticsInitial: CompareScenarioDiagnostic[];
}

function autoPlanPlaceholder(gateDifficulty = DEFAULT_GATE_DIFFICULTY): CompareScenarioPlan {
  return {
    version: COMPARE_SCENARIO_SET_VERSION,
    mode: 'auto',
    picks: [],
    gateDifficulty,
  };
}

function fmtInt(n: number): string {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—';
}

// ---------------------------------------------------------------------------
// Coverage cache + shortlist computation (scenario-independent signature)
// ---------------------------------------------------------------------------

const coverageCaches = new WeakMap<object, Map<string, CoverageInfo | null>>();

function coverageCacheFor(index: DataIndexes): Map<string, CoverageInfo | null> {
  let cache = coverageCaches.get(index);
  if (!cache) {
    cache = new Map<string, CoverageInfo | null>();
    coverageCaches.set(index, cache);
  }
  if (cache.size > 6000) cache.clear();
  return cache;
}

function cachedCoverageInfo(
  cacheKey: string,
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  cache: Map<string, CoverageInfo | null>,
): CoverageInfo | null {
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
  let info: CoverageInfo | null = null;
  try {
    info = coverageInfoFromSummary(deriveParty(build, data, index, options).coverage);
  } catch {
    info = null;
  }
  cache.set(cacheKey, info);
  return info;
}

function coverageInfoForBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): CoverageInfo | null {
  const sig = coverageOptionsSignature(options);
  const cache = coverageCacheFor(index);
  return cachedCoverageInfo(savedBuildCoverageCacheKey(sig, build), build, data, index, options, cache);
}

function coverageInfoForRecord(
  record: SharedBuildRecord,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): CoverageInfo | null {
  const sig = coverageOptionsSignature(options);
  const cache = coverageCacheFor(index);
  return cachedCoverageInfo(recordCoverageCacheKey(sig, record), record.build, data, index, options, cache);
}

function coverageInfoForEntry(
  entry: CompareEntry,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): CoverageInfo | null {
  return entry.record
    ? coverageInfoForRecord(entry.record, data, index, options)
    : coverageInfoForBuild(entry.build, data, index, options);
}

function computeCoverageMap(
  anchorBuild: Build | null,
  extraEntries: CompareEntry[],
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): Record<string, number> {
  const map: Record<string, number> = {};
  if (!anchorBuild) return map;

  const anchorInfo = coverageInfoForBuild(anchorBuild, data, index, options);
  if (anchorInfo) {
    map[anchorBuild.id] = anchorInfo.pct;
    const originId = sharedOriginOf(data, anchorBuild)?.id ?? anchorBuild.originSharedId;
    if (originId) map[originId] = anchorInfo.pct;
  }

  const base = suggestRelevantLibrary(anchorBuild, data, index, COVERAGE_SHORTLIST, { preferCoverage: false });
  for (const suggestion of base) {
    const info = coverageInfoForRecord(suggestion.record, data, index, options);
    if (info) map[suggestion.record.id] = info.pct;
  }
  for (const entry of extraEntries) {
    if (entry.record) {
      const info = coverageInfoForRecord(entry.record, data, index, options);
      if (info) map[entry.record.id] = info.pct;
    } else {
      const info = coverageInfoForBuild(entry.build, data, index, options);
      if (info) {
        map[entry.build.id] = info.pct;
        const originId = sharedOriginOf(data, entry.build)?.id ?? entry.build.originSharedId;
        if (originId) map[originId] = info.pct;
      }
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Persistence / initial picks + scenario plan
// ---------------------------------------------------------------------------

function mergeBuilds(local: Build[], embedded: Build[]): Build[] {
  if (!embedded || embedded.length === 0) return local;
  const ids = new Set(local.map((b) => b.id));
  const extra = embedded.filter((b) => b && !ids.has(b.id));
  return extra.length > 0 ? [...local, ...extra] : local;
}

function embeddedDiagnostics(parsed: ReturnType<typeof parseCompareShareLocation>): ComparePickDiagnostic[] {
  if (parsed.embeddedFailed <= 0) return [];
  return [{
    key: 'sc',
    reason: 'invalid',
    message: `${parsed.embeddedFailed} embedded saved-build share code${parsed.embeddedFailed === 1 ? '' : 's'} in this link could not be read.`,
  }];
}

function autoFillPicks(args: Pick<{ id?: string; anchorBuild: Build | null; builds: Build[]; data: AppData; index: DataIndexes; options: SimOptions }, 'id' | 'anchorBuild' | 'builds' | 'data' | 'index' | 'options'>): string[] {
  const { id, anchorBuild, builds, data, index, options } = args;
  if (id && !anchorBuild) return [];
  const bootstrapAnchor = id
    ? anchorBuild
    : initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0]?.build ?? null;
  const coverageByRecord = computeCoverageMap(bootstrapAnchor, [], data, index, options);
  const selection = initialCompareSelection({
    anchor: id ? anchorBuild : undefined,
    myBuilds: builds,
    data,
    index,
    limit: MAX_COMPARE,
    coverageByRecord,
    preferCoverage: true,
  });
  return selection.entries.map((entry) => entry.key);
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked/unavailable: fall back to built-in defaults
  }
  return null;
}

function initialScenarioPlanFor(
  parsed: ReturnType<typeof parseCompareShareLocation>,
  scope: string,
  defaults: ResolvedCompareDefaults,
): { plan: CompareScenarioPlan; diagnostics: CompareScenarioDiagnostic[] } {
  if (parsed.hasScenarioSetParam) {
    const diags = parsed.scenarioSetDiagnostics;
    if (parsed.scenarioSet) {
      if (parsed.scenarioSet.mode === 'auto') {
        return { plan: autoPlanPlaceholder(parsed.scenarioSet.gateDifficulty), diagnostics: diags };
      }
      // Empty custom set is only accepted when no picks were rejected; otherwise fall back to auto.
      if (parsed.scenarioSet.picks.length > 0 || diags.length === 0) {
        return { plan: parsed.scenarioSet, diagnostics: diags };
      }
    }
    return { plan: autoPlanPlaceholder(), diagnostics: diags };
  }
  if (parsed.settings) {
    // Legacy s= link (no set=): auto plan with the explicit scenario included as current (first).
    return { plan: autoPlanPlaceholder(), diagnostics: [] };
  }
  if (!parsed.hasPicksParam) {
    let storedAutoGate = DEFAULT_GATE_DIFFICULTY;
    const stored = loadCompareScenarioSet(scope);
    if (stored?.plan && !stored.invalid) {
      // A saved custom session set is a session override; an auto placeholder is not.
      if (stored.plan.mode === 'custom' && stored.plan.picks.length > 0) {
        return { plan: stored.plan, diagnostics: [] };
      }
      if (stored.plan.mode === 'auto') storedAutoGate = stored.plan.gateDifficulty;
    }
    if (defaults.scenarioMode === 'custom' && defaults.defaultSet && defaults.defaultSet.picks.length > 0) {
      return { plan: { ...defaults.defaultSet, mode: 'custom' }, diagnostics: [] };
    }
    return { plan: autoPlanPlaceholder(storedAutoGate), diagnostics: [] };
  }
  return { plan: autoPlanPlaceholder(), diagnostics: [] };
}

function resolveInitialCompare(args: {
  id?: string;
  anchorBuild: Build | null;
  builds: Build[];
  data: AppData;
  index: DataIndexes;
  scope: string;
  search: string;
  options: SimOptions;
  defaults: ResolvedCompareDefaults;
}): InitialCompareState {
  const { id, anchorBuild, builds, data, index, scope, search, defaults } = args;
  const parsed = parseCompareShareLocation(search, data, index);
  const embeddedBuilds = parsed.embeddedBuilds;
  const allBuilds = mergeBuilds(builds, embeddedBuilds);
  const linkSnapshot = parsed.settings;
  const useLinkSettings = !!linkSnapshot;
  const diagBase = embeddedDiagnostics(parsed);
  const settingsInvalid = parsed.settingsInvalid;
  const scenarioInit = initialScenarioPlanFor(parsed, scope, defaults);

  const baseState = {
    embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid,
    scenarioPlanInitial: scenarioInit.plan,
    scenarioDiagnosticsInitial: scenarioInit.diagnostics,
  };

  if (parsed.hasPicksParam) {
    const raw = parsed.picks;
    if (id && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      const rest = normalizeCompareKeys(raw).filter((k) => k !== anchorKey);
      const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], allBuilds, data, MAX_COMPARE);
      const diagnostics = combined.diagnostics.filter((d) => d.key !== anchorKey);
      return { ...baseState, picks: combined.entries.map((e) => e.key), diagnostics: [...diagBase, ...diagnostics] };
    }
    const res = resolveCompareEntriesDetailed(raw, allBuilds, data, MAX_COMPARE);
    return { ...baseState, picks: res.entries.map((e) => e.key), diagnostics: [...diagBase, ...res.diagnostics] };
  }

  if (id && !anchorBuild) {
    return { ...baseState, picks: [], diagnostics: diagBase };
  }

  // No explicit `b=`/link/session picks: fall back to saved Settings default picks, then auto-fill.
  const sessionRaw = normalizeCompareKeys(loadComparePicks(scope));
  if (sessionRaw.length > 0) {
    if (id && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      const rest = sessionRaw.filter((k) => k !== anchorKey);
      const rawResolved = resolveCompareEntriesDetailed(rest, allBuilds, data, MAX_COMPARE);
      if (rawResolved.entries.length > 0) {
        const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], allBuilds, data, MAX_COMPARE);
        return { ...baseState, picks: combined.entries.map((e) => e.key), diagnostics: [...diagBase] };
      }
    } else {
      const res = resolveCompareEntriesDetailed(sessionRaw, allBuilds, data, MAX_COMPARE);
      if (res.entries.length > 0) {
        return { ...baseState, picks: res.entries.map((e) => e.key), diagnostics: [...diagBase] };
      }
    }
  }

  const hasExplicitLink = parsed.hasSettingsParam || parsed.hasScenarioSetParam || parsed.hasEmbeddedParam;
  const defaultRaw = hasExplicitLink ? [] : normalizeCompareKeys(defaults.defaultPicks);
  if (defaultRaw.length > 0) {
    if (id && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      const rest = defaultRaw.filter((k) => k !== anchorKey);
      const rawResolved = resolveCompareEntriesDetailed(rest, allBuilds, data, MAX_COMPARE);
      if (rawResolved.entries.length > 0) {
        const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], allBuilds, data, MAX_COMPARE);
        return { ...baseState, picks: combined.entries.map((e) => e.key), diagnostics: [...diagBase] };
      }
    } else {
      const res = resolveCompareEntriesDetailed(defaultRaw, allBuilds, data, MAX_COMPARE);
      if (res.entries.length > 0) {
        return { ...baseState, picks: res.entries.map((e) => e.key), diagnostics: [...diagBase] };
      }
    }
  }

  const autoOptions = linkSnapshot ?? args.options;
  const autoKeys = autoFillPicks({ id, anchorBuild, builds: allBuilds, data, index, options: autoOptions });
  return { ...baseState, picks: normalizeCompareKeys(autoKeys), diagnostics: [...diagBase] };
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

function hasCreatures(build: Build): boolean {
  return (build.party ?? []).some((slot) => !!slot.creatureId);
}

function creatureCount(build: Build): number {
  return (build.party ?? []).filter((slot) => !!slot.creatureId).length;
}

function specNameForBuild(build: Build, index: DataIndexes): string {
  if (!build.specializationId) return 'Any specialization';
  return index.specById.get(build.specializationId)?.name ?? build.specializationId;
}

function sharedAuthorName(rec: SharedBuildRecord): string {
  return rec.author?.trim() || rec.credit?.trim() || 'Unknown submitter';
}

function sharedReviewerName(rec: SharedBuildRecord): string {
  return rec.reviewer?.trim() || 'reviewer';
}

function sharedPartyCount(rec: SharedBuildRecord): number {
  const raw = rec.extras?.creatureCount;
  const count = typeof raw === 'number' && Number.isFinite(raw)
    ? raw
    : (rec.build?.party ?? []).filter((slot) => !!slot?.creatureId).length;
  return Math.max(0, Math.min(6, Math.round(count)));
}

function sharedMeta(rec: SharedBuildRecord): string {
  const bits: string[] = [sharedSpecLabel(rec), `Submitted by ${sharedAuthorName(rec)}`, `${sharedPartyCount(rec)}/6 creatures`];
  if (rec.stageLabel?.trim()) bits.push(rec.stageLabel.trim());
  if (rec.rd != null && Number.isFinite(rec.rd)) bits.push(`Tested RD ${rec.rd}`);
  return bits.join(' · ');
}

function savedMetaForBuild(build: Build, index: DataIndexes, data: AppData): string {
  const bits: string[] = [specNameForBuild(build, index), `${creatureCount(build)}/6 creatures`];
  const origin = sharedOriginOf(data, build);
  if (origin) {
    bits.push('Based on a shared build');
    if (origin.rd != null && Number.isFinite(origin.rd)) bits.push(`Tested RD ${origin.rd}`);
    if (origin.stageLabel?.trim()) bits.push(origin.stageLabel.trim());
  }
  return bits.join(' · ');
}

function savedMeta(entry: CompareEntry, index: DataIndexes, data: AppData): string {
  return savedMetaForBuild(entry.build, index, data);
}

function safeExternalUrl(url: string | null | undefined): string | null {
  const clean = typeof url === 'string' ? url.trim() : '';
  return /^https?:\/\//i.test(clean) ? clean : null;
}

function SharedLinks({ record, className = 'compare-shared-links' }: { record: SharedBuildRecord; className?: string }) {
  const sourceUrl = safeExternalUrl(record.sourceUrl);
  const plannerUrl = safeExternalUrl(record.plannerUrl);
  if (!sourceUrl && !plannerUrl) return null;
  return (
    <span className={className}>
      {sourceUrl && (
        <a href={sourceUrl} target="_blank" rel="noreferrer noopener">Source <ExternalLink size={10} aria-hidden="true" /></a>
      )}
      {plannerUrl && (
        <a href={plannerUrl} target="_blank" rel="noreferrer noopener">Planner link <ExternalLink size={10} aria-hidden="true" /></a>
      )}
    </span>
  );
}

function sharedSearchText(rec: SharedBuildRecord, index: DataIndexes): string {
  const creatureNames: string[] = [];
  for (const slot of rec.build?.party ?? []) {
    if (slot?.creatureId) creatureNames.push(index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId);
    if (slot?.fusionId) creatureNames.push(index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId);
  }
  return [
    rec.name, rec.buildName, rec.author, rec.credit, sharedSpecLabel(rec), rec.stageLabel, rec.description, rec.setup,
    rec.turnOrder, rec.macros, rec.statPriorities, rec.matchups, rec.weakness, rec.whenToUse, rec.gate, rec.mandatory,
    rec.anointNotes, rec.relicNotes, rec.changelog, rec.reviewerNote,
    Array.isArray(rec.contentWarnings) ? rec.contentWarnings.join(' ') : '',
    Array.isArray(rec.tags) ? rec.tags.join(' ') : '',
    creatureNames.join(' '),
    (rec.build?.party ?? []).map((slot) => slot?.notes ?? '').join(' '),
  ].filter(Boolean).join(' ').toLowerCase();
}

function savedSearchText(build: Build, index: DataIndexes): string {
  const creatureNames: string[] = [];
  for (const slot of build.party ?? []) {
    if (slot?.creatureId) creatureNames.push(index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId);
    if (slot?.fusionId) creatureNames.push(index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId);
  }
  return [build.name, specNameForBuild(build, index), creatureNames.join(' '), build.notes ?? ''].join(' ').toLowerCase();
}

function originIdForBuild(data: AppData, build: Build): string | null {
  const origin = sharedOriginOf(data, build);
  return origin?.id ?? build.originSharedId ?? null;
}

function originIdForEntry(data: AppData, entry: CompareEntry): string | null {
  if (entry.record?.id) return entry.record.id;
  return originIdForBuild(data, entry.build);
}

function cardReasons(
  entry: CompareEntry,
  suggestion: LibrarySuggestion | undefined,
  coveragePct: number | null,
): string[] {
  const out: string[] = [];
  const push = (text: string) => {
    if (text && !out.includes(text)) out.push(text);
  };
  if (suggestion) for (const reason of suggestion.reasons) push(reason);
  const rec = entry.record;
  if (rec) {
    if (rec.experimental && !out.some((reason) => /experimental/i.test(reason))) push('Submitter flagged experimental');
    if (coveragePct != null && !out.some((reason) => /coverage/i.test(reason))) {
      push(`${coveragePct}% modeled coverage`);
    }
  } else if (coveragePct != null) {
    push(`${coveragePct}% modeled coverage`);
  }
  return out.slice(0, MAX_SUGGESTION_REASONS);
}

function readRouteNotice(state: unknown): NoticeState | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as { notice?: unknown; undo?: unknown };
  if (typeof s.notice !== 'string' || !s.notice.trim()) return null;
  let undo: NoticeState['undo'];
  if (s.undo && typeof s.undo === 'object') {
    const u = s.undo as { keys?: unknown; pathname?: unknown };
    if (Array.isArray(u.keys) && typeof u.pathname === 'string') {
      undo = { keys: normalizeCompareKeys(u.keys), pathname: u.pathname };
    }
  }
  return { text: s.notice.trim(), undo };
}

function diagnosticLabel(reason: ComparePickDiagnostic['reason']): string {
  switch (reason) {
    case 'localOnly': return 'Local only';
    case 'unavailable': return 'Unavailable';
    case 'dedupedOrigin': return 'Duplicate origin';
    case 'duplicate': return 'Duplicate';
    case 'limit': return 'Limit';
    default: return 'Invalid';
  }
}

function scenarioDiagnosticLabel(reason: CompareScenarioDiagnostic['reason']): string {
  switch (reason) {
    case 'profileOnly': return 'Profile only';
    case 'unavailable': return 'Unavailable';
    case 'duplicate': return 'Duplicate';
    case 'limit': return 'Limit';
    case 'legacy': return 'Legacy';
    case 'currentUnavailable': return 'Current';
    case 'unknown': return 'Unknown';
    default: return 'Invalid';
  }
}

function mergeScenarioDiagnostics(a: CompareScenarioDiagnostic[], b: CompareScenarioDiagnostic[]): CompareScenarioDiagnostic[] {
  const out: CompareScenarioDiagnostic[] = [];
  const seen = new Set<string>();
  for (const d of [...a, ...b]) {
    const key = `${d.key}|${d.reason}|${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

function RecoveryBanner({
  diagnostics, onDismiss, onAdd, onAutoFill, onOpenGlobal,
}: {
  diagnostics: ComparePickDiagnostic[];
  onDismiss: () => void;
  onAdd?: () => void;
  onAutoFill?: () => void;
  onOpenGlobal?: () => void;
}) {
  if (diagnostics.length === 0) return null;
  return (
    <div className="compare-recovery" role="status" aria-live="polite">
      <AlertTriangle size={15} aria-hidden="true" />
      <div className="compare-recovery-body">
        <strong>Some picks from this link couldn't be included</strong>
        <ul className="compare-recovery-list">
          {diagnostics.map((d, i) => (
            <li key={`${d.key}-${d.reason}-${i}`} className={`compare-diagnostic is-${d.reason}`} data-reason={d.reason}>
              <span className="compare-diagnostic-tag">{diagnosticLabel(d.reason)}</span>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
        <div className="compare-recovery-actions">
          {onAdd && (
            <button type="button" className="btn btn-sm" onClick={onAdd}>
              <Plus size={12} aria-hidden="true" /> Add builds manually
            </button>
          )}
          {onAutoFill && (
            <button type="button" className="btn btn-sm btn-gold" onClick={onAutoFill}>
              <Sparkles size={12} aria-hidden="true" /> Auto-fill picks instead
            </button>
          )}
          {onOpenGlobal && (
            <button type="button" className="btn btn-sm" onClick={onOpenGlobal}>
              Open global Compare
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </div>
  );
}

function ScenarioDiagnosticsBanner({
  diagnostics, onDismiss, onRepick, showRepick,
}: {
  diagnostics: CompareScenarioDiagnostic[];
  onDismiss: () => void;
  onRepick: () => void;
  showRepick: boolean;
}) {
  if (diagnostics.length === 0) return null;
  return (
    <div className="compare-recovery compare-scenario-recovery" role="status" aria-live="polite">
      <AlertTriangle size={15} aria-hidden="true" />
      <div className="compare-recovery-body">
        <strong>Some benchmark scenarios from this link or saved set couldn't be included</strong>
        <ul className="compare-recovery-list">
          {diagnostics.map((d, i) => (
            <li key={`${d.key}-${d.reason}-${i}`} className={`compare-diagnostic is-${d.reason}`} data-reason={d.reason}>
              <span className="compare-diagnostic-tag">{scenarioDiagnosticLabel(d.reason)}</span>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
        <div className="compare-recovery-actions">
          {showRepick && (
            <button type="button" className="btn btn-sm btn-gold" onClick={onRepick}>
              <Sparkles size={12} aria-hidden="true" /> Auto-pick scenarios instead
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </div>
  );
}

function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}

function downloadTextFile(filename: string, content: string, mime: string) {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // download unavailable (private mode / sandbox): ignore
  }
}
function sharedIdLabel(data: AppData, entry: CompareEntry): string {
  const origin = entry.record ?? sharedOriginOf(data, entry.build);
  return origin?.name ?? 'shared build';
}

function displayNoTeamRows(rows: { key: string; values: string[] }[], _showDiffOnly: boolean): boolean {
  return rows.length === 0;
}

// ---------------------------------------------------------------------------
// Scenario panel computation
// ---------------------------------------------------------------------------

function buildScenarioPanelsFromOutcomes(
  entries: CompareEntry[],
  picks: ResolvedCompareScenarioPick[],
  outcomeFor: (entry: CompareEntry, pick: ResolvedCompareScenarioPick) => CompareEvalOutcome | null,
): ScenarioPanelData[] {
  return picks.map((pick) => {
    const pendingIndices: number[] = [];
    const columns: CompareColumn[] = entries.map((entry, i) => {
      const outcome = outcomeFor(entry, pick);
      if (!outcome) {
        pendingIndices.push(i);
        return { key: entry.key, name: entry.name, result: null, error: null, empty: false };
      }
      return { key: entry.key, name: entry.name, result: outcome.result, error: outcome.error, empty: outcome.empty };
    });
    const isClear = pick.resolved.objective === 'clear';
    const { rows, outcome } = evaluateScenarioOutcome({
      pickKey: pick.key,
      title: pick.label,
      profile: pick.profile,
      columns,
      horizon: pick.options.horizon,
      isClear,
      pendingIndices,
    });
    let targetHp: number | null = null;
    if (isClear) {
      for (const col of columns) {
        const hp = col.result?.expected.encounterHp ?? col.result?.expected.targetHp;
        if (hp != null && Number.isFinite(hp) && hp > 0) { targetHp = hp; break; }
      }
    }
    return {
      pick, columns, rows, outcome, isClear, pendingIndices, targetHp,
      sourceComparison: buildSourceComparison(columns.map((c) => c.result?.expected.breakdown ?? null)),
    };
  });
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ComparePage() {
  const { id } = useParams<{ id?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild } = useBuilds();
  const anchorBuild = useBuild(id);
  const isBuildRoute = !!id;
  const isAnchorRoute = isBuildRoute && !!anchorBuild;
  const scope = isAnchorRoute ? `build:${id}` : 'global';
  const sharedRecords = useMemo(() => sharedBuildsOf(data), [data]);

  const [compareDefaults] = useState<ResolvedCompareDefaults>(() => resolveCompareDefaults(safeLocalStorage()));
  const [myOptions, setMyOptions] = useState<SimOptions>(() => JSON.parse(JSON.stringify(compareDefaults.baseSettings)) as SimOptions);
  const [routeNotice] = useState<NoticeState | null>(() => readRouteNotice(location.state));

  const [initial] = useState<InitialCompareState>(() => resolveInitialCompare({
    id,
    anchorBuild,
    builds,
    data,
    index,
    scope,
    search: location.search,
    options: myOptions,
    defaults: compareDefaults,
  }));

  const [picks, setPicks] = useState<string[]>(initial.picks);
  const [diagnostics, setDiagnostics] = useState<ComparePickDiagnostic[]>(initial.diagnostics);
  const [embeddedBuilds, setEmbeddedBuilds] = useState<Build[]>(initial.embeddedBuilds);
  const [linkSnapshot, setLinkSnapshot] = useState<SimOptions | null>(initial.linkSnapshot);
  const [useLinkSettings, setUseLinkSettings] = useState<boolean>(initial.useLinkSettings);
  const [settingsInvalid, setSettingsInvalid] = useState<boolean>(initial.settingsInvalid);

  const [scenarioPlan, setScenarioPlan] = useState<CompareScenarioPlan>(initial.scenarioPlanInitial);
  const [scenarioDiagnostics, setScenarioDiagnostics] = useState<CompareScenarioDiagnostic[]>(initial.scenarioDiagnosticsInitial);
  const [scenarioDiagDismissed, setScenarioDiagDismissed] = useState(false);
  const [activeScenarioKey, setActiveScenarioKey] = useState<string | null>(null);

  const options = useLinkSettings && linkSnapshot ? linkSnapshot : myOptions;
  const linkSettingsActive = useLinkSettings && !!linkSnapshot;

  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerTab, setPickerTab] = useState<PickTab>('suggested');
  const [libQuery, setLibQuery] = useState('');
  const [myQuery, setMyQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libLimit, setLibLimit] = useState(LIB_PAGE_SIZE);
  const [scenarioModal, setScenarioModal] = useState<ScenarioModalState | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(() => routeNotice);
  const [shareOpen, setShareOpen] = useState(false);
  const [includeSaved, setIncludeSaved] = useState(false);
  const [includeSettings, setIncludeSettings] = useState(true);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showDeltas, setShowDeltas] = useState(false);
  const [showDiffOnly, setShowDiffOnly] = useState(false);
  const [trayCleared, setTrayCleared] = useState<boolean>(() => (
    initial.picks.length === 0 && parseCompareShareLocation(location.search).hasPicksParam
  ));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [evalTick, setEvalTick] = useState(0);
  const [showRawNumbers, setShowRawNumbers] = useState(false);
  const [drawer, setDrawer] = useState<CompareDrawerState>(null);
  const [replayLoading, setReplayLoading] = useState<ReplayLoadingState | null>(null);
  const [replayView, setReplayView] = useState<ReplayViewState | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const replayCacheRef = useRef<Map<string, SimResult>>(new Map());
  const replayReqRef = useRef(0);
  const replayTimerRef = useRef<number | null>(null);
  const reopenScenariosDrawerRef = useRef(false);

  useEffect(() => {
    if (!exportMenuOpen) return undefined;
    const close = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('.compare-export-menu')) return;
      setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [exportMenuOpen]);

  // Print/PDF: temporarily expand coverage + detail <details> so inspection content is included, then restore.
  useEffect(() => {
    const before = () => {
      document.querySelectorAll<HTMLDetailsElement>('.compare-cov-card, .compare-cov-assumptions, details.compare-print-expand').forEach((el) => {
        if (!el.open) {
          el.dataset.printOpened = '1';
          el.open = true;
        }
      });
    };
    const after = () => {
      document.querySelectorAll<HTMLDetailsElement>('[data-print-opened="1"]').forEach((el) => {
        el.open = false;
        delete el.dataset.printOpened;
      });
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  useEffect(() => () => {
    replayReqRef.current += 1;
    if (replayTimerRef.current != null) window.clearTimeout(replayTimerRef.current);
  }, []);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const shareUrlRef = useRef<HTMLTextAreaElement>(null);
  const shareUrlId = useId();

  const picksRef = useRef(picks);
  picksRef.current = picks;
  const lastObservedSearchRef = useRef(location.search);

  // Clear one-shot route state (notice/undo handed over from a navigation) without touching the URL query.
  useEffect(() => {
    if (routeNotice && location.state) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const ms = notice.undo ? 7000 : notice.link ? 6000 : 3200;
    const t = window.setTimeout(() => setNotice(null), ms);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!shareOpen) return;
    setShareStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareOpen, includeSaved, includeSettings]);

  const allBuilds = useMemo(() => mergeBuilds(builds, embeddedBuilds), [builds, embeddedBuilds]);
  const embeddedIds = useMemo(() => new Set(embeddedBuilds.map((b) => b.id)), [embeddedBuilds]);

  const entries = useMemo(
    () => resolveCompareEntries(picks, allBuilds, data, MAX_COMPARE),
    [picks, allBuilds, data],
  );

  useEffect(() => {
    if (drawer?.kind === 'build' && drawer.index >= entries.length) setDrawer(null);
  }, [drawer, entries.length]);

  const anchorEntry = entries[0] ?? null;

  const signals = useMemo(
    () => entries.map((entry) => extractCompareBuildSignal(entry, data, index)),
    [entries, data, index],
  );
  const signalByKey = useMemo(() => {
    const map = new Map<string, CompareBuildSignal>();
    for (const sig of signals) map.set(sig.entryKey, sig);
    return map;
  }, [signals]);

  const resolvedScenarios = useMemo<ResolvedCompareScenarioPlan>(() => resolveCompareScenarioPlan({
    plan: scenarioPlan,
    baseOptions: options,
    data,
    index,
    signals,
    currentFirst: linkSettingsActive,
  }), [scenarioPlan, options, data, index, signals, linkSettingsActive]);

  const effectivePlan = useMemo<CompareScenarioPlan>(() => ({
    version: COMPARE_SCENARIO_SET_VERSION,
    mode: resolvedScenarios.mode,
    picks: resolvedScenarios.picks.map((p) => p.spec),
    gateDifficulty: resolvedScenarios.gateDifficulty,
  }), [resolvedScenarios]);
  const effectivePlanKey = useMemo(
    () => JSON.stringify([effectivePlan.mode, effectivePlan.gateDifficulty, effectivePlan.picks.map(pickKeyOf)]),
    [effectivePlan],
  );

  const effectiveScenarioDiagnostics = useMemo(
    () => (scenarioDiagDismissed ? [] : mergeScenarioDiagnostics(scenarioDiagnostics, resolvedScenarios.diagnostics)),
    [scenarioDiagDismissed, scenarioDiagnostics, resolvedScenarios.diagnostics],
  );

  const defaultAnchorEntry = useMemo<CompareEntry | null>(() => {
    if (isAnchorRoute && anchorBuild) return myBuildEntry(anchorBuild);
    if (isBuildRoute) return null;
    if (builds.length === 0) {
      const [anchor] = defaultSharedAnchors(data, index, 1);
      return anchor ? sharedEntry(anchor) : null;
    }
    return initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0] ?? null;
  }, [isAnchorRoute, isBuildRoute, anchorBuild, builds, data, index]);

  const coverageMap = useMemo(() => {
    if (isBuildRoute && !anchorBuild) return {} as Record<string, number>;
    const anchorForMap = anchorEntry?.build ?? defaultAnchorEntry?.build ?? null;
    return computeCoverageMap(anchorForMap, entries, data, index, options);
  }, [isBuildRoute, anchorBuild, anchorEntry, defaultAnchorEntry, entries, data, index, options]);

  const suggestions = useMemo<LibrarySuggestion[]>(() => {
    const anchorForSuggestions = anchorEntry?.build ?? defaultAnchorEntry?.build ?? null;
    if (!anchorForSuggestions) return [];
    return suggestRelevantLibrary(anchorForSuggestions, data, index, 14, {
      coverageByRecord: coverageMap,
      preferCoverage: true,
    });
  }, [anchorEntry, defaultAnchorEntry, data, index, coverageMap]);

  const hasSharedSuggestions = sharedRecords.length > 0 && suggestions.length > 0;

  const suggestionByKey = useMemo(() => {
    const map = new Map<string, LibrarySuggestion>();
    for (const suggestion of suggestions) {
      map.set(formatCompareKey('library', suggestion.record.id), suggestion);
    }
    return map;
  }, [suggestions]);

  const coverageByEntry = useMemo(() => {
    const map = new Map<string, CoverageInfo | null>();
    for (const entry of entries) {
      map.set(entry.key, coverageInfoForEntry(entry, data, index, options));
    }
    return map;
  }, [entries, data, index, options]);

  // -------------------------------------------------------------------------
  // Redirect: `/build/:id/compare` with a missing build but explicit shared picks
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isBuildRoute || anchorBuild || entries.length === 0) return;
    navigate({ pathname: '/compare', search: location.search }, { replace: true });
  }, [isBuildRoute, anchorBuild, entries.length, location.search, navigate]);

  // -------------------------------------------------------------------------
  // External location.search changes (history, shared links, manual URL edits)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (location.search === lastObservedSearchRef.current) return;
    lastObservedSearchRef.current = location.search;
    const parsed = parseCompareShareLocation(location.search, data, index);
    const nextEmbedded = parsed.embeddedBuilds;
    const nextAllBuilds = mergeBuilds(builds, nextEmbedded);
    const nextLink = parsed.settings;
    const diagBase = embeddedDiagnostics(parsed);

    // Scenario set from URL/session/Settings defaults: explicit set= wins; legacy s= falls back to auto.
    const scenarioInit = initialScenarioPlanFor(parsed, scope, compareDefaults);
    const nextScenarioPlan = scenarioInit.plan;
    const nextScenarioDiags = scenarioInit.diagnostics;
    setScenarioPlan(nextScenarioPlan);
    setScenarioDiagnostics(nextScenarioDiags);
    setScenarioDiagDismissed(false);
    setActiveScenarioKey(null);
    setExportMenuOpen(false);

    if (isBuildRoute && !anchorBuild) {
      const nextKeys = parsed.hasPicksParam
        ? resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key)
        : [];
      const nextDiags = parsed.hasPicksParam
        ? [...diagBase, ...resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE).diagnostics]
        : diagBase;
      setEmbeddedBuilds(nextEmbedded);
      setPicks(nextKeys);
      setDiagnostics(nextDiags);
      if (nextLink) { setLinkSnapshot(nextLink); setUseLinkSettings(true); }
      else { setLinkSnapshot(null); setUseLinkSettings(false); }
      setSettingsInvalid(parsed.settingsInvalid);
      return;
    }

    const currentKeys = resolveCompareEntries(picksRef.current, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    let nextKeys: string[];
    let nextDiagnostics: ComparePickDiagnostic[] = [];

    if (parsed.hasPicksParam) {
      if (isAnchorRoute && anchorBuild) {
        const anchorKey = formatCompareKey('mine', anchorBuild.id);
        const rest = normalizeCompareKeys(parsed.picks).filter((k) => k !== anchorKey);
        const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], nextAllBuilds, data, MAX_COMPARE);
        nextKeys = combined.entries.map((e) => e.key);
        nextDiagnostics = [...diagBase, ...combined.diagnostics.filter((d) => d.key !== anchorKey)];
      } else {
        const res = resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE);
        nextKeys = res.entries.map((e) => e.key);
        nextDiagnostics = [...diagBase, ...res.diagnostics];
      }
    } else if (currentKeys.length > 0) {
      nextKeys = currentKeys;
    } else {
      const sessionRaw = normalizeCompareKeys(loadComparePicks(scope));
      let sessionKeys: string[] = [];
      if (sessionRaw.length > 0) {
        if (isAnchorRoute && anchorBuild) {
          const anchorKey = formatCompareKey('mine', anchorBuild.id);
          const rest = sessionRaw.filter((k) => k !== anchorKey);
          const rawResolved = resolveCompareEntriesDetailed(rest, nextAllBuilds, data, MAX_COMPARE);
          if (rawResolved.entries.length > 0) {
            sessionKeys = resolveCompareEntriesDetailed([anchorKey, ...rest], nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
          }
        } else {
          sessionKeys = resolveCompareEntriesDetailed(sessionRaw, nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
        }
      }
      let defaultKeys: string[] = [];
      const canUseDefaults = !nextLink && !parsed.hasSettingsParam && !parsed.hasScenarioSetParam && !parsed.hasEmbeddedParam;
      const defaultRaw = sessionKeys.length === 0 && canUseDefaults
        ? normalizeCompareKeys(compareDefaults.defaultPicks)
        : [];
      if (defaultRaw.length > 0) {
        if (isAnchorRoute && anchorBuild) {
          const anchorKey = formatCompareKey('mine', anchorBuild.id);
          const rest = defaultRaw.filter((k) => k !== anchorKey);
          const rawResolved = resolveCompareEntriesDetailed(rest, nextAllBuilds, data, MAX_COMPARE);
          if (rawResolved.entries.length > 0) {
            defaultKeys = resolveCompareEntriesDetailed([anchorKey, ...rest], nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
          }
        } else {
          defaultKeys = resolveCompareEntriesDetailed(defaultRaw, nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
        }
      }
      nextKeys = sessionKeys.length > 0
        ? sessionKeys
        : defaultKeys.length > 0
          ? defaultKeys
          : normalizeCompareKeys(autoFillPicks({ id, anchorBuild, builds: nextAllBuilds, data, index, options: nextLink ?? options }));
    }

    setEmbeddedBuilds(nextEmbedded);
    setPicks(nextKeys);
    setTrayCleared(nextKeys.length === 0 && parsed.hasPicksParam);
    setDiagnostics(nextDiagnostics);
    if (nextLink) { setLinkSnapshot(nextLink); setUseLinkSettings(true); }
    else { setLinkSnapshot(null); setUseLinkSettings(false); }
    setSettingsInvalid(parsed.settingsInvalid);
    setPicker(null);
    saveComparePicks(scope, nextKeys);

    const referenced = nextEmbedded.filter((b) => nextKeys.includes(formatCompareKey('mine', b.id)));
    const scenarioSetForNextSearch = nextScenarioPlan.mode === 'custom' || nextLink ? nextScenarioPlan : null;
    const nextSearch = buildCompareSearch(nextKeys, {
      settings: nextLink,
      scenarioSet: scenarioSetForNextSearch,
      embedded: referenced.length ? referenced : null,
    });
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // -------------------------------------------------------------------------
  // Persist picks/settings/scenario set to URL + sessionStorage for this scope.
  // -------------------------------------------------------------------------
  const resolvedKeys = entries.map((entry) => entry.key);
  const resolvedKeysKey = resolvedKeys.join('\u001f');
  const defaultPickKeys = useMemo(() => {
    const raw = normalizeCompareKeys(compareDefaults.defaultPicks);
    if (raw.length === 0) return [];
    if (isAnchorRoute && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      return [anchorKey, ...raw.filter((k) => k !== anchorKey)];
    }
    return raw;
  }, [compareDefaults.defaultPicks, isAnchorRoute, anchorBuild]);
  const defaultPlanKey = useMemo(() => (
    compareDefaults.defaultSet
      ? JSON.stringify(['custom', compareDefaults.defaultSet.gateDifficulty, compareDefaults.defaultSet.picks.map(pickKeyOf)])
      : null
  ), [compareDefaults.defaultSet]);
  const referencedEmbedded = useMemo(
    () => embeddedBuilds.filter((b) => resolvedKeys.includes(formatCompareKey('mine', b.id))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [embeddedBuilds, resolvedKeysKey],
  );

  useEffect(() => {
    if (isBuildRoute && !anchorBuild) return;
    const keys = resolvedKeysKey ? resolvedKeysKey.split('\u001f') : [];
    // Default-derived picks/sets are not session overrides: keep session keys clear so
    // changing Settings defaults reflects on the next Compare visit.
    const usingDefaultPicks = defaultPickKeys.length > 0 && resolvedKeysKey === defaultPickKeys.join('\u001f');
    const usingDefaultSet = defaultPlanKey != null && effectivePlanKey === defaultPlanKey;
    if (usingDefaultPicks) clearComparePicks(scope);
    else saveComparePicks(scope, keys);
    if (usingDefaultSet) clearCompareScenarioSet(scope);
    else saveCompareScenarioSet(scope, effectivePlan);
    const scenarioSetForUrl = effectivePlan.mode === 'custom' || linkSettingsActive ? effectivePlan : null;
    const nextSearch = buildCompareSearch(keys, {
      settings: linkSettingsActive ? linkSnapshot : null,
      scenarioSet: scenarioSetForUrl,
      embedded: referencedEmbedded.length > 0 ? referencedEmbedded : null,
    });
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKeysKey, scope, isBuildRoute, anchorBuild, linkSettingsActive, linkSnapshot, referencedEmbedded, effectivePlanKey, defaultPickKeys, defaultPlanKey, navigate]);

  // -------------------------------------------------------------------------
  // Evaluations: cached, time-sliced on the main thread, isolated per build/scenario
  // -------------------------------------------------------------------------
  const jobs = useMemo<ScenarioJob[]>(() => {
    const out: ScenarioJob[] = [];
    for (const pick of resolvedScenarios.picks) {
      for (const entry of entries) {
        let cacheKey = '';
        try {
          cacheKey = `${pick.key}|${entry.key}|${compareEvalCacheKey(entry.build, pick.options)}`;
        } catch {
          cacheKey = `${pick.key}|${entry.key}|invalid`;
        }
        out.push({
          jobKey: `${pick.key}||${entry.key}`,
          entryKey: entry.key,
          pickKey: pick.key,
          build: entry.build,
          options: pick.options,
          cacheKey,
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedScenarios.picks, entries]);

  // Background scheduler: evaluate one pending job per tick so the UI paints first.
  useEffect(() => {
    const pending = jobs.filter((job) => !getCachedCompareEvaluation(job.build, data, index, job.options));
    if (pending.length === 0) return undefined;
    let cancelled = false;
    let i = 0;
    let timer = 0;
    const step = () => {
      if (cancelled) return;
      const job = pending[i];
      i += 1;
      if (job) {
        evaluateCompareBuild(job.build, data, index, job.options);
        setEvalTick((v) => v + 1);
      }
      if (i < pending.length) timer = window.setTimeout(step, 0);
    };
    timer = window.setTimeout(step, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [jobs, data, index]);

  const evalByJob = useMemo(() => {
    const map = new Map<string, JobEvalState>();
    for (const job of jobs) {
      const cached = getCachedCompareEvaluation(job.build, data, index, job.options);
      map.set(job.jobKey, cached ?? { pending: true });
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, data, index, evalTick]);

  const scenarioPanels = useMemo<ScenarioPanelData[]>(
    () => buildScenarioPanelsFromOutcomes(entries, resolvedScenarios.picks, (entry, pick) => {
      const state = evalByJob.get(`${pick.key}||${entry.key}`);
      if (!state || 'pending' in state) return null;
      return state;
    }),
    [entries, resolvedScenarios.picks, evalByJob],
  );

  const panelByKey = useMemo(() => {
    const map = new Map<string, ScenarioPanelData>();
    for (const panel of scenarioPanels) map.set(panel.pick.key, panel);
    return map;
  }, [scenarioPanels]);

  const outcomes = useMemo(() => scenarioPanels.map((p) => p.outcome), [scenarioPanels]);
  const entryNames = useMemo(() => entries.map((entry) => entry.name), [entries]);
  const overview = useMemo<CompareOverview>(() => buildCompareOverview(outcomes, entryNames), [outcomes, entryNames]);
  const scenarioLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of resolvedScenarios.picks) map[p.key] = p.label;
    return map;
  }, [resolvedScenarios.picks]);

  const effectiveActiveKey = useMemo(() => {
    if (activeScenarioKey && resolvedScenarios.picks.some((p) => p.key === activeScenarioKey)) return activeScenarioKey;
    return resolvedScenarios.picks[0]?.key ?? '';
  }, [activeScenarioKey, resolvedScenarios.picks]);

  // Scenario-independent scenario info for modal/edit guards.
  const currentScenarioClass = useMemo(
    () => classifyCurrentScenario(options, data, index),
    [options, data, index],
  );

  const resolvedOptions = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const baseResolvedSummary = useMemo(() => describeScenario(resolvedOptions), [resolvedOptions]);
  const baseIsDummy = resolvedOptions.kind === 'dummy' || resolvedOptions.kind === 'fallback-dummy';
  const baseSettingsSummaryLine = `${baseIsDummy ? 'Dummy base' : baseResolvedSummary.label} · Lv ${fmtInt(resolvedOptions.allyLevel)}${baseIsDummy ? '' : ` vs Enemy Lv ${fmtInt(resolvedOptions.enemyLevel)}`} · ${options.horizon} turn${options.horizon === 1 ? '' : 's'} · ${options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'} · RD ${fmtInt(options.realmDepth)}`;
  const baselineBits: string[] = [];
  if (options.baseline.guildBonuses) baselineBits.push('Guild bonuses');
  if (options.baseline.mastery) baselineBits.push('Mastery');
  if (options.baseline.knowledge) baselineBits.push('Knowledge C');
  if (options.baseline.personality) baselineBits.push('Optimal personality');
  const baseSettingsLine = `${baseSettingsSummaryLine}${baselineBits.length ? ` · ${baselineBits.join(', ')}` : ''}`;

  // -------------------------------------------------------------------------
  // Fairness + caveats
  // -------------------------------------------------------------------------
  const fingerprintCounts = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const sig of signals) {
      const names = map.get(sig.fingerprint) ?? [];
      names.push(sig.name);
      map.set(sig.fingerprint, names);
    }
    return map;
  }, [signals]);

  const overviewCaveats = useMemo(() => {
    const out: string[] = [];
    const push = (text: string) => { if (text && !out.includes(text)) out.push(text); };
    for (const sig of signals) {
      if (!sig.hasCreatures) {
        push(`Excluded from winners: ${sig.name} has no creatures.`);
        continue;
      }
      if (sig.partySize < 6) push(`Partial party: ${sig.name} has ${sig.partySize}/6 creatures.`);
      if (sig.errors.length > 0) {
        push(`Legality errors on ${sig.name}: ${sig.errors.slice(0, 2).join(' ')}${sig.errors.length > 2 ? ` (+${sig.errors.length - 2} more)` : ''}`);
      }
      if (sig.experimental) push(`Experimental build: ${sig.name} is flagged experimental by its submitter.`);
    }
    for (const names of fingerprintCounts.values()) {
      if (names.length > 1) push(`Same plan: ${names.join(' and ')} have identical build content (same fingerprint).`);
    }
    const specs = [...new Set(signals.filter((s) => s.hasCreatures).map((s) => s.specName))].sort((a, b) => a.localeCompare(b));
    if (specs.length > 1) push(`Different specializations compared: ${specs.join(', ')}.`);
    for (const pick of resolvedScenarios.picks) {
      if (pick.isProxy) push(`Proxy/template scenario: ${pick.label} — enemy numbers are approximations.`);
    }
    for (const panel of scenarioPanels) {
      for (const caveat of panel.outcome.caveats) push(caveat);
    }
    return out;
  }, [signals, fingerprintCounts, resolvedScenarios.picks, scenarioPanels]);

  const activePanel = useMemo<ScenarioPanelData | null>(() => (
    panelByKey.get(effectiveActiveKey) ?? scenarioPanels[0] ?? null
  ), [panelByKey, effectiveActiveKey, scenarioPanels]);
  const activePick = activePanel?.pick ?? null;
  const activeLeader = useMemo(() => (
    activePanel
      ? activeScenarioLeader({ pickLabel: activePanel.pick.label, outcome: activePanel.outcome, names: entryNames })
      : null
  ), [activePanel, entryNames]);
  const arenaInsights = useMemo(() => buildArenaInsights({
    overview,
    panels: scenarioPanels.map((panel) => ({ pick: panel.pick, outcome: panel.outcome })),
    names: entryNames,
    caveats: overviewCaveats,
    activeKey: effectiveActiveKey,
  }), [overview, scenarioPanels, entryNames, overviewCaveats, effectiveActiveKey]);
  const scenarioTabs = useMemo(() => {
    const shortName = (name: string) => name.split(/\s+—\s+/)[0]?.trim() || name;
    return resolvedScenarios.picks.map((pick) => {
    const panel = panelByKey.get(pick.key);
    const outcome = panel?.outcome;
    let leaderText = '';
    if (outcome && !outcome.pending) {
      const best = outcome.cells.filter((c) => c?.status === 'best').map((c) => entries[c.index]?.name).filter((n): n is string => !!n);
      const tiedBest = outcome.cells.filter((c) => c?.status === 'best-tied').map((c) => entries[c.index]?.name).filter((n): n is string => !!n);
      if (best.length === 1) leaderText = shortName(best[0]);
      else if (best.length > 1 || tiedBest.length > 0) leaderText = `${best.length + tiedBest.length} tied`;
      else if (outcome.comparableEntries >= 2) leaderText = 'No leader';
    }
    return {
      key: pick.key,
      label: pick.label,
      typeLabel: pick.typeLabel,
      profile: pick.profile,
      isCurrent: pick.isCurrent,
      isAuto: pick.isAuto,
      isProxy: pick.isProxy,
      pending: !panel || panel.outcome.pending,
      leaderText,
      warningCount: pick.warnings.length + pick.caveats.length + (panel?.outcome.caveats.length ?? 0),
    };
    });
  }, [resolvedScenarios.picks, panelByKey, entries]);

  // -------------------------------------------------------------------------
  // Picker data (unchanged)
  // -------------------------------------------------------------------------
  const pickerTargetIndex = picker?.mode === 'swap' ? picker.index : null;
  const pickerVerb = picker?.mode === 'swap' ? 'Swap' : 'Add build';
  const pickerTitle = picker?.mode === 'swap'
    ? (picker.index === 0 ? 'Swap starting build' : `Swap build in slot ${picker.index + 1}`)
    : 'Add build to compare';

  const availabilityFor = (key: string, replacingIndex: number | null): { ok: true } | { ok: false; reason: string } => {
    const selected = entries.find((entry) => entry.key === key);
    if (selected) return { ok: false, reason: `Already in comparison${selected.name ? ` · ${selected.name}` : ''}` };
    const parsed = parseCompareKey(key);
    if (!parsed) return { ok: false, reason: 'Unavailable build' };

    const source: 'mine' | 'library' = parsed.source;
    const baseEntries = replacingIndex != null ? entries.filter((_, i) => i !== replacingIndex) : entries;
    let candidateOriginId: string | null = null;
    if (source === 'library') {
      const rec = sharedBuildById(data, parsed.id);
      candidateOriginId = rec?.id ?? null;
    } else {
      const build = allBuilds.find((item) => item.id === parsed.id);
      candidateOriginId = build ? originIdForBuild(data, build) : null;
    }

    if (candidateOriginId) {
      const conflict = baseEntries.find(
        (entry) => entry.source !== source && originIdForEntry(data, entry) === candidateOriginId,
      );
      if (conflict) {
        return {
          ok: false,
          reason: source === 'library'
            ? `Already included via saved build${conflict.name ? ` · ${conflict.name}` : ''}`
            : `Already included via shared build${conflict.name ? ` · ${conflict.name}` : ''}`,
        };
      }
    }

    const candidateKey = formatCompareKey(source, parsed.id);
    let nextKeys: string[];
    if (replacingIndex != null) {
      if (replacingIndex < 0 || replacingIndex >= entries.length) return { ok: false, reason: 'Unavailable slot' };
      nextKeys = entries.map((entry, i) => (i === replacingIndex ? candidateKey : entry.key));
    } else {
      if (entries.length >= MAX_COMPARE) return { ok: false, reason: `Compare already holds ${MAX_COMPARE} builds` };
      nextKeys = [...entries.map((entry) => entry.key), candidateKey];
    }
    const resolved = resolveCompareEntries(nextKeys, allBuilds, data, Infinity);
    if (resolved.length === nextKeys.length && resolved.some((entry) => entry.key === candidateKey)) return { ok: true };
    return { ok: false, reason: 'Already included in comparison' };
  };

  const suggestionRows = suggestions.map((suggestion) => {
    const key = formatCompareKey('library', suggestion.record.id);
    return { suggestion, key, availability: availabilityFor(key, pickerTargetIndex) };
  });
  const availableSuggestionRows = suggestionRows.filter((row) => row.availability.ok);
  const blockedSuggestionRows = suggestionRows.filter((row) => !row.availability.ok);
  const orderedSuggestionRows = [...availableSuggestionRows, ...blockedSuggestionRows];
  const showSuggestedTab = availableSuggestionRows.length > 0;
  const showSharedTab = sharedRecords.length > 0;
  const activeTab: PickTab = pickerTab === 'suggested' && !showSuggestedTab
    ? (showSharedTab ? 'library' : 'mine')
    : pickerTab === 'library' && !showSharedTab
      ? 'mine'
      : pickerTab;

  const q = libQuery.trim().toLowerCase();
  const sharedRows = sharedRecords
    .map((rec) => {
      const key = formatCompareKey('library', rec.id);
      return { rec, key, availability: availabilityFor(key, pickerTargetIndex) };
    })
    .filter(({ rec }) => {
      if (libSpec !== 'all' && sharedSpecLabel(rec) !== libSpec) return false;
      if (!q) return true;
      return sharedSearchText(rec, index).includes(q);
    });
  const shownSharedRows = sharedRows.slice(0, libLimit);
  const sharedBlockedCount = sharedRows.filter((row) => !row.availability.ok).length;

  const myRows = builds
    .map((build) => {
      const key = formatCompareKey('mine', build.id);
      return { build, key, availability: availabilityFor(key, pickerTargetIndex) };
    })
    .sort((a, b) => (b.build.updatedAt || '').localeCompare(a.build.updatedAt || '')
      || (b.build.createdAt || '').localeCompare(a.build.createdAt || '')
      || (a.build.name || '').localeCompare(b.build.name || '')
      || (a.build.id || '').localeCompare(b.build.id || ''));
  const myQ = myQuery.trim().toLowerCase();
  const filteredMyRows = myRows.filter(({ build }) => !myQ || savedSearchText(build, index).includes(myQ));
  const availableMyRows = filteredMyRows.filter((row) => row.availability.ok);
  const blockedMyRows = filteredMyRows.filter((row) => !row.availability.ok);
  const orderedMyRows = [...availableMyRows, ...blockedMyRows];

  const pickerRowIds = activeTab === 'suggested'
    ? orderedSuggestionRows.map((row) => row.suggestion.record.id).join('|')
    : activeTab === 'library'
      ? shownSharedRows.map((row) => row.rec.id).join('|')
      : orderedMyRows.map((row) => row.build.id).join('|');
  const coverageSig = useMemo(() => coverageOptionsSignature(options), [options]);
  const pickerCoverageInfo = useMemo(() => {
    const out: Record<string, CoverageInfo | null> = {};
    if (!picker) return out;
    const cache = coverageCacheFor(index);
    if (activeTab === 'suggested') {
      for (const row of orderedSuggestionRows) {
        const rec = row.suggestion.record;
        out[rec.id] = cachedCoverageInfo(recordCoverageCacheKey(coverageSig, rec), rec.build, data, index, options, cache);
      }
    } else if (activeTab === 'library') {
      for (const row of shownSharedRows) {
        const rec = row.rec;
        out[rec.id] = cachedCoverageInfo(recordCoverageCacheKey(coverageSig, rec), rec.build, data, index, options, cache);
      }
    } else {
      for (const row of orderedMyRows) {
        const build = row.build;
        out[build.id] = cachedCoverageInfo(savedBuildCoverageCacheKey(coverageSig, build), build, data, index, options, cache);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker, activeTab, pickerRowIds, coverageSig, data, index, options]);

  const pickerCoverageText = (info: CoverageInfo | null | undefined): string => (
    info ? `${info.pct}% (${info.modeled}/${info.total})` : '—'
  );

  // -------------------------------------------------------------------------
  // Actions (picks, settings, scenarios, share, reports)
  // -------------------------------------------------------------------------
  const setSim = (next: SimOptions) => {
    if (useLinkSettings && linkSnapshot) {
      setLinkSnapshot(next);
      return;
    }
    // Quick base overrides stay local to this Compare visit; Settings owns global Sim defaults.
    setMyOptions(next);
  };

  const useMySettings = () => {
    setUseLinkSettings(false);
    setLinkSnapshot(null);
    setSettingsInvalid(false);
    setNotice({ text: 'Using saved simulator settings.' });
  };

  const resetSettings = () => {
    const defaults = JSON.parse(JSON.stringify(compareDefaults.baseSettings)) as SimOptions;
    setMyOptions(defaults);
    setUseLinkSettings(false);
    setLinkSnapshot(null);
    setSettingsInvalid(false);
    setNotice({ text: 'Simulator settings reset to defaults.' });
  };

  const commitPicks = (
    nextKeys: string[],
    message?: string,
    opts: { undo?: boolean; prevKeys?: string[]; prevPath?: string; link?: { to: string; label: string }; navigateTo?: { pathname: string; search: string; state?: unknown } } = {},
  ) => {
    const prevKeys = opts.prevKeys ?? entries.map((entry) => entry.key);
    if (opts.navigateTo) {
      const state = message
        ? { notice: message, undo: opts.undo ? { keys: prevKeys, pathname: opts.prevPath ?? location.pathname } : undefined }
        : opts.navigateTo.state;
      navigate({ pathname: opts.navigateTo.pathname, search: opts.navigateTo.search }, { state });
      return;
    }
    const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    setPicks(canonical);
    setDiagnostics([]);
    setTrayCleared(canonical.length === 0);
    if (message) {
      setNotice({
        text: message,
        undo: opts.undo ? { keys: prevKeys, pathname: opts.prevPath ?? location.pathname } : undefined,
        link: opts.link,
      });
    }
  };

  const handleUndo = () => {
    const undo = notice?.undo;
    if (!undo) return;
    setNotice(null);
    const targetPath = undo.pathname || location.pathname;
    if (targetPath !== location.pathname) {
      const embeddedForUndo = embeddedBuilds;
      navigate({
        pathname: targetPath,
        search: buildCompareSearch(undo.keys, {
          settings: linkSettingsActive ? linkSnapshot : null,
          scenarioSet: linkSettingsActive ? effectivePlan : null,
          embedded: embeddedForUndo.length > 0 ? embeddedForUndo : null,
        }),
      }, { state: { notice: 'Restored previous picks.' } });
      return;
    }
    const canonical = resolveCompareEntries(undo.keys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    setPicks(canonical);
    setDiagnostics([]);
    setTrayCleared(canonical.length === 0);
    setNotice({ text: 'Restored previous picks.' });
  };

  const openPicker = (next: PickerState) => {
    setLibQuery('');
    setMyQuery('');
    setLibSpec('all');
    setLibLimit(LIB_PAGE_SIZE);
    const targetIndex = next.mode === 'swap' ? next.index : null;
    let tab: PickTab = 'mine';
    if (sharedRecords.length > 0) {
      const hasAvailableSuggestion = suggestions.some(
        (suggestion) => availabilityFor(formatCompareKey('library', suggestion.record.id), targetIndex).ok,
      );
      tab = hasAvailableSuggestion ? 'suggested' : 'library';
    }
    setPickerTab(tab);
    setPicker(next);
  };

  const openNewBuild = () => {
    const created = createBuild();
    navigate(`/build/${created.id}`);
  };

  const removeEntry = (entry: CompareEntry) => {
    const indexInList = entries.findIndex((item) => item.key === entry.key);
    const prevKeys = entries.map((item) => item.key);
    const nextKeys = entries.filter((item) => item.key !== entry.key).map((item) => item.key);
    if (indexInList === 0 && isAnchorRoute) {
      const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((item) => item.key);
      const refEmb = embeddedBuilds.filter((b) => canonical.includes(formatCompareKey('mine', b.id)));
      const search = buildCompareSearch(canonical, {
        settings: linkSettingsActive ? linkSnapshot : null,
        scenarioSet: linkSettingsActive ? effectivePlan : null,
        embedded: refEmb.length > 0 ? refEmb : null,
      });
      navigate({
        pathname: '/compare',
        search,
      }, { state: { notice: `Removed starting build ${entry.name}.`, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks(nextKeys, `Removed ${entry.name}.`, { undo: true });
  };

  const pickCandidate = (entry: CompareEntry) => {
    const replacingIndex = picker?.mode === 'swap' ? picker.index : null;
    const availability = availabilityFor(entry.key, replacingIndex);
    if (!availability.ok) {
      setNotice({ text: availability.reason });
      return;
    }
    const prevKeys = entries.map((item) => item.key);
    let nextKeys: string[];
    if (replacingIndex != null && replacingIndex >= 0 && replacingIndex < entries.length) {
      nextKeys = entries.map((item, i) => (i === replacingIndex ? entry.key : item.key));
    } else {
      if (entries.length >= MAX_COMPARE) {
        setPicker(null);
        return;
      }
      nextKeys = [...prevKeys, entry.key];
    }
    setPicker(null);

    if (replacingIndex === 0 && isAnchorRoute) {
      const message = `Swapped starting build to ${entry.name}.`;
      if (entry.source === 'mine' && !embeddedIds.has(entry.build.id) && builds.some((b) => b.id === entry.build.id)) {
        const otherKeys = nextKeys.filter((k) => k !== entry.key);
        const refEmb = embeddedBuilds.filter((b) => otherKeys.includes(formatCompareKey('mine', b.id)));
        const search = buildCompareSearch(otherKeys, {
          settings: linkSettingsActive ? linkSnapshot : null,
          scenarioSet: linkSettingsActive ? effectivePlan : null,
          embedded: refEmb.length > 0 ? refEmb : null,
        });
        navigate({
          pathname: `/build/${entry.build.id}/compare`,
          search,
        }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
        return;
      }
      const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((item) => item.key);
      const refEmb = embeddedBuilds.filter((b) => canonical.includes(formatCompareKey('mine', b.id)));
      const search = buildCompareSearch(canonical, {
        settings: linkSettingsActive ? linkSnapshot : null,
        scenarioSet: linkSettingsActive ? effectivePlan : null,
        embedded: refEmb.length > 0 ? refEmb : null,
      });
      navigate({
        pathname: '/compare',
        search,
      }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }

    commitPicks(nextKeys, replacingIndex != null ? `Swapped in ${entry.name}.` : `Added ${entry.name}.`, { undo: true });
  };

  const clearTray = () => {
    const prevKeys = entries.map((item) => item.key);
    if (isAnchorRoute) {
      navigate({
        pathname: '/compare',
        search: buildCompareSearch([], {}),
      }, { state: { notice: 'Cleared comparison tray.', undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks([], 'Cleared comparison tray.', { undo: true });
  };

  const compareMySavedBuilds = () => {
    const keys = savedBuildKeysForCompare(builds, MAX_COMPARE);
    if (keys.length === 0) return;
    const message = `Comparing the ${keys.length} most recently updated saved build${keys.length === 1 ? '' : 's'}.`;
    const prevKeys = entries.map((entry) => entry.key);
    if (isAnchorRoute) {
      navigate({
        pathname: '/compare',
        search: buildCompareSearch(keys, {}),
      }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks(keys, message, { undo: true });
  };

  const saveCopy = (entry: CompareEntry) => {
    try {
      const copy = importBuild(entry.build);
      setNotice({
        text: `Saved a copy of ${entry.name} to Saved builds.`,
        link: { to: `/build/${copy.id}`, label: 'Open' },
      });
    } catch {
      setNotice({ text: 'Could not save a copy — local storage may be unavailable.' });
    }
  };

  const applyAutoFill = (keepAnchor: boolean) => {
    if (isBuildRoute && !anchorBuild) return;
    let nextKeys: string[] = [];

    const fillWithAnchor = (anchor: CompareEntry): string[] => {
      const cov = computeCoverageMap(anchor.build, entries, data, index, options);
      if (anchor.source === 'mine') {
        const selection = initialCompareSelection({
          anchor: anchor.build,
          myBuilds: builds,
          data,
          index,
          limit: MAX_COMPARE,
          coverageByRecord: cov,
          preferCoverage: true,
        });
        return selection.entries.map((entry) => entry.key);
      }
      const hasCleanLibrary = sharedRecords.some((record) => !record.experimental);
      const more = suggestRelevantLibrary(anchor.build, data, index, MAX_COMPARE - 1, {
        coverageByRecord: cov,
        preferCoverage: true,
        excludeKeys: [anchor.key],
        excludeSharedIds: anchor.record?.id ? [anchor.record.id] : undefined,
      }).filter((suggestion) => !hasCleanLibrary || !suggestion.record.experimental);
      return [anchor.key, ...more.map((suggestion) => formatCompareKey('library', suggestion.record.id))];
    };

    if (keepAnchor && anchorEntry) {
      nextKeys = fillWithAnchor(anchorEntry);
    } else if (isAnchorRoute && anchorBuild) {
      const cov = computeCoverageMap(anchorBuild, [], data, index, options);
      const selection = initialCompareSelection({
        anchor: anchorBuild,
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
        coverageByRecord: cov,
        preferCoverage: true,
      });
      nextKeys = selection.entries.map((entry) => entry.key);
    } else {
      const bootstrapAnchor = initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0]?.build ?? null;
      const cov = computeCoverageMap(bootstrapAnchor, [], data, index, options);
      const selection = initialCompareSelection({
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
        coverageByRecord: cov,
        preferCoverage: true,
      });
      nextKeys = selection.entries.map((entry) => entry.key);
    }

    const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    let message: string;
    if (keepAnchor) {
      message = canonical.length > 1
        ? 'Kept the starting build and chose relevant higher-coverage shared builds.'
        : 'No other relevant shared builds to add.';
    } else if (canonical.length === 0) {
      message = 'No builds available to auto-fill.';
    } else if (sharedRecords.length > 0) {
      message = 'Picks reset to auto-filled defaults.';
    } else {
      message = 'Picks reset to the latest saved builds.';
    }
    commitPicks(nextKeys, message, { undo: true });
  };

  // Scenario edits (all switch to custom mode, preserving current effective picks as base).
  const currentScenarioSpecs = (): CompareScenarioPickSpec[] => resolvedScenarios.picks.map((p) => p.spec);

  const scenarioIdentityOfPick = (pick: ResolvedCompareScenarioPick): string => {
    if (pick.effectiveKind === 'dummy') return 'dummy';
    if (pick.effectiveKind === 'enemy-attack') return 'enemy-attack';
    if (pick.effectiveKind === 'library' && pick.libraryDef) return `library:${pick.libraryDef.id}`;
    if (pick.effectiveKind === 'custom') return 'custom';
    return pick.key;
  };

  const specIdentity = (spec: CompareScenarioPickSpec, cls: CurrentScenarioClassification = currentScenarioClass): string | null => {
    if (spec.kind === 'dummy') return 'dummy';
    if (spec.kind === 'enemy-attack') return 'enemy-attack';
    if (spec.kind === 'library') return `library:${spec.id}`;
    return cls.simulatable ? cls.identity : null;
  };

  const blockedReasonForScenarioSpec = (spec: CompareScenarioPickSpec, excludeIndex: number | null): string | null => {
    if (spec.kind === 'current' && !currentScenarioClass.simulatable) return currentScenarioClass.reason;
    if (spec.kind === 'library') {
      const def = findCompareScenarioDef(data, index, spec.id);
      if (!def) return 'Unavailable in this snapshot';
      const blocked = scenarioDefBlockedReason(def);
      if (blocked) return blocked;
      if (!scenarioDefIsSimulatable(def)) return 'Cannot be simulated';
    }
    const identity = specIdentity(spec);
    if (!identity) return 'Cannot be simulated';
    const existing = resolvedScenarios.picks.some((p, i) => i !== excludeIndex && scenarioIdentityOfPick(p) === identity);
    if (existing) {
      const other = resolvedScenarios.picks.find((p, i) => i !== excludeIndex && scenarioIdentityOfPick(p) === identity);
      return `Already included${other ? ` as “${other.label}”` : ''}`;
    }
    if (excludeIndex == null && resolvedScenarios.picks.length >= COMPARE_MAX_SCENARIO_PICKS) {
      return `Compare holds at most ${COMPARE_MAX_SCENARIO_PICKS} benchmark scenarios`;
    }
    return null;
  };

  const applyScenarioEdit = (
    nextSpecs: CompareScenarioPickSpec[],
    message: string,
    nextActiveKey?: string | null,
  ) => {
    const capped = nextSpecs.slice(0, COMPARE_MAX_SCENARIO_PICKS);
    setScenarioPlan({
      version: COMPARE_SCENARIO_SET_VERSION,
      mode: 'custom',
      picks: capped,
      gateDifficulty: resolvedScenarios.gateDifficulty,
    });
    setScenarioDiagnostics([]);
    setScenarioDiagDismissed(false);
    if (nextActiveKey !== undefined) setActiveScenarioKey(nextActiveKey);
    setNotice({ text: message });
  };

  const removeScenarioAt = (indexInList: number) => {
    const specs = currentScenarioSpecs();
    const removed = resolvedScenarios.picks[indexInList];
    if (!removed) return;
    const next = specs.filter((_, i) => i !== indexInList);
    const nextActive = next[indexInList] ? pickKeyOf(next[indexInList]) : (next[indexInList - 1] ? pickKeyOf(next[indexInList - 1]) : null);
    applyScenarioEdit(next, `Removed scenario ${removed.label}.`, nextActive);
  };

  const moveScenarioAt = (indexInList: number, dir: -1 | 1) => {
    const specs = currentScenarioSpecs();
    const target = indexInList + dir;
    if (target < 0 || target >= specs.length) return;
    const moved = resolvedScenarios.picks[indexInList];
    const next = [...specs];
    [next[indexInList], next[target]] = [next[target], next[indexInList]];
    applyScenarioEdit(next, `Moved scenario ${moved.label} ${dir < 0 ? 'left' : 'right'}.`, pickKeyOf(next[target]));
  };

  const addScenarioSpec = (spec: CompareScenarioPickSpec) => {
    const specs = currentScenarioSpecs();
    const blocked = blockedReasonForScenarioSpec(spec, null);
    if (blocked) { setNotice({ text: blocked }); return; }
    if (specs.length >= COMPARE_MAX_SCENARIO_PICKS) {
      setNotice({ text: `Compare holds at most ${COMPARE_MAX_SCENARIO_PICKS} benchmark scenarios.` });
      return;
    }
    const next = [...specs, spec];
    const label = resolveLabelforSpec(spec);
    applyScenarioEdit(next, `Added scenario ${label}.`, pickKeyOf(spec));
  };

  const replaceScenarioAt = (indexInList: number, spec: CompareScenarioPickSpec) => {
    const specs = currentScenarioSpecs();
    if (indexInList < 0 || indexInList >= specs.length) return;
    const blocked = blockedReasonForScenarioSpec(spec, indexInList);
    if (blocked) { setNotice({ text: blocked }); return; }
    const next = specs.map((s, i) => (i === indexInList ? spec : s));
    const label = resolveLabelforSpec(spec);
    applyScenarioEdit(next, `Changed scenario to ${label}.`, pickKeyOf(spec));
  };

  const resolveLabelforSpec = (spec: CompareScenarioPickSpec): string => {
    if (spec.kind === 'dummy') return 'Training Dummy';
    if (spec.kind === 'enemy-attack') return 'Enemy attack benchmark';
    if (spec.kind === 'current') return `Current settings scenario (${describeScenario(currentScenarioClass.resolved).label})`;
    return findCompareScenarioDef(data, index, spec.id)?.name ?? spec.id;
  };

  const repickAuto = () => {
    setScenarioPlan(autoPlanPlaceholder(resolvedScenarios.gateDifficulty));
    setScenarioDiagnostics([]);
    setScenarioDiagDismissed(false);
    setActiveScenarioKey(null);
    setNotice({ text: 'Scenarios reset to auto-picked benchmarks.' });
  };

  // -------------------------------------------------------------------------
  // Share link + report builders (fresh evaluations; cached sync)
  // -------------------------------------------------------------------------
  const embeddedKeySignature = useMemo(
    () => entries.filter((entry) => entry.source === 'mine' && embeddedIds.has(entry.build.id)).map((entry) => entry.key).join('\u001f'),
    [entries, embeddedIds],
  );
  const shareResult = useMemo(() => buildCompareShareLink({
    entries,
    includeSaved,
    embeddedKeys: embeddedKeySignature ? embeddedKeySignature.split('\u001f') : [],
    settings: includeSettings ? options : null,
    scenarioSet: includeSettings ? effectivePlan : null,
  }), [entries, includeSaved, includeSettings, options, embeddedKeySignature, effectivePlan]);

  const loadoutDiffs = useMemo(() => {
    const map = new Map<string, LoadoutDiff>();
    if (entries.length === 0) return map;
    const baseBuild = entries[0]?.build ?? null;
    for (const entry of entries) map.set(entry.key, diffBuilds(baseBuild, entry.build, { data, index }));
    return map;
  }, [entries, data, index]);

  const teamTableRows = useMemo(() => {
    if (entries.length === 0) return [] as { key: string; label: string; values: string[] }[];
    const sections = entries.map((entry) => loadoutDiffs.get(entry.key)?.sections.find((s) => s.key === 'team') ?? null);
    const labelSource = sections[0]?.rows ?? [];
    return labelSource.map((row) => ({
      key: row.key,
      label: row.label,
      values: sections.map((sec) => sec?.rows.find((r) => r.key === row.key)?.target ?? '—'),
    }));
  }, [entries, loadoutDiffs]);

  const visibleTeamRows = useMemo(() => {
    if (!showDiffOnly) return teamTableRows;
    return teamTableRows.filter((row) => row.values.some((v, i) => i > 0 && v !== row.values[0]));
  }, [teamTableRows, showDiffOnly]);

  const allDiffLines = useMemo(() => {
    if (entries.length < 2) return [] as string[];
    const lines: string[] = [];
    for (const entry of entries.slice(1)) {
      const diff = loadoutDiffs.get(entry.key);
      for (const line of diffChangedLines(diff)) lines.push(`${entry.name} · ${line}`);
    }
    return lines;
  }, [entries, loadoutDiffs]);

  const slotIsChanged = (entryKey: string, slotIndex: number): boolean => {
    const diff = loadoutDiffs.get(entryKey);
    const section = diff?.sections.find((s) => s.key === `slot-${slotIndex}`);
    return (section?.changedCount ?? 0) > 0;
  };

  const failedEntries = useMemo(() => {
    const out: { entry: CompareEntry; pickLabel: string; error: string }[] = [];
    for (const panel of scenarioPanels) {
      panel.columns.forEach((col, i) => {
        if (col.error) out.push({ entry: entries[i], pickLabel: panel.pick.label, error: col.error });
      });
    }
    return out;
  }, [scenarioPanels, entries]);

  const coverageData = useMemo(
    () => coverageCaution(entries.map((entry) => ({ name: entry.name, coverage: coverageByEntry.get(entry.key) ? {
      total: coverageByEntry.get(entry.key)!.total,
      modeled: coverageByEntry.get(entry.key)!.modeled,
      pct: coverageByEntry.get(entry.key)!.pct,
      entries: [],
      ignored: coverageByEntry.get(entry.key)!.unmodeled,
    } : null }))),
    [entries, coverageByEntry],
  );
  const showCaution = entries.length > 0 && coverageData.show;

  const makeReportInput = (): CompareReportInput => {
    // Compute fresh panels synchronously (cached); guarantees reports never contain pending rows.
    const freshPanels = buildScenarioPanelsFromOutcomes(entries, resolvedScenarios.picks, (entry, pick) => (
      evaluateCompareBuild(entry.build, data, index, pick.options)
    ));
    const freshOutcomes = freshPanels.map((p) => p.outcome);
    const freshOverview = buildCompareOverview(freshOutcomes, entryNames);
    const scenarioReports: CompareScenarioReportScenario[] = freshPanels.map((panel) => ({
      pickKey: panel.pick.key,
      title: panel.pick.label,
      detail: panel.pick.detail,
      typeLabel: panel.pick.typeLabel,
      profile: panel.pick.profile,
      isCurrent: panel.pick.isCurrent,
      actorSummary: panel.pick.actorSummary,
      reasons: panel.pick.reasons,
      caveats: [...panel.pick.caveats, ...panel.outcome.caveats],
      warnings: panel.pick.warnings,
      notes: panel.outcome.metricView.notes,
      horizon: panel.pick.options.horizon,
      isClear: panel.isClear,
      targetHp: panel.targetHp,
      metricRows: panel.rows,
      outcome: panel.outcome,
      sources: panel.sourceComparison,
    }));
    const overviewReport: CompareScenarioReportOverview = {
      verdictText: freshOverview.verdictText,
      scenarioCount: freshOverview.scenarioCount,
      totalScenarios: freshOverview.totalScenarios,
      entries: freshOverview.entries,
      caveats: overviewCaveats,
      statusDefinitions: COMPARE_STATUS_DEFINITIONS,
    };
    const coverageRows = entries.map((entry) => {
      const info = coverageByEntry.get(entry.key);
      return {
        name: entry.name,
        pct: info?.pct ?? null,
        modeled: info?.modeled ?? null,
        total: info?.total ?? null,
        unmodeled: info?.unmodeled ?? [],
      };
    });
    return {
      title: isAnchorRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds',
      generatedAt: new Date().toLocaleString('en-US'),
      snapshot: data.meta.snapshot,
      scenario: resolvedScenarios.picks.length > 0 ? `${resolvedScenarios.picks.length} benchmark scenario${resolvedScenarios.picks.length === 1 ? '' : 's'}` : 'No scenarios selected',
      scenarioDetail: resolvedScenarios.picks.map((p) => p.label).join(' · '),
      settingsSummary: baseSettingsLine,
      columns: entries.map((entry) => {
        const signal = signalByKey.get(entry.key);
        const errorCol = freshPanels.map((p) => p.columns[entries.indexOf(entry)]).find((c) => c?.error)?.error ?? null;
        const isEmpty = !hasCreatures(entry.build);
        const extraBits: string[] = [];
        if (signal && signal.partySize < 6 && signal.hasCreatures) extraBits.push(`partial ${signal.partySize}/6`);
        if (signal?.testedRd != null) extraBits.push(`tested RD ${signal.testedRd}`);
        if (signal?.stageLabel) extraBits.push(signal.stageLabel);
        return {
          name: entry.name,
          kind: entry.source === 'library'
            ? 'Shared build'
            : embeddedIds.has(entry.build.id) ? 'Saved build (embedded share code)' : 'Saved build',
          subtitle: `${entry.record ? sharedMeta(entry.record) : savedMeta(entry, index, data)}${extraBits.length ? ` · ${extraBits.join(' · ')}` : ''}`,
          error: errorCol,
          empty: isEmpty,
        };
      }),
      metricRows: freshPanels[0]?.rows ?? [],
      scenarios: scenarioReports,
      overview: overviewReport,
      coverage: coverageRows,
      coverageCaution: showCaution ? coverageData.text : undefined,
      teamRows: teamTableRows.map((row) => ({ label: row.label, values: row.values })),
      diffLines: allDiffLines,
      notes: [
        resolvedScenarios.picks.length > 0
          ? `Objective profiles: ${freshPanels.map((p) => `${p.pick.label} (${p.pick.profile})`).join('; ')}.`
          : 'No benchmark scenarios selected.',
        'Scenario verdicts count only the scenario focus outcome metrics; modeled coverage (plan quality), mechanisms and neutral info rows never count toward scenario leads.',
        'Best · tied means the top lead count (or identical best values) is shared. Pareto = not worse on any focus outcome metric and better on at least one; Dominated = another build is at least as good on every focus metric and better on at least one.',
        'Same simulator settings and assumptions are used for every compared build; scenario picks use documented levels (Gate: fixed Ally Lv 100 + difficulty table; realm/master: base hero level).',
      ],
      includeDeltas: true,
    };
  };

  const copyMarkdown = async () => {
    const md = buildCompareMarkdown(makeReportInput());
    setEvalTick((v) => v + 1);
    const ok = await copyTextToClipboard(md);
    if (ok) {
      setNotice({ text: 'Compare report copied as Markdown.' });
      setShareStatus('Markdown copied to clipboard.');
    } else {
      setNotice({ text: 'Clipboard is blocked — open Share and copy manually.' });
      setShareStatus('Clipboard blocked.');
    }
  };

  const exportCsv = () => {
    const csv = buildCompareCsv(makeReportInput());
    setEvalTick((v) => v + 1);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`siralim-atlas-compare-${stamp}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
    setNotice({ text: 'Compare report exported as CSV.' });
    setShareStatus('CSV downloaded.');
  };

  const printReport = () => {
    try {
      window.print();
    } catch {
      // ignore
    }
  };

  const openShare = () => {
    setShareStatus(null);
    setShareOpen(true);
  };

  const copyShareLink = async () => {
    if (shareResult.picks.length === 0) return;
    const ok = await copyTextToClipboard(shareResult.url);
    if (ok) {
      setShareStatus('Compare link copied to clipboard.');
      setNotice({ text: 'Compare link copied.' });
    } else {
      shareUrlRef.current?.focus();
      shareUrlRef.current?.select();
      setShareStatus('Clipboard is blocked — the link is selected; copy it with Ctrl/Cmd+C.');
    }
  };

  // -------------------------------------------------------------------------
  // Missing per-build anchor with no resolvable picks
  // -------------------------------------------------------------------------
  if (isBuildRoute && !anchorBuild && entries.length === 0) {
    return (
      <div className="sim-page compare-missing-anchor">
        <RecoveryBanner
          diagnostics={diagnostics}
          onDismiss={() => setDiagnostics([])}
          onAdd={() => navigate({ pathname: '/compare', search: '?b=' })}
          onAutoFill={builds.length > 0 || sharedRecords.length > 0 ? () => {
            const keys = autoFillPicks({ anchorBuild: null, builds, data, index, options });
            navigate({ pathname: '/compare', search: buildCompareSearch(keys, {}) });
          } : undefined}
        />
        <EmptyState
          icon={<Scale size={20} />}
          title="Build not found"
          action={(
            <div className="compare-empty-actions">
              <Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Builds</Link>
              <Link to="/compare" className="btn">Compare</Link>
            </div>
          )}
        >
          This build isn't in Saved builds. It may have been removed, or saved on another device.
        </EmptyState>
      </div>
    );
  }

  if (isBuildRoute && !anchorBuild) return null;

  // -------------------------------------------------------------------------
  // Derived labels used by render
  // -------------------------------------------------------------------------
  const targetHpForPanel = (panel: ScenarioPanelData | undefined): number | null => panel?.targetHp ?? null;

  const pickerSubtitle = (() => {
    if (picker?.mode === 'swap' && picker.index === 0) return 'Pick a new starting build for this comparison.';
    const sources: string[] = [];
    if (showSuggestedTab) sources.push('suggested shared builds');
    if (showSharedTab) sources.push('shared builds');
    sources.push('saved builds');
    const phrase = sources.length === 1
      ? sources[0]
      : `${sources.slice(0, -1).join(', ')} or ${sources[sources.length - 1]}`;
    return `Compare holds up to ${MAX_COMPARE} builds. Choose from ${phrase}.`;
  })();

  const emptyLibrary = sharedRecords.length === 0;
  const nothingAtAll = builds.length === 0 && emptyLibrary;
  const hasSharedEntries = entries.some((entry) => entry.source === 'library');
  const addSub = emptyLibrary
    ? 'Choose from saved builds'
    : suggestions.length > 0
      ? 'Suggested, shared builds or saved builds'
      : 'Shared builds or saved builds';

  const canResetPicks = (() => {
    if (sharedRecords.length === 0) {
      const selection = initialCompareSelection({
        anchor: isAnchorRoute ? anchorBuild : undefined,
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
      });
      return selection.entries.length > 1;
    }
    return suggestions.length > 0;
  })();

  const visibleSharedCount = shownSharedRows.length;
  const remainingShared = Math.max(0, sharedRows.length - visibleSharedCount);

  const tabs: { id: PickTab; label: string; count: number; icon: ReactNode }[] = [];
  if (showSuggestedTab) tabs.push({ id: 'suggested', label: 'Suggested', count: availableSuggestionRows.length, icon: <Trophy size={14} aria-hidden="true" /> });
  if (showSharedTab) tabs.push({ id: 'library', label: 'Shared builds', count: sharedRecords.length, icon: <Search size={14} aria-hidden="true" /> });
  tabs.push({ id: 'mine', label: 'Saved builds', count: builds.length, icon: <Plus size={14} aria-hidden="true" /> });

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const current = tabs.findIndex((t) => t.id === activeTab);
    if (current < 0) return;
    let nextIndex = current;
    if (e.key === 'ArrowRight') nextIndex = (current + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIndex = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = tabs.length - 1;
    else return;
    e.preventDefault();
    const nextTab = tabs[nextIndex];
    setPickerTab(nextTab.id);
    setLibLimit(LIB_PAGE_SIZE);
    tabRefs.current[nextTab.id]?.focus();
  };

  const onPickerTabClick = (tab: PickTab) => {
    setPickerTab(tab);
    setLibLimit(LIB_PAGE_SIZE);
  };

  const firstPanel = scenarioPanels[0] ?? null;
  const turnDetailEntries = firstPanel?.columns ?? [];
  const hasTurnDetail = turnDetailEntries.some((c) => !!c.result);

  const primaryCoverageResult = (entryIndex: number): SimResult | null => {
    for (const panel of scenarioPanels) {
      const r = panel.columns[entryIndex]?.result;
      if (r) return r;
    }
    return null;
  };

  const scenarioPickerOpen = scenarioModal?.mode === 'replace'
    ? { index: scenarioModal.index, label: resolvedScenarios.picks[scenarioModal.index]?.label ?? null }
    : { index: null, label: null };

  const handleScenarioModalApply = (spec: CompareScenarioPickSpec) => {
    if (scenarioModal?.mode === 'replace') replaceScenarioAt(scenarioModal.index, spec);
    else addScenarioSpec(spec);
  };
  const closeScenarioModal = () => {
    setScenarioModal(null);
    if (reopenScenariosDrawerRef.current) {
      reopenScenariosDrawerRef.current = false;
      setDrawer({ kind: 'scenarios' });
    }
  };
  const openScenarioModalFromDrawer = (next: ScenarioModalState) => {
    reopenScenariosDrawerRef.current = true;
    setDrawer(null);
    setScenarioModal(next);
  };

  // -------------------------------------------------------------------------
  // On-demand full replay (per contender × scenario, cached, deferred paint)
  // -------------------------------------------------------------------------
  const triggerReplay = (entry: CompareEntry, pick: ResolvedCompareScenarioPick) => {
    if (!hasCreatures(entry.build)) {
      const text = `Could not simulate replay for ${entry.name}: it has no creatures yet.`;
      setReplayError(text);
      setNotice({ text });
      return;
    }
    const options = scenarioReplayOptions(pick.options);
    let cacheKey: string;
    try {
      cacheKey = replayCacheKey(entry.key, pick.key, entry.build, options);
    } catch {
      cacheKey = `${entry.key}|${pick.key}`;
    }
    const cached = replayCacheRef.current.get(cacheKey);
    if (cached) {
      setReplayError(null);
      setReplayView({
        result: cached,
        buildName: entry.name,
        scenarioLabel: pick.label,
        entryKey: entry.key,
        pickKey: pick.key,
      });
      return;
    }
    if (replayLoading) return;
    const reqId = replayReqRef.current + 1;
    replayReqRef.current = reqId;
    setReplayError(null);
    setReplayLoading({ key: `${pick.key}|${entry.key}`, entryKey: entry.key, pickKey: pick.key });
    const work = () => {
      if (replayReqRef.current !== reqId) return;
      try {
        // Full, non-lightweight evaluation on the main thread so Expected/Best/Worst traces exist.
        const fullResult = evaluateBuild(entry.build, data, index, options, 'compare');
        replayCacheRef.current.set(cacheKey, fullResult);
        if (replayReqRef.current !== reqId) return;
        setReplayLoading(null);
        setReplayView({
          result: fullResult,
          buildName: entry.name,
          scenarioLabel: pick.label,
          entryKey: entry.key,
          pickKey: pick.key,
        });
      } catch (err) {
        if (replayReqRef.current !== reqId) return;
        setReplayLoading(null);
        const message = err instanceof Error ? err.message : String(err || 'Unknown replay error');
        const text = `Could not simulate replay for ${entry.name} in ${pick.label}: ${message}`;
        setReplayError(text);
        setNotice({ text });
      }
    };
    // Defer so the loading state paints before the synchronous simulation starts.
    replayTimerRef.current = window.setTimeout(work, 120);
  };

  const drawerBuildIndex = drawer?.kind === 'build' ? drawer.index : -1;
  const drawerBuildEntry = drawerBuildIndex >= 0 ? entries[drawerBuildIndex] ?? null : null;
  const drawerBuildPanel = activePanel;
  const closeDrawer = () => setDrawer(null);
  const replayLoadingEntryName = replayLoading
    ? entries.find((entry) => entry.key === replayLoading.entryKey)?.name ?? 'build'
    : '';
  const replayLoadingPickName = replayLoading
    ? resolvedScenarios.picks.find((pick) => pick.key === replayLoading.pickKey)?.label ?? 'scenario'
    : '';
  const overallLeaderStats = useMemo(() => {
    const idx = overview.leaderIndices[0] ?? null;
    if (idx == null) return null;
    return overview.entries[idx] ?? null;
  }, [overview]);



  const activeScenarioIndex = resolvedScenarios.picks.findIndex((pick) => pick.key === effectiveActiveKey);
  const activePanelIndex = activeScenarioIndex >= 0 ? activeScenarioIndex : 0;
  const leaderEntryIndex = activeLeader?.leaders[0] ?? overview.leaderIndices[0] ?? -1;
  const leaderEntry = leaderEntryIndex >= 0 ? entries[leaderEntryIndex] ?? null : null;
  const leaderSpecName = leaderEntry ? specNameForBuild(leaderEntry.build, index) : '';
  const leaderSpecId = leaderEntry ? leaderEntry.build.specializationId ?? leaderSpecName : 'any';
  const overallLeaderIndex = overview.leaderIndices[0] ?? -1;
  const overallLeaderEntry = overallLeaderIndex >= 0 ? entries[overallLeaderIndex] ?? null : null;
  const overallLeaderSpecName = overallLeaderEntry ? specNameForBuild(overallLeaderEntry.build, index) : '';
  const overallLeaderSpecId = overallLeaderEntry ? overallLeaderEntry.build.specializationId ?? overallLeaderSpecName : 'any';
  const leaderReplayLoading = !!replayLoading && !!activePanel
    && replayLoading.pickKey === activePanel.pick.key
    && replayLoading.entryKey === (leaderEntry?.key ?? '');
  const replayLeader = () => {
    if (!activePanel) return;
    const target = leaderEntry ?? entries[0];
    if (target) triggerReplay(target, activePanel.pick);
  };
  const renderInsightIcon = (icon: string): ReactNode => {
    if (icon === 'trophy') return <Trophy size={14} aria-hidden="true" />;
    if (icon === 'layers') return <Layers size={14} aria-hidden="true" />;
    if (icon === 'scale') return <Scale size={14} aria-hidden="true" />;
    if (icon === 'activity') return <Activity size={14} aria-hidden="true" />;
    if (icon === 'alert') return <AlertTriangle size={14} aria-hidden="true" />;
    return <Info size={14} aria-hidden="true" />;
  };

  return (
    <div className="compare-page compare-arena-page">
      <div className="sr-only" aria-live="polite">
        {entries.length === 0
          ? 'No builds selected for comparison.'
          : `${entries.length} build${entries.length === 1 ? '' : 's'} selected: ${entries.map((entry) => entry.name).join(', ')}. ${resolvedScenarios.picks.length} benchmark scenario${resolvedScenarios.picks.length === 1 ? '' : 's'} selected.`}
      </div>
      {isAnchorRoute && anchorBuild ? (
        <BuildWorkspaceNav build={anchorBuild} />
      ) : (
        <header className="compare-topbar">
          <div className="compare-topbar-inner">
            <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden="true" /> Builds</Link>
            <span className="compare-topbar-title">Compare</span>
            <span className="compare-topbar-note">
              Up to {MAX_COMPARE} builds · {resolvedScenarios.picks.length} scenarios · {builds.length} saved + {sharedRecords.length} shared
            </span>
          </div>
        </header>
      )}
      <div className="sim-page compare-shell">
        <header className="compare-head compare-arena-head">
          <div className="compare-title-row">
            <div className="compare-title-block">
              <span className="obs-kicker">Arena verdict board</span>
              <h1>{isAnchorRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds'}</h1>
              <p className="compare-head-sub">
                {entries.length} build{entries.length === 1 ? '' : 's'} · {resolvedScenarios.picks.length} scenario{resolvedScenarios.picks.length === 1 ? '' : 's'} · snapshot {data.meta.snapshot}
                {linkSettingsActive ? ' · link settings' : ''}
              </p>
            </div>
          </div>
          <div className="sim-head-actions compare-head-actions">
            <button type="button" className="btn btn-sm" onClick={openShare} aria-label="Share comparison">
              <Share2 size={14} aria-hidden="true" /> Share
            </button>
            <div className="compare-export-menu">
              <button
                type="button"
                className="btn btn-sm"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                aria-controls="compare-export-menu"
                onClick={() => setExportMenuOpen((v) => !v)}
              >
                <Download size={14} aria-hidden="true" /> Export <ChevronDown size={12} aria-hidden="true" />
              </button>
              {exportMenuOpen && (
                <div id="compare-export-menu" className="compare-export-pop" role="menu" aria-label="Export compare report">
                  <button
                    type="button"
                    role="menuitem"
                    className="compare-export-item"
                    aria-label="Copy compare report as Markdown"
                    onClick={() => { setExportMenuOpen(false); void copyMarkdown(); }}
                  >
                    <Copy size={13} aria-hidden="true" /> Copy Markdown
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="compare-export-item"
                    aria-label="Export compare report as CSV"
                    onClick={() => { setExportMenuOpen(false); exportCsv(); }}
                  >
                    <Download size={13} aria-hidden="true" /> Export CSV
                  </button>
                </div>
              )}
            </div>
            <button type="button" className="btn btn-sm" onClick={printReport} aria-label="Print or save compare as PDF">
              <Printer size={14} aria-hidden="true" /> Print / PDF
            </button>
          </div>
        </header>

        {/* Compact print-only header (names/origins, scenarios, options, snapshot/date, warnings). */}
        <div className="compare-print-head" aria-hidden="true">
          <div className="compare-print-title">Siralim Atlas · Compare builds</div>
          <div className="compare-print-line">
            <strong>Builds:</strong>{' '}
            {entries.length === 0 ? 'None selected' : entries.map((entry, i) => (
              <Fragment key={entry.key}>
                {i > 0 ? ' | ' : ''}
                {entry.name} ({entry.record
                  ? `Shared build · ${sharedSpecLabel(entry.record)} · submitted by ${sharedAuthorName(entry.record)}${entry.record.experimental ? ' · experimental' : ''}`
                  : `Saved build · ${specNameForBuild(entry.build, index)}${originIdForEntry(data, entry) ? ` · based on shared build ${sharedIdLabel(data, entry)}` : ''}`})
              </Fragment>
            ))}
          </div>
          <div className="compare-print-line">
            <strong>Benchmark scenarios ({resolvedScenarios.picks.length}):</strong>{' '}
            {resolvedScenarios.picks.length === 0 ? 'None selected' : resolvedScenarios.picks.map((pick, i) => (
              <Fragment key={pick.key}>
                {i > 0 ? ' | ' : ''}
                {i + 1}. {pick.label} [{pick.typeLabel}{pick.isCurrent ? ' · current' : ''}] — {pick.actorSummary}
              </Fragment>
            ))}
          </div>
          <div className="compare-print-line"><strong>Settings:</strong> {baseSettingsLine}{linkSettingsActive ? ' · settings snapshot from link' : ''}</div>
          <div className="compare-print-line">
            <strong>Data snapshot:</strong> {data.meta.snapshot} · Printed {new Date().toLocaleString('en-US')} · Saved builds stay on this device.
          </div>
          {showCaution && (
            <div className="compare-print-line compare-print-warning">
              <strong>Coverage warning:</strong> {coverageData.text} Current: {coverageData.values.map((v) => `${v.name} ${v.pct != null ? `${v.pct}%` : '—'}${v.modeled != null && v.total != null ? ` (${v.modeled}/${v.total} modeled${v.unmodeledCount ? `, ${v.unmodeledCount} unmodeled` : ''})` : ''}`).join('; ')}.
            </div>
          )}
          {failedEntries.length > 0 && (
            <div className="compare-print-line compare-print-warning">
              <strong>Evaluation errors:</strong> {failedEntries.map((f) => `${f.entry.name} · ${f.pickLabel}: ${f.error}`).join(' | ')}
            </div>
          )}
        </div>

        {linkSettingsActive && (
          <div className="compare-link-banner" role="status">
            <Link2 size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Using settings from this link</strong>
              <span className="compare-link-banner-meta">{baseSettingsLine} · nothing was saved to this device.</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={useMySettings}>Use my settings</button>
          </div>
        )}
        {settingsInvalid && !linkSettingsActive && (
          <div className="compare-link-banner is-warn" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Settings snapshot unreadable</strong>
              <span className="compare-link-banner-meta">The settings in this link couldn't be decoded — using saved simulator settings instead.</span>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsInvalid(false)}>Dismiss</button>
          </div>
        )}

        {/* Slim arena scenario bar: tabs with glider, edit drawer, compact base settings */}
        <section className="compare-scenarios compare-scenario-bar" aria-label="Benchmark scenarios">
          <div className="compare-scenarios-head">
            <div className="compare-scenarios-title-row">
              <SectionHead title="Arena scenarios" icon={<Trophy size={14} aria-hidden="true" />} />
              <span className={`compare-badge compare-set-mode is-${resolvedScenarios.mode}`}>
                {resolvedScenarios.mode === 'auto' ? 'Auto-picked' : 'Custom set'}
              </span>
              <span className="compare-scenarios-count">{resolvedScenarios.picks.length}/{COMPARE_MAX_SCENARIO_PICKS} selected</span>
            </div>
            <div className="compare-scenarios-actions">
              <button
                type="button"
                className="btn btn-sm"
                onClick={repickAuto}
                title="Reset scenarios to auto-picked benchmarks for the current builds and base settings"
                aria-label="Re-pick auto scenarios"
              >
                <Sparkles size={13} aria-hidden="true" /> Re-pick auto
              </button>
              <button
                type="button"
                className="btn btn-sm btn-gold"
                onClick={() => setDrawer({ kind: 'scenarios' })}
                aria-label="Edit scenarios and base settings"
                title="Edit the benchmark scenario set and base simulator settings"
              >
                <Layers size={13} aria-hidden="true" /> Edit scenarios
              </button>
            </div>
          </div>
          <ScenarioTabs
            tabs={scenarioTabs}
            activeKey={effectiveActiveKey}
            onChange={(key) => setActiveScenarioKey(key)}
          />
          {resolvedScenarios.picks.length === 0 && (
            <div className="compare-scenarios-empty">
              <Scale size={16} aria-hidden="true" />
              <span>No benchmark scenarios selected. Add a scenario or re-pick auto benchmarks.</span>
              <button type="button" className="btn btn-sm btn-gold" onClick={repickAuto}>
                <Sparkles size={12} aria-hidden="true" /> Auto-pick scenarios
              </button>
            </div>
          )}
          {resolvedScenarios.notes.length > 0 && (
            <ul className="compare-scenarios-notes">
              {resolvedScenarios.notes.map((note) => <li key={note}><Info size={12} aria-hidden="true" /> {note}</li>)}
            </ul>
          )}
          <div className="compare-settings compare-settings-compact">
            <div className="compare-settings-bar">
              <button
                type="button"
                className="compare-settings-summary"
                aria-expanded={drawer?.kind === 'scenarios'}
                aria-label="Open base simulator settings"
                onClick={() => setDrawer({ kind: 'scenarios' })}
              >
                <span className="compare-settings-title">Base settings</span>
                <span className="compare-settings-meta">{baseSettingsLine}</span>
                <ChevronDown size={14} className="compare-settings-chevron" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm compare-settings-reset"
                onClick={resetSettings}
                title="Reset base simulator settings to Compare defaults (local to this visit; Settings owns global defaults)"
                aria-label="Reset simulator settings to defaults"
              >
                <RotateCcw size={12} aria-hidden="true" /> Reset defaults
              </button>
            </div>
          </div>
        </section>

        <ScenarioDiagnosticsBanner
          diagnostics={effectiveScenarioDiagnostics}
          onDismiss={() => setScenarioDiagDismissed(true)}
          onRepick={repickAuto}
          showRepick={resolvedScenarios.mode !== 'auto' || resolvedScenarios.picks.length === 0}
        />

        {entries.length === 0 ? (
          <div className="sim-empty compare-empty-state">
            {nothingAtAll ? (
              <EmptyDiorama
                className="compare-empty-diorama"
                title="Nothing to compare yet"
                line="No saved or shared builds are available yet. Create a build, import a build file or share code, or submit a build for review."
                icon={<Scale size={22} aria-hidden="true" />}
                embers={12}
                actions={(
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={openNewBuild}>
                      <Plus size={14} aria-hidden="true" /> Create build
                    </button>
                    <Link to="/?import=1" className="btn"><Upload size={14} aria-hidden="true" /> Import build</Link>
                    <Link to="/submit" className="btn">Submit a build</Link>
                  </div>
                )}
              />
            ) : (
              <EmptyDiorama
                className="compare-empty-diorama"
                title={trayCleared ? 'Comparison tray is empty' : 'No builds selected yet'}
                line={trayCleared
                  ? 'The tray was cleared. Add builds manually, auto-fill picks, or undo from the toast.'
                  : emptyLibrary
                    ? builds.length > 1
                      ? 'Auto-fill picks the most recently updated saved builds, or add a build manually.'
                      : 'Auto-fill picks the saved build, or add a build manually.'
                    : 'Auto-fill picks a starting build and relevant shared builds, or add a build manually.'}
                icon={<Scale size={22} aria-hidden="true" />}
                sprites={builds.slice(0, 3).map((build) => (
                  <GameIcon
                    key={build.id}
                    kind="spec"
                    id={build.specializationId ?? build.name ?? 'any'}
                    size={24}
                    label={build.name || 'Saved build'}
                    animate="none"
                  />
                ))}
                embers={12}
                actions={(
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={() => applyAutoFill(false)}>
                      <Sparkles size={14} aria-hidden="true" /> Auto-fill picks
                    </button>
                    {builds.length >= 2 && (
                      <button type="button" className="btn" onClick={compareMySavedBuilds}>
                        <Scale size={14} aria-hidden="true" /> Compare my saved builds
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => openPicker({ mode: 'add' })}>
                      <Plus size={14} aria-hidden="true" /> Add build
                    </button>
                    <button type="button" className="btn" onClick={openNewBuild}>
                      New build
                    </button>
                  </div>
                )}
              />
            )}
          </div>
        ) : (
          <>
            <section className="compare-tray" aria-label="Compare tray">
              <div className="compare-tray-head">
                <div className="compare-tray-heading">
                  <SectionHead title="Contenders" icon={<Layers size={14} aria-hidden="true" />} />
                  <span className="compare-tray-count">{entries.length}/{MAX_COMPARE} selected</span>
                </div>
                <div className="compare-tray-actions">
                  {builds.length >= 2 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={compareMySavedBuilds}
                      title="Compare the most recently updated saved builds side by side"
                    >
                      <Scale size={13} aria-hidden="true" /> Compare my saved builds
                    </button>
                  )}
                  {canResetPicks && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => applyAutoFill(false)}
                      title={emptyLibrary
                        ? 'Reset picks and auto-fill the most recently updated saved builds'
                        : 'Reset picks and auto-fill relevant shared builds'}
                      aria-label={emptyLibrary
                        ? 'Reset picks and auto-fill saved builds'
                        : 'Reset picks and auto-fill suggested shared builds'}
                    >
                      <RotateCcw size={13} aria-hidden="true" /> Reset picks
                    </button>
                  )}
                  {entries.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm compare-clear-btn"
                      onClick={clearTray}
                      title="Clear all builds from the comparison tray"
                      aria-label="Clear comparison tray"
                    >
                      <Trash2 size={13} aria-hidden="true" /> Clear tray
                    </button>
                  )}
                </div>
              </div>

              <div className="compare-picked" aria-label="Selected builds">
                {entries.map((entry, i) => {
                  const isAnchorSlot = i === 0;
                  const isEmbedded = entry.source === 'mine' && embeddedIds.has(entry.build.id);
                  const rec = entry.record;
                  const signal = signalByKey.get(entry.key);
                  const hasParty = hasCreatures(entry.build);
                  const coverageInfo = coverageByEntry.get(entry.key)
                    ?? (rec ? coverageInfoForRecord(rec, data, index, options) : coverageInfoForBuild(entry.build, data, index, options));
                  const coveragePct = coverageInfo?.pct ?? null;
                  const suggestion = suggestionByKey.get(entry.key);
                  const reasons = cardReasons(entry, suggestion, coveragePct);
                  const reviewer = rec ? sharedReviewerName(rec) : '';
                  const sourceBadge = entry.source === 'mine'
                    ? { text: 'Saved build', cls: 'is-mine' }
                    : { text: 'Shared build', cls: 'is-shared' };
                  const meta = rec ? sharedMeta(rec) : savedMeta(entry, index, data);
                  const partyCount = rec ? sharedPartyCount(rec) : creatureCount(entry.build);
                  const partialParty = partyCount < 6 && hasParty;
                  const samePlanNames = (fingerprintCounts.get(signal?.fingerprint ?? '') ?? []).filter((n) => n !== entry.name);
                  const errorsForEntry = scenarioPanels.flatMap((panel) => {
                    const err = panel.columns[i]?.error;
                    return err ? [`${panel.pick.label}: ${err}`] : [];
                  });
                  const errorTitle = errorsForEntry.join(' | ');
                  const warningsList = signal?.warnings ?? [];
                  const errorsList = signal?.errors ?? [];
                  const specName = specNameForBuild(entry.build, index);
                  const specId = entry.build.specializationId ?? specName;
                  const cardHandoff = activePick ? numbersHandoffForPick(activePick) : null;
                  const numbersTo = `/build/${entry.build.id}/numbers${cardHandoff?.search ?? ''}`;
                  const activeCell = activePanel?.outcome.cells[i];
                  const activeStatus = activeCell?.status ?? 'pending';
                  return (
                    <Panel
                      as="article"
                      key={entry.key}
                      ornate={isAnchorSlot}
                      className={`compare-chip obs-enter-card${isAnchorSlot ? ' is-anchor' : ''}${errorsForEntry.length > 0 ? ' is-error' : ''}${partialParty ? ' is-partial' : ''}`}
                      {...({ 'data-build-key': entry.key } as Record<string, string>)}
                      aria-label={`${isAnchorSlot ? 'Starting build' : `Slot ${i + 1}`}: ${entry.name}`}
                    >
                      <div className="compare-chip-head">
                        <span className="compare-crest-well" aria-hidden="true">
                          <GameIcon kind="spec" id={specId} size={14} label={specName} animate="none" />
                        </span>
                        <div className="compare-chip-heading">
                          <div className="compare-badges">
                            {isAnchorSlot && <span className="compare-badge is-anchor">Starting build</span>}
                            <span className={`compare-badge ${sourceBadge.cls}`}>{sourceBadge.text}</span>
                            {isEmbedded && (
                              <span className="compare-badge is-embedded" title="Embedded share-code snapshot from a link — not saved on this device">
                                <Link2 size={10} aria-hidden="true" /> Link copy
                              </span>
                            )}
                            {rec && (
                              <span
                                className="compare-badge is-approved"
                                title={`Approved build · Reviewed & approved by ${reviewer}`}
                              >
                                <ShieldCheck size={11} aria-hidden="true" /> Approved build
                              </span>
                            )}
                            {signal?.experimental && (
                              <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                            )}
                          </div>
                          <strong className="compare-chip-title">{entry.name}</strong>
                          <span className={`compare-chip-meta${partialParty ? ' is-partial' : ''}`}>{meta}</span>
                          {isEmbedded && (
                            <span className="compare-chip-embedded-note">Shared link copy · not in Saved builds</span>
                          )}
                          {rec && <span className="compare-chip-review">Reviewed &amp; approved by {reviewer}</span>}
                        </div>
                        <div className="compare-chip-actions">
                          <button
                            type="button"
                            className="btn btn-sm compare-swap-btn"
                            onClick={() => openPicker({ mode: 'swap', index: i })}
                            aria-label={`Swap ${entry.name}`}
                            title="Swap this build"
                          >
                            <ArrowLeftRight size={12} aria-hidden="true" /> Swap
                          </button>
                          <button
                            type="button"
                            className="icon-btn compare-remove-btn"
                            onClick={() => removeEntry(entry)}
                            aria-label={`Remove ${entry.name} from comparison`}
                            title="Remove"
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <PartyStrip build={entry.build} index={index} />

                      {activePanel ? (
                        <div className="compare-card-score">
                          <span className="compare-card-score-scenario" title={`Active arena scenario: ${activePanel.pick.label}`}>
                            {activePanel.pick.label}
                          </span>
                          <span className={`compare-status-badge is-${activeStatus}`}>
                            {(activeStatus === 'best' || activeStatus === 'best-tied') && <Trophy size={11} aria-hidden="true" />}
                            {activeCell?.label ?? COMPARE_OUTCOME_LABELS.pending}
                          </span>
                          {activeCell?.keyNumbers.map((k) => (
                            <span key={k.key} className="compare-card-keynum"><em>{k.label}</em> {k.text}</span>
                          ))}
                          {activeCell && (activeCell.leads > 0 || activeCell.ties > 0) && (
                            <span className="compare-card-leads">{activeCell.leads} lead{activeCell.leads === 1 ? '' : 's'} · {activeCell.ties} tie{activeCell.ties === 1 ? '' : 's'}</span>
                          )}
                        </div>
                      ) : (
                        <div className="compare-card-score is-empty"><span>No arena scenario selected.</span></div>
                      )}

                      <div className="compare-fair-chips" aria-label="Fairness and provenance">
                        {signal && hasParty && (
                          <span className={`compare-fair-chip${signal.partySize < 6 ? ' is-partial' : ''}`} title="Party size (partial builds are flagged as a caveat)">
                            {signal.partySize}/6 creatures{signal.partySize < 6 ? ' · partial' : ''}
                          </span>
                        )}
                        {signal && hasParty && signal.specName && (
                          <span className="compare-fair-chip" title="Specialization">{signal.specName}</span>
                        )}
                        {signal?.testedRd != null && (
                          <span className="compare-fair-chip is-rd" title="Submitter-tested Realm Depth (metadata only)">Tested RD {signal.testedRd}</span>
                        )}
                        {signal?.stageLabel && (
                          <span className="compare-fair-chip" title="Submitter stage">{signal.stageLabel}</span>
                        )}
                        {signal?.author && (
                          <span className="compare-fair-chip" title={`Submitter: ${signal.author}`}>by {signal.author}</span>
                        )}
                        {signal?.revision != null && (
                          <span className="compare-fair-chip is-muted" title={`Published revision ${signal.revision}`}>rev {signal.revision}</span>
                        )}
                        {coveragePct != null && (
                          <span className="compare-fair-chip is-coverage" title="Modeled player coverage (plan quality — never scored)">Coverage {coveragePct}%</span>
                        )}
                        {signal && signal.missingPlanItems.length > 0 && hasParty && (
                          <span className="compare-fair-chip is-missing" title={`Missing plan items: ${signal.missingPlanItems.join(', ')}`}>
                            Missing: {signal.missingPlanItems.slice(0, 2).join(', ')}{signal.missingPlanItems.length > 2 ? ` +${signal.missingPlanItems.length - 2}` : ''}
                          </span>
                        )}
                        {errorsList.length > 0 && (
                          <span className="compare-fair-chip is-error" title={errorsList.join(' | ')}>
                            <AlertTriangle size={10} aria-hidden="true" /> {errorsList.length} legality error{errorsList.length === 1 ? '' : 's'}
                          </span>
                        )}
                        {warningsList.length > 0 && (
                          <span className="compare-fair-chip is-warn" title={warningsList.join(' | ')}>
                            <AlertTriangle size={10} aria-hidden="true" /> {warningsList.length} warning{warningsList.length === 1 ? '' : 's'}
                          </span>
                        )}
                        {samePlanNames.length > 0 && (
                          <span className="compare-fair-chip is-same" title="Identical build content fingerprint">
                            Same plan as {samePlanNames.join(', ')}
                          </span>
                        )}
                        {errorsForEntry.length > 0 && (
                          <span className="compare-fair-chip is-error" title={errorTitle}>
                            <AlertTriangle size={10} aria-hidden="true" /> Evaluation error in {errorsForEntry.length} scenario{errorsForEntry.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {!hasParty && (
                        <span className="compare-chip-warn">
                          <Info size={11} aria-hidden="true" /> No creatures yet
                          {entry.source === 'mine' && !isEmbedded && <> · <Link to={`/build/${entry.build.id}`}>Edit</Link></>}
                        </span>
                      )}
                      {reasons.length > 0 && (
                        <div className="compare-reasons" aria-label="Why this build is relevant">
                          {reasons.map((reason) => <span className="compare-reason" key={reason}>{reason}</span>)}
                        </div>
                      )}

                      {rec ? (
                        <div className="compare-chip-links">
                          <SharedLinks record={rec} />
                          <button
                            type="button"
                            className="compare-link-btn compare-save-copy-btn"
                            onClick={() => saveCopy(entry)}
                            title="Save a copy to Saved builds (keeps shared origin)"
                          >
                            <Copy size={11} aria-hidden="true" /> Save a copy
                          </button>
                        </div>
                      ) : isEmbedded ? (
                        <div className="compare-chip-links">
                          <button
                            type="button"
                            className="compare-link-btn compare-save-copy-btn"
                            onClick={() => saveCopy(entry)}
                            title="Save this shared link copy to Saved builds"
                          >
                            <Copy size={11} aria-hidden="true" /> Save a copy
                          </button>
                        </div>
                      ) : (
                        <div className="compare-chip-links compare-chip-direct-links">
                          <Link to={`/build/${entry.build.id}`}>Edit</Link>
                          <Link to={numbersTo} state={cardHandoff?.state} title={activePick ? `Open Numbers on ${activePick.label}` : 'Open Numbers'}>
                            <BarChart3 size={11} aria-hidden="true" /> Numbers
                          </Link>
                          <Link to={`/build/${entry.build.id}/playbook`}><FileText size={11} aria-hidden="true" /> Playbook</Link>
                          <Link to={`/build/${entry.build.id}/optimize`} state={{ preselectGearPolicy: 'upgrade', gearPolicy: 'upgrade', from: 'compare' }}>
                            <FlaskConical size={11} aria-hidden="true" /> Optimize
                          </Link>
                        </div>
                      )}
                      <div className="compare-chip-footer">
                        <button
                          type="button"
                          className="compare-link-btn compare-details-btn"
                          onClick={() => setDrawer({ kind: 'build', index: i })}
                        >
                          <Info size={11} aria-hidden="true" /> Build details
                        </button>
                      </div>
                    </Panel>
                  );
                })}
                {Array.from({ length: Math.max(0, MAX_COMPARE - entries.length) }).map((_, k) => {
                  const slotIndex = entries.length + k;
                  return (
                    <button
                      type="button"
                      className="compare-add-card"
                      key={`add-${slotIndex}`}
                      onClick={() => openPicker({ mode: 'add' })}
                      aria-label={`Add build to slot ${slotIndex + 1}`}
                    >
                      <span className="compare-add-icon"><Plus size={16} aria-hidden="true" /></span>
                      <span className="compare-add-title">Add build</span>
                      <span className="compare-add-sub">{addSub}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <RecoveryBanner
              diagnostics={diagnostics}
              onDismiss={() => setDiagnostics([])}
              onAdd={() => openPicker({ mode: 'add' })}
              onAutoFill={builds.length > 0 || sharedRecords.length > 0 ? () => applyAutoFill(false) : undefined}
            />

            {showCaution && (
              <div className="compare-caution" role="note">
                <AlertTriangle size={14} aria-hidden="true" />
                <div className="compare-caution-body">
                  <div className="compare-caution-values" aria-label="Modeled coverage per build">
                    <span className="compare-caution-label">Modeled coverage:</span>
                    {coverageData.values.map((value, vi) => (
                      <span className="compare-cov-item" key={`${value.name}-${vi}`}>
                        <span className="compare-cov-name">{value.name}</span>{' '}
                        <strong>{value.pct != null ? `${value.pct}%` : '—'}</strong>
                        {value.modeled != null && value.total != null && (
                          <span className="compare-cov-detail">
                            ({value.modeled}/{value.total} modeled
                            {value.unmodeledCount > 0
                              ? ` · ${value.unmodeledCount} unmodeled${value.unmodeledSample ? `: ${value.unmodeledSample}${value.unmodeledCount > 3 ? '…' : ''}` : ''}`
                              : ' · 0 unmodeled'}
                            )
                          </span>
                        )}
                      </span>
                    ))}
                    <button type="button" className="compare-caution-link" onClick={() => setDrawer({ kind: 'lineup' })}>
                      Coverage details ↓
                    </button>
                  </div>
                  <span>{coverageData.text}</span>
                </div>
                {hasSharedSuggestions && (
                  <button
                    type="button"
                    className="btn btn-sm btn-gold compare-prefer-btn"
                    onClick={() => applyAutoFill(true)}
                    title="Keep the starting build and fill the other slots with relevant shared builds with higher modeled coverage"
                  >
                    <Sparkles size={12} aria-hidden="true" /> Prefer higher coverage
                  </button>
                )}
              </div>
            )}

            {failedEntries.length > 0 && (
              <div className="compare-alert" role="note">
                <AlertTriangle size={14} aria-hidden="true" />
                <div className="compare-alert-body">
                  {failedEntries.map((f, fi) => (
                    <div key={`${f.entry.key}-${f.pickLabel}-${fi}`}>
                      <strong>{f.entry.name}</strong> · {f.pickLabel}: {f.error}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {entries.length < 2 && (
              <div className="sim-panel-note compare-single-note">
                <Info size={13} aria-hidden="true" /> Add at least one more build to see side-by-side leaders per metric. The starting build is already evaluated.
              </div>
            )}

            {replayLoading && (
              <div className="compare-replay-status" role="status" aria-live="polite">
                <Loader2 size={14} className="compare-spin" aria-hidden="true" />
                <span>Simulating replay for <strong>{replayLoadingEntryName}</strong> in {replayLoadingPickName}…</span>
              </div>
            )}
            {replayError && (
              <div className="compare-alert compare-replay-error" role="alert">
                <AlertTriangle size={14} aria-hidden="true" />
                <div className="compare-alert-body">{replayError}</div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReplayError(null)}>Dismiss</button>
              </div>
            )}

            {/* Verdict hero + why cards + collapsible matrix/definitions */}
            <Panel as="section" ornate tone="gold" className="compare-overview-panel compare-verdict-panel" aria-label="At a glance verdict">
              <EmberField count={12} variant="gold" />
              <RuneCorners />
              <div className="compare-verdict-hero">
                <div className="compare-verdict-main">
                  <div className="compare-eyebrow-row">
                    <span className="obs-kicker">Arena verdict{activePick ? ` · ${activePick.label}` : ''}</span>
                    {linkSettingsActive && <span className="compare-badge is-info">Link settings</span>}
                  </div>
                  <h2 className="compare-winner-headline">
                    {activeLeader ? activeLeader.title : overview.verdictText}
                  </h2>
                  {activeLeader && activeLeader.detail && (
                    <p className="compare-winner-detail">{activeLeader.detail}</p>
                  )}
                  <p className="compare-overview-verdict">
                    <strong>At a glance:</strong> {overview.verdictText}
                  </p>
                  <div className="compare-verdict-actions">
                    {activePanel && (
                      <button
                        type="button"
                        className="btn btn-sm btn-gold compare-replay-leader-btn"
                        onClick={replayLeader}
                        disabled={!leaderEntry || !!replayLoading || activePanel.outcome.pending}
                        aria-busy={leaderReplayLoading}
                        title={activePanel.outcome.pending
                          ? 'Replay becomes available when the active scenario finishes evaluating'
                          : `Replay ${leaderEntry?.name ?? 'leader'} in ${activePanel.pick.label}`}
                      >
                        {leaderReplayLoading
                          ? <Loader2 size={13} className="compare-spin" aria-hidden="true" />
                          : <Play size={13} aria-hidden="true" />}
                        {leaderReplayLoading ? 'Simulating…' : `Replay ${leaderEntry?.name ?? 'leader'}`}
                      </button>
                    )}
                    <button type="button" className="btn btn-sm" onClick={() => setDrawer({ kind: 'fairness' })}>
                      Fairness &amp; mechanisms
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setDrawer({ kind: 'upgrades' })}>
                      Next upgrades
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setDrawer({ kind: 'lineup' })}>
                      Lineup &amp; coverage
                    </button>
                  </div>
                </div>
                <div className="compare-verdict-side">
                  {overallLeaderEntry && (
                    <div className="compare-winner-card">
                      <span className="compare-winner-crest" aria-hidden="true">
                        <GameIcon kind="spec" id={overallLeaderSpecId} size={16} label={overallLeaderSpecName} animate="none" />
                      </span>
                      <div className="compare-winner-card-text">
                        <span className="compare-winner-card-kicker">
                          {overview.leaderTied ? 'Overall leaders' : 'Overall leader'}
                        </span>
                        <strong>{overview.leaderTied ? overview.leaderIndices.map((idx) => entries[idx]?.name).filter(Boolean).join(' · ') : overallLeaderEntry.name}</strong>
                        <span>{overallLeaderSpecName}</span>
                      </div>
                    </div>
                  )}
                  {overallLeaderStats && (
                    <div className="compare-verdict-stats">
                      <StatTile
                        label="Scenario leads"
                        value={`${overallLeaderStats.leadsIn}/${Math.max(1, overview.scenarioCount)}`}
                        tone="gold"
                        icon={<Trophy size={12} aria-hidden="true" />}
                      />
                      <StatTile label="Shared tops" value={overallLeaderStats.tiedIn} tone="info" />
                      <StatTile label="Pareto finishes" value={overallLeaderStats.paretoIn} tone="violet" />
                    </div>
                  )}
                </div>
              </div>

              {overviewCaveats.length > 0 && (
                <div className="compare-verdict-caveats" aria-label="Fairness and caveats">
                  {overviewCaveats.slice(0, 4).map((c, ci) => (
                    <span className="compare-caveat-chip" key={ci} title={c}>
                      <AlertTriangle size={11} aria-hidden="true" /> {c}
                    </span>
                  ))}
                  {overviewCaveats.length > 4 && (
                    <button type="button" className="compare-link-btn" onClick={() => setDrawer({ kind: 'fairness' })}>
                      +{overviewCaveats.length - 4} more
                    </button>
                  )}
                  <button type="button" className="compare-link-btn" onClick={() => setDrawer({ kind: 'fairness' })}>
                    Review fairness
                  </button>
                </div>
              )}

              <div className="compare-why-section">
                <SectionHead title="Why" icon={<Layers size={14} aria-hidden="true" />} meta="leaders · profiles · Pareto · caveats" />
                <div className="compare-why-grid obs-stagger">
                  {arenaInsights.map((insight) => (
                    <Panel as="article" key={insight.id} tone={insight.tone} className={`compare-why-card is-${insight.kind}`}>
                      <div className="compare-why-head">
                        <span className="compare-why-icon" aria-hidden="true">{renderInsightIcon(insight.icon)}</span>
                        <h3>{insight.title}</h3>
                      </div>
                      <p className="compare-why-body">{renderStatusText(insight.body)}</p>
                      {insight.chips && insight.chips.length > 0 && (
                        <div className="compare-why-chips">
                          {insight.chips.slice(0, 6).map((chip, ci) => (
                            <Chip key={ci} tone={chip.tone ?? 'neutral'} className="compare-why-chip">{chip.label}</Chip>
                          ))}
                        </div>
                      )}
                    </Panel>
                  ))}
                </div>
              </div>

              <div className="compare-overview-details">
                <Accordion
                  className="compare-overview-matrix-acc compare-print-expand"
                  title="At a glance matrix — every build × every scenario"
                  meta={`${entries.length} × ${resolvedScenarios.picks.length}`}
                  icon={<Trophy size={13} aria-hidden="true" />}
                >
                  <ScenarioMatrix
                    entries={entries}
                    picks={resolvedScenarios.picks}
                    panelByKey={panelByKey}
                    embeddedIds={embeddedIds}
                    activeKey={effectiveActiveKey}
                    onSelectScenario={(key) => setActiveScenarioKey(key)}
                    onReplay={triggerReplay}
                    replayLoadingKey={replayLoading?.key ?? null}
                  />
                </Accordion>
                <Accordion
                  className="compare-definitions-acc"
                  title="Metric definitions & how leaders work"
                  icon={<Info size={13} aria-hidden="true" />}
                  meta="No opaque single score"
                >
                  <div className="compare-definitions-body">
                    <p className="compare-definitions-note">
                      {COMPARE_STATUS_DEFINITIONS} Scenario verdicts count only the scenario focus outcome metrics shown in each arena board;
                      coverage (plan quality), mechanism counters and neutral info rows never count toward leads. Tied best values show <strong>Best · tied</strong> on every tied build and count as ties, never as leads. N/A means fewer than two builds have a comparable value.
                    </p>
                    <p className="compare-definitions-note">
                      Deltas compare each build against the starting build (slot 1): percentages for damage, Speed and healing; percentage points for HP and coverage; turns saved for turns; absolute differences for deaths, waves and overkill. Zero or unavailable baselines fall back to absolute text or no delta.
                    </p>
                  </div>
                </Accordion>
              </div>
            </Panel>

            {activePanel && resolvedScenarios.picks.length > 0 ? (
              <ArenaBoard
                panelIndex={activePanelIndex}
                entries={entries}
                panel={activePanel}
                index={index}
                showRawNumbers={showRawNumbers}
                onToggleRaw={() => setShowRawNumbers((v) => !v)}
                showDeltas={showDeltas}
                onToggleDeltas={() => setShowDeltas((v) => !v)}
                replayLoadingKey={replayLoading?.key ?? null}
                onReplay={triggerReplay}
                onOpenBuild={(i) => setDrawer({ kind: 'build', index: i })}
                onOpenFairness={() => setDrawer({ kind: 'fairness' })}
                onOpenUpgrades={() => setDrawer({ kind: 'upgrades' })}
                onOpenLineup={() => setDrawer({ kind: 'lineup' })}
                leader={activeLeader ?? undefined}
              />
            ) : (
              <section className="compare-panel compare-scenario-empty">
                <Info size={14} aria-hidden="true" />
                <div>
                  <strong>No benchmark scenarios selected</strong>
                  <p>Add a scenario or re-pick auto benchmarks to see scenario metrics.</p>
                  <button type="button" className="btn btn-sm btn-gold" onClick={repickAuto}>
                    <Sparkles size={12} aria-hidden="true" /> Auto-pick scenarios
                  </button>
                </div>
              </section>
            )}

            <p className="sim-panel-note compare-foot">
              <Info size={13} aria-hidden="true" /> Numbers come from the same deterministic simulator and options for every column.
              Replay runs a full on-demand evaluation for that build and scenario; open a build's Numbers tab for the full coverage list,
              per-effect rules, assumptions and turn log. Builds with missing Artifact types, gems or perk ranks show lower modeled
              coverage and fewer simulated parts rather than invented ones.
            </p>
          </>
        )}
      </div>

      {/* Drawers (right slide-over sheets on the foundation Modal) */}
      <CompareDrawer
        open={drawer?.kind === 'scenarios'}
        onClose={closeDrawer}
        kicker="Arena setup"
        title="Scenarios &amp; base settings"
        subtitle="Edit the benchmark scenario set (up to 4), reorder or replace scenarios, and adjust shared simulator settings."
      >
        <div className="compare-drawer-section">
          <ScenarioSetEditor
            picks={resolvedScenarios.picks}
            mode={resolvedScenarios.mode}
            gateDifficulty={resolvedScenarios.gateDifficulty}
            notes={resolvedScenarios.notes}
            onRepick={repickAuto}
            onChange={(i) => openScenarioModalFromDrawer({ mode: 'replace', index: i })}
            onMove={(i, dir) => moveScenarioAt(i, dir)}
            onRemove={(i) => removeScenarioAt(i)}
            onAdd={() => openScenarioModalFromDrawer({ mode: 'add' })}
          />
        </div>
        <div className="compare-drawer-section">
          <div className="compare-drawer-section-head">
            <h3>Base simulator settings</h3>
            <button
              type="button"
              className="btn btn-sm"
              onClick={resetSettings}
              title="Reset base simulator settings to Compare defaults (local to this visit; Settings owns global defaults)"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset defaults
            </button>
          </div>
          <p className="compare-drawer-summary">{baseSettingsLine}</p>
          <div className="compare-drawer-settings">
            <SimSettingsPanel options={options} onChange={setSim} compact showScenario={false} showScenarioResolved={false} />
          </div>
          {linkSettingsActive && (
            <div className="compare-drawer-note">
              <Info size={12} aria-hidden="true" /> Using settings from this link.
              <button type="button" className="btn btn-sm" onClick={useMySettings}>Use my settings</button>
            </div>
          )}
        </div>
      </CompareDrawer>

      <CompareDrawer
        open={drawer?.kind === 'fairness'}
        onClose={closeDrawer}
        kicker="Honest comparison"
        title="Fairness &amp; mechanisms"
        subtitle="Legality, coverage, caveats, mechanism counters, enemy coverage, damage sources and verdict definitions."
      >
        <div className="compare-drawer-section">
          <h3>Fairness &amp; caveats <span className="compare-not-scored-tag">{overviewCaveats.length} note{overviewCaveats.length === 1 ? '' : 's'}</span></h3>
          {overviewCaveats.length > 0 ? (
            <ul className="compare-caveat-list">
              {overviewCaveats.map((c, ci) => (
                <li key={ci}><AlertTriangle size={12} aria-hidden="true" /> <span>{renderStatusText(c)}</span></li>
              ))}
            </ul>
          ) : (
            <p className="compare-muted-line">No fairness caveats flagged for this comparison.</p>
          )}
        </div>
        {activePanel ? (
          <>
            <div className="compare-drawer-section">
              <h3>Active scenario rationale <span className="compare-not-scored-tag">{activePanel.pick.label}</span></h3>
              {activePanel.pick.reasons.length > 0 && (
                <p className="compare-scenario-why"><strong>Why chosen:</strong> {activePanel.pick.reasons.join(' ')}</p>
              )}
              {activePanel.outcome.rationale.length > 0 ? (
                <ul className="compare-rationale-list">
                  {activePanel.outcome.rationale.map((bullet, bi) => <li key={bi}>{renderStatusText(bullet)}</li>)}
                </ul>
              ) : (
                <p className="compare-muted-line">No rationale bullets yet.</p>
              )}
              {activePanel.pick.warnings.length > 0 && (
                <p className="compare-scenario-warn-line">
                  <AlertTriangle size={12} aria-hidden="true" /> <strong>Warnings:</strong> {activePanel.pick.warnings.join(' ')}
                </p>
              )}
              {activePanel.pick.caveats.length > 0 && (
                <p className="compare-scenario-caveat-line">
                  <Info size={12} aria-hidden="true" /> <strong>Caveats:</strong> {activePanel.pick.caveats.join(' ')}
                </p>
              )}
              {activePanel.outcome.caveats.length > 0 && (
                <ul className="compare-scenario-caveat-list">
                  {activePanel.outcome.caveats.map((c) => <li key={c}><AlertTriangle size={11} aria-hidden="true" /> {c}</li>)}
                </ul>
              )}
            </div>
            <div className="compare-drawer-section">
              <MechanismChips outcome={activePanel.outcome} entries={entries} />
            </div>
            <div className="compare-drawer-section">
              <EnemyCoverageList
                outcome={activePanel.outcome}
                entries={entries}
                hasResult={(i) => !!activePanel.columns[i]?.result}
              />
            </div>
            {activePanel.sourceComparison.rows.length > 0 && (
              <div className="compare-drawer-section">
                <SourceComparisonTable
                  sourceComparison={activePanel.sourceComparison}
                  entries={entries}
                  scenarioLabel={activePanel.pick.label}
                />
              </div>
            )}
          </>
        ) : (
          <div className="compare-drawer-section">
            <p className="compare-muted-line">No active scenario selected.</p>
          </div>
        )}
        <div className="compare-drawer-section">
          <h3>Definitions &amp; verdict rules</h3>
          <div className="compare-definitions-body">
            <p className="compare-definitions-note">
              {COMPARE_STATUS_DEFINITIONS} Scenario verdicts count only the scenario focus outcome metrics; coverage (plan quality), mechanism counters and neutral info rows never count toward leads. Tied best values show <strong>Best · tied</strong> and count as ties, never as leads.
            </p>
            <p className="compare-definitions-note">
              Deltas compare each build against the starting build (slot 1): percentages for damage, Speed and healing; percentage points for HP and coverage; turns saved for turns; absolute differences for deaths, waves and overkill. Zero or unavailable baselines fall back to absolute text or no delta.
            </p>
          </div>
        </div>
      </CompareDrawer>

      <CompareDrawer
        open={drawer?.kind === 'upgrades'}
        onClose={closeDrawer}
        kicker="Next steps"
        title="Next upgrades"
        subtitle="P0 missing plan items and lowest / losing scenario focus metrics first, then Optimize (Upgrade existing) / Playbook links and static Advisor items for saved builds."
      >
        <div className="compare-next-list">
          {entries.map((entry, i) => (
            <NextUpgradesDetails
              key={entry.key}
              entry={entry}
              entryIndex={i}
              signal={signalByKey.get(entry.key)}
              embedded={entry.source === 'mine' && embeddedIds.has(entry.build.id)}
              scenarioOutcomes={outcomes}
              scenarioLabels={scenarioLabels}
              scenarioPanelSources={resolvedScenarios.picks.map((p) => ({ pickKey: p.key, label: p.label }))}
              data={data}
              index={index}
              onSaveCopy={saveCopy}
              defaultOpen
            />
          ))}
        </div>
      </CompareDrawer>

      <CompareDrawer
        open={drawer?.kind === 'build'}
        onClose={closeDrawer}
        kicker="Contender details"
        title={drawerBuildEntry ? drawerBuildEntry.name : 'Build details'}
        subtitle={drawerBuildEntry ? `${specNameForBuild(drawerBuildEntry.build, index)} · full metrics for the active scenario and modeled coverage assumptions.` : 'Select a build to inspect.'}
      >
        {drawerBuildEntry ? (() => {
          const bi = drawerBuildIndex;
          const entry = drawerBuildEntry;
          const signal = signalByKey.get(entry.key);
          const specName = specNameForBuild(entry.build, index);
          const specId = entry.build.specializationId ?? specName;
          const embed = entry.source === 'mine' && embeddedIds.has(entry.build.id);
          const rec = entry.record;
          const handoff = activePick ? numbersHandoffForPick(activePick) : null;
          const numbersTo = `/build/${entry.build.id}/numbers${handoff?.search ?? ''}`;
          const result = primaryCoverageResult(bi);
          const cell = activePanel?.outcome.cells[bi];
          const status = cell?.status ?? 'pending';
          const missing = signal?.missingPlanItems ?? missingPlanItems(entry.build, index);
          return (
            <>
              <div className="compare-drawer-section compare-build-drawer-head">
                <div className="compare-build-drawer-id">
                  <span className="compare-crest-well" aria-hidden="true">
                    <GameIcon kind="spec" id={specId} size={14} label={specName} animate="none" />
                  </span>
                  <div>
                    <span className="obs-kicker">{rec ? 'Shared build' : embed ? 'Link copy' : 'Saved build'}</span>
                    <h3>{entry.name}</h3>
                    <p>{rec ? sharedMeta(rec) : savedMeta(entry, index, data)}</p>
                  </div>
                </div>
                <PartyStrip build={entry.build} index={index} />
                <div className="compare-chip-links compare-build-drawer-links">
                  {rec ? (
                    <>
                      <SharedLinks record={rec} />
                      <button type="button" className="compare-link-btn compare-save-copy-btn" onClick={() => saveCopy(entry)}>
                        <Copy size={11} aria-hidden="true" /> Save a copy
                      </button>
                    </>
                  ) : embed ? (
                    <button type="button" className="compare-link-btn compare-save-copy-btn" onClick={() => saveCopy(entry)}>
                      <Copy size={11} aria-hidden="true" /> Save a copy
                    </button>
                  ) : (
                    <>
                      <Link to={`/build/${entry.build.id}`}>Edit</Link>
                      <Link to={numbersTo} state={handoff?.state}>Numbers{activePick ? ` · ${activePick.label}` : ''}</Link>
                      <Link to={`/build/${entry.build.id}/playbook`}>Playbook</Link>
                      <Link to={`/build/${entry.build.id}/optimize`} state={{ preselectGearPolicy: 'upgrade', gearPolicy: 'upgrade', from: 'compare' }}>Optimize</Link>
                    </>
                  )}
                </div>
              </div>
              <div className="compare-drawer-section">
                <h3>Full numbers{activePanel ? ` · ${activePanel.pick.label}` : ''}</h3>
                {activePanel ? (
                  <>
                    <div className="compare-build-drawer-score">
                      <span className={`compare-status-badge is-${status}`}>
                        {status === 'best' || status === 'best-tied' ? <Trophy size={11} aria-hidden="true" /> : null}
                        {cell?.label ?? COMPARE_OUTCOME_LABELS.pending}
                      </span>
                      {cell?.keyNumbers.map((k) => (
                        <span key={k.key} className="compare-card-keynum"><em>{k.label}</em> {k.text}</span>
                      ))}
                      {activePanel.outcome.pending && (
                        <span className="compare-muted-inline"><Loader2 size={12} className="compare-spin" aria-hidden="true" /> Evaluating…</span>
                      )}
                    </div>
                    <SingleBuildMetricTable rows={activePanel.rows} index={bi} scenarioLabel={activePanel.pick.label} />
                    <p className="compare-muted-line">
                      <Info size={12} aria-hidden="true" /> Focus outcome metrics count toward the scenario verdict; plan quality and info rows never do. Starting build (slot 1) has no delta.
                    </p>
                  </>
                ) : (
                  <p className="compare-muted-line">Add or select an arena scenario to see full metrics.</p>
                )}
              </div>
              <div className="compare-drawer-section" id="compare-coverage">
                <h3>Coverage &amp; assumptions</h3>
                <CoverageDetail
                  result={result}
                  fallbackInfo={coverageByEntry.get(entry.key)}
                  emptyHint={!hasCreatures(entry.build) ? 'No creatures yet — add creatures in Edit to evaluate this build.' : 'No result available yet.'}
                />
              </div>
              <div className="compare-drawer-section">
                <h3>Fairness, legality &amp; plan gaps</h3>
                <div className="compare-fair-chips" aria-label="Fairness and legality">
                  {signal && hasCreatures(entry.build) && (
                    <span className={`compare-fair-chip${signal.partySize < 6 ? ' is-partial' : ''}`}>{signal.partySize}/6 creatures{signal.partySize < 6 ? ' · partial' : ''}</span>
                  )}
                  {signal?.specName && <span className="compare-fair-chip">{signal.specName}</span>}
                  {signal?.testedRd != null && <span className="compare-fair-chip is-rd">Tested RD {signal.testedRd}</span>}
                  {signal?.experimental && <span className="compare-fair-chip is-warn">Experimental</span>}
                  {signal?.errors.map((err) => <span className="compare-fair-chip is-error" key={err}><AlertTriangle size={10} aria-hidden="true" /> {err}</span>)}
                  {signal?.warnings.map((warn) => <span className="compare-fair-chip is-warn" key={warn}><AlertTriangle size={10} aria-hidden="true" /> {warn}</span>)}
                </div>
                {missing.length > 0 ? (
                  <p className="compare-missing-plan-note">
                    <AlertTriangle size={12} aria-hidden="true" /> Missing plan items: {missing.join(', ')}
                    <span className="compare-muted-inline"> · plan quality only — never scored</span>
                  </p>
                ) : (
                  <p className="compare-muted-line">Plan looks complete — no missing plan items detected.</p>
                )}
              </div>
            </>
          );
        })() : (
          <p className="compare-muted-line">No build selected.</p>
        )}
      </CompareDrawer>

      <CompareDrawer
        open={drawer?.kind === 'lineup'}
        onClose={closeDrawer}
        kicker="Roster &amp; plan"
        title="Lineup &amp; coverage"
        subtitle="Party &amp; fusions, team plan, differences from the starting build, turn detail and modeled coverage assumptions."
      >
        <div className="compare-drawer-toolbar">
          <button
            type="button"
            className={`btn btn-sm compare-toggle${showDiffOnly ? ' is-active' : ''}`}
            aria-pressed={showDiffOnly}
            onClick={() => setShowDiffOnly((v) => !v)}
            title="Show only party and team-plan rows that differ from the starting build"
          >
            <ArrowLeftRight size={12} aria-hidden="true" /> Differences only
          </button>
          <span className="compare-muted-inline">
            {showDiffOnly ? `Showing differences vs ${entries[0]?.name ?? 'starting build'}` : 'Showing all rows'}
          </span>
        </div>
        <div className="compare-drawer-section">
          <Accordion
            title="Party &amp; fusions"
            meta={`6 slots × ${entries.length} build${entries.length === 1 ? '' : 's'}`}
            icon={<Layers size={13} aria-hidden="true" />}
          >
            {showDiffOnly && <span className="compare-panel-flag"><ArrowLeftRight size={11} aria-hidden="true" /> Differences only vs {entries[0]?.name}</span>}
            <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
            <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Party and fusions table; scroll horizontally for more columns">
              <table className="sim-table compare-table compare-party-table">
                <thead>
                  <tr>
                    <th scope="col">Slot</th>
                    {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2, 3, 4, 5].map((si) => {
                    const rowChanged = entries.some((entry) => slotIsChanged(entry.key, si));
                    if (showDiffOnly && !rowChanged) return null;
                    return (
                      <tr key={si}>
                        <th scope="row">{si + 1}</th>
                        {entries.map((entry) => {
                          const slot = (entry.build.party ?? [])[si];
                          const relic = (entry.build.relics ?? []).find((r) => r.bearer === si && r.relicId);
                          const changed = slotIsChanged(entry.key, si);
                          return (
                            <td key={entry.key} className={changed ? 'is-changed' : undefined}>
                              <SlotDetails slot={slot} relic={relic} index={index} />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  {showDiffOnly && !entries.some((entry) => [0, 1, 2, 3, 4, 5].some((si) => slotIsChanged(entry.key, si))) && (
                    <tr><td colSpan={entries.length + 1} className="compare-no-diff">No party differences from the starting build.</td></tr>
                  )}
                  <tr>
                    <th scope="row">Specialization</th>
                    {entries.map((entry) => (
                      <td key={entry.key}>
                        {specNameForBuild(entry.build, index)}
                        {entry.build.ascensionAllSpecs ? ' · ascension mode' : ''}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Coverage &amp; gaps</th>
                    {entries.map((entry, indexInList) => (
                      <td key={entry.key} className="compare-cov">
                        {coverageByEntry.get(entry.key) ? (
                          <button
                            type="button"
                            className="compare-cov-link"
                            onClick={() => setDrawer({ kind: 'build', index: indexInList })}
                            title="Open this build's coverage, unmodeled effects and assumptions"
                          >
                            {coverageSummaryText(coverageByEntry.get(entry.key) ?? null)}
                          </button>
                        ) : '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="sim-panel-note compare-party-note">
              <Info size={12} aria-hidden="true" /> {hasSharedEntries ? 'Shared builds follow the submitted plan; ' : ''}Optional fields left blank — such as
              Artifact type/tier, Spell Gems, Cards or specialization perks — show as empty and produce lower modeled coverage rather than invented values.
            </p>
          </Accordion>
          <Accordion
            title="Team &amp; plan"
            meta="Spec, perks, cards, guilds, notes"
            icon={<FileText size={13} aria-hidden="true" />}
          >
            {showDiffOnly && <span className="compare-panel-flag"><ArrowLeftRight size={11} aria-hidden="true" /> Differences only</span>}
            <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
            <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Team and plan table; scroll horizontally for more columns">
              <table className="sim-table compare-table compare-team-table">
                <thead>
                  <tr>
                    <th scope="col">Plan field</th>
                    {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {visibleTeamRows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row">{row.label}</th>
                      {row.values.map((value, i) => (
                        <td key={entries[i].key} className={i > 0 && value !== row.values[0] ? 'is-changed' : undefined}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {displayNoTeamRows(visibleTeamRows, showDiffOnly) && (
                    <tr><td colSpan={entries.length + 1} className="compare-no-diff">No team or plan differences from the starting build.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Accordion>
          <Accordion
            title="Differences vs starting build"
            meta={allDiffLines.length > 0 ? `${allDiffLines.length} line${allDiffLines.length === 1 ? '' : 's'}` : 'None'}
            icon={<ArrowLeftRight size={13} aria-hidden="true" />}
          >
            {allDiffLines.length === 0 ? (
              <p className="sim-panel-note">All compared builds have identical loadouts and plans.</p>
            ) : (
              <ul className="compare-diff-list">
                {allDiffLines.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            )}
          </Accordion>
          <Accordion
            title="Turn detail &amp; party order"
            meta={firstPanel?.pick.label ?? 'No scenario'}
            icon={<BarChart3 size={13} aria-hidden="true" />}
          >
            {hasTurnDetail && firstPanel ? (
              <>
                <p className="sim-panel-note">Shown once globally from {firstPanel.pick.label}. Scenario-specific metrics live in the arena board.</p>
                <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
                <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Turn detail and party order table; scroll horizontally for more columns">
                  <table className="sim-table compare-table compare-turn-table">
                    <thead>
                      <tr>
                        <th scope="col">Detail</th>
                        {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="compare-metric-row compare-turns-row">
                        <th scope="row">Damage per turn</th>
                        {entries.map((entry, i) => {
                          const r = turnDetailEntries[i]?.result;
                          const col = turnDetailEntries[i];
                          return (
                            <td key={entry.key} data-label={entry.name} className={`compare-turns${col?.error ? ' is-error-cell' : ''}`} title={col?.error ?? undefined}>
                              {r ? (
                                <ol className="compare-turn-list" aria-label={`${entry.name} damage per turn`}>
                                  {r.expected.damagePerTurn.map((d, ti) => (
                                    <li key={ti} className="compare-turn-token">
                                      <span className="compare-turn-label">T{ti + 1}</span>
                                      <span className="compare-turn-value">{formatDamage(d)}</span>
                                    </li>
                                  ))}
                                </ol>
                              ) : (col?.error ? 'Error' : '—')}
                            </td>
                          );
                        })}
                      </tr>
                      <tr className="compare-metric-row compare-order-row">
                        <th scope="row">Party order</th>
                        {entries.map((entry, i) => {
                          const r = turnDetailEntries[i]?.result;
                          const col = turnDetailEntries[i];
                          return (
                            <td key={entry.key} data-label={entry.name} className={`compare-order${col?.error ? ' is-error-cell' : ''}`} title={col?.error ?? undefined}>
                              {r ? (
                                <ol className="compare-order-list" aria-label={`${entry.name} party order`}>
                                  {r.expected.combatants.filter((c) => c.side === 'ally').map((c, ci) => (
                                    <li key={`${c.slot}-${c.name}-${ci}`}>
                                      <span className="compare-order-slot">{c.slot != null ? `S${c.slot + 1}` : `${ci + 1}.`}</span>
                                      <span>{c.name}{c.artifact ? ` · ${c.artifact}` : ''}</span>
                                    </li>
                                  ))}
                                </ol>
                              ) : (col?.error ? 'Error' : '—')}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="sim-panel-note">No evaluated builds for turn detail yet.</p>
            )}
          </Accordion>
          <div id="compare-coverage">
            <Accordion
              title="Coverage &amp; assumptions"
              meta={`${entries.length} build${entries.length === 1 ? '' : 's'}`}
              icon={<Info size={13} aria-hidden="true" />}
            >
              <p className="sim-panel-note">
                Player coverage is scenario-independent (same across picks); enemy coverage lives in Fairness &amp; mechanisms for the active scenario.
                Coverage is plan quality and never counts toward outcome leads.
              </p>
              <div className="compare-cov-cards">
                {entries.map((entry, i) => {
                  const r = primaryCoverageResult(i);
                  const info = coverageInfoFromSummary(r?.coverage ?? undefined) ?? coverageByEntry.get(entry.key) ?? null;
                  return (
                    <details className="compare-cov-card" key={entry.key}>
                      <summary className="compare-cov-card-summary">
                        <span className="compare-cov-card-name">{entry.name}</span>
                        <span className="compare-cov-card-meta">
                          {r
                            ? coverageSummaryText(info)
                            : !hasCreatures(entry.build) ? 'No creatures — not evaluated' : 'Evaluating…'}
                        </span>
                        <ChevronDown size={14} className="compare-cov-chevron" aria-hidden="true" />
                      </summary>
                      <div className="compare-cov-card-body">
                        <CoverageDetail
                          result={r}
                          fallbackInfo={info}
                          emptyHint={!hasCreatures(entry.build) ? 'Add creatures in Edit to evaluate this build.' : 'No result available yet.'}
                        />
                      </div>
                    </details>
                  );
                })}
              </div>
            </Accordion>
          </div>
        </div>
      </CompareDrawer>

      <Portal>
        <ReplayModal
          open={!!replayView}
          onClose={() => setReplayView(null)}
          result={replayView?.result}
          buildName={replayView?.buildName}
          scenarioLabel={replayView?.scenarioLabel}
          title="Battle replay"
        />
      </Portal>

      {/* Build picker modal */}
      <Portal>
      <Modal
        open={picker !== null}
        onClose={() => setPicker(null)}
        title={pickerTitle}
        subtitle={pickerSubtitle}
        size="md"
        className="compare-picker-modal"
        bodyClassName="compare-picker-body"
        footer={(
          <div className="compare-picker-foot">
            <span className="compare-picker-foot-note">Up to {MAX_COMPARE} builds side by side · starting build is slot 1</span>
            <button type="button" className="btn btn-sm" onClick={() => setPicker(null)}>Close</button>
          </div>
        )}
      >
        <div className="compare-picker-tabs" role="tablist" aria-label="Add a build to compare">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`compare-picker-tab-${tab.id}`}
              ref={(el) => { tabRefs.current[tab.id] = el; }}
              aria-selected={activeTab === tab.id}
              aria-controls="compare-picker-panel"
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={`compare-picker-tab${activeTab === tab.id ? ' is-active' : ''}`}
              onClick={() => onPickerTabClick(tab.id)}
              onKeyDown={onTabKeyDown}
            >
              {tab.icon} {tab.label} <span className="compare-tab-count">({tab.count})</span>
            </button>
          ))}
        </div>

        <div
          id="compare-picker-panel"
          role="tabpanel"
          aria-labelledby={`compare-picker-tab-${activeTab}`}
          className="compare-picker-panel"
          tabIndex={0}
        >
          {activeTab === 'library' && (
            <div className="compare-picker-controls">
              <div className="compare-lib-filters">
                <div className="search-field">
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search shared builds, submitters, tags, creatures…"
                    value={libQuery}
                    onChange={(e) => { setLibQuery(e.target.value); setLibLimit(LIB_PAGE_SIZE); }}
                    aria-label="Search shared builds"
                    autoFocus
                  />
                </div>
                <select
                  className="select select-sm"
                  value={libSpec}
                  onChange={(e) => { setLibSpec(e.target.value); setLibLimit(LIB_PAGE_SIZE); }}
                  aria-label="Filter shared builds by specialization"
                >
                  <option value="all">All specializations</option>
                  {[...new Set(sharedRecords.map((rec) => sharedSpecLabel(rec)))].sort((a, b) => a.localeCompare(b)).map((spec) => <option value={spec} key={spec}>{spec}</option>)}
                </select>
              </div>
              <div className="compare-picker-count">
                {sharedRows.length} matching shared build{sharedRows.length === 1 ? '' : 's'}
                {sharedBlockedCount > 0 ? ` · ${sharedBlockedCount} already included` : ''}
                {remainingShared > 0 ? ` · showing ${visibleSharedCount} of ${sharedRows.length}` : ''}
              </div>
            </div>
          )}

          {activeTab === 'mine' && (
            <div className="compare-picker-controls">
              <div className="compare-lib-filters">
                <div className="search-field">
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search saved builds, specializations, creatures…"
                    value={myQuery}
                    onChange={(e) => setMyQuery(e.target.value)}
                    aria-label="Search saved builds"
                    autoFocus
                  />
                </div>
              </div>
              {myRows.length > 0 && (
                <div className="compare-picker-count">
                  {filteredMyRows.length} matching saved build{filteredMyRows.length === 1 ? '' : 's'}
                  {blockedMyRows.length > 0 ? ` · ${blockedMyRows.length} already included` : ''}
                </div>
              )}
            </div>
          )}

          <div className="compare-picker-list">
            {activeTab === 'suggested' && (
              orderedSuggestionRows.length === 0 ? (
                <p className="compare-picker-empty">No relevant shared builds found for this starting build.</p>
              ) : (
                orderedSuggestionRows.map(({ suggestion, availability }) => {
                  const rec = suggestion.record;
                  const reason = availability.ok ? null : availability.reason;
                  const reviewer = sharedReviewerName(rec);
                  const missing = rec.extras?.missing ?? [];
                  const info = pickerCoverageInfo[rec.id] ?? null;
                  return (
                    <div className={`compare-picker-row compare-suggest-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id}>
                      <div className="compare-picker-main">
                        <div className="compare-picker-title-row">
                          <strong className="compare-picker-title">{rec.name}</strong>
                          <span className="compare-badge is-approved" title={`Approved build · Reviewed & approved by ${reviewer}`}>
                            <ShieldCheck size={11} aria-hidden="true" /> Approved build
                          </span>
                          {rec.experimental && (
                            <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                          )}
                        </div>
                        <span className="compare-picker-meta">{sharedMeta(rec)}</span>
                        <span className="compare-picker-facts">
                          <span className="compare-picker-origin">Origin: Shared library · Approved build</span>
                          <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                          <span className="compare-picker-missing">
                            {missing.length > 0 ? `Not specified: ${missing.join(', ')}` : 'Plan: nothing listed as missing'}
                          </span>
                        </span>
                        <SharedLinks record={rec} className="compare-picker-links" />
                        {reason && (
                          <span className="compare-picker-disabled-reason">
                            <Info size={12} aria-hidden="true" /> {reason}
                          </span>
                        )}
                        <span className="compare-reasons">
                          {suggestion.reasons.map((item) => <span className="compare-reason" key={item}>{item}</span>)}
                        </span>
                      </div>
                      {availability.ok ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-gold"
                          onClick={() => pickCandidate(sharedEntry(rec))}
                          aria-label={`${pickerVerb} ${rec.name}`}
                        >
                          <Plus size={13} aria-hidden="true" /> {pickerVerb}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled
                          aria-label={`${rec.name}: ${reason ?? 'Already included'}`}
                          title={reason ?? undefined}
                        >
                          <CheckCircle2 size={13} aria-hidden="true" /> In compare
                        </button>
                      )}
                    </div>
                  );
                })
              )
            )}

            {activeTab === 'library' && (
              shownSharedRows.length === 0 ? (
                <p className="compare-picker-empty">No shared builds match that search or filter.</p>
              ) : shownSharedRows.map(({ rec, availability }) => {
                const reason = availability.ok ? null : availability.reason;
                const reviewer = sharedReviewerName(rec);
                const missing = rec.extras?.missing ?? [];
                const info = pickerCoverageInfo[rec.id] ?? null;
                return (
                  <div className={`compare-picker-row compare-lib-row compare-shared-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id}>
                    <div className="compare-picker-main">
                      <div className="compare-picker-title-row">
                        <strong className="compare-picker-title">{rec.name}</strong>
                        <span className="compare-badge is-approved" title={`Approved build · Reviewed & approved by ${reviewer}`}>
                          <ShieldCheck size={11} aria-hidden="true" /> Approved build
                        </span>
                        {rec.experimental && (
                          <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                        )}
                      </div>
                      <span className="compare-picker-meta">{sharedMeta(rec)}</span>
                      <span className="compare-picker-facts">
                        <span className="compare-picker-origin">Origin: Shared library · Approved build</span>
                        <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                        <span className="compare-picker-missing">
                          {missing.length > 0 ? `Not specified: ${missing.join(', ')}` : 'Plan: nothing listed as missing'}
                        </span>
                      </span>
                      <SharedLinks record={rec} className="compare-picker-links" />
                      {reason && (
                        <span className="compare-picker-disabled-reason">
                          <Info size={12} aria-hidden="true" /> {reason}
                        </span>
                      )}
                    </div>
                    {availability.ok ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => pickCandidate(sharedEntry(rec))}
                        aria-label={`${pickerVerb} ${rec.name}`}
                      >
                        <Plus size={13} aria-hidden="true" /> {pickerVerb}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled
                        aria-label={`${rec.name}: ${reason ?? 'Already included'}`}
                        title={reason ?? undefined}
                      >
                        <CheckCircle2 size={13} aria-hidden="true" /> In compare
                      </button>
                    )}
                  </div>
                );
              })
            )}

            {activeTab === 'mine' && (
              myRows.length === 0 ? (
                <div className="compare-picker-empty">
                  <p>No saved builds yet.</p>
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-sm" onClick={openNewBuild}>New build</button>
                    <Link to="/?import=1" className="btn btn-sm" onClick={() => setPicker(null)}>Import build</Link>
                  </div>
                </div>
              ) : filteredMyRows.length === 0 ? (
                <p className="compare-picker-empty">No saved builds match that search.</p>
              ) : (
                <>
                  {availableMyRows.length === 0 && (
                    <p className="compare-picker-inline-note">
                      No other saved builds can join this comparison — already-included builds are shown below.
                    </p>
                  )}
                  {orderedMyRows.map(({ build, availability }) => {
                    const reason = availability.ok ? null : availability.reason;
                    const name = build.name || 'Untitled build';
                    const origin = sharedOriginOf(data, build);
                    const missing = missingPlanItems(build, index);
                    const info = pickerCoverageInfo[build.id] ?? null;
                    return (
                      <div className={`compare-picker-row compare-mine-row${availability.ok ? '' : ' is-disabled'}`} key={build.id}>
                        <div className="compare-picker-main">
                          <strong className="compare-picker-title">{name}</strong>
                          <span className="compare-picker-meta">{savedMetaForBuild(build, index, data)}</span>
                          <span className="compare-picker-facts">
                            <span className="compare-picker-origin">
                              Origin: {origin ? `Based on shared build · ${origin.name}` : 'Saved on this device'}
                            </span>
                            <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                            <span className="compare-picker-missing">
                              {missing.length > 0 ? `Missing plan: ${missing.join(', ')}` : 'Plan: no missing items detected'}
                            </span>
                          </span>
                          {reason && (
                            <span className="compare-picker-disabled-reason">
                              <Info size={12} aria-hidden="true" /> {reason}
                            </span>
                          )}
                        </div>
                        {availability.ok ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => pickCandidate(myBuildEntry(build))}
                            aria-label={`${pickerVerb} ${name}`}
                          >
                            <Plus size={13} aria-hidden="true" /> {pickerVerb}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled
                            aria-label={`${name}: ${reason ?? 'Already included'}`}
                            title={reason ?? undefined}
                          >
                            <CheckCircle2 size={13} aria-hidden="true" /> In compare
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              )
            )}

            {activeTab === 'library' && remainingShared > 0 && (
              <div className="compare-load-more-wrap">
                <button
                  type="button"
                  className="btn btn-sm compare-load-more"
                  onClick={() => setLibLimit((n) => n + LIB_PAGE_SIZE)}
                >
                  <Plus size={13} aria-hidden="true" /> Load more shared builds ({remainingShared} remaining)
                </button>
              </div>
            )}
          </div>
        </div>
      </Modal>
      </Portal>

      {/* Add / replace scenario modal */}
      <ScenarioAddModal
        open={scenarioModal !== null}
        mode={scenarioModal?.mode ?? 'add'}
        replaceIndex={scenarioPickerOpen.index}
        replaceLabel={scenarioPickerOpen.label}
        data={data}
        index={index}
        baseOptions={options}
        currentClass={currentScenarioClass}
        blockedReasonFor={blockedReasonForScenarioSpec}
        onApply={handleScenarioModalApply}
        onClose={closeScenarioModal}
      />

      {/* Share modal */}
      <Portal>
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share comparison"
        subtitle="Shared-only links by default. Saved builds stay on this device unless embedded as share codes."
        size="md"
        bodyClassName="compare-share-body"
      >
        <div className="compare-share-modal">
          <div className="compare-share-section">
            <h3 className="compare-share-heading">Entries</h3>
            {entries.length === 0 ? (
              <p className="compare-share-empty">No builds are selected — add builds before sharing.</p>
            ) : (
              <ul className="compare-share-entries">
                {entries.map((entry) => {
                  const status = shareResult.included.find((item) => item.key === entry.key)
                    ?? shareResult.omittedLocal.find((item) => item.key === entry.key);
                  const st = status?.status ?? 'omitted';
                  return (
                    <li key={entry.key} className={`compare-share-entry is-${st}`}>
                      <span className={`compare-badge ${entry.source === 'library' ? 'is-shared' : 'is-mine'}`}>
                        {entry.source === 'library' ? 'Shared build' : 'Saved build'}
                      </span>
                      <span className="compare-share-entry-name">{entry.name}</span>
                      <span className="compare-share-entry-status">
                        {st === 'shared'
                          ? 'Included · linked from shared library'
                          : st === 'embedded'
                            ? 'Included · embedded share code'
                            : 'Omitted · local-only saved build'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="compare-share-section">
            <h3 className="compare-share-heading">Benchmark scenarios</h3>
            <p className="compare-share-scenarios-line">
              {resolvedScenarios.picks.length === 0
                ? 'No benchmark scenarios selected.'
                : `${resolvedScenarios.picks.length} scenario${resolvedScenarios.picks.length === 1 ? '' : 's'}: ${resolvedScenarios.picks.map((p) => p.label).join(' · ')}`}
            </p>
          </div>

          <div className="compare-share-options">
            {entries.some((entry) => entry.source === 'mine' && !embeddedIds.has(entry.build.id)) && (
              <label className="compare-share-option">
                <input
                  type="checkbox"
                  checked={includeSaved}
                  onChange={(e) => setIncludeSaved(e.target.checked)}
                  aria-label="Include saved builds as share codes"
                />
                <span className="compare-share-option-text">
                  <strong>Include saved builds as share codes ({entries.filter((entry) => entry.source === 'mine' && !embeddedIds.has(entry.build.id)).length})</strong>
                  <em>Embeds a read-only snapshot of each local saved build in the link. Recipients get a compare copy they can save, not a silent mine key.</em>
                </span>
              </label>
            )}
            <label className="compare-share-option">
              <input
                type="checkbox"
                checked={includeSettings}
                onChange={(e) => setIncludeSettings(e.target.checked)}
                aria-label="Include simulator settings snapshot"
              />
              <span className="compare-share-option-text">
                <strong>Include simulator settings snapshot + scenario set</strong>
                <em>{baseSettingsLine}. Recipients see a “Using settings from this link” banner and can switch to their own settings; nothing is saved to their device automatically. The benchmark scenario set travels as set= only with this settings snapshot.</em>
              </span>
            </label>
          </div>

          {shareResult.warnings.length > 0 && (
            <div className="compare-share-warning" role="note">
              <AlertTriangle size={14} aria-hidden="true" />
              <div>
                {shareResult.warnings.map((warning) => <div key={warning}>{warning}</div>)}
              </div>
            </div>
          )}

          <div className="compare-share-field">
            <label className="compare-share-label" htmlFor={shareUrlId}>Compare link {shareResult.picks.length === 0 ? '(no builds included)' : `(${shareResult.picks.length} build${shareResult.picks.length === 1 ? '' : 's'})`}</label>
            <textarea
              id={shareUrlId}
              ref={shareUrlRef}
              className="input compare-share-url"
              readOnly
              rows={3}
              value={shareResult.url}
              aria-label="Compare share link"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="compare-share-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void copyShareLink()}
                disabled={shareResult.picks.length === 0}
              >
                <Copy size={13} aria-hidden="true" /> Copy link
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void copyMarkdown()}>
                <Copy size={13} aria-hidden="true" /> Copy Markdown
              </button>
              <button type="button" className="btn btn-sm" onClick={exportCsv}>
                <Download size={13} aria-hidden="true" /> Export CSV
              </button>
              <button type="button" className="btn btn-sm" onClick={printReport}>
                <Printer size={13} aria-hidden="true" /> Print / Save PDF
              </button>
            </div>
            {shareStatus && <div className="compare-share-status" role="status" aria-live="polite">{shareStatus}</div>}
            <p className="compare-share-note">
              Links carry picks (`b=`), the optional settings snapshot (`s=`), the scenario set (`set=`, only with the settings snapshot) and embedded saved builds (`sc=`). They never include local-only keys silently.
            </p>
          </div>
        </div>
      </Modal>
      </Portal>

      {notice && (
        <div className="toast compare-toast" role="status">
          <Info size={14} aria-hidden="true" />
          <span className="compare-toast-text">{notice.text}</span>
          {notice.link && (
            <Link to={notice.link.to} className="toast-link" onClick={() => setNotice(null)}>{notice.link.label}</Link>
          )}
          {notice.undo && (
            <button type="button" className="toast-undo" onClick={handleUndo}>
              <Undo2 size={13} aria-hidden="true" /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

