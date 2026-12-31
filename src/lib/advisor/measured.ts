/**
 * Measured Advisor pass.
 *
 * Turns existing simulation / optimizer results into a small number of
 * measured next-step items. It NEVER triggers a new simulation: callers pass
 * an existing SimResult or OptimizerCandidateResultV2. Every item carries a
 * benchmark name/settings snapshot plus a sim key and build fingerprint so the
 * UI can detect stale measurements after build or settings edits.
 */
import type { Build } from '../types';
import type { CoverageEntry, CoverageSummary, SimMetrics, SimOptions, SimResult } from '../sim/types';
import type { OptimizerBenchmarkResult, OptimizerCandidateResultV2, OptimizerResultV2 } from '../sim/optimizerTypes';
import type { AdviceAction, AdviceBenchmark, AdviceItem, AdvisorPriority, TeamProfile } from './types';
import { hashText, makeAdviceItem, sortAdviceItems, stableStringify } from './util';
import { consistencyOf } from '../sim/metrics';
import { prepareOptionsForObjective } from '../sim/objectives';

export const MEASURED_LOW_SURVIVABILITY_PCT = 50;
export const MEASURED_LOW_CONSISTENCY_PCT = 60;
export const MEASURED_DAMAGE_CONCENTRATION_PCT = 65;

export interface MeasuredAdviceExtra {
  limit?: number;
  benchmarkName?: string;
  settingsLabel?: string;
  buildFingerprint?: string;
}

function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('en-US');
}

function fmtPct(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const r = Math.round(n * 10) / 10;
  return `${r}%`;
}

/** Stable key of the simulation options (ignores transient `lightweight`). */
export function simOptionsKey(options: SimOptions | null | undefined): string {
  if (!options) return '';
  const copy: Record<string, unknown> = { ...options };
  delete copy.lightweight;
  return hashText(stableStringify(copy));
}

export function formatSimSettings(options: SimOptions | null | undefined): string {
  if (!options) return '';
  const parts: string[] = [
    `Ally Lv ${options.level}`,
    `${options.horizon} turn${options.horizon === 1 ? '' : 's'}`,
    options.gearMode === 'max' ? 'max gear' : 'benchmark gear',
  ];
  if (options.scenario === 'library' && options.scenarioId) parts.push(`scenario ${options.scenarioId}`);
  if (options.scenario === 'custom' && options.encounter?.label) parts.push(options.encounter.label);
  if (typeof options.difficulty === 'number' && options.difficulty > 0) parts.push(`difficulty ${options.difficulty}`);
  if (typeof options.instability === 'number' && options.instability > 0) parts.push(`instability ${options.instability}`);
  if (options.objective === 'no-loss') parts.push('no-loss objective');
  else if (options.objective === 'survival') parts.push(`survival ${options.survivalTurns ?? 5} turns`);
  if (options.baseline?.guildBonuses) parts.push('guild bonuses on');
  return parts.join(' · ');
}

export function benchmarkNameForSimOptions(options: SimOptions | null | undefined): string {
  if (!options) return 'Simulation';
  switch (options.scenario) {
    case 'dummy': return 'Training Dummy';
    case 'boss': return 'Boss preset';
    case 'realm': return 'Realm preset';
    case 'custom': return options.encounter?.label || 'Custom encounter';
    case 'library': return options.scenarioId ? `Scenario: ${options.scenarioId}` : 'Scenario library';
    default: return 'Simulation';
  }
}

function coverageCount(c: CoverageSummary | undefined): number {
  if (!c) return 0;
  return c.clauses?.unmodeled ?? c.unmodeled ?? Math.max(0, c.total - c.modeled);
}

const HEALING_HINT = /heal|leech|mending|sustain|restore[^.]*health|recover[^.]*health/i;

function unmodeledHealingPicks(profile: TeamProfile | null | undefined, coverage: CoverageSummary | undefined): string[] {
  const names: string[] = [];
  const push = (name: string) => { if (name && !names.includes(name)) names.push(name); };
  if (profile) {
    for (const p of profile.unmodeledPicks) {
      const isHealing = p.roles.includes('heal') || p.roles.includes('leech') || p.roles.includes('mending')
        || HEALING_HINT.test(`${p.name} ${p.reasons.join(' ')} ${p.rules.join(' ')}`);
      if (isHealing) push(p.name);
    }
  }
  for (const entry of coverage?.entries ?? []) {
    if (!entryIsUnmodeled(entry)) continue;
    const text = `${entry.name} ${entry.rules.join(' ')} ${entry.ignored ?? ''} ${(entry.unmodeledParts ?? []).join(' ')}`;
    if (HEALING_HINT.test(text)) push(entry.name);
  }
  return names;
}

function entryIsUnmodeled(entry: CoverageEntry): boolean {
  if (!entry.modeled || entry.tier === 'unmodeled') return true;
  const clauses = entry.clauses ?? [];
  if (clauses.length > 0) {
    const executed = clauses.filter((c) => c.tier === 'exact' || c.tier === 'approx').length;
    return executed === 0;
  }
  return false;
}

function benchmarkMeta(params: {
  name: string;
  settings: string;
  simKey: string;
  buildFingerprint?: string;
  stale?: boolean;
  candidateSignature?: string;
  summary?: string;
}): AdviceBenchmark {
  return {
    name: params.name,
    ...(params.settings ? { settings: params.settings } : {}),
    ...(params.simKey ? { simKey: params.simKey } : {}),
    ...(params.buildFingerprint ? { buildFingerprint: params.buildFingerprint } : {}),
    ...(params.stale ? { stale: true } : {}),
    ...(params.candidateSignature ? { candidateSignature: params.candidateSignature } : {}),
    ...(params.summary ? { summary: params.summary } : {}),
  };
}

function statusApplicationCount(e: SimMetrics): number {
  if (typeof e.statusApplications === 'number') return e.statusApplications;
  const map = e.engineStats?.statusesApplied;
  if (!map) return 0;
  let n = 0;
  for (const v of Object.values(map)) if (typeof v === 'number' && Number.isFinite(v)) n += v;
  return n;
}

function consistencyPctOf(result: SimResult): number | null {
  const expected = result.expected?.totalDamage ?? 0;
  if (!(expected > 0)) return null;
  const worst = result.worst?.totalDamage ?? expected;
  return consistencyOf(expected, worst).pct;
}

/**
 * Measured next steps from an existing Numbers/Simulate result.
 * Returns at most `extra.limit` items (default 4), sorted by priority then id.
 */
export function measuredAdvice(
  simResult: SimResult,
  options: SimOptions | null | undefined,
  build: Build,
  profile?: TeamProfile | null,
  extra: MeasuredAdviceExtra = {},
): AdviceItem[] {
  const e = simResult.expected;
  if (!e) return [];
  const resultOptions = simResult.options ?? options ?? null;
  const rawEffective = options ?? resultOptions;
  const effectiveOptions = rawEffective ? prepareOptionsForObjective(rawEffective) : null;
  const simKey = simOptionsKey(resultOptions);
  const stale = !!options && simOptionsKey(prepareOptionsForObjective(options)) !== simKey;
  const benchmarkName = extra.benchmarkName ?? benchmarkNameForSimOptions(effectiveOptions);
  const settings = extra.settingsLabel ?? formatSimSettings(effectiveOptions);
  const fingerprint = extra.buildFingerprint ?? profile?.fingerprint;
  const benchmark = (name = benchmarkName, summary?: string): AdviceBenchmark => benchmarkMeta({
    name, settings, simKey, buildFingerprint: fingerprint, stale, summary,
  });
  const benchmarkAction: AdviceAction = {
    id: 'open-numbers', label: 'Open Numbers', kind: 'navigate', target: 'numbers',
  };
  const coverageAction: AdviceAction = {
    id: 'open-coverage', label: 'Open coverage', kind: 'navigate', target: 'coverage',
  };
  const teamAction: AdviceAction = {
    id: 'open-team', label: 'Review party', kind: 'navigate', target: 'team', anchor: 'overview',
  };
  const items: AdviceItem[] = [];
  const horizon = effectiveOptions?.horizon ?? e.perTurn?.length ?? 1;
  const add = (input: {
    id: string;
    title: string;
    reason: string;
    priority: AdvisorPriority;
    category?: AdviceItem['category'];
    facts: string[];
    actions: AdviceAction[];
    bench?: AdviceBenchmark;
    pickIds?: string[];
    assumptionIds?: string[];
    coverage?: AdviceItem['evidence']['coverage'];
    summary?: string;
  }) => {
    items.push(makeAdviceItem({
      id: input.id,
      category: input.category ?? 'improve',
      priority: input.priority,
      scope: 'team',
      title: input.title,
      reason: input.reason,
      confidence: 'measured',
      evidence: {
        facts: input.facts,
        ...(input.pickIds?.length ? { pickIds: input.pickIds } : {}),
        ...(input.assumptionIds?.length ? { assumptionIds: input.assumptionIds } : {}),
        ...(input.coverage ? { coverage: input.coverage } : {}),
        benchmark: input.bench ?? benchmark(benchmarkName, input.summary),
      },
      actions: input.actions,
    }));
  };

  // 1. Clear failure.
  const isClear = e.waves != null || e.clearTurns != null;
  const waves = e.waves ?? 0;
  const wavesCleared = e.wavesCleared ?? (e.clearTurns != null ? waves : 0);
  const clearFailed = isClear && (e.clearTurns == null || (waves > 0 && wavesCleared < waves));
  if (clearFailed) {
    const damageAllowed = !profile || profile.roleGroups.damage.present;
    if (damageAllowed) {
      const hpLeft = e.enemyHpRemainingPct;
      const waveText = waves > 1 ? ` · ${wavesCleared}/${waves} waves cleared` : '';
      add({
        id: 'measured:clear-failure',
        title: `Clear failed within ${horizon} turn${horizon === 1 ? '' : 's'}`,
        reason: `Enemy HP remaining ${fmtPct(hpLeft)} after ${horizon} turn${horizon === 1 ? '' : 's'}${waveText}. Increase modeled damage (AoE or focused target damage) or extend the horizon before relying on this plan.`,
        priority: 'high',
        facts: [
          `enemyHpRemainingPct=${fmtPct(hpLeft)}`,
          `horizon=${horizon}`,
          ...(waves > 0 ? [`wavesCleared=${wavesCleared}/${waves}`] : []),
        ],
        actions: [benchmarkAction, teamAction],
        summary: `enemy HP ${fmtPct(hpLeft)}`,
      });
    }
  }

  // 2. Low survivability / deaths.
  if (e.teamHpRemainingPct < MEASURED_LOW_SURVIVABILITY_PCT || e.deaths > 0) {
    add({
      id: 'measured:low-survivability',
      title: `Low survivability: ${fmtPct(e.teamHpRemainingPct)} team HP left${e.deaths > 0 ? `, ${e.deaths} death${e.deaths === 1 ? '' : 's'}` : ''}`,
      reason: `The party took ${fmtInt(e.damageTaken)} damage and finished with ${fmtPct(e.teamHpRemainingPct)} team HP${e.deaths > 0 ? ` with ${e.deaths} death${e.deaths === 1 ? '' : 's'}` : ''}. Add defense, healing, or control (or check element/status resists).`,
      priority: 'high',
      facts: [
        `teamHpRemainingPct=${fmtPct(e.teamHpRemainingPct)}`,
        `damageTaken=${fmtInt(e.damageTaken)}`,
        `deaths=${e.deaths}`,
      ],
      actions: [benchmarkAction, teamAction],
      summary: `team HP ${fmtPct(e.teamHpRemainingPct)}, deaths ${e.deaths}`,
    });
  }

  // 3. Damage concentration.
  const top = [...(e.breakdown ?? [])].sort((a, b) => b.amount - a.amount)[0];
  if (top && e.totalDamage > 0 && top.pct >= MEASURED_DAMAGE_CONCENTRATION_PCT) {
    add({
      id: 'measured:damage-concentration',
      title: `Damage is concentrated in ${top.source}`,
      reason: `${top.source} deals ${fmtPct(top.pct)} of expected damage (${fmtInt(top.amount)} of ${fmtInt(e.totalDamage)}). Losing or disabling that source drops output sharply; spread or protect it.`,
      priority: 'low',
      facts: [
        `topSource=${top.source}`,
        `topSharePct=${fmtPct(top.pct)}`,
        `topAmount=${fmtInt(top.amount)}`,
        `totalDamage=${fmtInt(e.totalDamage)}`,
      ],
      actions: [benchmarkAction, teamAction],
      summary: `${top.source} ${fmtPct(top.pct)}`,
    });
  }

  // 4. Control low (dedupe: only when control tools exist; static gap handles none).
  const statusApplications = statusApplicationCount(e);
  if (profile?.roleGroups.control.present && statusApplications === 0) {
    add({
      id: 'measured:control-low',
      title: 'Control tools applied no statuses',
      reason: `The party includes control/debuff tools, but the simulation recorded 0 status applications over ${horizon} turn${horizon === 1 ? '' : 's'}. Check that spells/abilities actually fire in the modeled scenario.`,
      priority: 'low',
      facts: [`statusApplications=${statusApplications}`, `horizon=${horizon}`],
      actions: [benchmarkAction, teamAction],
      summary: 'status applications 0',
    });
  }

  // 5. Consistency low.
  const consistency = consistencyPctOf(simResult);
  if (consistency != null && consistency < MEASURED_LOW_CONSISTENCY_PCT) {
    add({
      id: 'measured:consistency-low',
      title: `Low consistency: worst case is ${fmtPct(consistency)} of expected`,
      reason: `Worst-case damage ${fmtInt(simResult.worst.totalDamage)} vs expected ${fmtInt(e.totalDamage)} (best ${fmtInt(simResult.best.totalDamage)}). High variance from chance/proc effects; add reliable sources if consistency matters.`,
      priority: 'medium',
      facts: [
        `consistencyPct=${fmtPct(consistency)}`,
        `worstDamage=${fmtInt(simResult.worst.totalDamage)}`,
        `expectedDamage=${fmtInt(e.totalDamage)}`,
        `bestDamage=${fmtInt(simResult.best.totalDamage)}`,
      ],
      actions: [benchmarkAction, teamAction],
      summary: `worst ${fmtPct(consistency)} of expected`,
    });
  }

  // 6. Unmodeled healing caveat.
  const healingNames = unmodeledHealingPicks(profile, simResult.coverage);
  if (healingNames.length > 0) {
    const healingDone = e.healingDone ?? 0;
    add({
      id: 'measured:unmodeled-healing-caveat',
      title: 'Healing may be understated by unmodeled picks',
      reason: `Measured healing is ${fmtInt(healingDone)}; unmodeled pick${healingNames.length === 1 ? '' : 's'} may include sustain the simulator does not count: ${healingNames.slice(0, 4).join(', ')}${healingNames.length > 4 ? ` +${healingNames.length - 4} more` : ''}.`,
      priority: 'low',
      category: 'verify',
      facts: [
        `healingDone=${fmtInt(healingDone)}`,
        `unmodeledHealing=${healingNames.join(', ')}`,
        `coverageUnmodeledClauses=${coverageCount(simResult.coverage)}`,
      ],
      actions: [coverageAction],
      coverage: profile?.coverage,
      summary: `healing ${fmtInt(healingDone)}`,
    });
  }

  const limit = Math.max(1, Math.min(8, extra.limit ?? 4));
  return sortAdviceItems(items).slice(0, limit);
}

function optimizeBenchmarkMeta(bench: OptimizerBenchmarkResult, fallbackName: string, params: {
  simKey: string;
  buildFingerprint?: string;
  stale?: boolean;
  candidateSignature?: string;
}): AdviceBenchmark {
  const name = bench.label && bench.label !== bench.scenarioName && bench.scenarioName
    ? `${bench.label} — ${bench.scenarioName}`
    : bench.label || fallbackName;
  return benchmarkMeta({
    name,
    settings: formatSimSettings(bench.options),
    simKey: params.simKey,
    buildFingerprint: params.buildFingerprint,
    stale: params.stale,
    candidateSignature: params.candidateSignature,
    summary: bench.scenarioName,
  });
}

/**
 * Measured next steps from an Optimize candidate/result (uses the candidate's
 * own dual-benchmark snapshot options; no new simulation is run).
 */
export function measuredAdviceFromOptimize(
  candidate: OptimizerCandidateResultV2,
  result?: Pick<OptimizerResultV2, 'dummyBenchmarkOptions' | 'enemyBenchmarkOptions' | 'enemyBenchmarkDefinition'> | null,
  profile?: TeamProfile | null,
  extra: { limit?: number; buildFingerprint?: string; currentSimKey?: string; stale?: boolean } = {},
): AdviceItem[] {
  if (!candidate?.benchmarks?.dummy || !candidate.benchmarks.enemy) return [];
  const dummyBench = candidate.benchmarks.dummy;
  const enemyBench = candidate.benchmarks.enemy;
  const dm = dummyBench.metrics;
  const em = enemyBench.metrics;
  const simKey = `${simOptionsKey(dummyBench.options)}|${simOptionsKey(enemyBench.options)}`;
  const fingerprint = extra.buildFingerprint ?? profile?.fingerprint ?? candidate.signature;
  const stale = extra.stale === true || (!!extra.currentSimKey && extra.currentSimKey !== simKey);
  const dummyMeta = optimizeBenchmarkMeta(dummyBench, 'Training Dummy benchmark', {
    simKey, buildFingerprint: fingerprint, stale, candidateSignature: candidate.signature,
  });
  const enemyMeta = optimizeBenchmarkMeta(enemyBench, 'Enemy attack benchmark', {
    simKey, buildFingerprint: fingerprint, stale, candidateSignature: candidate.signature,
  });
  const items: AdviceItem[] = [];
  const add = (input: {
    id: string;
    title: string;
    reason: string;
    priority: AdvisorPriority;
    category?: AdviceItem['category'];
    facts: string[];
    actions: AdviceAction[];
    bench: AdviceBenchmark;
  }) => {
    items.push(makeAdviceItem({
      id: input.id,
      category: input.category ?? 'improve',
      priority: input.priority,
      scope: 'team',
      title: input.title,
      reason: input.reason,
      confidence: 'measured',
      evidence: { facts: input.facts, benchmark: input.bench },
      actions: input.actions,
    }));
  };
  const coverageAction: AdviceAction = { id: 'open-coverage', label: 'Open coverage', kind: 'navigate', target: 'coverage' };
  const advisorAction: AdviceAction = { id: 'open-advisor', label: 'Open Advisor', kind: 'navigate', target: 'workbench' };
  const numbersAction: AdviceAction = { id: 'open-numbers', label: 'Open Numbers', kind: 'navigate', target: 'numbers' };

  // Clear failure on the enemy-attack benchmark (only when it has a clear objective and actually failed).
  const enemyHpLeft = em.enemyHpRemainingPct > 0.01;
  const enemyWavesShort = em.waves != null && em.wavesCleared != null && em.wavesCleared < em.waves;
  const enemyClear = enemyBench.objective === 'clear' && em.clearTurns == null && (enemyHpLeft || enemyWavesShort);
  if (enemyClear && (!profile || profile.roleGroups.damage.present)) {
    const wavesText = em.waves != null && em.wavesCleared != null ? ` (${em.wavesCleared}/${em.waves} waves cleared)` : '';
    add({
      id: 'measured:optimize-enemy-clear-failure',
      title: `Enemy benchmark not cleared in ${enemyBench.options.horizon} turns`,
      reason: `Enemy attack benchmark: ${fmtPct(em.enemyHpRemainingPct)} enemy HP remains${wavesText}. Inspect damage and survivability before saving this candidate.`,
      priority: 'high',
      facts: [`enemyHpRemainingPct=${fmtPct(em.enemyHpRemainingPct)}`, `clearTurns=${em.clearTurns ?? 'none'}`, `horizon=${enemyBench.options.horizon}`],
      actions: [advisorAction, numbersAction],
      bench: enemyMeta,
    });
  }

  // Low survivability / deaths on the enemy benchmark.
  if (em.survivabilityPct < MEASURED_LOW_SURVIVABILITY_PCT || em.deaths > 0) {
    add({
      id: 'measured:optimize-low-survivability',
      title: `Enemy benchmark survivability: ${fmtPct(em.survivabilityPct)} HP left${em.deaths > 0 ? `, ${em.deaths} death${em.deaths === 1 ? '' : 's'}` : ''}`,
      reason: `Accepted ${fmtInt(em.damageTaken)} damage in the real-enemy benchmark with ${fmtPct(em.survivabilityPct)} team HP remaining${em.deaths > 0 ? ` and ${em.deaths} death${em.deaths === 1 ? '' : 's'}` : ''}. Add defense/healing/control if this build is meant for real fights.`,
      priority: 'high',
      facts: [`survivabilityPct=${fmtPct(em.survivabilityPct)}`, `deaths=${em.deaths}`, `damageTaken=${fmtInt(em.damageTaken)}`],
      actions: [advisorAction, numbersAction],
      bench: enemyMeta,
    });
  }

  // Control low (only when tools exist).
  if (profile?.roleGroups.control.present && em.debuffsApplied === 0 && em.statusApplications === 0) {
    add({
      id: 'measured:optimize-control-low',
      title: 'Control tools applied no statuses in the enemy benchmark',
      reason: `The party includes control/debuff tools, but the enemy-attack benchmark recorded 0 debuffs and 0 status applications (control quality ${em.controlQuality.toFixed(2)}).`,
      priority: 'low',
      facts: [
        `debuffsApplied=${em.debuffsApplied}`,
        `statusApplications=${em.statusApplications}`,
        `controlQuality=${em.controlQuality.toFixed(2)}`,
      ],
      actions: [advisorAction, numbersAction],
      bench: enemyMeta,
    });
  }

  // Consistency low (worst of the two consistency metrics).
  const enemyCons = em.consistencyPct;
  const dummyCons = dm.consistencyPct;
  const lowEnemy = enemyCons < MEASURED_LOW_CONSISTENCY_PCT;
  const lowDummy = dummyCons < MEASURED_LOW_CONSISTENCY_PCT;
  if (lowEnemy || lowDummy) {
    const useEnemy = lowEnemy && (!lowDummy || enemyCons <= dummyCons);
    const pct = useEnemy ? enemyCons : dummyCons;
    add({
      id: 'measured:optimize-consistency-low',
      title: `Low consistency: worst case is ${fmtPct(pct)} of expected`,
      reason: `${useEnemy ? 'Enemy attack benchmark' : 'Training Dummy benchmark'} reliability is ${fmtPct(pct)} (worst-case floor vs expected). Consider reducing chance-dependent effects or adding reliable output if consistency matters.`,
      priority: 'medium',
      facts: [
        `benchmark=${useEnemy ? 'enemy' : 'dummy'}`,
        `consistencyPct=${fmtPct(pct)}`,
        `enemyConsistencyPct=${fmtPct(enemyCons)}`,
        `dummyConsistencyPct=${fmtPct(dummyCons)}`,
      ],
      actions: [advisorAction, numbersAction],
      bench: useEnemy ? enemyMeta : dummyMeta,
    });
  }

  // Damage concentration from candidate breakdown (dummy).
  const top = [...(candidate.breakdown ?? [])].sort((a, b) => b.amount - a.amount)[0];
  if (top && (candidate.metrics.expectedDamage ?? 0) > 0 && top.pct >= MEASURED_DAMAGE_CONCENTRATION_PCT) {
    add({
      id: 'measured:optimize-damage-concentration',
      title: `Damage is concentrated in ${top.source}`,
      reason: `${top.source} deals ${fmtPct(top.pct)} of the dummy benchmark's expected damage (${fmtInt(top.amount)}). Check the loss of that source under real enemies.`,
      priority: 'low',
      facts: [`topSource=${top.source}`, `topSharePct=${fmtPct(top.pct)}`, `topAmount=${fmtInt(top.amount)}`],
      actions: [advisorAction, numbersAction],
      bench: dummyMeta,
    });
  }

  // Unmodeled healing caveat.
  if (profile) {
    const healingNames = unmodeledHealingPicks(profile, candidate.coverage);
    if (healingNames.length > 0) {
      add({
        id: 'measured:optimize-unmodeled-healing-caveat',
        title: 'Healing may be understated by unmodeled picks',
        reason: `The candidate includes unmodeled healing-related pick${healingNames.length === 1 ? '' : 's'} (${healingNames.slice(0, 4).join(', ')}${healingNames.length > 4 ? ` +${healingNames.length - 4} more` : ''}); measured healing may be understated.`,
        priority: 'low',
        category: 'verify',
        facts: [`unmodeledHealing=${healingNames.join(', ')}`, `healingDoneDummy=${fmtInt(dm.healingDone)}`, `healingDoneEnemy=${fmtInt(em.healingDone)}`],
        actions: [coverageAction],
        bench: enemyMeta,
      });
    }
  }

  const limit = Math.max(1, Math.min(8, extra.limit ?? 3));
  return sortAdviceItems(items).slice(0, limit);
}

/** True when a measured item no longer matches the current build fingerprint or sim settings key. */
export function measuredAdviceIsStale(
  item: AdviceItem,
  current: { buildFingerprint?: string | null; simKey?: string | null },
): boolean {
  const bench = item.evidence.benchmark;
  if (!bench) return false;
  if (bench.stale) return true;
  if (current.buildFingerprint && bench.buildFingerprint && current.buildFingerprint !== bench.buildFingerprint) return true;
  if (current.simKey && bench.simKey && current.simKey !== bench.simKey) return true;
  return false;
}

export { entryIsUnmodeled };
