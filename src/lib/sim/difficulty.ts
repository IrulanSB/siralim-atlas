import { GATE_ALLY_LEVEL, GATE_ENEMY_LEVEL_TABLE, gateEnemyLevel } from './assumptions';
import type { ScenarioDef, SimOptions } from './types';

/**
 * Difficulty 0-10 is real Gate of the Gods content ONLY.
 *  - 0 = None: no explicit override (a Gate scenario keeps its own D1-D10 tier).
 *  - 1..10 = Gate difficulty tier, using the wiki enemy-level table (100..1500),
 *    fixed Ally Lv 100, Gate 65% indirect DR and the existing Gate proxy god.
 *  - Non-Gate scenarios are always "not applicable": this module never invents
 *    stat/level scaling for realm, story, nether, master or falsegod scenarios.
 */
export const DIFFICULTY_MIN = 0;
export const DIFFICULTY_MAX = 10;
export const DIFFICULTY_DEFAULT = 0;
export const GATE_DIFFICULTY_MIN = 1;
export const GATE_DIFFICULTY_MAX = 10;
export const GATE_DIFFICULTY_INDIRECT_DR_PCT = 65;
export const DIFFICULTY_NOT_APPLICABLE_LABEL = 'Not applicable — Gate of the Gods only';

export type DifficultyStatus = 'none' | 'gate' | 'not-applicable';

export interface GateDifficultyTier {
  tier: number;
  enemyLevel: number;
  allyLevel: number;
  indirectDamageReductionPct: number;
  label: string;
}

export interface DifficultyOption {
  value: number;
  label: string;
  status: DifficultyStatus;
  applicable: boolean;
  tier: number | null;
  enemyLevel: number | null;
  allyLevel: number | null;
}

export interface DifficultyApplication {
  /** Requested setting (0-10). */
  setting: number;
  status: DifficultyStatus;
  /** True only for Gate scenarios. */
  applicable: boolean;
  applies: boolean;
  category: ScenarioDef['category'] | null;
  /** Effective Gate tier (1..10) when applicable. */
  tier: number | null;
  /** True when setting 1..10 overrode the scenario's own tier. */
  isOverride: boolean;
  source: 'none' | 'scenario' | 'override' | 'not-applicable';
  allyLevel: number | null;
  enemyLevel: number | null;
  indirectDamageReductionPct: number | null;
  label: string;
  reason: string;
}

/** Build the real Gate D1-D10 table from the shared assumptions (single source of truth). */
export const GATE_DIFFICULTY_TIERS: GateDifficultyTier[] = Object.keys(GATE_ENEMY_LEVEL_TABLE)
  .map((k) => Number(k))
  .sort((a, b) => a - b)
  .map((tier) => ({
    tier,
    enemyLevel: gateEnemyLevel(tier),
    allyLevel: GATE_ALLY_LEVEL,
    indirectDamageReductionPct: GATE_DIFFICULTY_INDIRECT_DR_PCT,
    label: `D${tier} — Enemy Lv ${gateEnemyLevel(tier)}`,
  }));

export function normalizeDifficultySetting(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DIFFICULTY_DEFAULT;
  return Math.max(DIFFICULTY_MIN, Math.min(DIFFICULTY_MAX, Math.round(n)));
}

/** Clamp a scenario's own Gate tier to 1..10 (no 0 tier exists in Gate data). */
export function normalizeScenarioGateTier(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.max(GATE_DIFFICULTY_MIN, Math.min(GATE_DIFFICULTY_MAX, Math.round(n)));
}

/** True when a scenario belongs to Gate of the Gods (category or id prefix). */
export function isGateScenarioRef(args: { category?: string | null; scenarioId?: string | null }): boolean {
  if (args.category === 'gate') return true;
  return typeof args.scenarioId === 'string' && args.scenarioId.trim().toLowerCase().startsWith('gate:');
}

/** Settings / Run dropdown options for Difficulty 0-10. */
export function difficultyOptions(): DifficultyOption[] {
  const out: DifficultyOption[] = [{
    value: 0,
    label: 'None (scenario default; Gate only)',
    status: 'none',
    applicable: true,
    tier: null,
    enemyLevel: null,
    allyLevel: null,
  }];
  for (const t of GATE_DIFFICULTY_TIERS) {
    out.push({
      value: t.tier,
      label: t.label,
      status: 'gate',
      applicable: true,
      tier: t.tier,
      enemyLevel: t.enemyLevel,
      allyLevel: t.allyLevel,
    });
  }
  return out;
}

/**
 * Resolve what the Difficulty 0-10 setting does for a scenario.
 * - Gate scenario + setting 0: keeps the scenario's own Gate tier (no invented D0).
 * - Gate scenario + setting 1..10: overrides the Gate tier (enemy level table, Ally Lv 100, 65% indirect DR).
 * - Non-Gate scenario: not applicable regardless of setting; never scales anything.
 */
export function resolveDifficultyApplication(args: {
  setting?: number | null;
  category?: ScenarioDef['category'] | null;
  scenarioId?: string | null;
  /** Scenario's own Gate difficulty field (1..10). */
  scenarioDifficulty?: number | null;
}): DifficultyApplication {
  const setting = normalizeDifficultySetting(args.setting);
  const gate = isGateScenarioRef({ category: args.category, scenarioId: args.scenarioId });
  const category = (args.category ?? null) as ScenarioDef['category'] | null;
  if (gate) {
    const baseTier = normalizeScenarioGateTier(args.scenarioDifficulty);
    const isOverride = setting >= 1;
    const tier = isOverride ? setting : baseTier;
    const enemyLevel = gateEnemyLevel(tier);
    const source: DifficultyApplication['source'] = isOverride ? 'override' : 'scenario';
    return {
      setting,
      status: 'gate',
      applicable: true,
      applies: isOverride,
      category: 'gate',
      tier,
      isOverride,
      source,
      allyLevel: GATE_ALLY_LEVEL,
      enemyLevel,
      indirectDamageReductionPct: GATE_DIFFICULTY_INDIRECT_DR_PCT,
      label: isOverride ? `Gate D${tier} (override)` : `Gate D${tier}`,
      reason: isOverride
        ? `Difficulty ${setting} maps to Gate of the Gods D${setting}: fixed Ally Lv ${GATE_ALLY_LEVEL} vs Enemy Lv ${enemyLevel}, ${GATE_DIFFICULTY_INDIRECT_DR_PCT}% indirect DR.`
        : `No Difficulty override; Gate scenario uses its own D${tier} (Ally Lv ${GATE_ALLY_LEVEL} vs Enemy Lv ${enemyLevel}, ${GATE_DIFFICULTY_INDIRECT_DR_PCT}% indirect DR).`,
    };
  }
  if (setting === 0) {
    return {
      setting,
      status: 'none',
      applicable: false,
      applies: false,
      category,
      tier: null,
      isOverride: false,
      source: 'none',
      allyLevel: null,
      enemyLevel: null,
      indirectDamageReductionPct: null,
      label: 'None',
      reason: 'No Difficulty override. Difficulty 0-10 applies to Gate of the Gods only.',
    };
  }
  return {
    setting,
    status: 'not-applicable',
    applicable: false,
    applies: false,
    category,
    tier: null,
    isOverride: false,
    source: 'not-applicable',
    allyLevel: null,
    enemyLevel: null,
    indirectDamageReductionPct: null,
    label: `${DIFFICULTY_NOT_APPLICABLE_LABEL} (D${setting})`,
    reason: `Difficulty ${setting} is real Gate of the Gods D1-D10 only; it is not applicable to non-Gate scenarios and changes nothing here.`,
  };
}

/** Human label for a 0-10 difficulty setting (Settings hub / Run overrides). */
export function describeDifficultySetting(value: unknown): string {
  const setting = normalizeDifficultySetting(value);
  if (setting === 0) return 'None';
  const tier = GATE_DIFFICULTY_TIERS[setting - 1];
  return tier ? `Gate D${tier.tier} — Enemy Lv ${tier.enemyLevel}` : DIFFICULTY_NOT_APPLICABLE_LABEL;
}

/** Pure Settings/Run helper: return a copy of options with the normalized Difficulty 0-10 override. */
export function applyDifficultyOverride(options: SimOptions, setting: unknown): SimOptions {
  return { ...options, difficulty: normalizeDifficultySetting(setting) };
}

export interface ResolvedDifficultyOverride {
  value: number;
  source: 'run' | 'settings' | 'default';
  application: DifficultyApplication | null;
}

/**
 * Resolve a Run override on top of the Settings default:
 * `runOverride` of null/undefined inherits the Settings default; a number (0-10) overrides it.
 */
export function resolveDifficultyOverride(args: {
  settingsDefault?: number | null;
  runOverride?: number | null;
  category?: ScenarioDef['category'] | null;
  scenarioId?: string | null;
  scenarioDifficulty?: number | null;
}): ResolvedDifficultyOverride {
  const settingsDefault = normalizeDifficultySetting(args.settingsDefault);
  const hasRun = args.runOverride != null;
  const value = hasRun ? normalizeDifficultySetting(args.runOverride) : settingsDefault;
  const source: ResolvedDifficultyOverride['source'] = hasRun ? 'run' : args.settingsDefault != null ? 'settings' : 'default';
  const application = args.category != null || args.scenarioId != null || args.scenarioDifficulty != null
    ? resolveDifficultyApplication({
      setting: value,
      category: args.category,
      scenarioId: args.scenarioId,
      scenarioDifficulty: args.scenarioDifficulty,
    })
    : null;
  return { value, source, application };
}
