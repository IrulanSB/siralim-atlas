import type { AppData, Build, DataIndexes } from '../types';
import type { FusionPolicy, SimOptions } from './types';
import { describeScenario, resolveSimScenario } from './scenarios';
import { formatDamage } from './evaluate';
import { DEFAULT_CONTROL_WEIGHT, GEAR_POLICIES, PARTNER_POOL_SCOPES, type OptimizerCandidateResultV2, type OptimizerRequestInput, type OptimizerResultV2 } from './optimizerTypes';
import { FUSION_POLICIES } from './types';
import type { MadeBuildOption } from './optimizerCompare';
import { buildComparePath, embeddedBuildId } from '../compareShare';
import { formatCompareKey } from '../compare';

export function uniqueOptimizedName(base: string, existing: string[]): string {
  const wanted = base.trim() || 'Optimized build';
  if (!existing.includes(wanted)) return wanted;
  let n = 2;
  while (existing.includes(`${wanted} (${n})`)) n += 1;
  return `${wanted} (${n})`;
}

function fmtScore(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fusionPolicyLabel(policy: FusionPolicy | string | null | undefined): string {
  return FUSION_POLICIES.find((p) => p.id === (policy ?? 'prefer'))?.label ?? 'Prefer fusions';
}

export interface OptimizedCopyArgs {
  candidate: OptimizerCandidateResultV2;
  request: OptimizerRequestInput;
  result: OptimizerResultV2;
  fusionPolicy: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
  existingNames: string[];
  data: AppData;
  index: DataIndexes;
  made?: MadeBuildOption | null;
}

/**
 * Build the separate saved/exported optimized copy: unique name + optimizer summary notes.
 * Never mutates the source build. Notes describe snapshot settings, goals, dual benchmarks,
 * coverage, warnings and user-facing optimizer notes (no internal archive/dropped rows).
 */
export function buildOptimizedCopy(args: OptimizedCopyArgs): Build {
  const { candidate, request, result, fusionPolicy, presetLabel, movesSummary, poolLabel, existingNames, data, index, made } = args;
  const sourceName = request.build.name || 'Untitled build';
  const name = uniqueOptimizedName(`${sourceName} · Optimized`, existingNames);
  const snapSummary = describeScenario(resolveSimScenario(request.sim, data, index));
  const d = candidate.benchmarks.dummy.metrics;
  const e = candidate.benchmarks.enemy.metrics;
  const baselineD = result.baseline.benchmarks.dummy.metrics;
  const baselineE = result.baseline.benchmarks.enemy.metrics;
  const policyText = fusionPolicyLabel(fusionPolicy);
  const gearLabel = GEAR_POLICIES.find((p) => p.id === result.gearPolicy)?.label ?? result.gearPolicy;
  const horizon = request.sim.horizon;
  const horizonText = `${horizon} turn${horizon === 1 ? '' : 's'}`;
  const partnerScope = PARTNER_POOL_SCOPES.find((p) => p.id === result.partnerPoolScope)?.label ?? result.partnerPoolScope;
  const lines: string[] = [
    `Optimized build from “${sourceName}” — original build untouched.`,
    `Snapshot settings: ${snapSummary.label} (${snapSummary.detail}) · ${horizonText} · level ${request.sim.level} · ${request.sim.gearMode === 'max' ? 'max gear' : 'benchmark gear'} · dual benchmark scoring (Training Dummy + enemy-attack benchmark); snapshot settings travel in Compare links and were not written to global SimOptions.`,
    `Goals: ${presetLabel} · weights damage ${request.goals.damage}, TTK ${request.goals.ttk}, speed ${request.goals.speed}, survival ${request.goals.survivability}, control ${request.goals.control ?? DEFAULT_CONTROL_WEIGHT}, reliability ${request.goals.consistency}, acquisition ${request.goals.acquisition} · moves: ${movesSummary} · fusion policy: ${policyText} · gear policy: ${gearLabel}`,
    `Pool: ${poolLabel}${request.acquisition.hardMaxRd != null ? ` (hard RD ≤ ${request.acquisition.hardMaxRd})` : ''} · partner pool: ${partnerScope} · specialization: ${result.chosenSpecName ?? 'Any'}${request.acquisition.maxCost != null ? ` · cost cap ${request.acquisition.maxCost}` : ''}`,
    `Result (weighted score ${fmtScore(candidate.score)}; objective ${fmtScore(candidate.metrics.objectiveScore ?? 0)}): Training Dummy ${formatDamage(d.expectedDamage)} damage over ${horizonText}, TTK ${d.ttkTurns != null ? `${d.ttkTurns}t` : 'not in horizon'} (starting ${formatDamage(baselineD.expectedDamage)}); Enemy attack benchmark ${e.survivabilityPct}% team HP left, ${e.deaths} death${e.deaths === 1 ? '' : 's'}, control ${e.controlQuality.toFixed(2)}, ${e.clearTurns != null ? `clears in ${e.clearTurns}t` : `enemy HP left ${e.enemyHpRemainingPct}%`} (starting ${baselineE.survivabilityPct}% HP); fusions ${candidate.metrics.fusedCount ?? 0}/6.`,
    `Coverage (never scored): clauses exact ${candidate.coverageTiers.exact} / approx ${candidate.coverageTiers.approx} / unmodeled ${candidate.coverageTiers.unmodeled}.`,
    `Enemy attack benchmark: ${result.enemyBenchmarkDefinition.description}`,
  ];
  if (made) lines.push(`Made-build comparison target: ${made.label} (${made.subtitle}).`);
  const warnings = [...new Set([...result.warnings, ...candidate.warnings])].filter((w) => w && w.trim());
  if (warnings.length > 0) {
    lines.push(`Warnings:\n${warnings.map((w) => `- ${w}`).join('\n')}`);
  }
  const optimizerNotes = result.notes.filter((n) => typeof n === 'string' && n.trim().length > 0);
  if (optimizerNotes.length > 0) {
    lines.push(`Optimizer notes:\n${optimizerNotes.map((n) => `- ${n}`).join('\n')}`);
  }
  const existingNotes = (candidate.build.notes || '').trim();
  const notesBlock = lines.join('\n');
  return {
    ...JSON.parse(JSON.stringify(candidate.build)) as Build,
    name,
    notes: existingNotes ? `${existingNotes}\n\n${notesBlock}` : notesBlock,
  };
}

export interface SaveAndCompareNavigation {
  path: string;
  picks: string[];
  embedded: Build[];
  settings: SimOptions;
}

/** Strip shared-origin markers from comparison embedded copies so Compare shows exactly the two chosen builds. */
function stripOriginForCompare(build: Build): Build {
  const clone = JSON.parse(JSON.stringify(build)) as Build;
  delete clone.originSharedId;
  return clone;
}

/**
 * Compose the Save & Compare navigation: full Compare with exactly the optimized saved copy and the
 * one chosen made build embedded (self-contained), plus snapshot-derived enemy-benchmark SimOptions.
 */
export function buildSaveAndCompareNavigation(args: {
  optimizedCopy: Build;
  made: MadeBuildOption;
  result: OptimizerResultV2;
}): SaveAndCompareNavigation {
  const embedded = [stripOriginForCompare(args.optimizedCopy), stripOriginForCompare(args.made.build)];
  const picks = [
    formatCompareKey('mine', embeddedBuildId(0)),
    formatCompareKey('mine', embeddedBuildId(1)),
  ];
  const settings = args.result.enemyBenchmarkOptions;
  const path = buildComparePath(picks, { settings, embedded });
  return { path, picks, embedded, settings };
}
