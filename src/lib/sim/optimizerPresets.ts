import type { SimObjectiveMode } from './types';
import { DEFAULT_GOALS } from './types';
import { DEFAULT_CONTROL_WEIGHT, DEFAULT_WORST_SURVIVAL_WEIGHT, type OptimizerGoalWeights } from './optimizerTypes';

/**
 * Shared optimizer goal presets (Settings + Optimize page + engine tests).
 *
 * Weights map honestly onto the existing dual-benchmark objective (dummy offense/speed +
 * enemy-attack survival/worst-case survival/control/reliability + optional acquisition cost):
 *  - damage: dummy expected damage vs starting build
 *  - ttk: dummy kill speed / clear turns
 *  - speed: party Speed & acting first
 *  - survivability: expected enemy-attack team HP% remaining
 *  - worstSurvival: worst-case enemy-attack team HP% (halved if any worst-case death)
 *  - consistency: worst/expected damage floor (reliability)
 *  - control: debuffs applied, triggers, dodges, resurrections, minions (log-scaled)
 *  - acquisition: soft build-cost bonus (only when cost scoring is enabled)
 *
 * Presets do not fake mechanics the simulator does not model; tagline/sacrifices tell the
 * player what the weighting favors and gives up.
 */
export interface OptimizerGoalPresetDef {
  id: string;
  label: string;
  /** One-line plain-language what this optimizes. */
  tagline: string;
  /** What the player gives up by optimizing for this. */
  sacrifices: string;
  weights: Required<typeof DEFAULT_GOALS> & { control: number; worstSurvival: number };
  softCost: boolean;
  hardRd: boolean;
  /** Optional objective-mode suggestion (Clear / No-loss / Survival N). */
  objective?: SimObjectiveMode;
  survivalTurns?: number;
}

export const OPTIMIZER_GOAL_PRESETS: readonly OptimizerGoalPresetDef[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    tagline: 'All-round build: solid damage, clear speed, survival and reliability for real encounters.',
    sacrifices: 'No single strategy is maxed; specialists can beat it at their one job.',
    weights: { ...DEFAULT_GOALS, control: DEFAULT_CONTROL_WEIGHT, worstSurvival: DEFAULT_WORST_SURVIVAL_WEIGHT },
    softCost: false,
    hardRd: false,
  },
  {
    id: 'never-die',
    label: 'Never die',
    tagline: 'Top priority: zero deaths and near-full team HP even in the worst-case enemy attack.',
    sacrifices: 'Clear speed, damage output and farming efficiency.',
    weights: { damage: 2, ttk: 1, survivability: 8, consistency: 4, speed: 1, acquisition: 0, control: 6, worstSurvival: 10 },
    softCost: false,
    hardRd: false,
    objective: 'no-loss',
  },
  {
    id: 'turn0-clear',
    label: 'Turn-0 clear',
    tagline: 'Kill every enemy before it takes a normal turn (start-of-battle casts, attacks and procs).',
    sacrifices: 'Long fights, attrition and worst-case defensive safety.',
    weights: { damage: 9, ttk: 10, survivability: 2, consistency: 8, speed: 7, acquisition: 0, control: 3, worstSurvival: 0 },
    softCost: false,
    hardRd: false,
    objective: 'clear',
  },
  {
    id: 'speed-farm',
    label: 'Speed farm',
    tagline: 'Fast, consistent clears of realm packs for loot and emblems.',
    sacrifices: 'Boss safety and single-target overkill.',
    weights: { damage: 7, ttk: 7, survivability: 3, consistency: 5, speed: 6, acquisition: 0, control: 2, worstSurvival: 0 },
    softCost: false,
    hardRd: false,
    objective: 'clear',
  },
  {
    id: 'boss-killer',
    label: 'Boss killer',
    tagline: 'Single-target burst, scaling and boss-safe consistency for Nether, Gate and False God fights.',
    sacrifices: 'Multi-enemy farming speed.',
    weights: { damage: 9, ttk: 8, survivability: 5, consistency: 7, speed: 2, acquisition: 0, control: 4, worstSurvival: 2 },
    softCost: false,
    hardRd: false,
    objective: 'clear',
  },
  {
    id: 'dot-attrition',
    label: 'DoT / attrition',
    tagline: 'Burning, Poisoned, Bleeding and indirect damage that grind enemies down over turns.',
    sacrifices: 'Turn-0 burst and immediate clears.',
    weights: { damage: 6, ttk: 4, survivability: 6, consistency: 6, speed: 2, acquisition: 0, control: 5, worstSurvival: 2 },
    softCost: false,
    hardRd: false,
  },
  {
    id: 'stat-stack',
    label: 'Stat stack',
    tagline: 'Start-of-battle/aura stat scaling, buffs and enemy stat shred.',
    sacrifices: 'Immediate turn-0 pressure.',
    weights: { damage: 7, ttk: 5, survivability: 6, consistency: 5, speed: 2, acquisition: 0, control: 4, worstSurvival: 2 },
    softCost: false,
    hardRd: false,
  },
  {
    id: 'multi-cast',
    label: 'Multi-cast & extra turns',
    tagline: 'Extra casts, extra attacks and extra turns to overwhelm enemies.',
    sacrifices: 'Worst-case survivability and defensive tools.',
    weights: { damage: 8, ttk: 8, survivability: 2, consistency: 4, speed: 5, acquisition: 0, control: 2, worstSurvival: 0 },
    softCost: false,
    hardRd: false,
  },
  {
    id: 'dodge-control',
    label: 'Dodge / control lock',
    tagline: 'Survive through dodge/immunity plus hard control (Freeze, Sleep, Silence, Snare, Confusion, Fear).',
    sacrifices: 'Damage and clear speed.',
    weights: { damage: 3, ttk: 2, survivability: 8, consistency: 8, speed: 3, acquisition: 0, control: 8, worstSurvival: 5 },
    softCost: false,
    hardRd: false,
  },
  {
    id: 'minions-tribal',
    label: 'Minions / tribal',
    tagline: 'Minion summoning, sacrifice and all-same-family synergy.',
    sacrifices: 'Immediate burst and single-target focus.',
    weights: { damage: 6, ttk: 5, survivability: 5, consistency: 5, speed: 2, acquisition: 0, control: 5, worstSurvival: 1 },
    softCost: false,
    hardRd: false,
  },
];

export const DEFAULT_GOAL_PRESET_ID = 'balanced';

/** v4.1 goal preset ids → nearest v4.2 real-strategy preset (used when migrating stored configs). */
export const LEGACY_OPTIMIZER_PRESET_TARGETS: Readonly<Record<string, string>> = Object.freeze({
  damage: 'boss-killer',
  safe: 'never-die',
  control: 'dodge-control',
  budget: 'balanced',
});

export function legacyOptimizerPresetTarget(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  return LEGACY_OPTIMIZER_PRESET_TARGETS[id.trim().toLowerCase()] ?? null;
}

/**
 * Normalize a stored goal preset id: current ids and 'custom' pass through, v4.1 ids map to
 * their nearest new preset, and unknown/empty ids fall back (default 'balanced').
 */
export function normalizeOptimizerPresetId(id: unknown, fallback: string = DEFAULT_GOAL_PRESET_ID): string {
  if (typeof id !== 'string') return fallback;
  const raw = id.trim();
  if (!raw) return fallback;
  if (raw === 'custom') return 'custom';
  if (OPTIMIZER_GOAL_PRESETS.some((p) => p.id === raw)) return raw;
  const legacy = legacyOptimizerPresetTarget(raw);
  if (legacy) return legacy;
  return fallback;
}

export function optimizerGoalPreset(id: string | null | undefined): OptimizerGoalPresetDef | null {
  return OPTIMIZER_GOAL_PRESETS.find((p) => p.id === id) ?? null;
}

export type { OptimizerGoalWeights };
