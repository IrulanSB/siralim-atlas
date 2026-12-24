import type { AppData, Build, DataIndexes, Relic, Trait } from '../types';
import { analyzeRelic, analyzeSpell, analyzeTrait } from './effects';
import { deriveParty } from './derive';
import { simulate } from './engine';
import { SPELL_TIERS } from './assumptions';
import { DEBUFF_STATUS_IDS } from './statusRegistry';
import { consistencyOf } from './metrics';
import type { EnemyBenchmarkDefinition, OptimizerBenchmarkMetrics, OptimizerBenchmarkResult, OptimizerScoreComponent } from './optimizerTypes';
import type { CoverageSummary, CoverageTierCounts, ScenarioEnemySpec, SimMetrics, SimOptions } from './types';
import { DEFAULT_GOALS } from './types';

export const TRAINING_DUMMY_LABEL = 'Training Dummy benchmark';
export const RESEARCH_DUMMY_LABEL = TRAINING_DUMMY_LABEL;
export const ENEMY_BENCHMARK_LABEL = 'Enemy attack benchmark';
/** Real realm waves have up to 6 enemies; the enemy attack benchmark uses a full 6-enemy wave. */
export const ENEMY_BENCHMARK_ENEMIES = 6;

function cloneOptions(opts: SimOptions): SimOptions {
  return JSON.parse(JSON.stringify(opts)) as SimOptions;
}

/** Dummy benchmark options derived from snapshot settings (same level/horizon/baselines/gear mode). */
export function buildDummyBenchmarkOptions(snapshotSim: SimOptions): SimOptions {
  const opts = cloneOptions({ ...snapshotSim, scenario: 'dummy' });
  opts.scenario = 'dummy';
  opts.scenarioId = null;
  opts.encounter = null;
  opts.enemyLevel = null;
  delete opts.lightweight;
  return opts;
}

function normalizeKey(v: string | null | undefined): string {
  return (v ?? '').trim().toLowerCase();
}

const SPELL_TIER_PREFERENCE = ['large', 'massive', 'moderate', 'devastating', 'small'];

function bestEnemySpell(data: AppData, klass: string): { id: string; name: string } | null {
  const candidates = data.spells
    .filter((s) => s.klass === klass)
    .map((s) => {
      const m = analyzeSpell(s);
      if (!m.modeled || !m.damage || m.conditional) return null;
      return { s, m };
    })
    .filter((x): x is { s: typeof data.spells[number]; m: ReturnType<typeof analyzeSpell> } => !!x)
    .sort((a, b) => a.s.name.localeCompare(b.s.name) || a.s.id.localeCompare(b.s.id));
  if (candidates.length === 0) return null;
  for (const pref of SPELL_TIER_PREFERENCE) {
    const hit = candidates.find((x) => x.m.damage?.tier.key === pref);
    if (hit) return { id: hit.s.id, name: hit.s.name };
  }
  const first = candidates[0];
  return { id: first.s.id, name: first.s.name };
}

/**
 * Deterministic enemy-attack benchmark built from real creatures and real class damage spells.
 * Selection rule (stable across runs, snapshot-driven):
 *  - eligible: all statted creatures, ranked by real offensive stat score
 *    (max(Attack, Intelligence) + 0.5 * Speed + 0.15 * min(Attack, Intelligence)), desc, name, id;
 *  - start at the 75th percentile of that ranking (aggressive but not the absolute top outliers);
 *  - take the first three distinct creatures that have a modeled class damage spell;
 *  - each enemy gets that real spell as a tier-15 Spell Gem and keeps its real innate trait.
 */
export function selectEnemyAttackBenchmark(data: AppData, index: DataIndexes): EnemyBenchmarkDefinition {
  const ranked = data.creatures
    .filter((c) => !!c.baseStats)
    .map((c) => {
      const s = c.baseStats!;
      const hi = Math.max(s.attack, s.intelligence);
      const lo = Math.min(s.attack, s.intelligence);
      return { c, score: hi + s.speed * 0.5 + lo * 0.15 };
    })
    .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name) || a.c.id.localeCompare(b.c.id));

  const chosen: { creatureId: string; name: string; klass: string; spellId: string | null; spellName: string | null }[] = [];
  const start = ranked.length > 0 ? Math.min(ranked.length - 1, Math.floor(ranked.length * 0.25)) : 0;
  const seenIds = new Set<string>();
  for (let step = 0; step < ranked.length && chosen.length < ENEMY_BENCHMARK_ENEMIES; step += 1) {
    const c = ranked[(start + step) % ranked.length].c;
    if (seenIds.has(c.id)) continue;
    const trait = c.traitId ? index.traitById.get(c.traitId) : undefined;
    if (!isTraitSimulationSafe(trait, data, index)) continue;
    const spell = bestEnemySpell(data, c.klass);
    if (!spell) continue;
    seenIds.add(c.id);
    chosen.push({ creatureId: c.id, name: c.name, klass: c.klass, spellId: spell.id, spellName: spell.name });
  }
  // Fallback should never happen (every class has modeled spells), but keep real data even if it does.
  if (chosen.length === 0) {
    for (const { c } of ranked.slice(0, ENEMY_BENCHMARK_ENEMIES)) {
      chosen.push({ creatureId: c.id, name: c.name, klass: c.klass, spellId: null, spellName: null });
    }
  }
  void index;
  return {
    id: 'enemy-attack-benchmark',
    name: ENEMY_BENCHMARK_LABEL,
    description: `Full 6-enemy wave of real creatures from the current data snapshot at the 75th offensive-stat percentile: ${chosen.map((c) => `${c.name} (${c.klass}${c.spellName ? ` · ${c.spellName}` : ''})`).join(', ')}. Each gets its innate trait plus the modeled fair enemy loadout (T50 artifact with unlocked stat/trick slots and up to 3 class-legal property-less tier-15 damaging Spell Gems). Same level, horizon and baseline toggles as the snapshot; enemies act and attack/cast across turns.`,
    creatures: chosen,
  };
}

/** Build deterministic custom encounter options for the enemy-attack benchmark from snapshot settings. */
export function buildEnemyBenchmarkOptions(snapshotSim: SimOptions, definition: EnemyBenchmarkDefinition): SimOptions {
  const enemies: ScenarioEnemySpec[] = definition.creatures.map((c) => ({
    creatureId: c.creatureId,
    level: null,
    // Matched to benchmark gear: modeled T50 artifact + auto class-legal property-less gems.
    artifactTier: 50,
  }));
  const opts = cloneOptions(snapshotSim);
  opts.scenario = 'custom';
  opts.scenarioId = null;
  opts.enemyLevel = null;
  opts.encounter = {
    label: ENEMY_BENCHMARK_LABEL,
    waves: [enemies],
  };
  delete opts.lightweight;
  return opts;
}

export function withLightweightOptions(options: SimOptions): SimOptions {
  return { ...options, lightweight: true };
}

/** True when a model has no grant-trait action the engine cannot resolve (would create an invalid stub). */
export function isModelSimulationSafe(
  model: { ir?: { clauses?: { actions?: { type?: string; traitId?: string; traitName?: string; copy?: boolean }[] }[] } } | null | undefined,
  data: AppData,
  index: DataIndexes,
): boolean {
  const clauses = model?.ir?.clauses;
  if (!clauses || clauses.length === 0) return true;
  for (const clause of clauses) {
    for (const action of clause.actions ?? []) {
      if (action.type !== 'grantTrait') continue;
      if (action.copy) continue;
      if (action.traitId && index.traitById.has(action.traitId)) continue;
      const name = typeof action.traitName === 'string' ? action.traitName.trim().toLowerCase() : '';
      if (name && data.traits.some((t) => t.name.trim().toLowerCase() === name)) continue;
      return false;
    }
  }
  return true;
}

export function isTraitSimulationSafe(trait: Trait | undefined, data: AppData, index: DataIndexes): boolean {
  if (!trait) return true;
  return isModelSimulationSafe(analyzeTrait(trait), data, index);
}

export function isRelicSimulationSafe(relic: Relic | undefined, data: AppData, index: DataIndexes, rank = 100): boolean {
  if (!relic) return true;
  return isModelSimulationSafe(analyzeRelic(relic, Math.max(1, rank)), data, index);
}

export function speedScoreOf(metrics: SimMetrics): number {
  const allies = metrics.combatants.filter((c) => c.side === 'ally');
  if (allies.length === 0) return 0;
  const avg = allies.reduce((sum, c) => sum + c.final.speed, 0) / allies.length;
  const firstAlly = metrics.firstActor != null && allies.some((a) => a.name === metrics.firstActor);
  return avg * (firstAlly ? 1.05 : 1);
}

export function ttkValueFrom(turns: number | null, horizon: number): number {
  if (turns == null) return 0;
  return Math.max(0, (horizon + 1 - turns) / Math.max(1, horizon));
}

export function debuffsAppliedFrom(metrics: SimMetrics): number {
  const applied = metrics.engineStats?.statusesApplied;
  if (!applied) return 0;
  const debuffSet = new Set<string>(DEBUFF_STATUS_IDS);
  let total = 0;
  for (const [key, count] of Object.entries(applied)) {
    const norm = normalizeKey(key).replace(/\s+/g, '_');
    if (debuffSet.has(norm) || debuffSet.has(normalizeKey(key))) total += count;
  }
  return total;
}

export function controlRawFrom(metrics: SimMetrics): number {
  const debuffs = debuffsAppliedFrom(metrics);
  return debuffs
    + (metrics.triggersFired ?? 0) * 0.1
    + (metrics.dodges ?? 0) * 1
    + (metrics.resurrections ?? 0) * 2
    + (metrics.minionsSummoned ?? 0) * 0.5;
}

export function controlQualityFrom(raw: number): number {
  if (!(raw > 0)) return 0;
  return Math.min(3, Math.log2(1 + raw / 4));
}

export function coverageTierCountsOf(coverage: CoverageSummary | null | undefined): CoverageTierCounts & { exactPct: number; modeledPct: number; approxPct: number } {
  const clauses = coverage?.clauses;
  const exact = clauses?.exact ?? coverage?.exact ?? 0;
  const approx = clauses?.approx ?? coverage?.approx ?? 0;
  const unmodeled = clauses?.unmodeled ?? coverage?.unmodeled ?? 0;
  const total = exact + approx + unmodeled;
  return {
    exact,
    approx,
    unmodeled,
    exactPct: total > 0 ? Math.round((exact / total) * 1000) / 10 : 0,
    modeledPct: total > 0 ? Math.round(((exact + approx) / total) * 1000) / 10 : 0,
    approxPct: total > 0 ? Math.round((approx / total) * 1000) / 10 : 0,
  };
}

export function benchmarkMetricsFromRuns(args: {
  id: 'dummy' | 'enemy';
  expected: SimMetrics;
  best: SimMetrics;
  worst: SimMetrics;
  coveragePct: number;
  fusedCount: number;
}): OptimizerBenchmarkMetrics {
  const { id, expected, best, worst, coveragePct, fusedCount } = args;
  const isClear = id === 'enemy';
  const targetHp = Math.max(1, expected.targetHp || expected.encounterHp || 1);
  const cap = (v: number) => (isClear ? Math.min(Math.max(0, v), targetHp) : Math.max(0, v));
  const expectedDamage = cap(expected.totalDamage);
  const bestDamage = cap(best.totalDamage);
  const worstDamage = cap(worst.totalDamage);
  const rawDamage = Math.max(0, expected.rawDamage ?? expected.totalDamage);
  const overkillDamage = Math.max(0, expected.overkillDamage ?? (isClear ? Math.max(0, rawDamage - targetHp) : 0));
  const consistencyPct = consistencyOf(expected.totalDamage, worst.totalDamage).pct;
  const controlRaw = isClear ? controlRawFrom(expected) : 0;
  const controlQuality = isClear ? controlQualityFrom(controlRaw) : 0;
  const clearTurns = isClear ? (expected.clearTurns ?? expected.ttkTurns ?? null) : null;
  return {
    expectedDamage,
    bestDamage,
    worstDamage,
    rawDamage,
    overkillDamage,
    ttkTurns: expected.ttkTurns ?? null,
    clearTurns,
    targetHp,
    survivabilityPct: expected.teamHpRemainingPct,
    worstSurvivabilityPct: worst.teamHpRemainingPct,
    worstDeaths: worst.deaths,
    consistencyPct,
    speedScore: Math.round(speedScoreOf(expected) * 10) / 10,
    damageTaken: expected.damageTaken,
    healingDone: expected.healingDone,
    deaths: expected.deaths,
    enemyHpRemainingPct: expected.enemyHpRemainingPct,
    ...(expected.waves != null ? { waves: expected.waves, wavesCleared: expected.wavesCleared } : {}),
    controlRaw,
    controlQuality,
    statusApplications: expected.statusApplications ?? 0,
    debuffsApplied: isClear ? debuffsAppliedFrom(expected) : 0,
    triggersFired: expected.triggersFired ?? 0,
    dodges: expected.dodges ?? 0,
    crits: expected.crits ?? 0,
    resurrections: expected.resurrections ?? 0,
    minionsSummoned: expected.minionsSummoned ?? 0,
    coveragePct,
    fusedCount,
  };
}

export interface FastBenchmarkRun {
  expected: SimMetrics;
  worst: SimMetrics;
  coverage: CoverageSummary;
  enemyCoverage: CoverageSummary;
}

/**
 * The engine clones ally FighterState by reference to `ref.traitModels`; a grant-trait action can
 * push a temporary stub into that array and poison later runs on the same DerivedParty. Clone the
 * derived party with fresh trait-model arrays per simulation run (cheap; keeps compile caches).
 */
function cloneDerivedForSimulation(derived: ReturnType<typeof deriveParty>): ReturnType<typeof deriveParty> {
  const cloneFighter = <T extends { traitModels?: unknown[] }>(f: T): T => ({
    ...f,
    ...(Array.isArray(f.traitModels) ? { traitModels: [...f.traitModels] } : {}),
  });
  return {
    ...derived,
    allies: derived.allies.map(cloneFighter),
    enemyTemplates: derived.enemyTemplates.map(cloneFighter),
    enemyWaves: derived.enemyWaves.map((w) => ({
      ...w,
      enemies: (w.enemies ?? []).map(cloneFighter),
    })),
  };
}

/** Lightweight expected(+worst) run for optimizer search (no best run, no log overhead). */
export function fastBenchmarkRun(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  seedKey = 'optimizer',
  includeWorst = true,
): FastBenchmarkRun {
  const opts = withLightweightOptions(options);
  const derived = deriveParty(build, data, index, opts);
  const seed = `${seedKey}|${build.id}`;
  const expected = simulate(cloneDerivedForSimulation(derived), data, index, 'expected', seed, true).metrics;
  const worst = includeWorst
    ? simulate(cloneDerivedForSimulation(derived), data, index, 'worst', seed, true).metrics
    : expected;
  return {
    expected,
    worst,
    coverage: derived.coverage,
    enemyCoverage: derived.enemyCoverage,
  };
}

function emptyCoverage(): CoverageSummary {
  return {
    total: 0, modeled: 0, pct: 0, entries: [], ignored: [],
    exact: 0, approx: 0, unmodeled: 0,
    clauses: { exact: 0, approx: 0, unmodeled: 0 },
    tierCounts: { exact: 0, approx: 0, unmodeled: 0 },
    exactPct: 0, modeledPct: 0, approxPct: 0,
  };
}

export function emptyBenchmarkMetrics(id: 'dummy' | 'enemy', fusedCount: number): OptimizerBenchmarkMetrics {
  return {
    expectedDamage: 0, bestDamage: 0, worstDamage: 0, rawDamage: 0, overkillDamage: 0,
    ttkTurns: null, clearTurns: null, targetHp: 1, survivabilityPct: 0, worstSurvivabilityPct: 0, worstDeaths: 6,
    consistencyPct: 0, speedScore: 0, damageTaken: 0, healingDone: 0, deaths: 6, enemyHpRemainingPct: 100,
    controlRaw: 0, controlQuality: 0, statusApplications: 0, debuffsApplied: 0, triggersFired: 0,
    dodges: 0, crits: 0, resurrections: 0, minionsSummoned: 0, coveragePct: 0, fusedCount,
  };
}

export function emptyFastBenchmarkRun(): FastBenchmarkRun {
  const empty = emptyCoverage();
  const zeroMetrics = {
    rng: 'expected' as const, totalDamage: 0, rawDamage: 0, overkillDamage: 0, damagePerTurn: [], perTurn: [],
    ttkTurns: null, targetHp: 1, enemyHpRemainingPct: 100, damageTaken: 0, healingDone: 0,
    teamHpRemainingPct: 0, deaths: 6, firstActor: null, allyOrder: [], breakdown: [], log: [], combatants: [],
  } satisfies SimMetrics;
  return {
    expected: zeroMetrics,
    worst: zeroMetrics,
    coverage: empty,
    enemyCoverage: empty,
  };
}

export function buildBenchmarkResult(args: {
  id: 'dummy' | 'enemy';
  options: SimOptions;
  metrics: OptimizerBenchmarkMetrics;
  coverage: CoverageSummary;
  description?: string;
}): OptimizerBenchmarkResult {
  const { id, options, metrics, coverage } = args;
  const isEnemy = id === 'enemy';
  return {
    id,
    label: isEnemy ? ENEMY_BENCHMARK_LABEL : RESEARCH_DUMMY_LABEL,
    scenarioName: isEnemy ? options.encounter?.label || ENEMY_BENCHMARK_LABEL : 'Training Dummy',
    description: args.description ?? (isEnemy
      ? 'Deterministic real-creature enemy encounter: aggressive enemies attack/cast across turns. Survival, control and reliability are scored; damage credit is capped at enemy HP.'
      : 'Training dummy with no enemy turns: raw damage over the horizon, kill speed and party Speed are scored.'),
    objective: isEnemy ? 'clear' : 'dummy',
    metrics,
    coverageTiers: coverageTierCountsOf(coverage),
    coveragePct: metrics.coveragePct,
    options: cloneOptions(options),
  };
}

export function benchmarkOptionsLabel(options: SimOptions): string {
  const horizon = `${options.horizon} turn${options.horizon === 1 ? '' : 's'}`;
  const scenario = options.scenario === 'dummy'
    ? 'Training Dummy'
    : options.encounter?.label || options.scenarioId || options.scenario;
  return `Lv ${options.level} · ${horizon} · ${scenario} · ${options.gearMode === 'max' ? 'max gear' : 'benchmark gear'}`;
}

export type { OptimizerScoreComponent };
export { DEFAULT_GOALS };
