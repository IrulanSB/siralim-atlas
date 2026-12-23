import type { AppData, Build, DataIndexes, ScenarioDef, SharedBuildRecord } from '../types';
import { resolveDifficultyApplication } from './difficulty';
import { resolveSimScenario } from './scenarios';
import type { ResolvedScenario, SimMetrics, SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { ObjectiveEvaluation } from './objectives';

export type BuildGoal = 'general' | 'farming' | 'boss' | 'gate' | 'endgame';

export const BUILD_GOALS: { id: BuildGoal; label: string; description: string }[] = [
  { id: 'general', label: 'General', description: 'Depth-relevant realm pack with party affinity; no default RD 64.' },
  { id: 'farming', label: 'Farming', description: 'Realm depth pack near Target RD for representative encounter testing.' },
  { id: 'boss', label: 'Boss', description: 'Nearest labeled Nether Boss / False God proxy boss check.' },
  { id: 'gate', label: 'Gate', description: 'Gate of the Gods proxy god with real D1-D10 difficulty.' },
  { id: 'endgame', label: 'Endgame', description: 'Endgame Gate / high-depth testing.' },
];

export interface BuildPartyMix {
  classes: Record<string, number>;
  families: Record<string, number>;
  races: Record<string, number>;
  label?: string;
}

export interface BuildContext {
  /** Ally level context (used for non-Gate enemy level via simulator level; Gate stays fixed Lv 100). */
  allyLevel?: number | null;
  /** Target Realm Depth context used for depth-proximity fit (metadata only; never scales enemies). */
  targetRd?: number | null;
  /** Scenario goal hint. */
  goal?: BuildGoal | string | null;
  /** Explicit party mix override; otherwise derived from the build's creatures + fusions. */
  partyMix?: BuildPartyMix | string | null;
}

export interface NormalizedBuildContext {
  allyLevel: number | null;
  targetRd: number | null;
  goal: BuildGoal;
  partyMix: BuildPartyMix;
  explicit: { allyLevel: boolean; targetRd: boolean; goal: boolean; partyMix: boolean };
  inferred: boolean;
  notes: string[];
}

export type BuildContextInput = Partial<BuildContext> | NormalizedBuildContext | null | undefined;

export interface BuildReadinessInference {
  partySize: number;
  maxArtifactTier: number;
  maxGemTier: number;
  netherEnabledCount: number;
  relicCount: number;
  ascensionAllSpecs: boolean;
  inferredTargetRd: number | null;
  inferredGoal: BuildGoal | null;
  reason: string | null;
}

function isGoal(v: unknown): v is BuildGoal {
  return v === 'general' || v === 'farming' || v === 'boss' || v === 'gate' || v === 'endgame';
}

function clampLevel(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(100000, Math.round(n)));
}

function clampRd(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(99999, Math.round(n)));
}

function normalizeCounts(input: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const n = typeof value === 'number' ? value : Number(value);
    if (!key.trim() || !Number.isFinite(n) || n <= 0) continue;
    out[key.trim()] = Math.round(n);
  }
  return out;
}

export function emptyPartyMix(): BuildPartyMix {
  return { classes: {}, families: {}, races: {} };
}

export function partyMixFromInput(input: unknown): BuildPartyMix {
  if (typeof input === 'string') {
    return { ...emptyPartyMix(), label: input.trim() };
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return emptyPartyMix();
  const raw = input as Partial<BuildPartyMix> & { label?: unknown };
  const classes = normalizeCounts(raw.classes);
  const families = normalizeCounts(raw.families);
  const races = normalizeCounts(raw.races);
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : undefined;
  return { classes, families, races, ...(label ? { label } : {}) };
}

function creatureLookup(data: AppData | null | undefined, index?: DataIndexes | null): Map<string, NonNullable<AppData['creatures'][number]>> {
  if (index?.creatureById && index.creatureById.size > 0) return index.creatureById;
  const map = new Map<string, NonNullable<AppData['creatures'][number]>>();
  for (const c of data?.creatures ?? []) if (c?.id) map.set(c.id, c);
  return map;
}

/** Derive party class/family/race counts from real creatures in party slots (primaries + fusions). */
export function deriveBuildPartyMix(build: Build | null | undefined, index?: DataIndexes | null, data?: AppData | null): BuildPartyMix {
  const byId = creatureLookup(data, index);
  const classes: Record<string, number> = {};
  const families: Record<string, number> = {};
  const races: Record<string, number> = {};
  const add = (rec: Record<string, number>, key: string | null | undefined) => {
    const k = (key ?? '').trim();
    if (!k) return;
    rec[k] = (rec[k] ?? 0) + 1;
  };
  for (const slot of build?.party ?? []) {
    for (const cid of [slot?.creatureId, slot?.fusionId]) {
      if (!cid) continue;
      const c = byId.get(cid);
      if (!c) continue;
      add(classes, c.klass);
      add(families, c.family || c.race);
      add(races, c.race);
    }
  }
  return { classes, families, races };
}

export function partyMixTotal(mix: BuildPartyMix): number {
  return Object.values(mix.classes).reduce((n, v) => n + v, 0);
}

export function partyMixLabel(mix: BuildPartyMix): string {
  if (mix.label && mix.label.trim()) return mix.label.trim();
  const classes = Object.entries(mix.classes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const families = Object.entries(mix.families).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const classText = classes.slice(0, 3).map(([k, n]) => `${k} ${n}`).join(' / ');
  const familyText = families.slice(0, 2).map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ');
  if (classText && familyText) return `${classText} · ${familyText}`;
  if (classText) return classText;
  if (familyText) return familyText;
  return 'No party creatures';
}

/** Gear/composition readiness used only to infer sensible defaults when a build has no explicit context. */
export function inferBuildReadiness(build: Build | null | undefined, data?: AppData | null): BuildReadinessInference {
  const slots = (build?.party ?? []).filter((s) => !!s?.creatureId);
  const partySize = slots.length;
  let maxArtifactTier = 0;
  let maxGemTier = 0;
  let netherEnabledCount = 0;
  for (const slot of slots) {
    maxArtifactTier = Math.max(maxArtifactTier, Number(slot.artifact?.tier) || 0);
    if (slot.nether?.enabled) netherEnabledCount += 1;
    for (const gem of slot.gems ?? []) maxGemTier = Math.max(maxGemTier, Number(gem?.tier) || 0);
  }
  const relicCount = (build?.relics ?? []).filter((r) => !!r?.relicId).length;
  const ascensionAllSpecs = build?.ascensionAllSpecs === true;
  const endgame = partySize > 0 && (
    maxArtifactTier >= 40 || maxGemTier >= 14 || netherEnabledCount > 0 || relicCount >= 4 || ascensionAllSpecs
  );
  const mid = !endgame && partySize > 0 && (maxArtifactTier >= 10 || maxGemTier >= 5);
  const inferredTargetRd = endgame ? 415 : mid ? 64 : null;
  const inferredGoal: BuildGoal | null = endgame ? 'general' : mid ? 'farming' : null;
  let reason: string | null = null;
  if (endgame) {
    reason = `No explicit Target RD; inferred RD 415 from endgame readiness (artifact T${maxArtifactTier}, gem T${maxGemTier}, Nether slots ${netherEnabledCount}, relics ${relicCount}).`;
  } else if (mid) {
    reason = `No explicit Target RD; inferred RD 64 from mid-game readiness (artifact T${maxArtifactTier}, gem T${maxGemTier}).`;
  }
  void data;
  return {
    partySize, maxArtifactTier, maxGemTier, netherEnabledCount, relicCount, ascensionAllSpecs,
    inferredTargetRd, inferredGoal, reason,
  };
}

/**
 * Resolve explicit build context fields (Ally level, Target Realm Depth, Goal, party mix).
 * Priority: explicit override > build.context > shared origin record > gear-readiness inference.
 * A truly empty build yields no targetRd (never silently RD 64 in the context picker);
 * legacy callers that need the old RD 64 behavior keep using suggestCompareScenarios.
 */
export function resolveBuildContext(args: {
  context?: BuildContextInput;
  build?: Build | null;
  index?: DataIndexes | null;
  data?: AppData | null;
  record?: SharedBuildRecord | null;
  baseOptions?: Partial<SimOptions> | null;
}): NormalizedBuildContext {
  const { context, build, index, data, record } = args;
  const fromBuild = (build as Build & { context?: BuildContext } | null | undefined)?.context;
  const fromOverride = context && typeof context === 'object' ? context as Partial<BuildContext> & { explicit?: NormalizedBuildContext['explicit']; inferred?: boolean } : null;
  const notes: string[] = [];

  let allyLevel: number | null = null;
  let allyExplicit = false;
  for (const v of [fromOverride?.allyLevel, fromBuild?.allyLevel]) {
    const n = clampLevel(v);
    if (n != null) { allyLevel = n; allyExplicit = true; break; }
  }
  if (!allyExplicit) {
    const baseLevel = clampLevel(args.baseOptions?.level);
    if (baseLevel != null) allyLevel = baseLevel;
  }

  let targetRd: number | null = null;
  let targetExplicit = false;
  for (const v of [fromOverride?.targetRd, fromBuild?.targetRd]) {
    const n = clampRd(v);
    if (n != null) { targetRd = n; targetExplicit = true; break; }
  }
  let inferred = false;
  let inferredReason: string | null = null;
  if (!targetExplicit && record && typeof record.rd === 'number' && Number.isFinite(record.rd)) {
    targetRd = clampRd(record.rd);
    if (targetRd != null) notes.push(`Target RD ${targetRd} inherited from shared build record.`);
  }

  let goal: BuildGoal = 'general';
  let goalExplicit = false;
  for (const g of [fromOverride?.goal, fromBuild?.goal]) {
    if (isGoal(g)) { goal = g; goalExplicit = true; break; }
  }
  if (!goalExplicit) {
    if (record?.stage === 'gotg' || record?.stage === 'guilds') {
      goal = 'gate';
      notes.push(`Goal Gate inferred from shared build stage (${record.stageLabel || record.stage}).`);
    } else if ((record?.tags ?? []).some((t) => ['ascension', 'endgame'].includes(String(t).toLowerCase()))) {
      goal = 'gate';
      notes.push('Goal Gate inferred from shared build tags (ascension/endgame).');
    } else if ((record?.tags ?? []).some((t) => String(t).toLowerCase() === 'boss-killer')) {
      goal = 'boss';
      notes.push('Goal Boss inferred from shared build tag boss-killer.');
    }
  }

  if (!targetExplicit && targetRd == null && build) {
    const inferredReadiness = inferBuildReadiness(build, data);
    if (inferredReadiness.inferredTargetRd != null) {
      targetRd = inferredReadiness.inferredTargetRd;
      inferred = true;
      inferredReason = inferredReadiness.reason;
      if (inferredReadiness.reason) notes.push(inferredReadiness.reason);
      if (!goalExplicit && inferredReadiness.inferredGoal) goal = inferredReadiness.inferredGoal;
    }
  }
  // Legacy shared-record behavior: tested RD >= 240 historically triggers the Gate
  // check. Keep that behavior for record metadata without overriding explicit fields.
  if (!goalExplicit && record && targetRd != null && targetRd >= 240 && goal === 'general') {
    goal = 'gate';
    notes.push(`Goal Gate inferred from shared build target RD ${targetRd} (>= 240).`);
  }

  let partyMix: BuildPartyMix;
  let mixExplicit = false;
  const explicitMix = partyMixFromInput(fromOverride?.partyMix);
  if (partyMixTotal(explicitMix) > 0 || explicitMix.label) {
    partyMix = explicitMix;
    mixExplicit = true;
  } else {
    const buildMix = partyMixFromInput(fromBuild?.partyMix);
    if (partyMixTotal(buildMix) > 0 || buildMix.label) {
      partyMix = buildMix;
      mixExplicit = true;
    } else {
      partyMix = build ? deriveBuildPartyMix(build, index, data) : emptyPartyMix();
    }
  }

  if (targetRd == null) notes.push('No Target RD set — depth proximity is neutral; set Target Realm Depth for depth-matched picks.');
  if (goal === 'general' && !goalExplicit) notes.push('No Goal set — using General.');

  return {
    allyLevel,
    targetRd,
    goal,
    partyMix,
    explicit: { allyLevel: allyExplicit, targetRd: targetExplicit, goal: goalExplicit, partyMix: mixExplicit },
    inferred,
    notes: [...new Set(notes.filter(Boolean))],
  };
}

// ---------------------------------------------------------------------------
// Fit scoring
// ---------------------------------------------------------------------------

export interface ScenarioEnemyMix {
  classes: Record<string, number>;
  families: Record<string, number>;
  races: Record<string, number>;
  total: number;
}

export interface ScenarioAffinity {
  familyRaceOverlap: number;
  classOverlap: number;
  matched: string[];
}

export interface ScenarioFitBreakdown {
  /** Weighted components each 0..1, plus the 0-100 total fit score. */
  depth: number;
  readiness: number;
  affinity: number;
  goal: number;
  total: number;
}

export interface ScenarioFit {
  def: ScenarioDef;
  score: number;
  fit: ScenarioFitBreakdown;
  depthDistance: number | null;
  readiness: 'data-backed' | 'mixed' | 'proxy' | 'other';
  proxy: boolean;
  goal: BuildGoal;
  context: NormalizedBuildContext;
  enemyMix: ScenarioEnemyMix;
  affinity: ScenarioAffinity;
  why: string[];
  change: string[];
}

export interface ScenarioMatchAlternative {
  scenarioId: string;
  name: string;
  score: number;
  category: ScenarioDef['category'];
  realmDepth: number | null;
  readiness: ScenarioFit['readiness'];
  proxy: boolean;
  whyShort: string;
}

export interface ScenarioMatchInfo {
  score: number;
  fit: ScenarioFitBreakdown;
  readiness: ScenarioFit['readiness'];
  proxy: boolean;
  targetRd: number | null;
  targetRdInfluenced: boolean;
  goal: BuildGoal;
  partyMix: BuildPartyMix;
  partyMixLabel: string;
  why: string[];
  change: string[];
  alternatives: ScenarioMatchAlternative[];
}

export interface ScenarioMatch extends ScenarioFit {
  options: SimOptions | null;
  resolved: ResolvedScenario | null;
  info: ScenarioMatchInfo;
  alternatives: ScenarioMatchAlternative[];
}

export interface ContextScenarioPick {
  primary: ScenarioMatch;
  matches: ScenarioMatch[];
  alternatives: ScenarioMatchAlternative[];
  context: NormalizedBuildContext;
  notes: string[];
}

export interface PickContextScenariosArgs {
  data: AppData;
  index?: DataIndexes | null;
  context?: BuildContextInput;
  build?: Build | null;
  record?: SharedBuildRecord | null;
  baseOptions?: SimOptions | null;
  /** Optional Gate tier (1-10) when goal is Gate/Endgame; defaults to options.difficulty or 1. */
  gateDifficulty?: number | null;
  limit?: number;
}

const DEPTH_WEIGHT = 0.50;
const READINESS_WEIGHT = 0.15;
const AFFINITY_WEIGHT = 0.20;
const GOAL_WEIGHT = 0.15;

const STRONG_AGAINST: Record<string, string> = {
  Death: 'Life', Chaos: 'Death', Sorcery: 'Chaos', Nature: 'Sorcery', Life: 'Nature',
};
const STRONG_VS: Record<string, string> = {
  Life: 'Death', Death: 'Chaos', Chaos: 'Sorcery', Sorcery: 'Nature', Nature: 'Life',
};

export function scenarioDefSimulatable(def: ScenarioDef | null | undefined): boolean {
  if (!def || def.statsPolicy === 'profile-only') return false;
  return Array.isArray(def.waves) && def.waves.some((w) => Array.isArray(w?.enemies) && w.enemies.length > 0);
}

export function scenarioEnemyMixOf(def: ScenarioDef, index?: DataIndexes | null, data?: AppData | null): ScenarioEnemyMix {
  const byId = creatureLookup(data, index);
  const classes: Record<string, number> = {};
  const families: Record<string, number> = {};
  const races: Record<string, number> = {};
  let total = 0;
  for (const wave of def.waves ?? []) {
    for (const e of wave?.enemies ?? []) {
      if (!e) continue;
      const c = e.creatureId ? byId.get(e.creatureId) : undefined;
      const klass = (e.proxyClass || c?.klass || '').trim();
      const fam = (c?.family || c?.race || '').trim();
      const race = (c?.race || '').trim();
      if (klass) classes[klass] = (classes[klass] ?? 0) + 1;
      if (fam) families[fam] = (families[fam] ?? 0) + 1;
      if (race) races[race] = (races[race] ?? 0) + 1;
      total += 1;
    }
  }
  return { classes, families, races, total };
}

function readinessOf(def: ScenarioDef): ScenarioFit['readiness'] {
  if (def.statsPolicy === 'data-backed') return 'data-backed';
  if (def.statsPolicy === 'mixed') return 'mixed';
  if (def.statsPolicy === 'proxy') return 'proxy';
  return 'other';
}

function readinessScoreOf(readiness: ScenarioFit['readiness']): number {
  switch (readiness) {
    case 'data-backed': return 1;
    case 'mixed': return 0.6;
    case 'proxy': return 0.35;
    default: return 0;
  }
}

function scenarioClassKind(def: ScenarioDef): 'gate' | 'boss' | 'realm-pack' | 'family' | 'master' | 'other' {
  if (def.category === 'gate') return 'gate';
  if ((def.category === 'nether' || def.category === 'falsegod') && (def.proxy === true || def.statsPolicy === 'proxy')) return 'boss';
  if (def.category === 'master') return 'master';
  if (def.id.startsWith('realm:family:')) return 'family';
  if (def.category === 'realm' && (def.id.startsWith('realm:pack:') || def.id.startsWith('realm:proxy:'))) return 'realm-pack';
  return 'other';
}

export function goalScoreOf(def: ScenarioDef, goal: BuildGoal): number {
  const kind = scenarioClassKind(def);
  if (goal === 'gate' || goal === 'endgame') {
    if (kind === 'gate') return 1;
    if (kind === 'boss') return 0.4;
    if (kind === 'realm-pack') return 0.25;
    return 0.2;
  }
  if (goal === 'boss') {
    if (kind === 'boss') return 1;
    if (kind === 'gate') return 0.35;
    if (kind === 'realm-pack' || kind === 'family' || kind === 'master') return 0.2;
    return 0.1;
  }
  if (goal === 'farming') {
    if (kind === 'realm-pack') return 1;
    if (kind === 'family') return 0.85;
    if (kind === 'master') return 0.75;
    if (kind === 'boss') return 0.4;
    return 0.3;
  }
  // general
  if (kind === 'realm-pack') return 0.9;
  if (kind === 'family') return 0.85;
  if (kind === 'master') return 0.8;
  if (kind === 'boss') return 0.45;
  return 0.3;
}

function affinityOf(enemyMix: ScenarioEnemyMix, partyMix: BuildPartyMix): ScenarioAffinity {
  const partyFamilies = new Set(Object.keys(partyMix.families).map((k) => k.toLowerCase()));
  const partyRaces = new Set(Object.keys(partyMix.races).map((k) => k.toLowerCase()));
  const partyClasses = new Set(Object.keys(partyMix.classes));
  const enemyTotal = Math.max(0, enemyMix.total);
  if (enemyTotal === 0) return { familyRaceOverlap: 0, classOverlap: 0, matched: [] };
  let famRaceHits = 0;
  let classHits = 0;
  const matched = new Set<string>();
  for (const [key, count] of Object.entries(enemyMix.families)) {
    const low = key.toLowerCase();
    if (partyFamilies.has(low) || partyRaces.has(low)) {
      famRaceHits += count;
      matched.add(key);
    }
  }
  for (const [key, count] of Object.entries(enemyMix.classes)) {
    if (partyClasses.has(key)) {
      classHits += count;
      matched.add(key);
    }
  }
  const familyRaceOverlap = Math.min(1, famRaceHits / enemyTotal);
  const classOverlap = Math.min(1, classHits / enemyTotal);
  return { familyRaceOverlap, classOverlap, matched: [...matched] };
}

function depthScoreOf(def: ScenarioDef, targetRd: number | null): { score: number; distance: number | null } {
  if (targetRd == null) return { score: 0.4, distance: null };
  if (typeof def.realmDepth !== 'number' || !Number.isFinite(def.realmDepth)) return { score: 0.05, distance: null };
  const distance = Math.abs(def.realmDepth - targetRd);
  const denom = Math.max(40, targetRd * 0.35);
  let proximity = Math.max(0, Math.min(1, 1 - distance / denom));
  if (def.realmDepth <= targetRd) proximity = Math.min(1, proximity + 0.05);
  else proximity = Math.max(0, proximity - 0.02);
  return { score: proximity, distance };
}

export function buildScenarioChangeHints(args: {
  evaluation?: ObjectiveEvaluation | null;
  metrics?: Pick<SimMetrics, 'deaths' | 'teamHpRemainingPct' | 'enemyHpRemainingPct' | 'clearTurns'> | null;
} = {}): string[] {
  const out: string[] = [];
  const ev = args.evaluation ?? null;
  if (ev) {
    if (ev.status === 'pass') {
      out.push(`Passed ${ev.label}: ${ev.reasons.join(' ')}`);
    } else if (ev.status === 'fail') {
      if (ev.mode === 'no-loss' && ev.deaths > 0) {
        out.push(`No-loss failed with ${ev.deaths} death${ev.deaths === 1 ? '' : 's'} — add Defense/Health, healing, damage reduction, or revive support; consider Hell Knight/Life defenses.`);
      } else if (ev.mode === 'survival') {
        out.push(`Survival ${ev.survivalTurns} failed with team HP ${ev.teamHpRemainingPct}% — add defensive layers, healing or control (Snared/Weak/Vulnerable) to survive longer.`);
      } else if (!ev.cleared) {
        out.push(`Clear failed with enemy HP ${ev.enemyHpRemainingPct}% left — increase damage/clear speed or lower the target depth; run Optimize for measured upgrades.`);
      }
    }
  }
  if (args.metrics && !ev) {
    if (args.metrics.deaths > 0) out.push(`${args.metrics.deaths} allied death${args.metrics.deaths === 1 ? '' : 's'} — add defensive/healing support.`);
    if (args.metrics.enemyHpRemainingPct > 0) out.push(`Enemy HP left ${args.metrics.enemyHpRemainingPct}% — increase damage or use a lower depth.`);
  }
  return out;
}

export function buildScenarioFit(args: {
  def: ScenarioDef;
  context: NormalizedBuildContext;
  data?: AppData | null;
  index?: DataIndexes | null;
  baseOptions?: SimOptions | null;
}): ScenarioFit {
  const { def, context, data, index } = args;
  const readiness = readinessOf(def);
  const proxy = def.statsPolicy === 'proxy' || def.proxy === true;
  const readinessScore = readinessScoreOf(readiness);
  const { score: depth, distance } = depthScoreOf(def, context.targetRd);
  const enemyMix = scenarioEnemyMixOf(def, index, data);
  const affinity = affinityOf(enemyMix, context.partyMix);
  const affinityScore = Math.max(0, Math.min(1, 0.65 * affinity.familyRaceOverlap + 0.35 * affinity.classOverlap));
  const goalScore = goalScoreOf(def, context.goal);
  const total = Math.round(100 * (
    DEPTH_WEIGHT * depth + READINESS_WEIGHT * readinessScore + AFFINITY_WEIGHT * affinityScore + GOAL_WEIGHT * goalScore
  ));
  const fit: ScenarioFitBreakdown = {
    depth: Math.round(depth * 100) / 100,
    readiness: readinessScore,
    affinity: Math.round(affinityScore * 100) / 100,
    goal: goalScore,
    total,
  };
  const allyLevel = context.allyLevel ?? args.baseOptions?.level ?? 100;
  const why: string[] = [];
  if (context.targetRd != null) {
    why.push(distance != null
      ? `Fit ${total}/100 · Target RD ${context.targetRd} → ${def.name} (RD ${def.realmDepth}, distance ${distance}${context.targetRd != null && (def.realmDepth ?? 0) <= context.targetRd ? ', at/below target' : ', above target'}).`
      : `Fit ${total}/100 · Target RD ${context.targetRd} → ${def.name} (no Realm Depth on this scenario).`);
  } else {
    why.push(`Fit ${total}/100 · No Target RD set → ${def.name} (depth proximity neutral).`);
  }
  if (def.category === 'gate') {
    const diff = resolveDifficultyApplication({
      setting: args.baseOptions?.difficulty ?? 0,
      category: 'gate',
      scenarioId: def.id,
      scenarioDifficulty: def.difficulty,
    });
    why.push(`Gate proxy template: ${diff.label} · fixed Ally Lv ${diff.allyLevel ?? 100} vs Enemy Lv ${diff.enemyLevel ?? '—'} · ${diff.indirectDamageReductionPct ?? 65}% indirect DR; god stats are approximations.`);
  } else if (proxy) {
    why.push(def.proxyKind === 'nether-boss-template'
      ? 'Labeled proxy Nether Boss template: real creatures mapped by documented class/race; synthetic roster, approximations.'
      : def.proxyKind === 'false-god-template'
        ? 'Labeled proxy False God template: real creatures mapped to the six documented body parts; approximations.'
        : 'Labeled proxy depth pack: real data-backed creatures in a synthetic roster filling RD 100-239 coverage.');
  } else if (readiness === 'data-backed') {
    why.push('Data-backed stats: real creature IDs with wiki base stats.');
  } else {
    why.push(`${readiness} stats.`);
  }
  why.push(`Party mix: ${partyMixLabel(context.partyMix)} → ${Math.round(affinityScore * 100)}% enemy affinity (family/race ${Math.round(affinity.familyRaceOverlap * 100)}%, class ${Math.round(affinity.classOverlap * 100)}%).`);
  why.push(`Goal ${context.goal} match ${Math.round(goalScore * 100)}%. Ally Lv ${allyLevel}${def.category === 'gate' ? ' (Gate allies are fixed Lv 100)' : ' (non-Gate enemy level follows simulator level; Target RD is metadata only)'}.`);
  if (context.inferred) {
    why.push('Context target inferred from build readiness because no explicit Target RD was stored.');
  }

  const change: string[] = [];
  const enemyClassEntries = Object.entries(enemyMix.classes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (enemyClassEntries.length > 0) {
    const [topClass, topCount] = enemyClassEntries[0];
    const counter = STRONG_AGAINST[topClass];
    const threatened = STRONG_VS[topClass];
    const classText = enemyClassEntries.map(([k, n]) => `${k} ${n}`).join(', ');
    if (counter && threatened) {
      change.push(`Enemy classes: ${classText}. Strong vs ${topClass} (${topCount} enemies): ${counter}; ${topClass} is strong vs ${threatened}, so avoid leaning on ${threatened}.`);
    } else {
      change.push(`Enemy classes: ${classText}.`);
    }
  }
  if (affinityScore < 0.35) {
    const topFamily = Object.entries(enemyMix.families).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    change.push(topFamily
      ? `Low party affinity: consider adding ${topFamily} family/race creatures or re-pick a pack that matches your party mix.`
      : 'Low party affinity: re-pick a scenario matching your party classes/families.');
  }
  if (proxy && def.category !== 'gate') {
    const target = context.targetRd ?? 64;
    const dataBackedNear = (data?.scenarios?.scenarios ?? []).some((d) =>
      d.category === 'realm' && d.id.startsWith('realm:pack:') && d.statsPolicy === 'data-backed'
      && typeof d.realmDepth === 'number' && Math.abs(d.realmDepth - target) <= 64);
    if (dataBackedNear) {
      change.push(`Proxy coverage pick: for exact-roster checks near RD ${target}, re-pick a data-backed pack; keep this proxy pack for RD ${def.realmDepth ?? '—'} coverage.`);
    } else {
      change.push(`Proxy coverage pick: RD ${def.realmDepth ?? '—'} has no data-backed realm pack in this snapshot; use it as a labeled depth benchmark.`);
    }
  }
  if (context.targetRd == null) {
    change.push('Set Target Realm Depth in Build Context so the picker can match depth instead of using neutral depth scoring.');
  }
  if (context.goal === 'gate' || context.goal === 'endgame') {
    change.push('Set Difficulty 1-10 in Settings/Run to change the real Gate tier (fixed Ally Lv 100 vs Enemy Lv 100..1500); difficulty does not scale non-Gate scenarios.');
  }
  if (def.category === 'nether' || def.category === 'falsegod') {
    if (def.proxy) change.push('Open the profile-only reference entry for documented traits/mechanics; proxy templates simulate the real-creature roster only.');
  }

  return {
    def,
    score: total,
    fit,
    depthDistance: distance,
    readiness,
    proxy,
    goal: context.goal,
    context,
    enemyMix,
    affinity,
    why,
    change,
  };
}

function cloneOptions(options: SimOptions): SimOptions {
  try {
    return JSON.parse(JSON.stringify(options)) as SimOptions;
  } catch {
    return { ...options };
  }
}

function optionsForDef(baseOptions: SimOptions, def: ScenarioDef, context: NormalizedBuildContext, gateTierOverride?: number | null): SimOptions {
  const opts = cloneOptions(baseOptions);
  opts.scenario = 'library';
  opts.scenarioId = def.id;
  opts.enemyLevel = null;
  opts.encounter = null;
  if (typeof def.realmDepth === 'number' && Number.isFinite(def.realmDepth)) opts.realmDepth = Math.max(1, Math.min(99999, Math.round(def.realmDepth)));
  if (def.allyLevel != null && Number.isFinite(def.allyLevel)) opts.level = Math.max(1, Math.min(100000, Math.round(def.allyLevel)));
  else if (context.allyLevel != null) opts.level = context.allyLevel;
  if (def.category === 'gate' && gateTierOverride != null && gateTierOverride >= 1) {
    opts.difficulty = Math.max(1, Math.min(10, Math.round(gateTierOverride)));
  }
  return opts;
}

function candidatePoolFor(ctx: NormalizedBuildContext, defs: ScenarioDef[], gateTier: number): ScenarioDef[] {
  const simulatable = defs.filter((d) => scenarioDefSimulatable(d));
  const kindPool = (() => {
    if (ctx.goal === 'gate' || ctx.goal === 'endgame') {
      const gateTierDefs = simulatable.filter((d) => d.category === 'gate' && (d.difficulty ?? 1) === gateTier);
      return gateTierDefs.length > 0 ? gateTierDefs : simulatable.filter((d) => d.category === 'gate');
    }
    if (ctx.goal === 'boss') {
      const bosses = simulatable.filter((d) => scenarioClassKind(d) === 'boss');
      return bosses.length > 0 ? bosses : simulatable;
    }
    return simulatable;
  })();
  return kindPool;
}

function alternativeOf(match: ScenarioMatch): ScenarioMatchAlternative {
  return {
    scenarioId: match.def.id,
    name: match.def.name,
    score: match.score,
    category: match.def.category,
    realmDepth: typeof match.def.realmDepth === 'number' ? match.def.realmDepth : null,
    readiness: match.readiness,
    proxy: match.proxy,
    whyShort: match.why[0] ?? `Fit ${match.score}/100`,
  };
}

function findContextDataIndex(data: AppData): DataIndexes {
  const byId = new Map((data.scenarios?.scenarios ?? []).map((s) => [s.id, s]));
  return { scenarioById: byId } as unknown as DataIndexes;
}

/**
 * Context-aware scenario picker (pure) with fit scoring, Why / Change / Re-pick data.
 * Target RD directly influences realm pack selection, including the new labeled
 * proxy depth packs for RD 100-239. Legacy callers with no context keep the old
 * suggestCompareScenarios behavior separately.
 */
export function pickContextScenarios(args: PickContextScenariosArgs): ContextScenarioPick | null {
  const { data, index, build, record, baseOptions } = args;
  const ctx = resolveBuildContext({ context: args.context, build, index, data, record, baseOptions });
  const base = baseOptions ?? DEFAULT_SIM_OPTIONS;
  const defs = Array.isArray(data?.scenarios?.scenarios) ? data.scenarios.scenarios : [];
  if (defs.length === 0) return null;
  const gateTier = (() => {
    if (args.gateDifficulty != null && Number.isFinite(args.gateDifficulty)) return Math.max(1, Math.min(10, Math.round(args.gateDifficulty)));
    const setting = base.difficulty ?? 0;
    return setting >= 1 ? Math.max(1, Math.min(10, Math.round(setting))) : 1;
  })();
  const pool = candidatePoolFor(ctx, defs, gateTier);
  if (pool.length === 0) return null;
  const limit = Math.max(1, Math.min(8, Math.floor(args.limit ?? 4)));
  const idx = index ?? findContextDataIndex(data as AppData);

  // Safe legacy behavior when NO context exists at all: keep the old default mid-game
  // pack instead of inventing context. Seed builds with inferred readiness (e.g. endgame
  // gear) or explicit context take the context-aware path and never silently pick RD 64.
  const hasAnyContext = Boolean(
    args.context
    || record
    || (build as (Build & { context?: BuildContext }) | null | undefined)?.context
    || ctx.inferred
    || ctx.explicit.allyLevel || ctx.explicit.targetRd || ctx.explicit.goal || ctx.explicit.partyMix,
  );
  if (!hasAnyContext) {
    const legacyDef = defs.find((d) => d.id === 'realm:pack:amalgam-gardens:rd64' && scenarioDefSimulatable(d))
      ?? defs.find((d) => d.category === 'realm' && d.id.startsWith('realm:pack:') && scenarioDefSimulatable(d));
    if (!legacyDef) return null;
    const fit = buildScenarioFit({ def: legacyDef, context: ctx, data, index: idx, baseOptions: base });
    const options = optionsForDef(base, legacyDef, ctx, null);
    const resolved = resolveSimScenario(options, data, idx);
    const why = [
      'No build context set — legacy default mid-game pack (RD 64) kept for compatibility.',
      ...fit.why,
    ];
    const change = [
      'Set Ally level, Target Realm Depth, Goal and party mix in Build Context for a context-matched pick.',
      ...fit.change,
    ];
    const info: ScenarioMatchInfo = {
      score: fit.score,
      fit: fit.fit,
      readiness: fit.readiness,
      proxy: fit.proxy,
      targetRd: null,
      targetRdInfluenced: false,
      goal: ctx.goal,
      partyMix: ctx.partyMix,
      partyMixLabel: partyMixLabel(ctx.partyMix),
      why,
      change,
      alternatives: [],
    };
    const primary: ScenarioMatch = { ...fit, why, change, options, resolved, info, alternatives: [] };
    return {
      primary,
      matches: [primary],
      alternatives: [],
      context: ctx,
      notes: ['No build context supplied; legacy default RD 64 pack kept. Set context to use fit-based picking.'],
    };
  }

  const ranked = pool
    .map((def) => buildScenarioFit({ def, context: ctx, data, index: idx, baseOptions: base }))
    .sort((a, b) => b.score - a.score || a.def.id.localeCompare(b.def.id));

  // Record-derived legacy Gate hints keep the deterministic gate:4080 base god unless an
  // explicit goal / party mix context asks for affinity-based god selection.
  if ((ctx.goal === 'gate' || ctx.goal === 'endgame') && !ctx.explicit.goal && !ctx.explicit.partyMix) {
    const preferred = ranked.find((f) => f.def.id === `gate:4080:d${gateTier}`)
      ?? ranked.find((f) => f.def.category === 'gate' && (f.def.difficulty ?? 1) === gateTier);
    if (preferred) {
      const rest = ranked.filter((f) => f.def.id !== preferred.def.id);
      ranked.splice(0, ranked.length, preferred, ...rest);
    }
  }
  const top = ranked.slice(0, limit);

  const matches: ScenarioMatch[] = top.map((fit, i) => {
    const otherAlts = top.filter((_, j) => j !== i).slice(0, 3).map((f) => ({
      scenarioId: f.def.id,
      name: f.def.name,
      score: f.score,
      category: f.def.category,
      realmDepth: typeof f.def.realmDepth === 'number' ? f.def.realmDepth : null,
      readiness: f.readiness,
      proxy: f.proxy,
      whyShort: f.why[0] ?? `Fit ${f.score}/100`,
    }));
    const options = optionsForDef(base, fit.def, ctx, fit.def.category === 'gate' ? gateTier : null);
    const resolved = resolveSimScenario(options, data, idx);
    const targetRdInfluenced = ctx.targetRd != null && fit.depthDistance != null && fit.fit.depth >= 0.5;
    const info: ScenarioMatchInfo = {
      score: fit.score,
      fit: fit.fit,
      readiness: fit.readiness,
      proxy: fit.proxy,
      targetRd: ctx.targetRd,
      targetRdInfluenced,
      goal: ctx.goal,
      partyMix: ctx.partyMix,
      partyMixLabel: partyMixLabel(ctx.partyMix),
      why: fit.why,
      change: fit.change,
      alternatives: otherAlts,
    };
    return { ...fit, options, resolved, info, alternatives: otherAlts };
  });

  const primary = matches[0]!;
  const alternatives = matches.slice(1).map(alternativeOf);
  return {
    primary,
    matches,
    alternatives,
    context: ctx,
    notes: [
      ...ctx.notes,
      targetRdInfluencedText(primary),
      primary.proxy ? 'Proxy template selected — clearly labeled approximation, not data-backed.' : 'Data-backed scenario selected.',
    ].filter(Boolean),
  };
}

function targetRdInfluencedText(match: ScenarioMatch): string {
  if (match.info.targetRdInfluenced) {
    return `Target RD ${match.context.targetRd} influenced pack choice: ${match.def.name} (RD ${match.def.realmDepth}).`;
  }
  return '';
}

/** Array convenience wrapper for UI lists (best match first). */
export function pickContextScenarioMatches(args: PickContextScenariosArgs): ScenarioMatch[] {
  return pickContextScenarios(args)?.matches ?? [];
}

/** Re-pick a specific scenario by id under the same context, returning fresh fit/Why/Change info. */
export function evaluateContextScenario(args: {
  scenarioId: string;
  data: AppData;
  index?: DataIndexes | null;
  context?: BuildContextInput;
  build?: Build | null;
  record?: SharedBuildRecord | null;
  baseOptions?: SimOptions | null;
  gateDifficulty?: number | null;
}): ScenarioMatch | null {
  const { data, index, scenarioId } = args;
  const ctx = resolveBuildContext({ context: args.context, build: args.build, index, data, record: args.record, baseOptions: args.baseOptions });
  const defs = data?.scenarios?.scenarios ?? [];
  const def = defs.find((d) => d.id === scenarioId);
  if (!def || !scenarioDefSimulatable(def)) return null;
  const base = args.baseOptions ?? DEFAULT_SIM_OPTIONS;
  const fit = buildScenarioFit({ def, context: ctx, data, index, baseOptions: base });
  const idx = index ?? findContextDataIndex(data as AppData);
  const gateTier = def.category === 'gate' ? (def.difficulty ?? 1) : null;
  const options = optionsForDef(base, def, ctx, gateTier);
  const resolved = resolveSimScenario(options, data, idx);
  const targetRdInfluenced = ctx.targetRd != null && fit.depthDistance != null && fit.fit.depth >= 0.5;
  const info: ScenarioMatchInfo = {
    score: fit.score,
    fit: fit.fit,
    readiness: fit.readiness,
    proxy: fit.proxy,
    targetRd: ctx.targetRd,
    targetRdInfluenced,
    goal: ctx.goal,
    partyMix: ctx.partyMix,
    partyMixLabel: partyMixLabel(ctx.partyMix),
    why: fit.why,
    change: fit.change,
    alternatives: [],
  };
  return { ...fit, options, resolved, info, alternatives: [] };
}

/** Append objective/metrics-driven Change advice to any scenario match. */
export function scenarioMatchChangeHint(
  match: Pick<ScenarioMatch, 'change'>,
  args: { evaluation?: ObjectiveEvaluation | null; metrics?: Pick<SimMetrics, 'deaths' | 'teamHpRemainingPct' | 'enemyHpRemainingPct' | 'clearTurns'> | null } = {},
): string[] {
  return [...new Set([...match.change, ...buildScenarioChangeHints(args)])];
}
