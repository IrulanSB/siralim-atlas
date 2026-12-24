import type { AppData, Build, DataIndexes, ScenarioDef, SharedBuildRecord } from '../types';
import type { CompareEntry } from '../compare';
import { buildContentFingerprint } from '../compare';
import { sharedOriginOf } from '../sharedBuilds';
import { missingPlanItems } from '../compareReport';
import { validateBuild } from '../build';
import { GATE_ALLY_LEVEL, gateEnemyLevel } from './assumptions';
import { ENEMY_BENCHMARK_LABEL, buildDummyBenchmarkOptions, buildEnemyBenchmarkOptions, selectEnemyAttackBenchmark } from './optimizerBenchmarks';
import { SCENARIO_CATEGORY_LABELS, describeScenario, resolveSimScenario, type ScenarioSummary } from './scenarios';
import { pickContextScenarios, resolveBuildContext, type BuildContextInput, type NormalizedBuildContext } from './buildContext';
import type { EnemyBenchmarkDefinition } from './optimizerTypes';
import type { ResolvedScenario, SimOptions } from './types';

// ---------------------------------------------------------------------------
// Plan / pick model
// ---------------------------------------------------------------------------

export const COMPARE_MAX_SCENARIO_PICKS = 4;
export const COMPARE_TARGET_SCENARIO_PICKS = 3;
export const COMPARE_SCENARIO_SET_VERSION = 1;
export const DEFAULT_GATE_DIFFICULTY = 1;
/** Deterministic Gate of the Gods proxy family (4080 — Gate of the Gods, difficulty suffix `:dN`). */
export const GATE_PROXY_BASE_ID = 'gate:4080';
export const DEFAULT_MIDGAME_PACK_ID = 'realm:pack:amalgam-gardens:rd64';
export const DEFAULT_MIDGAME_PACK_LABEL = 'Default mid-game pack — no tested RD on these builds';

export type CompareScenarioPickSpec =
  | { kind: 'dummy' }
  | { kind: 'enemy-attack' }
  | { kind: 'library'; id: string }
  | { kind: 'current' };

export interface CompareScenarioPlan {
  version: 1;
  mode: 'auto' | 'custom';
  picks: CompareScenarioPickSpec[];
  gateDifficulty: number;
}

export type CompareScenarioDiagnosticReason =
  | 'invalid'
  | 'unknown'
  | 'duplicate'
  | 'limit'
  | 'profileOnly'
  | 'unavailable'
  | 'legacy'
  | 'currentUnavailable';

export interface CompareScenarioDiagnostic {
  key: string;
  reason: CompareScenarioDiagnosticReason;
  message: string;
}

export type CompareMetricProfile = 'dummy' | 'enemy-attack' | 'clear';

export type CompareScenarioTypeLabel =
  | 'Dummy'
  | 'Enemy attack'
  | 'Gate proxy'
  | 'Master'
  | 'Family stack'
  | 'Realm pack'
  | 'Library scenario'
  | 'Custom encounter';

export function pickKeyOf(spec: CompareScenarioPickSpec): string {
  switch (spec.kind) {
    case 'dummy': return 'dummy';
    case 'enemy-attack': return 'enemy-attack';
    case 'current': return 'current';
    case 'library': return `library:${spec.id}`;
    default: return 'dummy';
  }
}

export function parsePickKey(key: unknown): CompareScenarioPickSpec | null {
  if (typeof key !== 'string') return null;
  const clean = key.trim();
  if (!clean) return null;
  if (clean === 'dummy') return { kind: 'dummy' };
  if (clean === 'enemy-attack') return { kind: 'enemy-attack' };
  if (clean === 'current') return { kind: 'current' };
  if (clean.startsWith('library:')) {
    const id = clean.slice('library:'.length).trim();
    return id ? { kind: 'library', id } : null;
  }
  return null;
}

export function pickSpecsEqual(a: CompareScenarioPickSpec, b: CompareScenarioPickSpec): boolean {
  return pickKeyOf(a) === pickKeyOf(b);
}

export function clampGateDifficulty(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_GATE_DIFFICULTY;
  return Math.max(1, Math.min(10, Math.round(n)));
}

/** Deterministic preferred Gate proxy scenario id for a difficulty (falls back to any gate of that difficulty). */
export function gatePickId(difficulty: unknown = DEFAULT_GATE_DIFFICULTY): string {
  return `${GATE_PROXY_BASE_ID}:d${clampGateDifficulty(difficulty)}`;
}

// ---------------------------------------------------------------------------
// Defensive scenario library helpers
// ---------------------------------------------------------------------------

/** Read the scenario library defensively; missing/empty `data.scenarios` returns []. */
export function getCompareScenarioLibrary(data: AppData | null | undefined): ScenarioDef[] {
  const carrier = data as unknown as { scenarios?: { scenarios?: unknown } | ScenarioDef[] | null } | null | undefined;
  const raw = carrier?.scenarios;
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { scenarios?: unknown }).scenarios)
      ? (raw as { scenarios: unknown[] }).scenarios
      : [];
  return list.filter((d): d is ScenarioDef => (
    !!d && typeof d === 'object'
    && typeof (d as ScenarioDef).id === 'string'
    && typeof (d as ScenarioDef).name === 'string'
    && typeof (d as ScenarioDef).category === 'string'
  ));
}

export function findCompareScenarioDef(
  data: AppData | null | undefined,
  index: DataIndexes | null | undefined,
  id: string | null | undefined,
): ScenarioDef | null {
  if (!id) return null;
  const fromIndex = index?.scenarioById?.get?.(id);
  if (fromIndex) return fromIndex;
  return getCompareScenarioLibrary(data).find((d) => d.id === id) ?? null;
}

export function scenarioDefIsSimulatable(def: ScenarioDef | null | undefined): boolean {
  if (!def) return false;
  if (def.statsPolicy === 'profile-only') return false;
  return Array.isArray(def.waves) && def.waves.some((w) => !!w && Array.isArray(w.enemies) && w.enemies.length > 0);
}

export function scenarioDefBlockedReason(def: ScenarioDef): string | null {
  if (def.statsPolicy === 'profile-only') return 'Profile only — no documented enemy stats';
  if (!scenarioDefIsSimulatable(def)) return 'Profile only — no modeled enemy waves';
  return null;
}

function categoryLabel(def: ScenarioDef): string {
  return SCENARIO_CATEGORY_LABELS[def.category] ?? 'Scenario';
}

function isFamilyStackDef(def: ScenarioDef): boolean {
  return def.category === 'realm' && (def.tags ?? []).some((t) => t === 'family-stack');
}

function defIsRealmPack(def: ScenarioDef): boolean {
  return def.category === 'realm' && (def.id.startsWith('realm:pack:') || def.id.startsWith('realm:proxy:'));
}

function slugifyRace(value: string): string {
  return value.trim().toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function typeLabelForScenarioDef(def: ScenarioDef | null | undefined): CompareScenarioTypeLabel {
  if (!def) return 'Library scenario';
  if (def.category === 'gate') return 'Gate proxy';
  if (def.category === 'master') return 'Master';
  if (isFamilyStackDef(def)) return 'Family stack';
  if (def.category === 'realm') return 'Realm pack';
  return 'Library scenario';
}

// ---------------------------------------------------------------------------
// Build signals (fairness / auto-pick metadata)
// ---------------------------------------------------------------------------

export interface CompareBuildSignal {
  entryKey: string;
  buildId: string;
  source: 'mine' | 'library';
  name: string;
  hasCreatures: boolean;
  partySize: number;
  missingPlanItems: string[];
  errors: string[];
  warnings: string[];
  fingerprint: string;
  specId: string | null;
  specName: string;
  /** Shared library record this build comes from (record itself, or saved copy's origin). */
  originRecord: SharedBuildRecord | null;
  hasSharedOrigin: boolean;
  testedRd: number | null;
  stage: SharedBuildRecord['stage'] | null;
  stageLabel: string | null;
  tags: string[];
  experimental: boolean;
  author: string | null;
  revision: number | null;
  ascensionAllSpecs: boolean;
  families: string[];
  races: string[];
  /** Distinct party creatures + fusions resolved from the current data snapshot. */
  creatureNames: string[];
  /** Resolved explicit/inferred build context (Ally level, Target RD, Goal, party mix). */
  buildContext?: NormalizedBuildContext | null;
  /** True when testedRd came from gear-readiness inference rather than explicit/origin metadata. */
  testedRdInferred?: boolean;
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const clean = tag.trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function compareBuildPartySize(build: Build | null | undefined): number {
  return (build?.party ?? []).filter((slot) => !!slot?.creatureId).length;
}

export function compareBuildHasCreatures(build: Build | null | undefined): boolean {
  return compareBuildPartySize(build) > 0;
}

/** Extract all comparison-relevant build signal from a compare entry + its shared origin metadata. */
export function extractCompareBuildSignal(
  entry: CompareEntry,
  data: AppData,
  index: DataIndexes,
): CompareBuildSignal {
  const build = entry.build;
  const originRecord = entry.record ?? sharedOriginOf(data, build);
  const partySize = compareBuildPartySize(build);
  const hasCreatures = partySize > 0;
  const missing = missingPlanItems(build, index);
  let errors: string[] = [];
  let warnings: string[] = [];
  try {
    const issues = validateBuild(build, data, index);
    errors = issues.filter((i) => i.severity === 'error').map((i) => i.message);
    warnings = issues.filter((i) => i.severity === 'warning').map((i) => i.message);
  } catch {
    errors = [];
    warnings = [];
  }
  const families = new Set<string>();
  const races = new Set<string>();
  const creatureNames: string[] = [];
  for (const slot of build?.party ?? []) {
    for (const cid of [slot?.creatureId, slot?.fusionId]) {
      if (!cid) continue;
      const creature = index.creatureById.get(cid);
      if (!creature) continue;
      if (creature.family) families.add(creature.family);
      if (creature.race) races.add(creature.race);
      if (creature.name && !creatureNames.includes(creature.name)) creatureNames.push(creature.name);
    }
  }
  const specId = build.specializationId ?? null;
  const specName = index.specById.get(specId ?? '')?.name
    ?? originRecord?.specName
    ?? (originRecord?.anySpec ? 'Any specialization' : null)
    ?? (specId ? specId : 'Any specialization');
  const rd = originRecord?.rd;
  const tags = normalizeTags(originRecord?.tags);
  const buildContext = resolveBuildContext({ build, index, data, record: originRecord });
  const explicitContextRd = buildContext.explicit.targetRd ? buildContext.targetRd : null;
  const recordRd = typeof rd === 'number' && Number.isFinite(rd) ? rd : null;
  const inferredRd = explicitContextRd == null && recordRd == null && buildContext.inferred ? buildContext.targetRd : null;
  const contextRd = explicitContextRd ?? recordRd ?? inferredRd;
  return {
    entryKey: entry.key,
    buildId: build.id,
    source: entry.source,
    name: entry.name || build.name || 'Untitled build',
    hasCreatures,
    partySize,
    missingPlanItems: missing,
    errors,
    warnings,
    fingerprint: buildContentFingerprint(build),
    specId,
    specName,
    originRecord,
    hasSharedOrigin: !!originRecord,
    testedRd: typeof contextRd === 'number' && Number.isFinite(contextRd) ? contextRd : null,
    stage: originRecord?.stage ?? null,
    stageLabel: originRecord?.stageLabel?.trim() || null,
    tags,
    experimental: originRecord?.experimental === true,
    author: originRecord?.author?.trim() || originRecord?.credit?.trim() || null,
    revision: typeof originRecord?.publishedRevision === 'number' ? originRecord.publishedRevision : null,
    ascensionAllSpecs: build.ascensionAllSpecs === true,
    families: [...families].sort((a, b) => a.localeCompare(b)),
    races: [...races].sort((a, b) => a.localeCompare(b)),
    creatureNames,
    buildContext,
    testedRdInferred: inferredRd != null,
  };
}

// ---------------------------------------------------------------------------
// Current-scenario classification
// ---------------------------------------------------------------------------

export interface CurrentScenarioClassification {
  simulatable: boolean;
  /** Effective scenario family when simulatable. */
  effectiveKind: 'dummy' | 'enemy-attack' | 'library' | 'custom' | 'fallback' | 'legacy';
  /** Identity used for distinctness/dedupe against dummy / enemy-attack / library picks. */
  identity: string | null;
  libraryId: string | null;
  reason: string;
  resolved: ResolvedScenario;
}

/** True when options are the deterministic enemy-attack benchmark encounter (custom + benchmark label). */
export function isEnemyAttackBenchmarkOptions(options: SimOptions | null | undefined): boolean {
  if (!options || options.scenario !== 'custom') return false;
  return (options.encounter?.label ?? '').trim() === ENEMY_BENCHMARK_LABEL;
}

/** Local stage → guide phase mapping (kept here so Compare does not depend on guide.ts). */
export function compareStagePhase(stage: string | null | undefined): 'story' | 'poststory' | 'gate' | 'guilds' | null {
  switch (stage) {
    case 'story': return 'story';
    case 'post-story': return 'poststory';
    case 'gotg': return 'gate';
    case 'guilds': return 'guilds';
    default: return null;
  }
}

export function classifyCurrentScenario(options: SimOptions, data: AppData, index: DataIndexes): CurrentScenarioClassification {
  const resolved = resolveSimScenario(options, data, index);
  if (isEnemyAttackBenchmarkOptions(options)) {
    return {
      simulatable: true,
      effectiveKind: 'enemy-attack',
      identity: 'enemy-attack',
      libraryId: null,
      reason: 'Current settings use the deterministic Enemy attack benchmark encounter.',
      resolved,
    };
  }
  if (options.scenario === 'custom') {
    if (resolved.kind === 'custom' && resolved.waves.length > 0) {
      const waves = resolved.waves.length;
      const enemies = resolved.waves.reduce((n, w) => n + w.length, 0);
      return {
        simulatable: true,
        effectiveKind: 'custom',
        identity: 'custom',
        libraryId: null,
        reason: `Current settings use a custom encounter (${waves} wave${waves === 1 ? '' : 's'} / ${enemies} enem${enemies === 1 ? 'y' : 'ies'}${options.encounter?.label ? `, “${options.encounter.label}”` : ''}).`,
        resolved,
      };
    }
    return {
      simulatable: false,
      effectiveKind: 'fallback',
      identity: null,
      libraryId: null,
      reason: resolved.warnings[0] ?? 'Current custom encounter has no usable enemies.',
      resolved,
    };
  }
  if (options.scenario === 'realm' || options.scenario === 'boss') {
    return {
      simulatable: false,
      effectiveKind: 'legacy',
      identity: null,
      libraryId: null,
      reason: 'Legacy synthetic presets are not auto-included as compare scenarios.',
      resolved,
    };
  }
  if (options.scenario === 'library') {
    const id = typeof options.scenarioId === 'string' ? options.scenarioId.trim() : '';
    const def = findCompareScenarioDef(data, index, id);
    if (!def) {
      return {
        simulatable: false,
        effectiveKind: 'fallback',
        identity: null,
        libraryId: null,
        reason: resolved.warnings[0] ?? `Scenario “${id || '(none)'}” is not in the scenario library.`,
        resolved,
      };
    }
    if (!scenarioDefIsSimulatable(def)) {
      return {
        simulatable: false,
        effectiveKind: 'fallback',
        identity: null,
        libraryId: def.id,
        reason: `Scenario “${def.name}” is profile-only and cannot be simulated.`,
        resolved,
      };
    }
    return {
      simulatable: true,
      effectiveKind: 'library',
      identity: `library:${def.id}`,
      libraryId: def.id,
      reason: `Current settings use library scenario “${def.name}” (${describeScenario(resolved).detail}).`,
      resolved,
    };
  }
  // Dummy is always the first auto pick, so the current dummy scenario is not "distinct".
  return {
    simulatable: false,
    effectiveKind: 'dummy',
    identity: 'dummy',
    libraryId: null,
    reason: 'Current settings use the Training Dummy (already included).',
    resolved,
  };
}

// ---------------------------------------------------------------------------
// Auto-pick suggestions
// ---------------------------------------------------------------------------

export interface CompareScenarioSuggestionPick {
  spec: CompareScenarioPickSpec;
  key: string;
  reasons: string[];
  auto: boolean;
}

export interface CompareScenarioSuggestion {
  mode: 'auto';
  picks: CompareScenarioSuggestionPick[];
  notes: string[];
  gateDifficulty: number;
  targetPicks: number;
  maxPicks: number;
}

export interface SuggestCompareScenariosArgs {
  signals: CompareBuildSignal[];
  baseOptions: SimOptions;
  data: AppData;
  index: DataIndexes;
  maxPicks?: number;
  targetPicks?: number;
  gateDifficulty?: number;
  /** True for links / Save & Compare: include a distinct current scenario FIRST. */
  currentFirst?: boolean;
  /** Optional explicit build context; when present the context-aware picker chooses the library pick. */
  context?: BuildContextInput;
  /** Optional party acquisition depth fallback when no tested RD signal exists (real nearest realm pack). */
  fallbackRd?: number | null;
  /** v4.2 real-default mode: omit the Training Dummy baseline when a real library scenario pick exists. */
  omitDummy?: boolean;
}

interface GateTriggerInfo {
  triggers: string[];
  ascensionHint: boolean;
}

function detectGateTriggers(signals: CompareBuildSignal[]): GateTriggerInfo {
  const triggers: string[] = [];
  const push = (text: string) => { if (text && !triggers.includes(text)) triggers.push(text); };
  let ascensionHint = false;
  let maxRd: number | null = null;
  let maxRdLabel = '';
  for (const s of signals) {
    if (s.testedRd != null && s.testedRdInferred !== true && (maxRd == null || s.testedRd > maxRd)) {
      maxRd = s.testedRd;
      maxRdLabel = s.name;
    }
    const phase = compareStagePhase(s.stage);
    if (phase === 'gate') push(`stage hint Gate of the Gods${s.stageLabel ? ` (“${s.stageLabel}”)` : ''}`);
    if (phase === 'guilds') push(`stage hint Guilds${s.stageLabel ? ` (“${s.stageLabel}”)` : ''}`);
    if (s.ascensionAllSpecs) {
      ascensionHint = true;
      push('ascension build');
    }
    if (s.tags.includes('ascension')) {
      ascensionHint = true;
      push('tag “ascension”');
    }
    if (s.tags.includes('boss-killer')) push('tag “boss-killer”');
    if (s.tags.includes('endgame')) push('tag “endgame”');
  }
  if (maxRd != null && maxRd >= 240) {
    push(`tested RD ${maxRd}${maxRdLabel ? ` (${maxRdLabel})` : ''} (≥ 240)`);
  }
  return { triggers, ascensionHint };
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 64;
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function majoritySharedLabel(signals: CompareBuildSignal[], field: 'races' | 'families'): { value: string; count: number; total: number } | null {
  const nonEmpty = signals.filter((s) => s.hasCreatures);
  if (nonEmpty.length === 0) return null;
  const counts = new Map<string, number>();
  for (const s of nonEmpty) {
    for (const value of s[field]) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const candidates = [...counts.entries()]
    .filter(([, count]) => count >= 2 && count * 2 >= nonEmpty.length)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (candidates.length === 0) return null;
  return { value: candidates[0][0], count: candidates[0][1], total: nonEmpty.length };
}

function findMasterDef(defs: ScenarioDef[], race: string): ScenarioDef | null {
  const slug = slugifyRace(race);
  const wantedTag = `race:${slug}`;
  const candidates = defs.filter((d) => d.category === 'master'
    && (d.id === `master:${slug}` || (d.tags ?? []).some((t) => t.toLowerCase() === wantedTag))
    && scenarioDefIsSimulatable(d));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (a.id === `master:${slug}` ? -1 : 0) - (b.id === `master:${slug}` ? -1 : 0) || a.id.localeCompare(b.id));
  return candidates[0];
}

function findFamilyStackDef(defs: ScenarioDef[], familyOrRace: string): ScenarioDef | null {
  const slug = slugifyRace(familyOrRace);
  const wantedTag = `race:${slug}`;
  const candidates = defs.filter((d) => isFamilyStackDef(d)
    && (d.id === `realm:family:${slug}` || (d.tags ?? []).some((t) => t.toLowerCase() === wantedTag))
    && scenarioDefIsSimulatable(d));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.id.localeCompare(b.id));
  return candidates[0];
}

function sharedFamilyStackCandidate(signals: CompareBuildSignal[], defs: ScenarioDef[]): { def: ScenarioDef; label: string; count: number; total: number } | null {
  const nonEmpty = signals.filter((s) => s.hasCreatures);
  if (nonEmpty.length === 0) return null;
  const seen = new Set<string>();
  const labels: { label: string; count: number }[] = [];
  for (const s of nonEmpty) {
    for (const value of [...s.races, ...s.families]) {
      const key = value.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const count = nonEmpty.filter((sig) => [...sig.races, ...sig.families].some((v) => v.trim().toLowerCase() === key)).length;
      labels.push({ label: value, count });
    }
  }
  labels.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  for (const entry of labels) {
    if (entry.count < 2 || entry.count * 2 < nonEmpty.length) continue;
    const def = findFamilyStackDef(defs, entry.label);
    if (def) return { def, label: entry.label, count: entry.count, total: nonEmpty.length };
  }
  return null;
}

function realmPacks(defs: ScenarioDef[]): ScenarioDef[] {
  return defs.filter((d) => defIsRealmPack(d) && scenarioDefIsSimulatable(d) && typeof d.realmDepth === 'number' && Number.isFinite(d.realmDepth));
}

/** Nearest realm pack to target RD, preferring packs at or below the target RD; deterministic tie-break by id. */
export function pickNearestRealmPack(
  defs: ScenarioDef[],
  targetRd: number,
  excludeIds: Iterable<string> = [],
): ScenarioDef | null {
  const excluded = new Set<string>(excludeIds);
  const all = realmPacks(defs).filter((d) => !excluded.has(d.id));
  if (all.length === 0) return null;
  const below = all.filter((d) => (d.realmDepth ?? 0) <= targetRd);
  const pool = below.length > 0 ? below : all;
  pool.sort((a, b) => {
    const da = Math.abs((a.realmDepth ?? 0) - targetRd);
    const db = Math.abs((b.realmDepth ?? 0) - targetRd);
    if (da !== db) return da - db;
    // Prefer the higher depth (closest from below) when equidistant.
    const rdDiff = (b.realmDepth ?? 0) - (a.realmDepth ?? 0);
    if (rdDiff !== 0) return rdDiff;
    return a.id.localeCompare(b.id);
  });
  return pool[0] ?? null;
}

function defaultMidgamePack(defs: ScenarioDef[]): ScenarioDef | null {
  const direct = defs.find((d) => d.id === DEFAULT_MIDGAME_PACK_ID && scenarioDefIsSimulatable(d));
  if (direct) return direct;
  return pickNearestRealmPack(defs, 64);
}

function resolveGateDef(defs: ScenarioDef[], difficulty: number): ScenarioDef | null {
  const id = gatePickId(difficulty);
  const direct = defs.find((d) => d.id === id && scenarioDefIsSimulatable(d));
  if (direct) return direct;
  const candidates = defs
    .filter((d) => d.category === 'gate' && scenarioDefIsSimulatable(d) && (d.difficulty ?? DEFAULT_GATE_DIFFICULTY) === difficulty)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (candidates.length > 0) return candidates[0];
  // Fallback: any Gate proxy with the closest difficulty.
  const anyGate = defs
    .filter((d) => d.category === 'gate' && scenarioDefIsSimulatable(d))
    .sort((a, b) => Math.abs((a.difficulty ?? 1) - difficulty) - Math.abs((b.difficulty ?? 1) - difficulty) || a.id.localeCompare(b.id));
  return anyGate[0] ?? null;
}

function gateModifierPct(data: AppData): number | null {
  const defs = getCompareScenarioLibrary(data);
  const metaPct = data?.scenarios?.meta?.gateModifiers?.indirectDamageReductionPct;
  if (typeof metaPct === 'number' && Number.isFinite(metaPct)) return metaPct;
  for (const def of defs) {
    const pct = def.gateModifiers?.indirectDamageReductionPct;
    if (typeof pct === 'number' && Number.isFinite(pct)) return pct;
  }
  return null;
}

export function suggestCompareScenarios(args: SuggestCompareScenariosArgs): CompareScenarioSuggestion {
  const {
    signals, baseOptions, data, index,
  } = args;
  const maxPicks = Math.max(1, Math.min(COMPARE_MAX_SCENARIO_PICKS, Math.floor(args.maxPicks ?? COMPARE_MAX_SCENARIO_PICKS)));
  const targetPicks = Math.max(1, Math.min(maxPicks, Math.floor(args.targetPicks ?? COMPARE_TARGET_SCENARIO_PICKS)));
  const gateDifficulty = clampGateDifficulty(args.gateDifficulty ?? DEFAULT_GATE_DIFFICULTY);
  const currentFirst = args.currentFirst === true;
  const fallbackRd = typeof args.fallbackRd === 'number' && Number.isFinite(args.fallbackRd) && args.fallbackRd > 0
    ? Math.round(args.fallbackRd)
    : null;
  const defs = getCompareScenarioLibrary(data);
  const notes: string[] = [];
  const picks: CompareScenarioSuggestionPick[] = [];
  const identities = new Set<string>();

  const add = (spec: CompareScenarioPickSpec, reasons: string[], identity?: string): boolean => {
    const key = pickKeyOf(spec);
    const id = identity ?? key;
    if (identities.has(id)) return false;
    if (picks.length >= maxPicks) return false;
    identities.add(id);
    picks.push({ spec, key, reasons: reasons.filter(Boolean), auto: true });
    return true;
  };

  const currentClass = classifyCurrentScenario(baseOptions, data, index);
  const testedRds = signals.map((s) => s.testedRd).filter((rd): rd is number => typeof rd === 'number' && Number.isFinite(rd));

  // --- Library pick 3 ------------------------------------------------------
  let libraryPick: CompareScenarioSuggestionPick | null = null;
  let libraryIdentity: string | null = null;
  const gateTriggers = detectGateTriggers(signals);
  const hasLibraryData = defs.length > 0;

  if (!hasLibraryData) {
    notes.push('Scenario library data is missing from this snapshot — using Dummy and Enemy attack benchmarks only.');
  } else {
    let chosen: { def: ScenarioDef; reasons: string[] } | null = null;

    // Context-aware picker (explicit Build Context only; legacy behavior stays intact when absent).
    if (args.context) {
      const ctxPick = pickContextScenarios({
        data,
        index,
        context: args.context,
        baseOptions,
        gateDifficulty,
        limit: 1,
      });
      if (ctxPick) {
        chosen = {
          def: ctxPick.primary.def,
          reasons: [
            ...ctxPick.primary.why,
            ...ctxPick.primary.change.slice(0, 1),
          ],
        };
      }
    }

    if (!chosen && gateTriggers.triggers.length > 0) {
      const gateDef = resolveGateDef(defs, gateDifficulty);
      if (gateDef) {
        const diff = clampGateDifficulty(gateDef.difficulty ?? gateDifficulty);
        const allyLevel = gateDef.allyLevel ?? GATE_ALLY_LEVEL;
        const enemyLevel = gateDef.enemyLevel ?? gateEnemyLevel(diff);
        const pct = gateDef.gateModifiers?.indirectDamageReductionPct ?? gateModifierPct(data);
        const drText = pct != null ? `${pct}% indirect DR` : 'documented indirect DR';
        const traitText = gateDef.traitName ? `, challenge trait ${gateDef.traitName}` : '';
        const reasons = [
          `Triggered by ${gateTriggers.triggers.join(', ')} → Gate of the Gods proxy (${drText}${traitText}; fixed Ally Lv ${allyLevel} vs Enemy Lv ${enemyLevel}).`,
          'Gate proxy template — enemy stats are approximations; documented trait/modifiers are modeled.',
        ];
        if (gateTriggers.ascensionHint && diff < 10) {
          reasons.push(`Ascension builds normally face Gate D10 (Enemy Lv ${gateEnemyLevel(10)}); this auto pick uses D${diff}.`);
        }
        chosen = { def: gateDef, reasons };
      }
    }

    if (!chosen) {
      const nonEmpty = signals.filter((s) => s.hasCreatures);
      const majorityRace = majoritySharedLabel(signals, 'races');
      if (majorityRace) {
        const masterDef = findMasterDef(defs, majorityRace.value);
        if (masterDef) {
          chosen = {
            def: masterDef,
            reasons: [
              `Shared race “${majorityRace.value}” appears in ${majorityRace.count} of ${nonEmpty.length} non-empty builds → Rodian Master scenario (${masterDef.name}; data-backed race benchmark).`,
            ],
          };
        }
      }
      if (!chosen) {
        const familyCandidate = sharedFamilyStackCandidate(signals, defs);
        if (familyCandidate) {
          chosen = {
            def: familyCandidate.def,
            reasons: [
              `Shared family/race “${familyCandidate.label}” appears in ${familyCandidate.count} of ${familyCandidate.total} non-empty builds → family six-stack scenario (${familyCandidate.def.name}; derived roster).`,
            ],
          };
        }
      }
      if (!chosen) {
        if (testedRds.length === 0) {
          const partyPack = fallbackRd != null ? pickNearestRealmPack(defs, fallbackRd) : null;
          const pack = partyPack ?? defaultMidgamePack(defs);
          if (pack) {
            chosen = {
              def: pack,
              reasons: [
                partyPack
                  ? `Nearest real realm pack to party acquisition RD ${fallbackRd} → ${pack.name} (RD ${pack.realmDepth ?? '—'}; real scenario library content).`
                  : `${DEFAULT_MIDGAME_PACK_LABEL} → ${pack.name} (RD ${pack.realmDepth ?? 64}; representative pack, roster metadata only).`,
              ],
            };
          }
        } else {
          const median = medianOf(testedRds);
          const pack = pickNearestRealmPack(defs, median);
          if (pack) {
            const uniqueRds = [...new Set(testedRds)].sort((a, b) => a - b);
            chosen = {
              def: pack,
              reasons: [
                `Nearest realm pack to median tested RD ${median} (tested RD ${uniqueRds.join(', ')}) → ${pack.name} (RD ${pack.realmDepth ?? '—'}; representative pack, roster metadata only).`,
              ],
            };
          }
        }
      }
    }

    if (chosen) {
      const spec: CompareScenarioPickSpec = { kind: 'library', id: chosen.def.id };
      libraryIdentity = `library:${chosen.def.id}`;
      libraryPick = { spec, key: pickKeyOf(spec), reasons: chosen.reasons, auto: true };
    } else {
      notes.push('No suitable library benchmark scenario was found in this snapshot — using Dummy and Enemy attack benchmarks only.');
    }
  }

  // --- Mandatory picks (+ current first for links / Save & Compare) --------
  const currentReason = (prefix: string) => `${prefix}${currentClass.reason}`;
  const currentUsable = currentClass.simulatable && currentClass.identity != null;

  if (currentFirst && currentUsable) {
    add(
      { kind: 'current' },
      [
        currentReason('Included first from this link / Save & Compare — '),
        ...(currentClass.effectiveKind === 'enemy-attack'
          ? ['Represents the Enemy attack benchmark scenario (already included, not duplicated).']
          : currentClass.effectiveKind === 'library'
            ? ['Uses the link snapshot options as-is; library picks otherwise ignore base enemy level overrides.']
            : ['Uses the link/base custom encounter options as-is.']),
      ],
      currentClass.identity ?? undefined,
    );
  }
  if (!args.omitDummy || !libraryPick) {
    add({ kind: 'dummy' }, ['Included baseline — no enemy turns; measures raw damage, kill speed, consistency and party Speed.']);
  }
  add({ kind: 'enemy-attack' }, ['Always included benchmark — deterministic real-creature enemies that act and attack/cast; tests survival, control and clear reliability.']);
  if (libraryPick) {
    if (currentFirst && currentUsable && currentClass.identity === libraryIdentity) {
      const matchedDef = libraryPick.spec.kind === 'library' ? findCompareScenarioDef(data, index, libraryPick.spec.id) : null;
      notes.push(`Auto library pick “${matchedDef?.name ?? (libraryPick.spec.kind === 'library' ? libraryPick.spec.id : '')}” matches the current link scenario; included once as the current scenario.`);
    } else if (!add(libraryPick.spec, libraryPick.reasons, libraryIdentity ?? undefined)) {
      // Library pick did not fit under a reduced custom max pick cap.
    }
  }

  // --- Optional 4th pick ---------------------------------------------------
  if (picks.length < maxPicks) {
    const nonEmpty = signals.filter((s) => s.hasCreatures);
    let addedFourth = false;
    // 1) current scenario when simulatable and distinct (not already present).
    if (currentUsable && currentClass.identity && !identities.has(currentClass.identity)) {
      addedFourth = add({ kind: 'current' }, [currentReason('Current scenario from settings — ')]);
    }
    if (!addedFourth && currentUsable && currentClass.identity && identities.has(currentClass.identity) && !currentFirst) {
      notes.push(`Current scenario already covered by auto picks: ${currentClass.reason}`);
    }
    // 2) shared family scenario when not already third pick.
    if (!addedFourth) {
      const familyCandidate = sharedFamilyStackCandidate(signals, defs);
      if (familyCandidate && !identities.has(`library:${familyCandidate.def.id}`)) {
        addedFourth = add(
          { kind: 'library', id: familyCandidate.def.id },
          [`Shared family/race “${familyCandidate.label}” appears in ${familyCandidate.count} of ${familyCandidate.total} non-empty builds → adds family six-stack scenario (${familyCandidate.def.name}; derived roster).`],
          `library:${familyCandidate.def.id}`,
        );
      }
    }
    // 3) mixed RD band (spread > 100) other pack.
    if (!addedFourth && testedRds.length > 0) {
      const minRd = Math.min(...testedRds);
      const maxRd = Math.max(...testedRds);
      if (maxRd - minRd > 100) {
        const usedLibIds = new Set<string>(
          picks.flatMap((p) => (p.spec.kind === 'library' ? [p.spec.id] : [])),
        );
        const lowPack = pickNearestRealmPack(defs, minRd, usedLibIds);
        const highPack = pickNearestRealmPack(defs, maxRd, usedLibIds);
        const pick3Spec = picks.find((p) => p.spec.kind === 'library')?.spec ?? null;
        const pick3Def = pick3Spec && pick3Spec.kind === 'library' ? defs.find((d) => d.id === pick3Spec.id) ?? null : null;
        const pick3Rd = pick3Def?.realmDepth ?? null;
        let mixed: ScenarioDef | null = null;
        const candidates = [lowPack, highPack].filter((d): d is ScenarioDef => !!d);
        if (candidates.length > 0) {
          candidates.sort((a, b) => {
            const distA = pick3Rd != null ? Math.abs((a.realmDepth ?? 0) - pick3Rd) : 0;
            const distB = pick3Rd != null ? Math.abs((b.realmDepth ?? 0) - pick3Rd) : 0;
            if (distA !== distB) return distB - distA;
            const la = lowPack?.id === a.id ? 0 : 1;
            const lb = lowPack?.id === b.id ? 0 : 1;
            return la - lb || a.id.localeCompare(b.id);
          });
          mixed = candidates[0];
        }
        if (mixed) {
          addedFourth = add(
            { kind: 'library', id: mixed.id },
            [`Mixed tested RD band ${minRd}–${maxRd} (spread ${maxRd - minRd}) → adds ${mixed.name} (RD ${mixed.realmDepth ?? '—'}) for a second band.`],
            `library:${mixed.id}`,
          );
        }
      }
    }
  }

  return {
    mode: 'auto',
    picks,
    notes,
    gateDifficulty,
    targetPicks,
    maxPicks,
  };
}

export function createAutoScenarioPlan(args: SuggestCompareScenariosArgs): CompareScenarioPlan {
  const suggestion = suggestCompareScenarios(args);
  return {
    version: COMPARE_SCENARIO_SET_VERSION,
    mode: 'auto',
    picks: suggestion.picks.map((p) => p.spec),
    gateDifficulty: suggestion.gateDifficulty,
  };
}

// ---------------------------------------------------------------------------
// Resolve plan → concrete options / labels / warnings / reasons
// ---------------------------------------------------------------------------

export interface ResolvedCompareScenarioPick {
  spec: CompareScenarioPickSpec;
  /** Pick key (`dummy`, `enemy-attack`, `library:<id>`, `current`). */
  key: string;
  effectiveKind: 'dummy' | 'enemy-attack' | 'library' | 'custom';
  isCurrent: boolean;
  isAuto: boolean;
  options: SimOptions;
  resolved: ResolvedScenario;
  summary: ScenarioSummary;
  label: string;
  detail: string;
  profile: CompareMetricProfile;
  typeLabel: CompareScenarioTypeLabel;
  badges: string[];
  reasons: string[];
  warnings: string[];
  caveats: string[];
  isProxy: boolean;
  libraryDef: ScenarioDef | null;
  actorSummary: string;
}

export interface ResolvedCompareScenarioPlan {
  mode: 'auto' | 'custom';
  gateDifficulty: number;
  picks: ResolvedCompareScenarioPick[];
  diagnostics: CompareScenarioDiagnostic[];
  notes: string[];
  suggestion: CompareScenarioSuggestion | null;
}

export interface ResolveCompareScenarioPlanArgs {
  plan: CompareScenarioPlan | null | undefined;
  baseOptions: SimOptions;
  data: AppData;
  index: DataIndexes;
  signals?: CompareBuildSignal[];
  currentFirst?: boolean;
  maxPicks?: number;
  /** Optional party acquisition depth fallback for auto library pick when no tested RD exists. */
  fallbackRd?: number | null;
  /** v4.2 real-default mode: omit the Training Dummy baseline when a real library scenario pick exists. */
  omitDummy?: boolean;
}

function cloneOptions(options: SimOptions): SimOptions {
  try {
    return JSON.parse(JSON.stringify(options)) as SimOptions;
  } catch {
    return { ...options };
  }
}

function cloneBaseOptions(base: SimOptions): SimOptions {
  const clone = cloneOptions(base);
  delete clone.lightweight;
  return clone;
}

const enemyBenchmarkCache = new WeakMap<object, EnemyBenchmarkDefinition>();

function enemyBenchmarkFor(data: AppData, index: DataIndexes): EnemyBenchmarkDefinition {
  let cached = enemyBenchmarkCache.get(index as object);
  if (!cached) {
    cached = selectEnemyAttackBenchmark(data, index);
    enemyBenchmarkCache.set(index as object, cached);
  }
  return cached;
}

/** Concrete SimOptions for an auto/library pick (documented levels, ignores base enemyLevel override). */
export function buildOptionsForLibraryPick(baseOptions: SimOptions, def: ScenarioDef): SimOptions {
  const opts = cloneBaseOptions(baseOptions);
  opts.scenario = 'library';
  opts.scenarioId = def.id;
  opts.enemyLevel = null;
  opts.encounter = null;
  if (typeof def.realmDepth === 'number' && Number.isFinite(def.realmDepth)) opts.realmDepth = Math.max(1, Math.min(99999, Math.round(def.realmDepth)));
  if (def.allyLevel != null && Number.isFinite(def.allyLevel)) opts.level = Math.max(1, Math.min(100000, Math.round(def.allyLevel)));
  return opts;
}

function buildScenarioCaveats(
  def: ScenarioDef | null,
  resolved: ResolvedScenario,
  data: AppData,
  effectiveKind: ResolvedCompareScenarioPick['effectiveKind'],
): string[] {
  const out: string[] = [];
  const add = (text: string) => { if (text && !out.includes(text)) out.push(text); };
  if (resolved.kind === 'fallback-dummy') {
    add(resolved.warnings[0] ?? 'Scenario fell back to the training dummy.');
    return out;
  }
  if (resolved.category === 'gate') {
    const pct = def?.gateModifiers?.indirectDamageReductionPct ?? gateModifierPct(data);
    const diff = resolved.gateDifficulty ?? def?.difficulty ?? resolved.scenarioDef?.difficulty ?? DEFAULT_GATE_DIFFICULTY;
    const bits = [
      `Gate D${clampGateDifficulty(diff)} proxy`,
      pct != null ? `${pct}% indirect DR applied to all enemies` : 'documented indirect DR',
      `fixed Ally Lv ${resolved.allyLevel} vs Enemy Lv ${resolved.enemyLevel}`,
    ];
    add(`${bits.join(' · ')} — enemy numbers are approximations; use a D10 Gate scenario for ascension-level testing.`);
    return out;
  }
  if (resolved.statsPolicy === 'proxy') {
    if (def?.proxyKind === 'realm-rd-band-pack') add('Labeled proxy depth pack — real creatures in a synthetic roster filling RD 100-239 coverage; not an exact encounter.');
    else if (def?.proxyKind === 'nether-boss-template') add('Labeled proxy Nether Boss template — real creatures in a synthetic class/race roster; boss numbers are approximations.');
    else if (def?.proxyKind === 'false-god-template') add('Labeled proxy False God template — real creatures mapped to six documented body parts; numbers are approximations.');
    else add('Proxy enemy stats — enemy numbers are approximations.');
  }
  else if (resolved.statsPolicy === 'mixed') add('Mixed data-backed and proxy enemy stats — proxy enemies are approximations.');
  if (def && isFamilyStackDef(def)) add('Family six-stack is a deterministic derived roster sample, not an exact encounter table.');
  if (def && def.category === 'realm' && def.packPoolKind) add('Representative realm pack — roster sample, not an exact game encounter.');
  if (effectiveKind === 'enemy-attack') add('Deterministic benchmark encounter built from real creatures — not a literal in-game pack; enemies act and attack/cast.');
  if (effectiveKind === 'custom') add('Custom encounter from the current simulator settings.');
  return out;
}

function genericReasonsForPick(
  spec: CompareScenarioPickSpec,
  def: ScenarioDef | null,
  resolved: ResolvedScenario,
  currentClass: CurrentScenarioClassification | null,
  data: AppData,
): string[] {
  if (spec.kind === 'dummy') return ['Baseline benchmark — no enemy turns; measures raw damage, kill speed, consistency and party Speed.'];
  if (spec.kind === 'enemy-attack') return ['Deterministic real-creature enemy benchmark — tests survival, control and clear reliability.'];
  if (spec.kind === 'current') {
    if (currentClass) return [`Current simulator scenario from settings — ${currentClass.reason}`];
    return ['Current simulator scenario from settings.'];
  }
  if (!def) return ['Library scenario.'];
  if (def.category === 'gate') {
    const pct = def.gateModifiers?.indirectDamageReductionPct ?? gateModifierPct(data);
    const diff = resolved.gateDifficulty ?? clampGateDifficulty(def.difficulty ?? DEFAULT_GATE_DIFFICULTY);
    return [`Gate of the Gods proxy (D${diff}: fixed Ally Lv ${resolved.allyLevel} vs Enemy Lv ${resolved.enemyLevel}${pct != null ? `, ${pct}% indirect DR` : ''}).`];
  }
  if (def.category === 'master') return [`Rodian Master race benchmark (${def.name}; data-backed template).`];
  if (isFamilyStackDef(def)) return [`Family six-stack scenario (${def.name}; derived roster sample).`];
  if (defIsRealmPack(def)) return [`Realm representative pack at RD ${def.realmDepth ?? '—'} (${def.name}).`];
  return [
    `${categoryLabel(def)} scenario (${def.name})${def.realmDepth != null ? ` · RD ${def.realmDepth}` : ''}${resolved.statsPolicy ? ` · ${resolved.statsPolicy} stats` : ''}.`,
  ];
}

function resolvePickWithIdentity(args: {
  spec: CompareScenarioPickSpec;
  baseOptions: SimOptions;
  data: AppData;
  index: DataIndexes;
  reasons: string[];
  isAuto: boolean;
  currentClass: CurrentScenarioClassification | null;
}): { pick: ResolvedCompareScenarioPick | null; identity: string | null; diagnostic: CompareScenarioDiagnostic | null } {
  const { spec, baseOptions, data, index } = args;
  const key = pickKeyOf(spec);
  if (spec.kind === 'dummy') {
    const options = buildDummyBenchmarkOptions(baseOptions);
    const resolved = resolveSimScenario(options, data, index);
    const summary = describeScenario(resolved);
    return {
      identity: 'dummy',
      diagnostic: null,
      pick: {
        spec, key, effectiveKind: 'dummy', isCurrent: false, isAuto: args.isAuto,
        options, resolved, summary, label: summary.label, detail: summary.detail,
        profile: 'dummy', typeLabel: 'Dummy', badges: summary.badges,
        reasons: args.reasons.length ? args.reasons : genericReasonsForPick(spec, null, resolved, null, data),
        warnings: [...resolved.warnings],
        caveats: buildScenarioCaveats(null, resolved, data, 'dummy'),
        isProxy: false, libraryDef: null,
        actorSummary: `Ally Lv ${resolved.allyLevel} · no enemy turns`,
      },
    };
  }
  if (spec.kind === 'enemy-attack') {
    const definition = enemyBenchmarkFor(data, index);
    const options = buildEnemyBenchmarkOptions(baseOptions, definition);
    delete options.lightweight;
    const resolved = resolveSimScenario(options, data, index);
    const summary = describeScenario(resolved);
    return {
      identity: 'enemy-attack',
      diagnostic: null,
      pick: {
        spec, key, effectiveKind: 'enemy-attack', isCurrent: false, isAuto: args.isAuto,
        options, resolved, summary, label: summary.label, detail: summary.detail,
        profile: 'enemy-attack', typeLabel: 'Enemy attack', badges: summary.badges,
        reasons: args.reasons.length ? args.reasons : genericReasonsForPick(spec, null, resolved, null, data),
        warnings: [...resolved.warnings],
        caveats: buildScenarioCaveats(null, resolved, data, 'enemy-attack'),
        isProxy: false, libraryDef: null,
        actorSummary: `Ally Lv ${resolved.allyLevel} vs Enemy Lv ${resolved.enemyLevel} · ${resolved.waves.reduce((n, w) => n + w.length, 0)} real enemies`,
      },
    };
  }
  if (spec.kind === 'library') {
    const def = findCompareScenarioDef(data, index, spec.id);
    if (!def) {
      return {
        pick: null, identity: null,
        diagnostic: { key, reason: 'unavailable', message: `Scenario “${spec.id}” is not in this snapshot's scenario library; skipped.` },
      };
    }
    if (!scenarioDefIsSimulatable(def)) {
      return {
        pick: null, identity: null,
        diagnostic: {
          key,
          reason: def.statsPolicy === 'profile-only' ? 'profileOnly' : 'unavailable',
          message: def.statsPolicy === 'profile-only'
            ? `Scenario “${def.name}” is profile-only and cannot be simulated; skipped.`
            : `Scenario “${def.name}” has no modeled enemy waves and cannot be simulated; skipped.`,
        },
      };
    }
    const options = buildOptionsForLibraryPick(baseOptions, def);
    const resolved = resolveSimScenario(options, data, index);
    const summary = describeScenario(resolved);
    const profile: CompareMetricProfile = resolved.objective === 'clear' ? 'clear' : 'dummy';
    return {
      identity: `library:${def.id}`,
      diagnostic: null,
      pick: {
        spec, key, effectiveKind: 'library', isCurrent: false, isAuto: args.isAuto,
        options, resolved, summary, label: summary.label, detail: summary.detail,
        profile, typeLabel: typeLabelForScenarioDef(def), badges: summary.badges,
        reasons: args.reasons.length ? args.reasons : genericReasonsForPick(spec, def, resolved, null, data),
        warnings: [...resolved.warnings],
        caveats: buildScenarioCaveats(def, resolved, data, 'library'),
        isProxy: def.statsPolicy === 'proxy' || (def.category === 'gate'),
        libraryDef: def,
        actorSummary: `Ally Lv ${resolved.allyLevel} vs Enemy Lv ${resolved.enemyLevel}${resolved.scenarioDef?.category === 'gate' || def.category === 'gate' ? ` · Gate D${clampGateDifficulty(resolved.gateDifficulty ?? def.difficulty ?? DEFAULT_GATE_DIFFICULTY)}` : ''}${typeof def.realmDepth === 'number' ? ` · RD ${def.realmDepth}` : ''}`,
      },
    };
  }
  // current
  const currentClass = args.currentClass ?? classifyCurrentScenario(baseOptions, data, index);
  if (!currentClass.simulatable || !currentClass.identity) {
    return {
      pick: null, identity: null,
      diagnostic: {
        key,
        reason: 'currentUnavailable',
        message: `Current simulator scenario cannot be included as a distinct compare scenario — ${currentClass.reason}`,
      },
    };
  }
  const options = cloneBaseOptions(baseOptions);
  const primaryResolved = currentClass.resolved;
  const summary = describeScenario(primaryResolved);
  const def = currentClass.libraryId ? findCompareScenarioDef(data, index, currentClass.libraryId) : null;
  const effectiveKind: ResolvedCompareScenarioPick['effectiveKind'] = currentClass.effectiveKind === 'enemy-attack'
    ? 'enemy-attack'
    : currentClass.effectiveKind === 'library'
      ? 'library'
      : 'custom';
  const profile: CompareMetricProfile = effectiveKind === 'enemy-attack'
    ? 'enemy-attack'
    : effectiveKind === 'library' && primaryResolved.objective === 'clear'
      ? 'clear'
      : effectiveKind === 'custom' && primaryResolved.objective === 'clear'
        ? 'clear'
        : 'dummy';
  return {
    identity: currentClass.identity,
    diagnostic: null,
    pick: {
      spec, key, effectiveKind, isCurrent: true, isAuto: args.isAuto,
      options, resolved: primaryResolved, summary, label: summary.label, detail: summary.detail,
      profile,
      typeLabel: effectiveKind === 'enemy-attack'
        ? 'Enemy attack'
        : effectiveKind === 'custom'
          ? 'Custom encounter'
          : typeLabelForScenarioDef(def),
      badges: summary.badges,
      reasons: args.reasons.length ? args.reasons : genericReasonsForPick(spec, def, primaryResolved, currentClass, data),
      warnings: [...primaryResolved.warnings],
      caveats: buildScenarioCaveats(def, primaryResolved, data, effectiveKind),
      isProxy: !!def && (def.statsPolicy === 'proxy' || def.category === 'gate'),
      libraryDef: def,
      actorSummary: `Ally Lv ${primaryResolved.allyLevel} vs Enemy Lv ${primaryResolved.enemyLevel}${def && typeof def.realmDepth === 'number' ? ` · RD ${def.realmDepth}` : ''}${effectiveKind === 'custom' ? ' · custom' : ''}`,
    },
  };
}

/**
 * Resolve an auto or custom scenario plan into concrete options, labels, reasons, warnings and
 * caveats. Auto plans are suggested from build signals; custom plans preserve pick order, drop
 * unavailable/profile-only/legacy picks and de-duplicate effective scenarios with diagnostics.
 */
export function resolveCompareScenarioPlan(args: ResolveCompareScenarioPlanArgs): ResolvedCompareScenarioPlan {
  const { plan, baseOptions, data, index } = args;
  const maxPicks = Math.max(1, Math.min(COMPARE_MAX_SCENARIO_PICKS, Math.floor(args.maxPicks ?? COMPARE_MAX_SCENARIO_PICKS)));
  const gateDifficulty = clampGateDifficulty(plan?.gateDifficulty ?? DEFAULT_GATE_DIFFICULTY);
  const diagnostics: CompareScenarioDiagnostic[] = [];
  const picks: ResolvedCompareScenarioPick[] = [];
  const identities = new Set<string>();
  let notes: string[] = [];
  let mode: 'auto' | 'custom' = plan?.mode === 'custom' ? 'custom' : 'auto';
  let suggestion: CompareScenarioSuggestion | null = null;

  let specs: CompareScenarioPickSpec[];
  let reasonsByKey = new Map<string, string[]>();
  let isAuto = false;

  if (mode === 'auto') {
    suggestion = suggestCompareScenarios({
      signals: args.signals ?? [],
      baseOptions,
      data,
      index,
      maxPicks,
      gateDifficulty,
      currentFirst: args.currentFirst,
      fallbackRd: args.fallbackRd ?? null,
      omitDummy: args.omitDummy,
    });
    specs = suggestion.picks.map((p) => p.spec);
    reasonsByKey = new Map(suggestion.picks.map((p) => [p.key, p.reasons]));
    notes = [...suggestion.notes];
    isAuto = true;
  } else {
    specs = Array.isArray(plan?.picks) ? plan!.picks : [];
    isAuto = false;
  }

  const currentClass = classifyCurrentScenario(baseOptions, data, index);
  for (const spec of specs) {
    const key = pickKeyOf(spec);
    if (picks.length >= maxPicks) {
      diagnostics.push({
        key,
        reason: 'limit',
        message: `Scenario “${key}” was left out because Compare holds at most ${maxPicks} benchmark scenarios.`,
      });
      continue;
    }
    const resolved = resolvePickWithIdentity({
      spec,
      baseOptions,
      data,
      index,
      reasons: reasonsByKey.get(key) ?? [],
      isAuto,
      currentClass,
    });
    if (resolved.diagnostic) {
      diagnostics.push(resolved.diagnostic);
      continue;
    }
    if (!resolved.pick || !resolved.identity) continue;
    if (identities.has(resolved.identity)) {
      diagnostics.push({
        key,
        reason: 'duplicate',
        message: `Scenario “${resolved.pick.label}” resolves to the same encounter as another pick; duplicate skipped.`,
      });
      continue;
    }
    identities.add(resolved.identity);
    picks.push(resolved.pick);
  }

  return {
    mode, gateDifficulty, picks, diagnostics, notes, suggestion,
  };
}

// ---------------------------------------------------------------------------
// Wire format (set=) + storage-friendly structural validation
// ---------------------------------------------------------------------------

export interface CompareScenarioSetWire {
  v: 1;
  mode: 'auto' | 'custom';
  picks: string[];
  gateDifficulty: number;
}

export function encodeScenarioPlanWire(plan: CompareScenarioPlan): CompareScenarioSetWire {
  return {
    v: COMPARE_SCENARIO_SET_VERSION,
    mode: plan.mode === 'custom' ? 'custom' : 'auto',
    picks: plan.picks.slice(0, COMPARE_MAX_SCENARIO_PICKS).map(pickKeyOf),
    gateDifficulty: clampGateDifficulty(plan.gateDifficulty),
  };
}

function parseWirePick(raw: unknown): { spec: CompareScenarioPickSpec | null; rawKey: string; legacy: boolean } {
  if (typeof raw === 'string') {
    const clean = raw.trim();
    if (clean === 'realm' || clean === 'boss' || clean === 'legacy-realm' || clean === 'legacy-boss') {
      return { spec: null, rawKey: clean, legacy: true };
    }
    return { spec: parsePickKey(clean), rawKey: clean, legacy: false };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as { kind?: unknown; id?: unknown; type?: unknown };
    const kind = typeof obj.kind === 'string' ? obj.kind : typeof obj.type === 'string' ? obj.type : '';
    if (kind === 'dummy') return { spec: { kind: 'dummy' }, rawKey: 'dummy', legacy: false };
    if (kind === 'enemy-attack') return { spec: { kind: 'enemy-attack' }, rawKey: 'enemy-attack', legacy: false };
    if (kind === 'current') return { spec: { kind: 'current' }, rawKey: 'current', legacy: false };
    if (kind === 'library' && typeof obj.id === 'string' && obj.id.trim()) {
      const id = obj.id.trim();
      return { spec: { kind: 'library', id }, rawKey: `library:${id}`, legacy: false };
    }
    if (kind === 'realm' || kind === 'boss') return { spec: null, rawKey: kind, legacy: true };
  }
  return { spec: null, rawKey: typeof raw === 'string' ? raw : JSON.stringify(raw ?? ''), legacy: false };
}

/**
 * Validate/parse a scenario set object (`{v:1,mode,picks,gateDifficulty}`). Tolerant of malformed
 * entries: invalid/unknown/legacy/duplicate/profile-only picks are dropped with diagnostics. When
 * `data`/`index` are supplied, library availability and profile-only status are validated too.
 */
export function parseScenarioPlanWire(
  raw: unknown,
  data?: AppData | null,
  index?: DataIndexes | null,
): { plan: CompareScenarioPlan | null; diagnostics: CompareScenarioDiagnostic[] } {
  const diagnostics: CompareScenarioDiagnostic[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      plan: null,
      diagnostics: [{ key: 'set', reason: 'invalid', message: 'Scenario set could not be read; using auto-picked scenarios.' }],
    };
  }
  const obj = raw as { v?: unknown; version?: unknown; mode?: unknown; picks?: unknown; gateDifficulty?: unknown };
  const version = obj.v ?? obj.version;
  if (version != null && version !== COMPARE_SCENARIO_SET_VERSION) {
    return {
      plan: null,
      diagnostics: [{ key: 'set', reason: 'invalid', message: `Unsupported scenario set version (${String(version)}); using auto-picked scenarios.` }],
    };
  }
  if (!Array.isArray(obj.picks)) {
    return {
      plan: null,
      diagnostics: [{ key: 'set', reason: 'invalid', message: 'Scenario set has no picks list; using auto-picked scenarios.' }],
    };
  }
  let mode: 'auto' | 'custom' = 'custom';
  if (obj.mode === 'auto' || obj.mode === 'custom') mode = obj.mode;
  else if (obj.mode != null) {
    diagnostics.push({ key: 'set', reason: 'invalid', message: `Unknown scenario set mode “${String(obj.mode)}”; treated as custom.` });
  }
  const picks: CompareScenarioPickSpec[] = [];
  const seen = new Set<string>();
  for (const item of obj.picks) {
    const parsed = parseWirePick(item);
    if (!parsed.spec) {
      diagnostics.push({
        key: parsed.rawKey || 'pick',
        reason: parsed.legacy ? 'legacy' : 'invalid',
        message: parsed.legacy
          ? `Legacy synthetic scenario preset “${parsed.rawKey}” is not supported in Compare; skipped.`
          : `Ignored malformed scenario pick “${parsed.rawKey}”.`,
      });
      continue;
    }
    const key = pickKeyOf(parsed.spec);
    if (parsed.spec.kind === 'library' && (data !== undefined || index !== undefined)) {
      const def = findCompareScenarioDef(data ?? null, index ?? null, parsed.spec.id);
      if (!def) {
        diagnostics.push({
          key,
          reason: 'unavailable',
          message: `Scenario “${parsed.spec.id}” is not in this snapshot's scenario library; skipped.`,
        });
        continue;
      }
      if (!scenarioDefIsSimulatable(def)) {
        diagnostics.push({
          key,
          reason: def.statsPolicy === 'profile-only' ? 'profileOnly' : 'unavailable',
          message: def.statsPolicy === 'profile-only'
            ? `Scenario “${def.name}” is profile-only and cannot be simulated; skipped.`
            : `Scenario “${def.name}” has no modeled enemy waves; skipped.`,
        });
        continue;
      }
    }
    if (seen.has(key)) {
      diagnostics.push({ key, reason: 'duplicate', message: `Scenario “${key}” was listed more than once; duplicates were merged.` });
      continue;
    }
    if (picks.length >= COMPARE_MAX_SCENARIO_PICKS) {
      diagnostics.push({
        key,
        reason: 'limit',
        message: `Scenario “${key}” was left out because Compare holds at most ${COMPARE_MAX_SCENARIO_PICKS} benchmark scenarios.`,
      });
      continue;
    }
    seen.add(key);
    picks.push(parsed.spec);
  }
  return {
    plan: {
      version: COMPARE_SCENARIO_SET_VERSION,
      mode,
      picks,
      gateDifficulty: clampGateDifficulty(obj.gateDifficulty),
    },
    diagnostics,
  };
}

export function emptyCustomScenarioPlan(gateDifficulty = DEFAULT_GATE_DIFFICULTY): CompareScenarioPlan {
  return {
    version: COMPARE_SCENARIO_SET_VERSION,
    mode: 'custom',
    picks: [],
    gateDifficulty: clampGateDifficulty(gateDifficulty),
  };
}
