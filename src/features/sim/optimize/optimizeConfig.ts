/**
 * Optimize configuration helpers: goal presets, default moves, restored-config
 * normalization and request/config keys. Pure functions/data only for testability.
 */
import { STAGE_META, isStagePresetId } from '../../../lib/stagePresets';
import { candidateModeIncludesCustom } from '../../../lib/sim/candidatePools';
import {
  DEFAULT_GOALS, FUSION_POLICIES, OPTIMIZER_MOVES, type FusionPolicy, type OptimizerMove,
} from '../../../lib/sim/types';
import {
  DEFAULT_CONTROL_WEIGHT, EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, LOCK_ROWS, PARTNER_POOL_SCOPES,
  normalizeGoals,
  type GearPolicy, type OptimizeConfig, type OptimizerConstraintsExtended, type OptimizerGoalWeights,
  type OptimizerRequestInput, type OptimizerResultV2, type OptimizerSlotLocks, type PartnerPoolScope,
} from '../../../lib/sim/optimizerTypes';
import {
  DEFAULT_GOAL_PRESET_ID,
  OPTIMIZER_GOAL_PRESETS,
  legacyOptimizerPresetTarget,
  normalizeOptimizerPresetId,
  optimizerGoalPreset,
  type OptimizerGoalPresetDef,
} from '../../../lib/sim/optimizerPresets';

export const MAX_RD = 99999;
export const DEFAULT_GOAL_PRESET = DEFAULT_GOAL_PRESET_ID;

export interface GoalDef {
  id: keyof OptimizerGoalWeights;
  label: string;
  short: string;
  hint: string;
}

export const GOAL_DEFS: GoalDef[] = [
  { id: 'damage', label: 'Dummy damage', short: 'Damage', hint: 'Expected damage vs the starting build on the Training Dummy benchmark (offense component).' },
  { id: 'ttk', label: 'Dummy kill speed', short: 'TTK', hint: 'Time-to-kill on the Training Dummy benchmark over the snapshot horizon.' },
  { id: 'speed', label: 'Dummy speed', short: 'Speed', hint: 'Average party Speed and acting first, scored against a level-based reference.' },
  { id: 'survivability', label: 'Enemy survival', short: 'Survival', hint: 'Enemy-attack benchmark: team HP remaining after real enemies attack across turns (expected run).' },
  { id: 'worstSurvival', label: 'Worst-case survival', short: 'Worst-case', hint: 'Enemy-attack benchmark: team HP remaining and deaths in the all-unfavorable-rolls worst run (full quality only with 0 deaths).' },
  { id: 'control', label: 'Enemy control', short: 'Control', hint: 'Enemy-attack benchmark: debuffs applied, triggers, dodges, resurrections and minions (log-scaled).' },
  { id: 'consistency', label: 'Enemy reliability', short: 'Reliability', hint: 'Enemy-attack benchmark: worst-case damage floor relative to expected (consistency).' },
  { id: 'acquisition', label: 'Build cost', short: 'Cost', hint: 'Soft acquisition cost bonus only (requires "Value cheaper-to-build upgrades" enabled).' },
];

export interface GoalPresetDef extends OptimizerGoalPresetDef {
  weights: OptimizerGoalWeights & { control: number; worstSurvival: number };
}

export const GOAL_PRESETS: GoalPresetDef[] = OPTIMIZER_GOAL_PRESETS.map((p) => ({ ...p })) as GoalPresetDef[];

export const GOAL_PRESET_IDS = GOAL_PRESETS.map((p) => p.id);

export const ALL_MOVES_ON: Record<OptimizerMove, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};
export const ALL_MOVES_OFF: Record<OptimizerMove, boolean> = {
  roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false,
};
export const LOCK_KEYS = LOCK_ROWS.map((r) => r.key);

/** Goal-first rail/section order locked for v4.0.0. */
export const OPTIMIZE_CONFIG_SECTION_ORDER = ['goal', 'pool', 'moves', 'scoring', 'advanced'] as const;
export type OptimizeConfigSectionId = typeof OPTIMIZE_CONFIG_SECTION_ORDER[number];

/** Advanced setup is collapsed by default (simulation, gear policy, partner pool, caps, acquisition, locks/rules). */
export const ADVANCED_SETUP_DEFAULT_OPEN = false;

export function normName(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function goalPresetDef(id: string): GoalPresetDef | null {
  const preset = optimizerGoalPreset(id);
  return preset ? (preset as GoalPresetDef) : null;
}

export function goalPresetLabel(preset: string): string {
  if (preset === 'custom') return 'Custom weights';
  return goalPresetDef(preset)?.label ?? 'Custom weights';
}

export interface GoalWeightEntry {
  id: keyof OptimizerGoalWeights;
  label: string;
  short: string;
  value: number;
}

export function goalWeightEntries(goals: OptimizerGoalWeights | null | undefined): GoalWeightEntry[] {
  const normalized = normalizeGoals(goals);
  return GOAL_DEFS.map((def) => ({
    id: def.id,
    label: def.label,
    short: def.short,
    value: normalized[def.id],
  }));
}

export function goalWeightsSummary(goals: OptimizerGoalWeights | null | undefined): string {
  return goalWeightEntries(goals)
    .map((entry) => `${entry.short} ${entry.value}`)
    .join(' · ');
}

export function enabledMoveCount(moves: Record<string, boolean | undefined>): number {
  return OPTIMIZER_MOVES.reduce((n, m) => n + (moves[m.id] !== false ? 1 : 0), 0);
}

export function movesSummary(moves: Record<string, boolean | undefined>): string {
  return OPTIMIZER_MOVES.filter((m) => moves[m.id] !== false).map((m) => m.label).join(', ') || 'none';
}

export function normalizeConstraints(raw: Partial<OptimizerConstraintsExtended> | undefined): OptimizerConstraintsExtended {
  const base = { ...EMPTY_OPTIMIZER_CONSTRAINTS };
  if (!raw) return base;
  for (const key of Object.keys(base) as (keyof OptimizerConstraintsExtended)[]) {
    if (key === 'maxAcquisitionCost') {
      base.maxAcquisitionCost = typeof raw.maxAcquisitionCost === 'number' ? raw.maxAcquisitionCost : null;
    } else if (Array.isArray(raw[key])) {
      (base[key] as string[]) = (raw[key] as string[]).filter((x): x is string => typeof x === 'string');
    }
  }
  return base;
}

export function normalizeLocks(raw: Partial<OptimizerSlotLocks> | undefined): OptimizerSlotLocks {
  const out: OptimizerSlotLocks = {};
  for (const key of LOCK_KEYS) {
    const arr = raw?.[key];
    if (Array.isArray(arr)) out[key] = Array.from({ length: 6 }, (_, i) => arr[i] === true);
  }
  return out;
}

export function mergeRestoredConfig(base: OptimizeConfig, raw: OptimizeConfig | null): OptimizeConfig {
  if (!raw) return base;
  try {
    // Migrate v4.1 preset ids (damage/safe/control/budget) and unknown ids to current presets,
    // applying the mapped preset's weights/flags/objective so preset label and weights stay in sync.
    const rawPreset = typeof raw.preset === 'string' ? raw.preset.trim() : '';
    const legacyTarget = legacyOptimizerPresetTarget(rawPreset);
    const knownRawPreset = optimizerGoalPreset(rawPreset);
    const presetId = normalizeOptimizerPresetId(rawPreset || undefined, base.preset || DEFAULT_GOAL_PRESET_ID);
    const migratedPreset = legacyTarget
      ? optimizerGoalPreset(legacyTarget)
      : (!knownRawPreset && rawPreset !== 'custom' && rawPreset !== '' ? optimizerGoalPreset(presetId) : null);
    const goals = migratedPreset ? normalizeGoals(migratedPreset.weights) : normalizeGoals(raw.goals);
    const moves: Record<string, boolean> = { ...base.moves };
    // Preserve the base default (all off in v4.2) for move keys missing from older stored configs.
    for (const m of OPTIMIZER_MOVES) {
      const rawVal = raw.moves?.[m.id];
      moves[m.id] = rawVal === undefined ? base.moves[m.id] !== false : rawVal !== false;
    }
    const rawCaps = raw.gearCaps && typeof raw.gearCaps === 'object'
      ? raw.gearCaps
      : (raw.stageCaps && typeof raw.stageCaps === 'object' ? raw.stageCaps : null);
    let sim = raw.sim && typeof raw.sim === 'object' ? { ...base.sim, ...raw.sim } : base.sim;
    if (migratedPreset) {
      sim = {
        ...sim,
        objective: migratedPreset.objective ?? 'clear',
        survivalTurns: migratedPreset.objective === 'survival'
          ? (migratedPreset.survivalTurns ?? sim.survivalTurns ?? 5)
          : 5,
      };
    }
    return {
      ...base,
      sim,
      goals,
      preset: presetId,
      moves,
      fusionPolicy: FUSION_POLICIES.some((p) => p.id === raw.fusionPolicy) ? raw.fusionPolicy : base.fusionPolicy,
      gearPolicy: raw.gearPolicy === 'upgrade' || raw.gearPolicy === 'keep' ? raw.gearPolicy : 'free',
      partnerPoolScope: raw.partnerPoolScope === 'any' || raw.partnerPoolScope === 'current' ? raw.partnerPoolScope : 'same',
      candidateMode: typeof raw.candidateMode === 'string' ? raw.candidateMode : base.candidateMode,
      customPoolIds: Array.isArray(raw.customPoolIds) ? raw.customPoolIds.filter((x): x is string => typeof x === 'string') : [],
      specMode: raw.specMode === 'choose' ? 'choose' : 'lock',
      allowedSpecIds: Array.isArray(raw.allowedSpecIds) ? raw.allowedSpecIds.filter((x): x is string => typeof x === 'string') : null,
      softCost: migratedPreset ? migratedPreset.softCost : !!raw.softCost,
      hardRdEnabled: migratedPreset ? migratedPreset.hardRd : !!raw.hardRdEnabled,
      hardRd: migratedPreset && migratedPreset.hardRd
        ? 240
        : Number.isFinite(raw.hardRd) ? Math.max(1, Math.min(MAX_RD, Math.round(raw.hardRd))) : base.hardRd,
      maxCostEnabled: !!raw.maxCostEnabled,
      maxCost: Number.isFinite(raw.maxCost) ? Math.max(0, Math.round(raw.maxCost)) : base.maxCost,
      constraints: normalizeConstraints(raw.constraints),
      locks: normalizeLocks(raw.locks),
      stageId: isStagePresetId(raw.stageId) ? raw.stageId : (base.stageId ?? null),
      gearCaps: rawCaps ? { ...rawCaps } : (base.gearCaps ?? null),
    };
  } catch {
    return base;
  }
}

export function readGearPolicyRouteState(state: unknown): { policy: GearPolicy; fromCompare: boolean } | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as { preselectGearPolicy?: unknown; gearPolicy?: unknown; from?: unknown };
  const value = s.preselectGearPolicy ?? s.gearPolicy;
  if (value !== 'free' && value !== 'upgrade' && value !== 'keep') return null;
  return { policy: value, fromCompare: s.from === 'compare' };
}

export function requestSignature(req: OptimizerRequestInput): string {
  return JSON.stringify({
    build: req.build,
    sim: req.sim,
    goals: normalizeGoals(req.goals),
    acquisition: req.acquisition,
    moves: req.moves,
    specMode: req.specMode,
    fusionPolicy: req.fusionPolicy ?? 'prefer',
    candidateMode: req.candidateMode,
    customPoolIds: candidateModeIncludesCustom(req.candidateMode) ? [...(req.customPoolIds ?? [])].sort() : [],
    requiredCreatureNames: [...req.requiredCreatureNames].sort(),
    bannedCreatureNames: [...req.bannedCreatureNames].sort(),
    requiredTraitNames: [...req.requiredTraitNames].sort(),
    bannedTraitNames: [...req.bannedTraitNames].sort(),
    constraints: req.constraints,
    gearPolicy: req.gearPolicy ?? 'free',
    partnerPoolScope: req.partnerPoolScope ?? 'same',
    locks: req.locks ?? {},
    allowedSpecIds: req.specMode === 'choose' && Array.isArray(req.allowedSpecIds) ? [...req.allowedSpecIds].sort() : null,
    ...(req.stageId ? { stageId: req.stageId } : {}),
    ...(req.gearCaps ? { gearCaps: req.gearCaps } : {}),
  });
}

/** Stable key for skipping the auto-save immediately after clearing a build override. */
export function optimizeConfigKey(config: OptimizeConfig): string {
  return JSON.stringify([
    config.version,
    config.sim,
    config.goals,
    config.preset,
    config.moves,
    config.fusionPolicy,
    config.gearPolicy,
    config.partnerPoolScope,
    config.candidateMode,
    config.customPoolIds,
    config.specMode,
    config.allowedSpecIds,
    config.softCost,
    config.hardRdEnabled,
    config.hardRd,
    config.maxCostEnabled,
    config.maxCost,
    config.constraints,
    config.locks,
    config.stageId,
    config.gearCaps,
  ]);
}

export function isV2Result(result: unknown): result is OptimizerResultV2 {
  if (!result || typeof result !== 'object') return false;
  const r = result as Partial<OptimizerResultV2>;
  return !!r.best && typeof r.best === 'object' && !!r.best.benchmarks?.dummy && !!r.best.benchmarks?.enemy
    && !!r.benchmarks?.enemy && !!r.enemyBenchmarkOptions && !!r.dummyBenchmarkOptions;
}

export function advancedSummary(config: {
  sim: { level: number; realmDepth: number };
  gearPolicy: string;
  partnerPoolScope?: string;
  fusePolicy?: string;
  hardRdEnabled: boolean;
  hardRd: number;
  stageId: string | null;
  partnerLabel?: string;
  fuseLabel?: string;
}): string {
  const parts = [
    `Lv ${config.sim.level}`,
    `RD ${config.sim.realmDepth}`,
    `Artifact, Nether & gems: ${config.gearPolicy}`,
    `Partner: ${config.partnerLabel ?? config.partnerPoolScope ?? 'same'}`,
    `Fusion: ${config.fuseLabel ?? config.fusePolicy ?? 'prefer'}`,
    config.stageId ? (STAGE_META[config.stageId as keyof typeof STAGE_META]?.label ?? config.stageId) : null,
    config.hardRdEnabled ? `Hard RD ≤ ${config.hardRd}` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

export { GEAR_POLICIES, PARTNER_POOL_SCOPES, FUSION_POLICIES };
export type { FusionPolicy, PartnerPoolScope };
