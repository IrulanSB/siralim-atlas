/**
 * Authoritative readers/writers for global behavior defaults exposed in Settings.
 *
 * Every helper writes the exact localStorage keys the feature pages already read, so changes
 * apply on the next page load/render with no API changes. Pure with respect to the passed
 * storage object for unit tests.
 */
import type { StorageLike } from '../../lib/playbookStore';
import type { BackupStorage } from '../../lib/backup';
import { clearLocalKeys } from '../../lib/backup';
import {
  LEGACY_SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, SIM_OPTIONS_KEY, isLegacyDefaultSimOptions, normalizeSimOptions,
} from '../../lib/sim/settings';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS, type FusionPolicy, type GearMode, type SimOptions } from '../../lib/sim/types';
import {
  DEFAULT_CONTROL_WEIGHT, DEFAULT_WORST_SURVIVAL_WEIGHT, EMPTY_OPTIMIZER_CONSTRAINTS, GEAR_POLICIES, PARTNER_POOL_SCOPES,
  normalizeGoals, type GearPolicy, type OptimizeConfig, type OptimizerConstraintsExtended, type OptimizerGearCaps,
  type OptimizerGoalWeights, type OptimizerSlotLocks, type PartnerPoolScope,
} from '../../lib/sim/optimizerTypes';
import {
  DEFAULT_GOAL_PRESET_ID, OPTIMIZER_GOAL_PRESETS, legacyOptimizerPresetTarget, normalizeOptimizerPresetId,
  optimizerGoalPreset, type OptimizerGoalPresetDef,
} from '../../lib/sim/optimizerPresets';
import { isAtlasGuideStageId } from '../../lib/stagePresets';
import {
  OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, deleteOptimizePreset,
  listOptimizePresets, saveOptimizePreset, type OptimizePreset,
} from '../../lib/optimizeStore';
import {
  playbookConfigGlobalKey, playbookDefaultsKey, playbookConfigBuildPrefix, playbookBuildPrefix,
  playbookProgressPrefix, playbookSnapshotPrefix,
} from './settingsKeys';
import {
  DEFAULT_PLAYBOOK_SECTIONS, PLAYBOOK_PRESETS, PLAYBOOK_SECTIONS, applyPlaybookPreset, defaultPlaybookConfig,
  normalizePlaybookConfig, normalizeSectionOrder,
  type PlaybookConfig, type PlaybookPreset, type PlaybookSectionId,
} from '../../lib/playbookStore';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, DEFAULT_ADVISOR_PREFS, loadAdvisorPrefs, saveAdvisorPrefs,
  type AdvisorPrefs,
} from '../../lib/advisor/prefs';
import type { AdvisorCategory } from '../../lib/advisor/types';
import { FAVORITES_KEY, RECENTS_KEY } from '../codex/codexPrefs';
import { REPLAY_SPEED_STORAGE_KEY, normalizeReplaySpeed, type ReplaySpeed } from '../sim/replay/plan';
import {
  clearComparePicks, loadComparePicks, normalizeCompareKeys, saveComparePicks,
} from '../../lib/compare';
import {
  clearCompareScenarioSet, loadCompareScenarioSet, saveCompareScenarioSet,
} from '../../lib/compareShare';
import {
  encodeScenarioPlanWire, parseScenarioPlanWire, type CompareScenarioPlan,
} from '../../lib/sim/compareScenarios';

export {
  FAVORITES_KEY, RECENTS_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY,
  OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, ADVISOR_PREFS_KEY,
  ADVISOR_DISMISSED_PREFIX, OPTIMIZER_GOAL_PRESETS,
};

/** Additional key constants that are private in their owning store modules. */
export const PLAYBOOK_DEFAULTS_KEY = playbookDefaultsKey();
export const PLAYBOOK_CONFIG_GLOBAL_KEY = playbookConfigGlobalKey();
export const PLAYBOOK_BUILD_PREFIX = playbookBuildPrefix();
export const PLAYBOOK_CONFIG_BUILD_PREFIX = playbookConfigBuildPrefix();
export const PLAYBOOK_PROGRESS_PREFIX = playbookProgressPrefix();
export const PLAYBOOK_SNAPSHOT_PREFIX = playbookSnapshotPrefix();

export const COMPARE_DEFAULTS_KEY = 'atlas.compare.defaults.v1';
export const COMPARE_DEFAULT_PICKS_KEY = 'atlas.compare.default.picks.v1';
export const COMPARE_DEFAULT_SET_KEY = 'atlas.compare.default.set.v1';
export const COMPARE_PICKS_PREFIX = 'atlas.compare.picks.v1.';
export const COMPARE_SET_PREFIX = 'atlas.compare.set.v1.';

/* --------------------------------------------------------------------------
   Sim + replay defaults
   -------------------------------------------------------------------------- */

export function readSimDefaults(storage: StorageLike | null): SimOptions {
  if (!storage) return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  const current = readJson(storage, SIM_OPTIONS_KEY);
  if (current != null) return normalizeSimOptions(current);
  for (const legacyKey of [LEGACY_SIM_OPTIONS_V2_KEY, LEGACY_SIM_OPTIONS_KEY]) {
    const legacy = readJson(storage, legacyKey);
    if (legacy != null && !isLegacyDefaultSimOptions(legacy)) return normalizeSimOptions(legacy);
  }
  return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
}

/**
 * Keep an existing global Optimizer config's embedded sim snapshot aligned with Sim defaults so
 * saving Sim defaults cannot be silently overridden by stale optimizer data (Optimize merges raw.sim).
 */
function syncGlobalOptimizeSim(storage: StorageLike, sim: SimOptions): void {
  const raw = readJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY);
  if (!isObject(raw)) return;
  try {
    storage.setItem(OPTIMIZE_CONFIG_GLOBAL_KEY, JSON.stringify({ ...raw, sim: normalizeSimOptions(sim) }));
  } catch {
    // ignore
  }
}

export function writeSimDefaults(options: SimOptions, storage: StorageLike | null): SimOptions {
  const normalized = normalizeSimOptions(options);
  if (storage) {
    try {
      storage.setItem(SIM_OPTIONS_KEY, JSON.stringify(normalized));
    } catch {
      // storage blocked/full: UI still reflects normalized values for this session
    }
    syncGlobalOptimizeSim(storage, normalized);
  }
  return normalized;
}

export function resetSimDefaults(storage: StorageLike | null): SimOptions {
  const defaults = normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  if (storage) {
    for (const key of [SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, LEGACY_SIM_OPTIONS_KEY]) {
      try { storage.removeItem(key); } catch { /* ignore */ }
    }
    syncGlobalOptimizeSim(storage, defaults);
  }
  return defaults;
}

export function readReplayDefaults(storage: StorageLike | null): ReplaySpeed {
  if (!storage) return 1;
  try {
    const raw = storage.getItem(REPLAY_SPEED_STORAGE_KEY);
    if (raw == null || raw.trim() === '') return 1;
    // localStorage stores strings; coerce before the shared numeric normalizer.
    return normalizeReplaySpeed(typeof raw === 'string' ? Number(raw) : raw);
  } catch {
    return 1;
  }
}

export function writeReplayDefaults(speed: unknown, storage: StorageLike | null): ReplaySpeed {
  const coerced = typeof speed === 'string' && speed.trim() !== '' ? Number(speed) : speed;
  const normalized = normalizeReplaySpeed(coerced);
  if (storage) {
    try {
      storage.setItem(REPLAY_SPEED_STORAGE_KEY, String(normalized));
    } catch {
      // ignore
    }
  }
  return normalized;
}

export function resetReplayDefaults(storage: StorageLike | null): ReplaySpeed {
  if (storage) {
    try { storage.removeItem(REPLAY_SPEED_STORAGE_KEY); } catch { /* ignore */ }
  }
  return 1;
}

/* --------------------------------------------------------------------------
   Optimizer global config + named presets
   -------------------------------------------------------------------------- */

const MAX_OPTIMIZE_RD = 99999;

function readJson(storage: StorageLike, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function defaultMoves(): Record<string, boolean> {
  // v4.2: NO move groups selected by default; the player opts into what Optimize may change.
  return {
    roster: false, fusions: false, order: false, traits: false, gems: false,
    artifacts: false, relics: false, perks: false, cards: false,
  };
}

/** Mirror of the default config produced by the Optimize page (without needing app data). */
export function defaultGlobalOptimizeConfig(sim: SimOptions = DEFAULT_SIM_OPTIONS): OptimizeConfig {
  return {
    version: 1,
    sim: cloneJson(normalizeSimOptions(sim)),
    goals: { ...DEFAULT_GOALS, control: DEFAULT_CONTROL_WEIGHT, worstSurvival: DEFAULT_WORST_SURVIVAL_WEIGHT },
    preset: 'balanced',
    moves: defaultMoves(),
    fusionPolicy: 'prefer',
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    candidateMode: 'all',
    customPoolIds: [],
    specMode: 'lock',
    allowedSpecIds: null,
    softCost: false,
    hardRdEnabled: false,
    hardRd: 240,
    maxCostEnabled: false,
    maxCost: 100000,
    constraints: cloneJson(EMPTY_OPTIMIZER_CONSTRAINTS),
    locks: {},
    stageId: null,
    gearCaps: null,
  };
}

function normalizeConstraints(raw: unknown): OptimizerConstraintsExtended {
  const base = cloneJson(EMPTY_OPTIMIZER_CONSTRAINTS);
  if (!isObject(raw)) return base;
  for (const key of Object.keys(base) as (keyof OptimizerConstraintsExtended)[]) {
    if (key === 'maxAcquisitionCost') {
      base.maxAcquisitionCost = typeof raw.maxAcquisitionCost === 'number' && Number.isFinite(raw.maxAcquisitionCost)
        ? Math.max(0, Math.round(raw.maxAcquisitionCost))
        : null;
    } else if (Array.isArray(raw[key])) {
      (base[key] as string[]) = (raw[key] as unknown[]).filter((x): x is string => typeof x === 'string');
    }
  }
  return base;
}

function normalizeLocks(raw: unknown): OptimizerSlotLocks {
  const out: OptimizerSlotLocks = {};
  if (!isObject(raw)) return out;
  const keys: (keyof OptimizerSlotLocks)[] = ['creature', 'fusion', 'position', 'gear', 'artifact', 'gems', 'traits', 'relic'];
  for (const key of keys) {
    const arr = raw[key];
    if (Array.isArray(arr)) out[key] = Array.from({ length: 6 }, (_, i) => arr[i] === true);
  }
  return out;
}

function normalizeGearCaps(raw: unknown): OptimizerGearCaps | null {
  if (!isObject(raw)) return null;
  return { ...(raw as OptimizerGearCaps) };
}

/** Normalize a stored/partial optimizer config over a known-good base. */
export function normalizeGlobalOptimizeConfig(raw: unknown, base: OptimizeConfig = defaultGlobalOptimizeConfig()): OptimizeConfig {
  if (!isObject(raw)) return cloneJson(base);
  const goals = normalizeGoals(raw.goals as OptimizerGoalWeights | undefined);
  const moves: Record<string, boolean> = { ...defaultMoves() };
  if (isObject(raw.moves)) {
    for (const id of Object.keys(moves)) {
      if (raw.moves[id] !== undefined) moves[id] = raw.moves[id] !== false;
    }
  }
  const fusionPolicy: FusionPolicy = raw.fusionPolicy === 'any' || raw.fusionPolicy === 'require-all' || raw.fusionPolicy === 'preserve-existing'
    ? raw.fusionPolicy
    : 'prefer';
  const gearPolicy: GearPolicy = raw.gearPolicy === 'upgrade' || raw.gearPolicy === 'keep' ? raw.gearPolicy : 'free';
  const partnerPoolScope: PartnerPoolScope = raw.partnerPoolScope === 'any' || raw.partnerPoolScope === 'current' ? raw.partnerPoolScope : 'same';
  const simRaw = isObject(raw.sim) && !isLegacyDefaultSimOptions(raw.sim) ? raw.sim : base.sim;
  let sim = normalizeSimOptions(simRaw);

  // v4.1 preset ids (damage/safe/control/budget) migrate to their nearest v4.2 preset,
  // including that preset's weights, cost flags and objective. Unknown ids fall back to balanced.
  const rawPreset = typeof raw.preset === 'string' ? raw.preset.trim() : '';
  const legacyTarget = legacyOptimizerPresetTarget(rawPreset);
  const knownRawPreset = optimizerGoalPreset(rawPreset);
  const preset = normalizeOptimizerPresetId(rawPreset || undefined, base.preset || DEFAULT_GOAL_PRESET_ID);
  const migratedPreset = legacyTarget
    ? optimizerGoalPreset(legacyTarget)
    : (!knownRawPreset && rawPreset !== 'custom' && rawPreset !== '' ? optimizerGoalPreset(preset) : null);
  if (migratedPreset) {
    sim = normalizeSimOptions({
      ...sim,
      objective: migratedPreset.objective ?? 'clear',
      survivalTurns: migratedPreset.objective === 'survival'
        ? (migratedPreset.survivalTurns ?? sim.survivalTurns ?? 5)
        : 5,
    });
  }
  const finalGoals = migratedPreset ? normalizeGoals(migratedPreset.weights) : goals;
  const finalSoftCost = migratedPreset ? migratedPreset.softCost : raw.softCost === true;
  const finalHardRdEnabled = migratedPreset ? migratedPreset.hardRd : raw.hardRdEnabled === true;
  const finalHardRd = migratedPreset && migratedPreset.hardRd
    ? 240
    : typeof raw.hardRd === 'number' && Number.isFinite(raw.hardRd)
      ? Math.max(1, Math.min(MAX_OPTIMIZE_RD, Math.round(raw.hardRd)))
      : base.hardRd;
  return {
    version: 1,
    sim,
    goals: finalGoals,
    preset,
    moves,
    fusionPolicy,
    gearPolicy,
    partnerPoolScope,
    candidateMode: typeof raw.candidateMode === 'string' && raw.candidateMode ? raw.candidateMode : base.candidateMode,
    customPoolIds: Array.isArray(raw.customPoolIds)
      ? raw.customPoolIds.filter((x): x is string => typeof x === 'string')
      : [],
    specMode: raw.specMode === 'choose' ? 'choose' : 'lock',
    allowedSpecIds: Array.isArray(raw.allowedSpecIds)
      ? raw.allowedSpecIds.filter((x): x is string => typeof x === 'string')
      : null,
    softCost: finalSoftCost,
    hardRdEnabled: finalHardRdEnabled,
    hardRd: finalHardRd,
    maxCostEnabled: raw.maxCostEnabled === true,
    maxCost: typeof raw.maxCost === 'number' && Number.isFinite(raw.maxCost)
      ? Math.max(0, Math.round(raw.maxCost))
      : base.maxCost,
    constraints: normalizeConstraints(raw.constraints),
    locks: normalizeLocks(raw.locks),
    stageId: isAtlasGuideStageId(raw.stageId) ? raw.stageId : null,
    gearCaps: normalizeGearCaps(raw.gearCaps ?? raw.stageCaps),
  };
}

/** Load the global Optimizer config (falls back to fresh defaults; per-build configs are untouched). */
export function readGlobalOptimizeConfig(storage: StorageLike | null): OptimizeConfig {
  const base = defaultGlobalOptimizeConfig(readSimDefaults(storage));
  if (!storage) return base;
  const raw = readJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY);
  if (!isObject(raw)) return base;
  return normalizeGlobalOptimizeConfig(raw, base);
}

export function hasGlobalOptimizeConfig(storage: StorageLike | null): boolean {
  if (!storage) return false;
  const raw = readJson(storage, OPTIMIZE_CONFIG_GLOBAL_KEY);
  return isObject(raw);
}

/**
 * Merge the optimizer config's embedded sim override over stored Sim defaults while keeping
 * unrelated stored sim options. Preset objective/survivalTurns are authoritative for known
 * presets; custom configs keep their own sim objective/survivalTurns.
 */
function mergeGlobalOptimizeSim(config: OptimizeConfig, storage: StorageLike | null): SimOptions {
  const stored = normalizeSimOptions(readSimDefaults(storage));
  const provided = isObject(config.sim) ? normalizeSimOptions(config.sim) : stored;
  const presetId = typeof config.preset === 'string' && config.preset !== 'custom'
    ? normalizeOptimizerPresetId(config.preset, '')
    : '';
  const preset = presetId && presetId !== 'custom' ? optimizerGoalPreset(presetId) : null;
  const objective = preset ? (preset.objective ?? 'clear') : (provided.objective ?? stored.objective);
  const survivalTurns = objective === 'survival'
    ? (preset?.survivalTurns ?? provided.survivalTurns ?? stored.survivalTurns ?? 5)
    : 5;
  return normalizeSimOptions({ ...stored, objective, survivalTurns });
}

/** Persist only the global fallback config; per-build configs stay intact. */
export function writeGlobalOptimizeConfig(config: OptimizeConfig, storage: StorageLike | null): OptimizeConfig {
  const sim = mergeGlobalOptimizeSim(config, storage);
  const base = defaultGlobalOptimizeConfig(sim);
  const normalized = { ...normalizeGlobalOptimizeConfig(config, base), sim };
  if (storage) {
    try {
      storage.setItem(OPTIMIZE_CONFIG_GLOBAL_KEY, JSON.stringify(normalized));
    } catch {
      // ignore quota/blocked storage
    }
  }
  return normalized;
}

export function resetGlobalOptimizeConfig(storage: StorageLike | null): OptimizeConfig {
  if (storage) {
    try { storage.removeItem(OPTIMIZE_CONFIG_GLOBAL_KEY); } catch { /* ignore */ }
  }
  const defaults = defaultGlobalOptimizeConfig(readSimDefaults(storage));
  return defaults;
}

/** Goal presets shared with the Optimize page (single source: optimizerPresets.ts). */
export type { OptimizerGoalPresetDef };

export function applyOptimizerGoalPreset(config: OptimizeConfig, presetId: string): OptimizeConfig {
  const preset = optimizerGoalPreset(presetId) ?? optimizerGoalPreset(legacyOptimizerPresetTarget(presetId) ?? '');
  if (!preset) {
    return normalizeGlobalOptimizeConfig({ ...config, preset: 'custom' }, config);
  }
  // Preset objective is authoritative: presets with no objective (balanced, DoT, stat stack, etc.)
  // reset any prior objective override back to Clear (and survivalTurns back to the 5-turn default).
  const objective = preset.objective ?? 'clear';
  const survivalTurns = objective === 'survival'
    ? (preset.survivalTurns ?? config.sim.survivalTurns ?? 5)
    : 5;
  const sim = { ...config.sim, objective, survivalTurns };
  return normalizeGlobalOptimizeConfig({
    ...config,
    sim,
    preset: preset.id,
    goals: normalizeGoals(preset.weights),
    softCost: preset.softCost,
    hardRdEnabled: preset.hardRd,
    ...(preset.hardRd ? { hardRd: 240 } : {}),
  }, config);
}

export const OPTIMIZER_GEAR_POLICIES = GEAR_POLICIES;
export const OPTIMIZER_PARTNER_SCOPES = PARTNER_POOL_SCOPES;

export function listGlobalOptimizePresets(storage: StorageLike | null): OptimizePreset[] {
  return listOptimizePresets(storage);
}

export function saveGlobalOptimizePreset(name: string, storage: StorageLike | null, now?: string): OptimizePreset[] {
  const config = readGlobalOptimizeConfig(storage);
  return saveOptimizePreset(name, config, storage, now);
}

export function deleteGlobalOptimizePreset(name: string, storage: StorageLike | null): OptimizePreset[] {
  return deleteOptimizePreset(name, storage);
}

/** Load a named preset's config as the global default. Returns null when the preset is missing. */
export function applyGlobalOptimizePreset(name: string, storage: StorageLike | null): OptimizeConfig | null {
  const wanted = name.trim().toLowerCase();
  const preset = listOptimizePresets(storage).find((p) => p.name.toLowerCase() === wanted);
  if (!preset) return null;
  const storedSim = normalizeSimOptions(readSimDefaults(storage));
  const base = defaultGlobalOptimizeConfig(storedSim);
  const normalizedPreset = normalizeGlobalOptimizeConfig(preset.config, base);
  const sim = mergeGlobalOptimizeSim(normalizedPreset, storage);
  const config = { ...normalizedPreset, sim };
  if (storage) {
    try { storage.setItem(OPTIMIZE_CONFIG_GLOBAL_KEY, JSON.stringify(config)); } catch { /* ignore */ }
  }
  return config;
}

/* --------------------------------------------------------------------------
   Playbook global defaults
   -------------------------------------------------------------------------- */

export function readPlaybookDefaults(storage: StorageLike | null): PlaybookConfig {
  const base = defaultPlaybookConfig();
  if (!storage) return base;
  try {
    const rawV2 = storage.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY);
    if (rawV2 != null) return normalizePlaybookConfig(JSON.parse(rawV2), base);
  } catch {
    // fall through to legacy sections key
  }
  try {
    const rawV1 = storage.getItem(PLAYBOOK_DEFAULTS_KEY);
    if (rawV1 != null) {
      return { ...base, sections: normalizeSectionOrder(JSON.parse(rawV1)), detail: { ...base.detail } };
    }
  } catch {
    // ignore malformed legacy data
  }
  return base;
}

export function writePlaybookDefaults(config: PlaybookConfig, storage: StorageLike | null): PlaybookConfig {
  const normalized = normalizePlaybookConfig(config);
  if (storage) {
    try {
      storage.setItem(PLAYBOOK_CONFIG_GLOBAL_KEY, JSON.stringify(normalized));
      storage.setItem(PLAYBOOK_DEFAULTS_KEY, JSON.stringify(normalized.sections));
    } catch {
      // ignore quota/blocked storage
    }
  }
  return normalized;
}

export function resetPlaybookDefaults(storage: StorageLike | null): PlaybookConfig {
  if (storage) {
    for (const key of [PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY]) {
      try { storage.removeItem(key); } catch { /* ignore */ }
    }
  }
  return defaultPlaybookConfig();
}

export function applyPlaybookDefaultPreset(config: PlaybookConfig, preset: PlaybookPreset): PlaybookConfig {
  return normalizePlaybookConfig(applyPlaybookPreset(config, preset), config);
}

export function setPlaybookDefaultSection(config: PlaybookConfig, sectionId: PlaybookSectionId, enabled: boolean): PlaybookConfig {
  const has = config.sections.includes(sectionId);
  if (enabled === has) return config;
  const next = enabled
    ? [...config.sections, sectionId]
    : config.sections.filter((id) => id !== sectionId);
  return normalizePlaybookConfig({ ...config, sections: normalizeSectionOrder(next, config.sections) }, config);
}

export function movePlaybookDefaultSection(config: PlaybookConfig, sectionId: PlaybookSectionId, delta: -1 | 1): PlaybookConfig {
  const index = config.sections.indexOf(sectionId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= config.sections.length) return config;
  const next = [...config.sections];
  [next[index], next[target]] = [next[target], next[index]];
  return normalizePlaybookConfig({ ...config, sections: normalizeSectionOrder(next, config.sections) }, config);
}

/** All Playbook sections in display order: enabled ones in configured order, then the rest canonically. */
export function orderedPlaybookDefaultSections(config: PlaybookConfig): PlaybookConfig['sections'] {
  const enabled = [...config.sections];
  const seen = new Set(enabled);
  const rest = PLAYBOOK_SECTIONS.map((s) => s.id).filter((id) => !seen.has(id));
  return [...enabled, ...rest];
}

export {
  DEFAULT_PLAYBOOK_SECTIONS, PLAYBOOK_PRESETS, PLAYBOOK_SECTIONS, defaultPlaybookConfig,
};

/* --------------------------------------------------------------------------
   Advisor defaults + dismissals
   -------------------------------------------------------------------------- */

export function readAdvisorDefaults(storage: StorageLike | null): AdvisorPrefs {
  return loadAdvisorPrefs(storage);
}

export function writeAdvisorDefaults(prefs: Partial<AdvisorPrefs>, storage: StorageLike | null): AdvisorPrefs {
  return saveAdvisorPrefs(prefs, storage);
}

export function resetAdvisorDefaults(storage: StorageLike | null): AdvisorPrefs {
  if (storage) {
    try { storage.removeItem(ADVISOR_PREFS_KEY); } catch { /* ignore */ }
  }
  return { ...DEFAULT_ADVISOR_PREFS, hiddenCategories: [] };
}

export function toggleAdvisorHiddenCategory(prefs: AdvisorPrefs, category: AdvisorCategory, hidden: boolean): AdvisorPrefs {
  const next = hidden
    ? Array.from(new Set([...prefs.hiddenCategories, category]))
    : prefs.hiddenCategories.filter((c) => c !== category);
  return { ...prefs, hiddenCategories: next };
}

export interface AdvisorDismissalStats {
  buildCount: number;
  hashCount: number;
}

export function readAdvisorDismissalStats(storage: BackupStorage | null): AdvisorDismissalStats {
  if (!storage) return { buildCount: 0, hashCount: 0 };
  let buildCount = 0;
  let hashCount = 0;
  try {
    const length = typeof storage.length === 'number' && Number.isFinite(storage.length) ? storage.length : 0;
    for (let i = 0; i < length; i += 1) {
      let key: string | null = null;
      try { key = storage.key?.(i) ?? null; } catch { key = null; }
      if (!key || !key.startsWith(ADVISOR_DISMISSED_PREFIX)) continue;
      buildCount += 1;
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? '[]') as unknown;
        if (Array.isArray(parsed)) hashCount += parsed.filter((x) => typeof x === 'string' && x.length > 0).length;
      } catch {
        // malformed entry still counts as one dismissed store
      }
    }
  } catch {
    // hostile storage
  }
  return { buildCount, hashCount };
}

/** Remove per-build Advisor dismissal lists. Returns the removed keys (sorted). */
export function clearAdvisorDismissals(storage: BackupStorage | null): string[] {
  if (!storage) return [];
  return clearLocalKeys(storage, { prefixes: [ADVISOR_DISMISSED_PREFIX] });
}

/* --------------------------------------------------------------------------
   Compare defaults (persistent keys + saved session snapshot + session reset)
   -------------------------------------------------------------------------- */

export interface CompareDefaults {
  version: 1;
  /** 'auto' = let Compare auto-pick scenarios; 'custom' = use the saved custom scenario set. */
  scenarioMode: 'auto' | 'custom';
  /** 'sim' = inherit Sim & replay defaults; 'custom' = use baseSettings below. */
  baseMode: 'sim' | 'custom';
  baseSettings: SimOptions | null;
}

export const DEFAULT_COMPARE_DEFAULTS: CompareDefaults = {
  version: 1,
  scenarioMode: 'auto',
  baseMode: 'sim',
  baseSettings: null,
};

function sanitizeCompareDefaults(raw: unknown): CompareDefaults {
  if (!isObject(raw)) return { ...DEFAULT_COMPARE_DEFAULTS };
  const baseSettings = isObject(raw.baseSettings) ? normalizeSimOptions(raw.baseSettings) : null;
  return {
    version: 1,
    scenarioMode: raw.scenarioMode === 'custom' ? 'custom' : 'auto',
    baseMode: raw.baseMode === 'custom' && baseSettings ? 'custom' : 'sim',
    baseSettings,
  };
}

export function readCompareDefaults(storage: StorageLike | null): CompareDefaults {
  if (!storage) return { ...DEFAULT_COMPARE_DEFAULTS };
  return sanitizeCompareDefaults(readJson(storage, COMPARE_DEFAULTS_KEY));
}

export function writeCompareDefaults(defaults: Partial<CompareDefaults>, storage: StorageLike | null): CompareDefaults {
  const current = readCompareDefaults(storage);
  const merged = sanitizeCompareDefaults({ ...current, ...defaults, version: 1 });
  if (storage) {
    try { storage.setItem(COMPARE_DEFAULTS_KEY, JSON.stringify(merged)); } catch { /* ignore */ }
  }
  return merged;
}

export function readCompareDefaultPicks(storage: StorageLike | null): string[] {
  if (!storage) return [];
  return normalizeCompareKeys(readJson(storage, COMPARE_DEFAULT_PICKS_KEY));
}

export function writeCompareDefaultPicks(keys: unknown, storage: StorageLike | null): string[] {
  const normalized = normalizeCompareKeys(keys);
  if (storage) {
    try {
      if (normalized.length === 0) storage.removeItem(COMPARE_DEFAULT_PICKS_KEY);
      else storage.setItem(COMPARE_DEFAULT_PICKS_KEY, JSON.stringify(normalized));
    } catch {
      // ignore
    }
  }
  return normalized;
}

export function readCompareDefaultSet(storage: StorageLike | null): CompareScenarioPlan | null {
  if (!storage) return null;
  const raw = readJson(storage, COMPARE_DEFAULT_SET_KEY);
  if (!raw) return null;
  const parsed = parseScenarioPlanWire(raw);
  return parsed.plan;
}

export function writeCompareDefaultSet(plan: CompareScenarioPlan | null, storage: StorageLike | null): CompareScenarioPlan | null {
  if (storage) {
    try {
      if (!plan) storage.removeItem(COMPARE_DEFAULT_SET_KEY);
      else storage.setItem(COMPARE_DEFAULT_SET_KEY, JSON.stringify(encodeScenarioPlanWire(plan)));
    } catch {
      // ignore
    }
  }
  return plan;
}

export interface CompareSessionSummary {
  picksCount: number;
  hasSet: boolean;
  setMode: 'auto' | 'custom' | null;
  scenarioCount: number;
}

export function readCompareSessionSummary(session: StorageLike | null): CompareSessionSummary {
  if (!session) return { picksCount: 0, hasSet: false, setMode: null, scenarioCount: 0 };
  const picks = loadComparePicks('global', session);
  const stored = loadCompareScenarioSet('global', session);
  const plan = stored && !stored.invalid ? stored.plan : null;
  return {
    picksCount: picks.length,
    hasSet: !!plan,
    setMode: plan?.mode ?? null,
    scenarioCount: plan?.picks.length ?? 0,
  };
}

export interface CompareSessionCapture {
  defaults: CompareDefaults;
  picks: string[];
  scenarioSet: CompareScenarioPlan | null;
  saved: boolean;
}

/** Remember the current global Compare session picks/scenario set as local persistent defaults. */
export function captureCompareSessionDefaults(
  local: StorageLike | null,
  session: StorageLike | null,
): CompareSessionCapture {
  const current = readCompareDefaults(local);
  if (!session) {
    return {
      defaults: current,
      picks: readCompareDefaultPicks(local),
      scenarioSet: readCompareDefaultSet(local),
      saved: false,
    };
  }
  const picks = loadComparePicks('global', session);
  const stored = loadCompareScenarioSet('global', session);
  const rawPlan = stored && !stored.invalid ? stored.plan : null;
  const plan: CompareScenarioPlan | null = rawPlan && rawPlan.picks.length > 0
    ? { ...rawPlan, mode: 'custom' }
    : null;
  if (picks.length === 0 && !plan) {
    return {
      defaults: current,
      picks: readCompareDefaultPicks(local),
      scenarioSet: readCompareDefaultSet(local),
      saved: false,
    };
  }
  if (picks.length > 0) writeCompareDefaultPicks(picks, local);
  if (plan) writeCompareDefaultSet(plan, local);
  const defaults = writeCompareDefaults(
    { ...current, scenarioMode: plan ? 'custom' : current.scenarioMode },
    local,
  );
  return {
    defaults,
    picks: picks.length > 0 ? picks : readCompareDefaultPicks(local),
    scenarioSet: plan ?? readCompareDefaultSet(local),
    saved: true,
  };
}

/** Push saved Compare picks/scenario set into the current session so Compare picks them up on next visit. */
export function applyCompareDefaultsToSession(
  local: StorageLike | null,
  session: StorageLike | null,
): { picks: number; scenarioSet: boolean } {
  if (!session) return { picks: 0, scenarioSet: false };
  const defaults = readCompareDefaults(local);
  const picks = readCompareDefaultPicks(local);
  const plan = defaults.scenarioMode === 'custom' ? readCompareDefaultSet(local) : null;
  if (picks.length > 0) saveComparePicks('global', picks, session);
  else clearComparePicks('global', session);
  if (plan && plan.picks.length > 0) saveCompareScenarioSet('global', plan, session);
  else clearCompareScenarioSet('global', session);
  return { picks: picks.length, scenarioSet: !!(plan && plan.picks.length > 0) };
}

/** Clear saved Compare picks/sets (session + local defaults) while keeping base default settings. */
export function clearCompareSavedPicksAndSets(
  local: StorageLike | null,
  session: StorageLike | null,
): string[] {
  const removed: string[] = [];
  if (local) {
    removed.push(...clearLocalKeys(local, { keys: [COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY] }));
    try {
      if (local.getItem(COMPARE_DEFAULTS_KEY) != null) {
        const current = readCompareDefaults(local);
        if (current.scenarioMode !== 'auto') writeCompareDefaults({ ...current, scenarioMode: 'auto' }, local);
      }
    } catch {
      // ignore
    }
  }
  if (session) {
    removed.push(...clearLocalKeys(session, { prefixes: [COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX] }));
  }
  return removed.sort();
}

/** Resolve the persisted Compare base settings (custom override or Sim defaults). */
export function resolveCompareBaseDefaults(local: StorageLike | null): { mode: 'sim' | 'custom'; options: SimOptions } {
  const defaults = readCompareDefaults(local);
  if (defaults.baseMode === 'custom' && defaults.baseSettings) {
    return { mode: 'custom', options: defaults.baseSettings };
  }
  return { mode: 'sim', options: readSimDefaults(local) };
}

export function copySimDefaultsToCompareBase(local: StorageLike | null): CompareDefaults {
  return writeCompareDefaults({
    ...readCompareDefaults(local),
    baseMode: 'custom',
    baseSettings: readSimDefaults(local),
  }, local);
}

/** Reset every Compare default key (defaults + saved picks + saved scenario set). */
export function resetCompareDefaults(local: StorageLike | null): CompareDefaults {
  if (local) {
    for (const key of [COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY]) {
      try { local.removeItem(key); } catch { /* ignore */ }
    }
  }
  return { ...DEFAULT_COMPARE_DEFAULTS };
}

export interface ResolvedCompareDefaults {
  /** How the initial base simulator options were resolved. */
  baseMode: 'sim' | 'custom';
  /** Sim defaults or the stored custom Compare base. */
  baseSettings: SimOptions;
  /** Effective scenario mode: custom only when a usable saved set exists. */
  scenarioMode: 'auto' | 'custom';
  /** Saved default picks from Settings (empty when none). */
  defaultPicks: string[];
  /** Saved custom scenario set when scenarioMode is custom (null otherwise). */
  defaultSet: CompareScenarioPlan | null;
}

/** Resolve the Compare page's launch defaults from the Settings keys in one normalized pass. */
export function resolveCompareDefaults(storage: StorageLike | null): ResolvedCompareDefaults {
  const defaults = readCompareDefaults(storage);
  const base = resolveCompareBaseDefaults(storage);
  const storedSet = readCompareDefaultSet(storage);
  const defaultSet = defaults.scenarioMode === 'custom' && storedSet && storedSet.picks.length > 0
    ? { ...storedSet, mode: 'custom' as const }
    : null;
  return {
    baseMode: base.mode,
    baseSettings: base.options,
    scenarioMode: defaultSet ? 'custom' : 'auto',
    defaultPicks: readCompareDefaultPicks(storage),
    defaultSet,
  };
}
