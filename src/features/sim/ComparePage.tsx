import {
  Fragment, useCallback, useEffect, useId, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowLeftRight, BarChart3, CheckCircle2, ChevronDown, Copy, Download,
  ExternalLink, FileText, FlaskConical, Info, Layers, Link2, Loader2, PanelRightClose, PanelRightOpen, Play, Plus,
  Printer, RotateCcw, Scale, Search, Share2, ShieldCheck, Sparkles, Trash2, Trophy, Undo2, Upload, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { buildForCopy, useAcquisitionCopyPrompt } from '../acquisition/copyPrompt';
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
import { SIM_TRACE_FULL_MAX_EVENTS } from '../../lib/sim/types';
import { resolveCompareDefaults, type ResolvedCompareDefaults } from '../settings/settingsDefaults';
import {
  COMPARE_MAX_SCENARIO_PICKS,
  COMPARE_SCENARIO_SET_VERSION,
  DEFAULT_GATE_DIFFICULTY,
  clampGateDifficulty,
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
  computeScenarioOutcome,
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
import { normalizeCompareMetricRows } from './replay/metrics';
import { readSearchParam, resolveActiveCompareScenario, setSearchParam, shortScenarioLabel } from './replay/urlState';
import { buildStaticAdvice, type AdviceItem } from '../../lib/advisor';
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan, ScenarioDef, SharedBuildRecord } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { partyMaxAcquisitionDepth, resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { ScenarioPickerModal } from './ScenarioPicker';
import {
  applyInstabilityOverride,
  describeInstability,
  instabilityOptions,
} from '../../lib/sim/instability';
import { EmptyState, Modal } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { Accordion, Chip, SectionHead } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { copyTextToClipboard, sharedPageUrl } from '../../lib/submissions';
import { renderStatusText } from '../../lib/statusText';
import { ReplayModal } from './replay';
import { ArenaBoard } from './compare/ArenaBoard';
import { ScenarioTabs } from './compare/ScenarioTabs';
import { ScenarioMatrix } from './compare/ScenarioMatrix';
import { ScenarioSetEditor } from './compare/ScenarioSetEditor';
import { ScenarioAddModal } from './compare/ScenarioAddModal';
import { NextUpgradesDetails } from './compare/NextUpgrades';
import { PartyStrip } from './compare/PartyStrip';
import {
  CoverageDetail, EnemyCoverageList, MechanismChips, MetricComparisonTable, SingleBuildMetricTable, SlotDetails, SourceComparisonTable,
} from './compare/CompareBits';
import {
  activeScenarioLeader, buildArenaInsights, buildSoloScorecard, numbersHandoffForPick, replayCacheKey, scenarioReplayOptions,
} from './compare/arenaModel';
import { SoloScorecard } from './compare/SoloScorecard';
import { readCompareRailCollapsed, writeCompareRailCollapsed } from './compare/compareRail';
import type {
  CompareDetailsSection, ReplayLoadingState, ReplayViewState, ScenarioPanelData,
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

function buildPageUrl(buildId: string): string {
  const hash = `#/build/${encodeURIComponent(buildId)}`;
  if (typeof window === 'undefined') return hash;
  return `${window.location.origin}${window.location.pathname}${hash}`;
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
  diagnostics, onDismiss, onAdd, onAutoFill,
}: {
  diagnostics: ComparePickDiagnostic[];
  onDismiss: () => void;
  onAdd?: () => void;
  onAutoFill?: () => void;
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

/** Embedded Compare keeps/forces the Builds page `tab=compare` param when it rewrites its own query. */
function withStickyTab(nextSearch: string, currentSearch: string, embedded = false): string {
  const currentTab = new URLSearchParams(currentSearch).get('tab');
  const stickyTab = embedded ? 'compare' : currentTab;
  if (!stickyTab) return nextSearch;
  const nextParams = new URLSearchParams(nextSearch);
  if (nextParams.get('tab') === stickyTab) return nextSearch;
  nextParams.delete('tab');
  const out = new URLSearchParams();
  out.set('tab', stickyTab);
  for (const [key, value] of nextParams) out.append(key, value);
  const qs = out.toString();
  return qs ? `?${qs}` : '';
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
    const evaluated = evaluateScenarioOutcome({
      pickKey: pick.key,
      title: pick.label,
      profile: pick.profile,
      columns,
      horizon: pick.options.horizon,
      isClear,
      pendingIndices,
    });
    // Shared metric semantics: cap Consistency 0–100 and recompute ties/leaders on the capped row.
    const rows = normalizeCompareMetricRows(evaluated.rows);
    const outcome = rows === evaluated.rows
      ? evaluated.outcome
      : computeScenarioOutcome({
        pickKey: pick.key,
        title: pick.label,
        profile: pick.profile,
        rows,
        columns,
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

export function ComparePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { id } = useParams<{ id?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const copyPrompt = useAcquisitionCopyPrompt();
  const pageMenu = useContextMenu();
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
  const [activeScenarioKey, setActiveScenarioKey] = useState<string | null>(() => readSearchParam(location.search, 'scenario'));

  const options = useLinkSettings && linkSnapshot ? linkSnapshot : myOptions;
  const linkSettingsActive = useLinkSettings && !!linkSnapshot;

  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerTab, setPickerTab] = useState<PickTab>('suggested');
  const [libQuery, setLibQuery] = useState('');
  const [myQuery, setMyQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libLimit, setLibLimit] = useState(LIB_PAGE_SIZE);
  const [scenarioModal, setScenarioModal] = useState<ScenarioModalState | null>(null);
  const [customScenarioOpen, setCustomScenarioOpen] = useState(false);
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
  const [setupOpen, setSetupOpen] = useState(false);
  const [detailsSection, setDetailsSection] = useState<CompareDetailsSection>('why');
  const [detailsBuildIndex, setDetailsBuildIndex] = useState(0);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => readCompareRailCollapsed());
  const [replayLoading, setReplayLoading] = useState<ReplayLoadingState | null>(null);
  const [replayView, setReplayView] = useState<ReplayViewState | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const replayCacheRef = useRef<Map<string, SimResult>>(new Map());
  const replaySourceRef = useRef<{ entry: CompareEntry; options: SimOptions; cacheKey: string } | null>(null);
  const replayReqRef = useRef(0);
  const replayTimerRef = useRef<number | null>(null);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => { writeCompareRailCollapsed(railCollapsed); }, [railCollapsed]);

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
    if (detailsBuildIndex >= entries.length) setDetailsBuildIndex(0);
  }, [detailsBuildIndex, entries.length]);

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

  // Party-aware base settings: default scenario/depth follow the anchor party's highest
  // acquisition depth + nearest real library scenario when no explicit scenario/RD is set.
  const partyBaseBuild = entries[0]?.build ?? anchorBuild ?? builds[0] ?? null;
  const partyOptions = useMemo<SimOptions>(() => {
    try {
      return resolveDefaultSimOptions(options, partyBaseBuild, data);
    } catch {
      return options;
    }
  }, [options, partyBaseBuild, data]);
  const partyDefaultRd = useMemo<number | null>(() => (
    partyBaseBuild ? partyMaxAcquisitionDepth(partyBaseBuild, data) : null
  ), [partyBaseBuild, data]);

  const resolvedScenarios = useMemo<ResolvedCompareScenarioPlan>(() => resolveCompareScenarioPlan({
    plan: scenarioPlan,
    baseOptions: partyOptions,
    data,
    index,
    signals,
    currentFirst: linkSettingsActive,
    fallbackRd: partyDefaultRd,
    omitDummy: true,
  }), [scenarioPlan, partyOptions, data, index, signals, linkSettingsActive, partyDefaultRd]);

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
  const effectiveActiveKey = useMemo(() => {
    if (activeScenarioKey && resolvedScenarios.picks.some((p) => p.key === activeScenarioKey)) return activeScenarioKey;
    return resolvedScenarios.picks[0]?.key ?? '';
  }, [activeScenarioKey, resolvedScenarios.picks]);
  const effectiveActiveKeyRef = useRef(effectiveActiveKey);
  effectiveActiveKeyRef.current = effectiveActiveKey;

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
    setActiveScenarioKey(readSearchParam(location.search, 'scenario'));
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
    const nextBaseSearch = buildCompareSearch(nextKeys, {
      settings: nextLink,
      scenarioSet: scenarioSetForNextSearch,
      embedded: referenced.length ? referenced : null,
    });
    const nextScenarioKey = resolveActiveCompareScenario(location.search, nextKeys, null);
    const nextSearch = withStickyTab(
      setSearchParam(nextBaseSearch, 'scenario', nextScenarioKey || null),
      location.search,
      embedded,
    );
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
    const nextBaseSearch = buildCompareSearch(keys, {
      settings: linkSettingsActive ? linkSnapshot : null,
      scenarioSet: scenarioSetForUrl,
      embedded: referencedEmbedded.length > 0 ? referencedEmbedded : null,
    });
    const nextSearch = withStickyTab(
      setSearchParam(nextBaseSearch, 'scenario', effectiveActiveKeyRef.current || null),
      location.search,
      embedded,
    );
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKeysKey, scope, isBuildRoute, anchorBuild, linkSettingsActive, linkSnapshot, referencedEmbedded, effectivePlanKey, defaultPickKeys, defaultPlanKey, navigate]);

  // Keep the active scenario addressable in the URL (?scenario=<pick key>).
  useEffect(() => {
    if (!effectiveActiveKey) return;
    if (readSearchParam(location.search, 'scenario') === effectiveActiveKey) return;
    const nextSearch = withStickyTab(
      setSearchParam(location.search, 'scenario', effectiveActiveKey),
      location.search,
      embedded,
    );
    lastObservedSearchRef.current = nextSearch;
    if (nextSearch !== location.search) navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
  }, [effectiveActiveKey, location.search, location.pathname, navigate]);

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

  // Scenario-independent scenario info for modal/edit guards.
  const currentScenarioClass = useMemo(
    () => classifyCurrentScenario(partyOptions, data, index),
    [partyOptions, data, index],
  );

  const resolvedOptions = useMemo(() => resolveSimScenario(partyOptions, data, index), [partyOptions, data, index]);
  const baseResolvedSummary = useMemo(() => describeScenario(resolvedOptions), [resolvedOptions]);
  const baseIsDummy = resolvedOptions.kind === 'dummy' || resolvedOptions.kind === 'fallback-dummy';
  const baseSettingsSummaryLine = `${baseIsDummy ? 'Dummy base' : baseResolvedSummary.label} · Lv ${fmtInt(resolvedOptions.allyLevel)}${baseIsDummy ? '' : ` vs Enemy Lv ${fmtInt(resolvedOptions.enemyLevel)}`} · ${partyOptions.horizon} turn${partyOptions.horizon === 1 ? '' : 's'} · ${partyOptions.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'} · RD ${fmtInt(partyOptions.realmDepth)}`;
  const baselineBits: string[] = [];
  if (partyOptions.baseline.guildBonuses) baselineBits.push('Guild bonuses');
  if (partyOptions.baseline.mastery) baselineBits.push('Mastery');
  if (partyOptions.baseline.knowledge) baselineBits.push('Knowledge C');
  if (partyOptions.baseline.personality) baselineBits.push('Optimal personality');
  const baseSettingsLine = `${baseSettingsSummaryLine}${(partyOptions.instability ?? 0) > 0 ? ` · Instability ${partyOptions.instability} (fusion approx; properties not simulated)` : ''}${baselineBits.length ? ` · ${baselineBits.join(', ')}` : ''}`;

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
  const soloEntry = entries.length === 1 ? entries[0] : null;
  const soloScorecard = useMemo(
    () => (soloEntry ? buildSoloScorecard({ pick: activePick, panel: activePanel }) : null),
    [soloEntry, activePick, activePanel],
  );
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
    setMyOptions(resolveDefaultSimOptions(defaults, partyBaseBuild, data));
    setUseLinkSettings(false);
    setLinkSnapshot(null);
    setSettingsInvalid(false);
    setNotice({ text: 'Simulator settings reset to party-aware defaults.' });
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
    copyPrompt.requestCopy(entry.build, (choice) => {
      try {
        const copy = importBuild(buildForCopy(entry.build, choice));
        setNotice({
          text: `Saved a copy of ${entry.name} to Saved builds.`,
          link: { to: `/build/${copy.id}`, label: 'Open' },
        });
      } catch {
        setNotice({ text: 'Could not save a copy — local storage may be unavailable.' });
      }
    });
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

  // Run-context controls in the Scenarios & base settings panel (Realm Instability 0–5 + Gate tier).
  const applyInstabilityLevel = (level: number) => {
    setSim(applyInstabilityOverride(partyOptions, level));
    setNotice({
      text: level > 0
        ? `${describeInstability(level)}. Enemy fusion is a labeled approximation; Realm Property effects are not simulated.`
        : 'Realm Instability 0 (off).',
    });
  };

  const applyGateDifficulty = (value: number) => {
    const d = clampGateDifficulty(value);
    setScenarioPlan((prev) => ({ ...prev, gateDifficulty: d }));
    setNotice({ text: `Gate scenarios now use difficulty D${d}.` });
  };

  const openCustomScenario = () => {
    setScenarioModal(null);
    setCustomScenarioOpen(true);
  };

  const applyCustomScenarioOptions = (next: SimOptions) => {
    setCustomScenarioOpen(false);
    setSim(next);
    const specs = currentScenarioSpecs();
    if (specs.some((spec) => spec.kind === 'current')) {
      setScenarioDiagnostics([]);
      setScenarioDiagDismissed(false);
      setActiveScenarioKey('current');
      setNotice({ text: 'Updated the Current settings scenario (custom target + run context).' });
      return;
    }
    if (specs.length >= COMPARE_MAX_SCENARIO_PICKS) {
      setNotice({ text: 'Applied to base settings; replace a scenario to add the Current settings scenario.' });
      return;
    }
    applyScenarioEdit([...specs, { kind: 'current' }], 'Added the customized Current settings scenario.', 'current');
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
    settings: includeSettings ? partyOptions : null,
    scenarioSet: includeSettings ? effectivePlan : null,
  }), [entries, includeSaved, includeSettings, partyOptions, embeddedKeySignature, effectivePlan]);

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
  // Context menus (right-click / Shift+F10 / long-press)
  // -------------------------------------------------------------------------
  const removeScenarioByKey = (key: string) => {
    const idx = resolvedScenarios.picks.findIndex((pick) => pick.key === key);
    if (idx >= 0) removeScenarioAt(idx);
  };

  const entryMenuItems = (entry: CompareEntry): ContextMenuEntry[] => {
    const indexInList = entries.findIndex((item) => item.key === entry.key);
    const isEmbed = entry.source === 'mine' && embeddedIds.has(entry.build.id);
    const rec = entry.record;
    const items: ContextMenuEntry[] = [];
    if (entry.source === 'mine' && !isEmbed) {
      items.push(menuItem('entry-open', 'Open build', () => navigate(`/build/${encodeURIComponent(entry.build.id)}`)));
    } else if (rec?.slug) {
      items.push(menuItem('entry-open', 'Open shared page', () => navigate(`/shared/${encodeURIComponent(rec.slug)}`)));
    }
    if (indexInList >= 0) {
      items.push(menuItem('entry-details', 'View details', () => {
        setDetailsSection('build');
        setDetailsBuildIndex(indexInList);
        setRailCollapsed(false);
      }));
      items.push(menuItem('entry-swap', 'Swap build…', () => openPicker({ mode: 'swap', index: indexInList })));
    }
    items.push(menuItem('entry-copy-name', 'Copy build name', () => { void copyTextToClipboard(entry.name); }));
    if (entry.source === 'mine' && !isEmbed) {
      items.push(menuItem('entry-copy-link', 'Copy build link', () => { void copyTextToClipboard(buildPageUrl(entry.build.id)); }));
    } else if (rec?.slug) {
      items.push(menuItem('entry-copy-link', 'Copy shared link', () => { void copyTextToClipboard(sharedPageUrl(rec.slug)); }));
    }
    if (rec || isEmbed) {
      items.push(menuItem('entry-save-copy', 'Save a copy', () => saveCopy(entry)));
    }
    items.push(menuSeparator('entry-sep'));
    items.push(menuItem('entry-remove', 'Remove from compare', () => removeEntry(entry), { danger: true }));
    return items;
  };

  const pickerMenuItems = (source: 'mine' | 'library', id: string): ContextMenuEntry[] => {
    let entry: CompareEntry | null = null;
    let name = '';
    let rec: SharedBuildRecord | null = null;
    let build: Build | null = null;
    if (source === 'library') {
      rec = sharedRecords.find((item) => item.id === id) ?? sharedBuildById(data, id) ?? null;
      if (!rec) return [];
      entry = sharedEntry(rec);
      name = rec.name;
    } else {
      build = builds.find((item) => item.id === id) ?? null;
      if (!build) return [];
      entry = myBuildEntry(build);
      name = build.name || 'Untitled build';
    }
    const availability = availabilityFor(entry.key, pickerTargetIndex);
    const items: ContextMenuEntry[] = [
      menuItem(
        'pick-primary',
        picker?.mode === 'swap' ? `Swap in ${name}` : `Add ${name}`,
        () => pickCandidate(entry as CompareEntry),
        { disabled: !availability.ok },
      ),
    ];
    if (source === 'library' && rec) {
      if (rec.slug) {
        items.push(menuItem('pick-open', 'Open shared page', () => navigate(`/shared/${encodeURIComponent(rec!.slug)}`)));
        items.push(menuItem('pick-copy-link', 'Copy shared link', () => { void copyTextToClipboard(sharedPageUrl(rec!.slug)); }));
      }
      items.push(menuItem('pick-copy-name', 'Copy build name', () => { void copyTextToClipboard(name); }));
    } else if (build) {
      items.push(menuItem('pick-open', 'Open build', () => navigate(`/build/${encodeURIComponent(build!.id)}`)));
      items.push(menuItem('pick-copy-name', 'Copy build name', () => { void copyTextToClipboard(name); }));
      items.push(menuItem('pick-copy-link', 'Copy build link', () => { void copyTextToClipboard(buildPageUrl(build.id)); }));
    }
    return items;
  };

  const contenderMenuCtx = useContextMenuDelegation(pageMenu, (target, container) => {
    if (target.closest('input,textarea,select')) return null;
    if (target.closest('.compare-party-tile:not(.is-empty)')) return null;
    const card = target.closest<HTMLElement>('article.compare-contender-card[data-build-key]');
    if (!card || !container.contains(card)) return null;
    const entry = entries.find((item) => item.key === card.dataset.buildKey);
    if (!entry) return null;
    return { label: `Build actions: ${entry.name}`, anchor: card, items: entryMenuItems(entry) };
  });

  const pickerMenuCtx = useContextMenuDelegation(pageMenu, (target, container) => {
    if (target.closest('input,textarea,select')) return null;
    const row = target.closest<HTMLElement>('[data-compare-pick-id]');
    if (!row || !container.contains(row)) return null;
    const source = row.dataset.comparePickSource === 'mine' ? 'mine' : 'library';
    const id = row.dataset.comparePickId ?? '';
    const items = pickerMenuItems(source, id);
    if (items.length === 0) return null;
    return { label: 'Build picker actions', anchor: row, items };
  });

  const railMenuCtx = useContextMenuDelegation(pageMenu, (target) => {
    if (target.closest('input,textarea,select')) return null;
    if (target.closest('.compare-party-tile:not(.is-empty), .compare-overview-wrap')) return null;
    const next = target.closest<HTMLElement>('.compare-next-build[data-compare-entry-key]');
    if (next) {
      const entry = entries.find((item) => item.key === next.dataset.compareEntryKey);
      if (!entry) return null;
      return {
        label: `Build actions: ${entry.name}`,
        anchor: next.querySelector<HTMLElement>('summary') ?? next,
        items: entryMenuItems(entry),
      };
    }
    const head = target.closest<HTMLElement>('.compare-build-drawer-head');
    if (head) {
      const entry = entries[Math.max(0, Math.min(entries.length - 1, detailsBuildIndex))];
      if (!entry) return null;
      return { label: `Build actions: ${entry.name}`, anchor: head, items: entryMenuItems(entry) };
    }
    return null;
  });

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
            <Link to="/builds" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Builds</Link>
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
  };
  const openScenarioModalFromSetup = (next: ScenarioModalState) => {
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
    replaySourceRef.current = { entry, options, cacheKey };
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

  const loadCompareFullTrace = useCallback((): Promise<SimResult | null> => new Promise((resolve) => {
    const source = replaySourceRef.current;
    if (!source) { resolve(null); return; }
    window.setTimeout(() => {
      try {
        // Same prepared options + seed key as Compare/Replay, only the trace cap is raised.
        const full = evaluateBuild(source.entry.build, data, index, {
          ...source.options,
          traceLimit: SIM_TRACE_FULL_MAX_EVENTS,
        }, 'compare');
        replayCacheRef.current.set(source.cacheKey, full);
        resolve(full);
      } catch {
        resolve(null);
      }
    }, 30);
  }), [data, index]);

  const drawerBuildIndex = detailsSection === 'build' ? detailsBuildIndex : -1;
  const isNarrowCompareRail = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 1023px)').matches;
  const openDetails = (section: CompareDetailsSection, buildIndex?: number) => {
    setDetailsSection(section);
    if (section === 'build' && buildIndex != null) setDetailsBuildIndex(Math.max(0, buildIndex));
    setRailCollapsed(false);
  };
  const openRail = (section: CompareDetailsSection) => {
    setDetailsSection(section);
    setRailCollapsed(false);
    if (isNarrowCompareRail()) {
      window.requestAnimationFrame(() => railRef.current?.scrollIntoView({ block: 'start' }));
    }
  };
  const selectScenarioFromRail = (key: string) => {
    setActiveScenarioKey(key);
    if (isNarrowCompareRail()) setRailCollapsed(true);
  };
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
  const replayLeaderTarget = leaderEntry ?? entries[0] ?? null;
  const leaderReplayLoading = !!replayLoading && !!activePanel
    && replayLoading.pickKey === activePanel.pick.key
    && replayLoading.entryKey === (replayLeaderTarget?.key ?? '');
  const replayLeader = () => {
    if (!activePanel) return;
    const target = replayLeaderTarget;
    if (target) triggerReplay(target, activePanel.pick);
  };
  const activeScenarioLeaderEntry = activeLeader?.leaders?.[0] != null ? entries[activeLeader.leaders[0]] ?? null : null;
  const overallLeaderNames = overview.leaderIndices.map((i) => entries[i]?.name).filter((n): n is string => !!n);
  const overallLeaderText = overview.leaderTied && overallLeaderNames.length > 1
    ? `Tied overall: ${overallLeaderNames.join(' & ')}`
    : overallLeaderEntry && overview.scenarioCount > 0
      ? `Overall: ${overallLeaderEntry.name} (${overallLeaderStats?.leadsIn ?? 0}/${overview.scenarioCount} scenario${overview.scenarioCount === 1 ? '' : 's'})`
      : overview.verdictText || 'Add builds to compare.';
  const scenarioLeaderDetail = activeLeader
    ? (activeLeader.pending ? activeLeader.title : activeLeader.unique && activeLeader.marginText ? `${activeLeader.marginLabel}: ${activeLeader.marginText}` : activeLeader.detail)
    : '';
  const renderInsightIcon = (icon: string): ReactNode => {
    if (icon === 'trophy') return <Trophy size={14} aria-hidden="true" />;
    if (icon === 'layers') return <Layers size={14} aria-hidden="true" />;
    if (icon === 'scale') return <Scale size={14} aria-hidden="true" />;
    if (icon === 'activity') return <Activity size={14} aria-hidden="true" />;
    if (icon === 'alert') return <AlertTriangle size={14} aria-hidden="true" />;
    return <Info size={14} aria-hidden="true" />;
  };

  return (
    <div className="compare-page compare-arena-page compare-v4">
      <div className="sr-only" aria-live="polite">
        {entries.length === 0
          ? 'No builds selected for comparison.'
          : `${entries.length} build${entries.length === 1 ? '' : 's'} selected: ${entries.map((entry) => entry.name).join(', ')}.`}
      </div>
      {!embedded && (isAnchorRoute && anchorBuild ? (
        <BuildWorkspaceNav build={anchorBuild} />
      ) : (
        <header className="compare-topbar">
          <div className="compare-topbar-inner">
            <Link to="/builds" className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden="true" /> Builds</Link>
            <span className="compare-topbar-title">Compare</span>
            <span className="compare-topbar-note">
              {builds.length} saved · {sharedRecords.length} shared
            </span>
          </div>
        </header>
      ))}
      <div className="sim-page compare-shell">
        <header className="compare-header-line">
          <div className="compare-header-title">
            <h1>{isAnchorRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds'}</h1>
            <span className="compare-header-meta">
              {entries.length} build{entries.length === 1 ? '' : 's'} · {resolvedScenarios.picks.length} scenario{resolvedScenarios.picks.length === 1 ? '' : 's'}{linkSettingsActive ? ' · link settings' : ''}
            </span>
          </div>
          <div className="compare-header-actions">
            <button
              type="button"
              className="btn btn-sm btn-gold"
              onClick={() => openRail('why')}
              aria-label="Open comparison details"
              aria-expanded={!railCollapsed}
              aria-controls="compare-rail-detail"
            >
              <Info size={13} aria-hidden="true" /> Details
            </button>
            <button type="button" className="btn btn-sm" onClick={openShare} aria-label="Share comparison">
              <Share2 size={13} aria-hidden="true" /> Share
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
                <Download size={13} aria-hidden="true" /> Export <ChevronDown size={11} aria-hidden="true" />
              </button>
              {exportMenuOpen && (
                <div id="compare-export-menu" className="compare-export-pop" role="menu" aria-label="Export compare report">
                  <button type="button" role="menuitem" className="compare-export-item" onClick={() => { setExportMenuOpen(false); void copyMarkdown(); }}>
                    <Copy size={13} aria-hidden="true" /> Copy Markdown
                  </button>
                  <button type="button" role="menuitem" className="compare-export-item" onClick={() => { setExportMenuOpen(false); exportCsv(); }}>
                    <Download size={13} aria-hidden="true" /> Export CSV
                  </button>
                </div>
              )}
            </div>
            <button type="button" className="btn btn-sm" onClick={printReport} aria-label="Print or save compare as PDF">
              <Printer size={13} aria-hidden="true" /> Print
            </button>
          </div>
        </header>

        {linkSettingsActive && (
          <div className="compare-link-banner" role="status">
            <Link2 size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Link settings active</strong>
              <span className="compare-link-banner-meta">{baseSettingsLine}</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={useMySettings}>Use my settings</button>
          </div>
        )}
        {settingsInvalid && !linkSettingsActive && (
          <div className="compare-link-banner is-warn" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Settings snapshot unreadable</strong>
              <span className="compare-link-banner-meta">Using saved simulator settings.</span>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsInvalid(false)}>Dismiss</button>
          </div>
        )}

        <section className="compare-scenario-strip" aria-label="Benchmark scenarios">
          <ScenarioTabs
            tabs={scenarioTabs}
            activeKey={effectiveActiveKey}
            onChange={(key) => setActiveScenarioKey(key)}
            onRemove={removeScenarioByKey}
          />
          <div className="compare-scenario-actions">
            <button type="button" className="btn btn-sm" onClick={repickAuto} aria-label="Re-pick scenarios automatically">
              <Sparkles size={12} aria-hidden="true" /> Re-pick
            </button>
            <button
              type="button"
              className={`btn btn-sm${setupOpen ? ' is-active' : ''}`}
              onClick={() => setSetupOpen((v) => !v)}
              aria-label="Edit scenarios and base settings"
              aria-expanded={setupOpen}
              aria-controls="compare-setup-body"
            >
              <Layers size={12} aria-hidden="true" /> Scenarios
            </button>
          </div>
        </section>

        <section className={`compare-setup-panel${setupOpen ? ' is-open' : ''}`} aria-label="Scenarios and base settings">
          <div className="compare-setup-head">
            <button
              type="button"
              className="compare-setup-toggle"
              aria-expanded={setupOpen}
              aria-controls="compare-setup-body"
              onClick={() => setSetupOpen((v) => !v)}
            >
              <ChevronDown size={13} aria-hidden="true" className={setupOpen ? 'is-open' : undefined} />
              <span>Scenarios &amp; base settings</span>
            </button>
            <span className="compare-setup-summary">{baseSettingsLine}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={resetSettings}
              aria-label="Reset base simulator settings to Compare defaults"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset
            </button>
          </div>
          {setupOpen && (
            <div id="compare-setup-body" className="compare-setup-body">
              <div className="compare-drawer-section">
                <ScenarioSetEditor
                  picks={resolvedScenarios.picks}
                  mode={resolvedScenarios.mode}
                  gateDifficulty={resolvedScenarios.gateDifficulty}
                  notes={resolvedScenarios.notes}
                  onRepick={repickAuto}
                  onChange={(i) => openScenarioModalFromSetup({ mode: 'replace', index: i })}
                  onMove={(i, dir) => moveScenarioAt(i, dir)}
                  onRemove={(i) => removeScenarioAt(i)}
                  onAdd={() => openScenarioModalFromSetup({ mode: 'add' })}
                />
              </div>
              <div className="compare-drawer-section">
                <div className="compare-drawer-section-head">
                  <h3>Base settings &amp; run context</h3>
                </div>
                <div className="compare-run-context">
                  <div className="compare-custom-scenario-row">
                    <button type="button" className="btn btn-sm btn-gold" onClick={openCustomScenario}>
                      <FlaskConical size={12} aria-hidden="true" /> Customize scenario / boss
                    </button>
                  </div>
                  <div className="compare-run-fields">
                    <label className="compare-run-field">
                      <span>
                        Realm Instability (0–5)
                        <InfoTip
                          plain
                          content={`${describeInstability(partyOptions.instability ?? 0)}. Realm Instability 0–5 adds an enemy fusion chance (modeled here as a labeled 15%/level approximation, capped at 75%, for eligible non-boss enemies) and 2 extra Realm Properties per level (counted, not simulated). No flat enemy stat/level multiplier is invented.`}
                          label="Realm Instability details"
                        />
                      </span>
                      <select
                        className="select select-sm"
                        value={partyOptions.instability ?? 0}
                        onChange={(e) => applyInstabilityLevel(Number(e.target.value))}
                        aria-label="Realm Instability 0 to 5"
                      >
                        {instabilityOptions().map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="compare-run-field">
                      <span>
                        Gate difficulty (D1–D10)
                        <InfoTip
                          plain
                          content="Gate of the Gods scenarios use fixed Ally Lv 100 plus the difficulty enemy-level table. Non-Gate picks ignore this."
                          label="Gate difficulty details"
                        />
                      </span>
                      <select
                        className="select select-sm"
                        value={resolvedScenarios.gateDifficulty}
                        onChange={(e) => applyGateDifficulty(Number(e.target.value))}
                        aria-label="Gate difficulty D1 to D10"
                      >
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>D{d}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {(partyOptions.instability ?? 0) > 0 && (
                    <p className="compare-run-note">
                      Instability {partyOptions.instability}: {describeInstability(partyOptions.instability ?? 0)}. Properties not simulated.
                    </p>
                  )}
                </div>
                <div className="compare-drawer-settings">
                  <SimSettingsPanel options={partyOptions} onChange={setSim} compact showScenario={false} showScenarioResolved={false} />
                </div>
                {linkSettingsActive && (
                  <div className="compare-drawer-note">
                    <Info size={12} aria-hidden="true" /> Using settings from this link.
                    <button type="button" className="btn btn-sm" onClick={useMySettings}>Use my settings</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <ScenarioDiagnosticsBanner
          diagnostics={effectiveScenarioDiagnostics}
          onDismiss={() => setScenarioDiagDismissed(true)}
          onRepick={repickAuto}
          showRepick={resolvedScenarios.mode !== 'auto' || resolvedScenarios.picks.length === 0}
        />

        <div className={`compare-workspace${railCollapsed ? ' is-rail-collapsed' : ''}${entries.length === 1 ? ' is-solo' : ''}`}>
          <div className="compare-main">
        {entries.length === 0 ? (
          <section className="sim-empty compare-empty compare-empty-v4" aria-label="Empty comparison">
            <span className="compare-empty-icon" aria-hidden="true"><Scale size={22} /></span>
            <h2>{nothingAtAll ? 'Nothing to compare yet' : 'No builds selected'}</h2>
            <p>{nothingAtAll ? 'Create or import a build to start.' : 'Pick builds to compare side by side.'}</p>
            <div className="compare-empty-actions">
              {nothingAtAll ? (
                <>
                  <button type="button" className="btn btn-primary" onClick={openNewBuild}>
                    <Plus size={14} aria-hidden="true" /> Create build
                  </button>
                  <Link to="/builds?import=1" className="btn"><Upload size={14} aria-hidden="true" /> Import build</Link>
                  <button type="button" className="btn" onClick={() => openPicker({ mode: 'add' })}>
                    Choose builds
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-primary" onClick={() => applyAutoFill(false)}>
                    <Sparkles size={14} aria-hidden="true" /> Auto-fill picks
                  </button>
                  {builds.length >= 2 && (
                    <button type="button" className="btn" onClick={compareMySavedBuilds}>
                      <Scale size={14} aria-hidden="true" /> Compare saved
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => openPicker({ mode: 'add' })}>
                    <Plus size={14} aria-hidden="true" /> Add build
                  </button>
                  <button type="button" className="btn" onClick={openNewBuild}>New build</button>
                </>
              )}
            </div>
          </section>
        ) : (
          <>
            <section className="compare-contenders" aria-label="Contenders" {...contenderMenuCtx}>
              {entries.map((entry, i) => {
                const isAnchorSlot = i === 0;
                const isEmbedded = entry.source === 'mine' && embeddedIds.has(entry.build.id);
                const rec = entry.record;
                const signal = signalByKey.get(entry.key);
                const hasParty = hasCreatures(entry.build);
                const specName = specNameForBuild(entry.build, index);
                const specId = entry.build.specializationId ?? specName;
                const partyCount = rec ? sharedPartyCount(rec) : creatureCount(entry.build);
                const activeCell = activePanel?.outcome.cells[i];
                const activeStatus = activeCell?.status ?? 'pending';
                const errorsForEntry = scenarioPanels.flatMap((panel) => {
                  const err = panel.columns[i]?.error;
                  return err ? [`${panel.pick.label}: ${err}`] : [];
                });
                const cardReplayKey = activePanel ? `${activePanel.pick.key}|${entry.key}` : '';
                const cardReplayLoading = !!replayLoading && replayLoading.key === cardReplayKey;
                const cardIsLeaderReplay = entries.length > 1 && !!activePanel && replayLeaderTarget != null && replayLeaderTarget.key === entry.key;
                const replayDisabled = !activePanel || !!replayLoading || activePanel.outcome.pending || !hasParty || !!errorsForEntry.length;
                const metaBits = [specName, `${partyCount}/6`];
                if (signal?.testedRd != null) metaBits.push(`RD ${signal.testedRd}`);
                metaBits.push(rec ? 'Shared' : isEmbedded ? 'Link copy' : 'Saved');
                return (
                  <article
                    key={entry.key}
                    className={`compare-contender-card${isAnchorSlot ? ' is-anchor' : ''}${errorsForEntry.length > 0 ? ' is-error' : ''}`}
                    data-build-key={entry.key}
                    tabIndex={0}
                    aria-label={`${isAnchorSlot ? 'Starting build' : `Slot ${i + 1}`}: ${entry.name}`}
                  >
                    <header className="compare-contender-head">
                      <span className="compare-crest-well" aria-hidden="true">
                        <GameIcon kind="spec" id={specId} size={14} label={specName} animate="none" />
                      </span>
                      <div className="compare-contender-title">
                        <strong>{entry.name}</strong>
                        <span>{metaBits.join(' · ')}</span>
                      </div>
                      <div className="compare-contender-tools">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => openPicker({ mode: 'swap', index: i })}
                          aria-label={`Swap ${entry.name}`}
                        >
                          <ArrowLeftRight size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => removeEntry(entry)}
                          aria-label={`Remove ${entry.name} from comparison`}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </header>
                    <PartyStrip build={entry.build} index={index} />
                    {errorsForEntry.length > 0 && (
                      <p className="compare-contender-error">
                        <AlertTriangle size={11} aria-hidden="true" /> Error in {errorsForEntry.length} scenario{errorsForEntry.length === 1 ? '' : 's'}
                        <span className="sr-only">: {errorsForEntry.join(' | ')}</span>
                      </p>
                    )}
                    {!cardIsLeaderReplay && (
                      <footer className="compare-contender-foot">
                        <button
                          type="button"
                          className={`btn btn-sm compare-replay-btn${cardReplayLoading ? ' is-loading' : ''}`}
                          onClick={() => { if (activePanel) triggerReplay(entry, activePanel.pick); }}
                          disabled={replayDisabled}
                          aria-busy={cardReplayLoading}
                          aria-label={cardReplayLoading
                            ? `Simulating replay for ${entry.name}`
                            : !hasParty ? 'Add creatures to replay'
                              : !activePanel ? 'Select a scenario'
                                : activePanel.outcome.pending ? 'Replay becomes available when evaluation finishes'
                                  : `Replay ${entry.name} in ${activePanel.pick.label}`}
                        >
                          {cardReplayLoading ? <Loader2 size={13} className="compare-spin" aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          <span>{cardReplayLoading ? 'Simulating…' : 'Replay'}</span>
                        </button>
                      </footer>
                    )}
                  </article>
                );
              })}
              {entries.length > 1 && entries.length < MAX_COMPARE && (
                <button
                  type="button"
                  className="compare-add-card compare-add-card-compact"
                  onClick={() => openPicker({ mode: 'add' })}
                  aria-label={`Add build to slot ${entries.length + 1}`}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Add build</span>
                </button>
              )}
            </section>

            <RecoveryBanner
              diagnostics={diagnostics}
              onDismiss={() => setDiagnostics([])}
              onAdd={() => openPicker({ mode: 'add' })}
              onAutoFill={builds.length > 0 || sharedRecords.length > 0 ? () => applyAutoFill(false) : undefined}
            />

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

            {replayLoading && (
              <div className="compare-replay-status" role="status" aria-live="polite">
                <Loader2 size={14} className="compare-spin" aria-hidden="true" />
                <span>Simulating replay for <strong>{replayLoadingEntryName}</strong>…</span>
              </div>
            )}
            {replayError && (
              <div className="compare-alert compare-replay-error" role="alert">
                <AlertTriangle size={14} aria-hidden="true" />
                <div className="compare-alert-body">{replayError}</div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReplayError(null)}>Dismiss</button>
              </div>
            )}

            {entries.length === 1 && soloScorecard ? (
              <SoloScorecard
                scorecard={soloScorecard}
                onAddOpponent={() => openPicker({ mode: 'add' })}
                onAutoPick={repickAuto}
              />
            ) : (
              <>
            <section className="compare-verdict-banner" aria-label="Arena verdict">
              <div className="compare-verdict-text">
                <div className="compare-verdict-row">
                  <span className="compare-verdict-kicker">Scenario leader</span>
                  <strong className="compare-verdict-leader">{activeLeader ? activeLeader.title : (activePanel ? 'Evaluating…' : 'No scenario selected')}</strong>
                  {scenarioLeaderDetail && <span className="compare-verdict-detail">{scenarioLeaderDetail}</span>}
                </div>
                <div className="compare-verdict-row is-overall">
                  <span className="compare-verdict-kicker">Overall</span>
                  <strong>{overallLeaderText}</strong>
                  {overview.leaderTied && overallLeaderNames.length > 1 && <span className="compare-verdict-detail">tied on scenario leads</span>}
                </div>
              </div>
              <div className="compare-verdict-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-gold compare-replay-leader-btn"
                  onClick={replayLeader}
                  disabled={!activePanel || !replayLeaderTarget || !!replayLoading || activePanel.outcome.pending}
                  aria-busy={leaderReplayLoading}
                  aria-label={activePanel?.outcome.pending
                    ? 'Replay leader becomes available when evaluation finishes'
                    : replayLeaderTarget ? `Replay leader ${replayLeaderTarget.name} in ${activePanel?.pick.label ?? 'scenario'}` : 'Replay leader'}
                >
                  {leaderReplayLoading
                    ? <Loader2 size={13} className="compare-spin" aria-hidden="true" />
                    : <Play size={13} aria-hidden="true" />}
                  {leaderReplayLoading ? 'Simulating…' : 'Replay leader'}
                </button>
              </div>
            </section>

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
                leader={activeLeader ?? undefined}
                picks={resolvedScenarios.picks}
                panelByKey={panelByKey}
                activeKey={effectiveActiveKey}
                onSelectScenario={(key) => setActiveScenarioKey(key)}
              />
            ) : (
              <section className="compare-panel compare-scenario-empty">
                <Info size={14} aria-hidden="true" />
                <div>
                  <strong>No benchmark scenarios selected</strong>
                  <button type="button" className="btn btn-sm btn-gold" onClick={repickAuto}>
                    <Sparkles size={12} aria-hidden="true" /> Auto-pick scenarios
                  </button>
                </div>
              </section>
            )}
              </>
            )}
          </>
        )}
          </div>
          <aside
            ref={railRef}
            className={`compare-rail-pane${railCollapsed ? ' is-collapsed' : ''}`}
            aria-label="Comparison details"
          >
            {railCollapsed ? (
              <div className="compare-rail-collapsed">
                <button
                  type="button"
                  className="compare-rail-expand"
                  onClick={() => setRailCollapsed(false)}
                  aria-label="Show comparison details"
                  aria-expanded={false}
                  aria-controls="compare-rail-detail"
                >
                  <PanelRightOpen size={14} aria-hidden="true" />
                  <span>Details</span>
                </button>
                <InfoTip content="Show the comparison details rail" label="Comparison details rail help" />
              </div>
            ) : (
              <>
                <div className="compare-rail-head">
                  <div className="compare-rail-title-wrap">
                    <span className="obs-kicker">Details</span>
                    <h2 className="compare-rail-title">Comparison details</h2>
                  </div>
                  <InfoTip content="Hide the details rail. The Details button in the header opens it again." label="Comparison details rail help" />
                  <button
                    type="button"
                    className="icon-btn compare-rail-toggle"
                    onClick={() => setRailCollapsed(true)}
                    aria-label="Hide comparison details rail"
                    aria-expanded={true}
                    aria-controls="compare-rail-detail"
                  >
                    <PanelRightClose size={14} aria-hidden="true" />
                  </button>
                </div>
                <div id="compare-rail-detail" className="compare-drawer-body compare-rail-body" {...railMenuCtx}>
            <div className="compare-details-tabs" role="tablist" aria-label="Details sections">
              {([
                ['why', 'Why'],
                ['fairness', 'Fairness & mechanisms'],
                ['lineup', 'Lineup & coverage'],
                ['upgrades', 'Next upgrades'],
                ['build', 'Build details'],
              ] as [CompareDetailsSection, string][]).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={detailsSection === id}
                  className={`compare-details-tab${detailsSection === id ? ' is-active' : ''}`}
                  onClick={() => openDetails(id, id === 'build' ? detailsBuildIndex : undefined)}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailsSection === 'why' && (
              entries.length === 1 && soloScorecard ? (
                <div className="compare-drawer-section">
                  <h3>Simulated scorecard <span className="compare-not-scored-tag">Simulated</span></h3>
                  <p className="compare-muted-line">Single-build run. Add an opponent to unlock leaders, tradeoffs and the Pareto front.</p>
                  {soloScorecard.keyNumbers.length > 0 && (
                    <div className="compare-build-drawer-score">
                      {soloScorecard.keyNumbers.map((k) => (
                        <span key={k.key} className="compare-card-keynum"><em>{k.label}</em> {k.text}</span>
                      ))}
                    </div>
                  )}
                  {soloScorecard.reasons.length > 0 && (
                    <p className="compare-scenario-why"><strong>Why this scenario:</strong> {soloScorecard.reasons.join(' ')}</p>
                  )}
                  {soloScorecard.notes.length > 0 && (
                    <ul className="compare-caveat-list">
                      {soloScorecard.notes.map((n, i) => (
                        <li key={`${i}-${n.text}`}><AlertTriangle size={12} aria-hidden="true" /> <span>{renderStatusText(n.text)}</span></li>
                      ))}
                    </ul>
                  )}
                  {soloScorecard.profileNotes.length > 0 && (
                    <ul className="compare-rationale-list">
                      {soloScorecard.profileNotes.map((n, i) => <li key={i}>{renderStatusText(n)}</li>)}
                    </ul>
                  )}
                </div>
              ) : (
              <>
                <div className="compare-drawer-section">
                  <div className="compare-why-grid">
                    {arenaInsights.map((insight) => (
                      <article key={insight.id} className={`compare-why-card is-${insight.kind} tone-${insight.tone}`}>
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
                      </article>
                    ))}
                  </div>
                </div>
                <div className="compare-drawer-section">
                  <Accordion
                    className="compare-overview-matrix-acc compare-print-expand"
                    title="Scenario matrix"
                    meta={`${entries.length} × ${resolvedScenarios.picks.length}`}
                    icon={<Trophy size={13} aria-hidden="true" />}
                  >
                    <ScenarioMatrix
                      entries={entries}
                      picks={resolvedScenarios.picks}
                      panelByKey={panelByKey}
                      embeddedIds={embeddedIds}
                      activeKey={effectiveActiveKey}
                      onSelectScenario={selectScenarioFromRail}
                      onOpenBuild={(index) => {
                        setDetailsSection('build');
                        setDetailsBuildIndex(Math.max(0, index));
                        setRailCollapsed(false);
                      }}
                      onRemoveBuild={(entry) => removeEntry(entry)}
                      onSaveCopy={(entry) => saveCopy(entry)}
                      onRemoveScenario={removeScenarioByKey}
                    />
                  </Accordion>
                  <div className="compare-definitions-tip">
                    <InfoTip plain content={COMPARE_STATUS_DEFINITIONS} label="Verdict status definitions">
                      <span>Status definitions</span>
                    </InfoTip>
                  </div>
                </div>
              </>
              )
            )}

            {detailsSection === 'fairness' && (
              <>
                <div className="compare-drawer-section">
                  <h3>Fairness &amp; caveats <span className="compare-not-scored-tag">{overviewCaveats.length} note{overviewCaveats.length === 1 ? '' : 's'}</span></h3>
                  {overviewCaveats.length > 0 ? (
                    <ul className="compare-caveat-list">
                      {overviewCaveats.map((c, ci) => (
                        <li key={ci}><AlertTriangle size={12} aria-hidden="true" /> <span>{renderStatusText(c)}</span></li>
                      ))}
                    </ul>
                  ) : (
                    <p className="compare-muted-line">No fairness caveats flagged.</p>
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
                  <h3>
                    Verdict rules
                    <InfoTip content={COMPARE_STATUS_DEFINITIONS} label="Verdict status definitions" />
                  </h3>
                </div>
              </>
            )}

            {detailsSection === 'upgrades' && (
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
                    defaultOpen={entries.length === 1}
                  />
                ))}
              </div>
            )}

            {detailsSection === 'build' && (() => {
              const bi = drawerBuildIndex >= 0 ? drawerBuildIndex : 0;
              const entry = entries[bi] ?? null;
              if (!entry) return <p className="compare-muted-line">No build selected.</p>;
              const signal = signalByKey.get(entry.key);
              const specName = specNameForBuild(entry.build, index);
              const specId = entry.build.specializationId ?? specName;
              const embed = entry.source === 'mine' && embeddedIds.has(entry.build.id);
              const rec = entry.record;
              const handoff = activePick ? numbersHandoffForPick(activePick, activePick.options) : null;
              const numbersTo = `/build/${entry.build.id}/numbers${handoff?.search ?? ''}`;
              const result = primaryCoverageResult(bi);
              const cell = activePanel?.outcome.cells[bi];
              const status = cell?.status ?? 'pending';
              const missing = signal?.missingPlanItems ?? missingPlanItems(entry.build, index);
              return (
                <>
                  {entries.length > 1 && (
                    <div className="compare-details-build-switch" role="tablist" aria-label="Choose build">
                      {entries.map((item, idx) => (
                        <button
                          key={item.key}
                          type="button"
                          role="tab"
                          aria-selected={idx === bi}
                          className={`compare-details-build-btn${idx === bi ? ' is-active' : ''}`}
                          data-compare-details-build={idx}
                          onClick={() => openDetails('build', idx)}
                        >
                          {item.name}
                        </button>
                      ))}
                    </div>
                  )}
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
                          <Link to={`/build/${entry.build.id}/numbers?tab=optimize`} state={{ preselectGearPolicy: 'upgrade', gearPolicy: 'upgrade', from: 'compare' }}>Optimize</Link>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="compare-drawer-section">
                    <h3>Full numbers{activePanel ? ` · ${activePanel.pick.label}` : ''}</h3>
                    {activePanel ? (
                      <>
                        <div className="compare-build-drawer-score">
                          <span className={`compare-status-badge is-${entries.length === 1 ? 'simulated' : status}`}>
                            {entries.length > 1 && (status === 'best' || status === 'best-tied') ? <Trophy size={11} aria-hidden="true" /> : null}
                            {entries.length === 1 ? 'Simulated' : (cell?.label ?? COMPARE_OUTCOME_LABELS.pending)}
                          </span>
                          {cell?.keyNumbers.map((k) => (
                            <span key={k.key} className="compare-card-keynum"><em>{k.label}</em> {k.text}</span>
                          ))}
                          {activePanel.outcome.pending && (
                            <span className="compare-muted-inline"><Loader2 size={12} className="compare-spin" aria-hidden="true" /> Evaluating…</span>
                          )}
                        </div>
                        <SingleBuildMetricTable rows={activePanel.rows} index={bi} scenarioLabel={activePanel.pick.label} />
                      </>
                    ) : (
                      <p className="compare-muted-line">Select an arena scenario to see metrics.</p>
                    )}
                  </div>
                  <div className="compare-drawer-section" id="compare-coverage">
                    <h3>Coverage &amp; assumptions</h3>
                    <CoverageDetail
                      result={result}
                      fallbackInfo={coverageByEntry.get(entry.key)}
                      emptyHint={!hasCreatures(entry.build) ? 'No creatures yet — add creatures in Edit.' : 'No result available yet.'}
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
                      </p>
                    ) : (
                      <p className="compare-muted-line">Plan looks complete.</p>
                    )}
                  </div>
                </>
              );
            })()}

            {detailsSection === 'lineup' && (
              <>
                <div className="compare-drawer-toolbar">
                  <button
                    type="button"
                    className={`btn btn-sm compare-toggle${showDiffOnly ? ' is-active' : ''}`}
                    aria-pressed={showDiffOnly}
                    aria-label="Show only rows that differ from the starting build"
                    onClick={() => setShowDiffOnly((v) => !v)}
                  >
                    <ArrowLeftRight size={12} aria-hidden="true" /> Differences only
                  </button>
                  <span className="compare-muted-inline">
                    {showDiffOnly ? `vs ${entries[0]?.name ?? 'start'}` : 'All rows'}
                  </span>
                </div>
                <div className="compare-drawer-section">
                  <Accordion title="Party &amp; fusions" meta={`6 slots × ${entries.length}`} icon={<Layers size={13} aria-hidden="true" />}>
                    <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways →</p>
                    <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Party and fusions table">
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
                            <tr><td colSpan={entries.length + 1} className="compare-no-diff">No party differences.</td></tr>
                          )}
                          <tr>
                            <th scope="row">Specialization</th>
                            {entries.map((entry) => (
                              <td key={entry.key}>
                                {specNameForBuild(entry.build, index)}
                                {entry.build.ascensionAllSpecs ? ' · ascension' : ''}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <th scope="row">Coverage</th>
                            {entries.map((entry, indexInList) => (
                              <td key={entry.key} className="compare-cov">
                                {coverageByEntry.get(entry.key) ? (
                                  <button
                                    type="button"
                                    className="compare-cov-link"
                                    onClick={() => openDetails('build', indexInList)}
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
                  </Accordion>
                  <Accordion title="Team &amp; plan" meta="Spec, perks, cards, guilds, notes" icon={<FileText size={13} aria-hidden="true" />}>
                    <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways →</p>
                    <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Team and plan table">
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
                            <tr><td colSpan={entries.length + 1} className="compare-no-diff">No team differences.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </Accordion>
                  <Accordion title="Differences vs starting build" meta={allDiffLines.length > 0 ? `${allDiffLines.length} line${allDiffLines.length === 1 ? '' : 's'}` : 'None'} icon={<ArrowLeftRight size={13} aria-hidden="true" />}>
                    {allDiffLines.length === 0 ? (
                      <p className="sim-panel-note">Identical loadouts and plans.</p>
                    ) : (
                      <ul className="compare-diff-list">
                        {allDiffLines.map((line, i) => <li key={i}>{line}</li>)}
                      </ul>
                    )}
                  </Accordion>
                  <Accordion title="Turn detail &amp; party order" meta={firstPanel?.pick.label ?? 'No scenario'} icon={<BarChart3 size={13} aria-hidden="true" />}>
                    {hasTurnDetail && firstPanel ? (
                      <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Turn detail and party order table">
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
                                  <td key={entry.key} data-label={entry.name} className={`compare-turns${col?.error ? ' is-error-cell' : ''}`}>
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
                                    {col?.error && <span className="sr-only">: {col.error}</span>}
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
                                  <td key={entry.key} data-label={entry.name} className={`compare-order${col?.error ? ' is-error-cell' : ''}`}>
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
                                    {col?.error && <span className="sr-only">: {col.error}</span>}
                                  </td>
                                );
                              })}
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="sim-panel-note">No evaluated builds for turn detail yet.</p>
                    )}
                  </Accordion>
                  <div id="compare-coverage">
                    <Accordion title="Coverage &amp; assumptions" meta={`${entries.length} build${entries.length === 1 ? '' : 's'}`} icon={<Info size={13} aria-hidden="true" />}>
                      <div className="compare-cov-cards">
                        {entries.map((entry, i) => {
                          const r = primaryCoverageResult(i);
                          const info = coverageInfoFromSummary(r?.coverage ?? undefined) ?? coverageByEntry.get(entry.key) ?? null;
                          return (
                            <details className="compare-cov-card" key={entry.key}>
                              <summary className="compare-cov-card-summary">
                                <span className="compare-cov-card-name">{entry.name}</span>
                                <span className="compare-cov-card-meta">
                                  {r ? coverageSummaryText(info) : !hasCreatures(entry.build) ? 'No creatures' : 'Evaluating…'}
                                </span>
                                <ChevronDown size={14} className="compare-cov-chevron" aria-hidden="true" />
                              </summary>
                              <div className="compare-cov-card-body">
                                <CoverageDetail
                                  result={r}
                                  fallbackInfo={info}
                                  emptyHint={!hasCreatures(entry.build) ? 'Add creatures in Edit.' : 'No result available yet.'}
                                />
                              </div>
                            </details>
                          );
                        })}
                      </div>
                    </Accordion>
                  </div>
                </div>
              </>
            )}
                </div>
              </>
            )}
          </aside>
        </div>
      </div>

      <Portal>
        <ReplayModal
          open={!!replayView}
          onClose={() => setReplayView(null)}
          result={replayView?.result}
          buildName={replayView?.buildName}
          scenarioLabel={replayView?.scenarioLabel}
          title={replayView ? `${replayView.buildName} · ${replayView.scenarioLabel}` : 'Replay'}
          onLoadFullTrace={loadCompareFullTrace}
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
          {...pickerMenuCtx}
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
                    <div className={`compare-picker-row compare-suggest-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id} data-compare-pick-source="library" data-compare-pick-id={rec.id} tabIndex={0}>
                      <div className="compare-picker-main">
                        <div className="compare-picker-title-row">
                          <strong className="compare-picker-title">{rec.name}</strong>
                          <InfoTip
                            plain
                            content={`Approved build · Reviewed & approved by ${reviewer}`}
                            label={`Approved build review details: ${reviewer}`}
                            triggerClassName="compare-badge is-approved"
                          >
                            <ShieldCheck size={11} aria-hidden="true" /> Approved build
                          </InfoTip>
                          {rec.experimental && (
                            <InfoTip
                              plain
                              content="Submitter flagged experimental."
                              label="Experimental build details"
                              triggerClassName="compare-badge is-experimental"
                            >
                              Experimental
                            </InfoTip>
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
                  <div className={`compare-picker-row compare-lib-row compare-shared-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id} data-compare-pick-source="library" data-compare-pick-id={rec.id} tabIndex={0}>
                    <div className="compare-picker-main">
                      <div className="compare-picker-title-row">
                        <strong className="compare-picker-title">{rec.name}</strong>
                        <InfoTip
                          plain
                          content={`Approved build · Reviewed & approved by ${reviewer}`}
                          label={`Approved build review details: ${reviewer}`}
                          triggerClassName="compare-badge is-approved"
                        >
                          <ShieldCheck size={11} aria-hidden="true" /> Approved build
                        </InfoTip>
                        {rec.experimental && (
                          <InfoTip
                            plain
                            content="Submitter flagged experimental."
                            label="Experimental build details"
                            triggerClassName="compare-badge is-experimental"
                          >
                            Experimental
                          </InfoTip>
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
                    <Link to="/builds?import=1" className="btn btn-sm" onClick={() => setPicker(null)}>Import build</Link>
                  </div>
                </div>
              ) : filteredMyRows.length === 0 ? (
                <p className="compare-picker-empty">No saved builds match that search.</p>
              ) : (
                <>
                  {availableMyRows.length === 0 && (
                    <p className="compare-picker-inline-note">
                      No other saved builds available; included builds are listed below.
                    </p>
                  )}
                  {orderedMyRows.map(({ build, availability }) => {
                    const reason = availability.ok ? null : availability.reason;
                    const name = build.name || 'Untitled build';
                    const origin = sharedOriginOf(data, build);
                    const missing = missingPlanItems(build, index);
                    const info = pickerCoverageInfo[build.id] ?? null;
                    return (
                      <div className={`compare-picker-row compare-mine-row${availability.ok ? '' : ' is-disabled'}`} key={build.id} data-compare-pick-source="mine" data-compare-pick-id={build.id} tabIndex={0}>
                        <div className="compare-picker-main">
                          <strong className="compare-picker-title">{name}</strong>
                          <span className="compare-picker-meta">{savedMetaForBuild(build, index, data)}</span>
                          <span className="compare-picker-facts">
                            <span className="compare-picker-origin">
                              Origin: {origin ? `Based on shared build · ${origin.name}` : 'Local build'}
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
        baseOptions={partyOptions}
        currentClass={currentScenarioClass}
        blockedReasonFor={blockedReasonForScenarioSpec}
        onApply={handleScenarioModalApply}
        onClose={closeScenarioModal}
        onCustomize={openCustomScenario}
        onBaseOptionsChange={setSim}
      />

      <ScenarioPickerModal
        open={customScenarioOpen}
        options={partyOptions}
        onApply={applyCustomScenarioOptions}
        onClose={() => setCustomScenarioOpen(false)}
      />

      {/* Share modal */}
      <Portal>
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share comparison"
        subtitle="Shared builds link; saved builds stay local unless embedded."
        size="md"
        bodyClassName="compare-share-body"
      >
        <div className="compare-share-modal">
          <div className="compare-share-section">
            <h3 className="compare-share-heading">Entries</h3>
            {entries.length === 0 ? (
              <p className="compare-share-empty">No builds selected.</p>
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
                  <em>Embeds a read-only copy.</em>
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
                <em>{baseSettingsLine}</em>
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
          </div>
        </div>
      </Modal>
      </Portal>

      {copyPrompt.dialog}
      {pageMenu.menu}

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

