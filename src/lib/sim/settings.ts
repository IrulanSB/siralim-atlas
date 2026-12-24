import type {
  BaselineOptions, GearMode, ScenarioEnemySpec, SimEncounter, SimEnemyGem, SimOptions, SimScenario,
} from './types';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { StorageLike } from '../playbookStore';

export const SIM_OPTIONS_KEY = 'atlas.sim.options.v3';
export const LEGACY_SIM_OPTIONS_V2_KEY = 'atlas.sim.options.v2';
export const LEGACY_SIM_OPTIONS_KEY = 'atlas.sim.options.v1';

/**
 * v4.1 stored the old built-in defaults (Training Dummy, horizon 5, neutral personality...).
 * Treat that exact default-shaped payload as "never customized" so upgraded users actually get
 * the v4.2 real-scenario defaults instead of keeping a silent stale copy.
 */
export function isLegacyDefaultSimOptions(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  const b = (o.baseline && typeof o.baseline === 'object' ? o.baseline : {}) as Record<string, unknown>;
  const dummy = (o.dummy && typeof o.dummy === 'object' ? o.dummy : {}) as Record<string, unknown>;
  return o.scenario === 'dummy'
    && (o.level === undefined || Number(o.level) === 100)
    && (o.horizon === undefined || Number(o.horizon) === 5)
    && (o.gearMode === undefined || o.gearMode === 'benchmark')
    && (o.realmDepth === undefined || Number(o.realmDepth) === 1)
    && (o.scenarioId == null)
    && (o.enemyLevel == null)
    && (o.encounter == null)
    && (o.difficulty == null || Number(o.difficulty) === 0)
    && (o.instability == null || Number(o.instability) === 0)
    && (o.objective == null || o.objective === 'clear')
    && (o.survivalTurns == null || Number(o.survivalTurns) === 5)
    && (!b.guildBonuses) && (!b.mastery) && (!b.knowledge) && (!b.personality)
    && (dummy.hp == null) && (dummy.defense == null);
}

export const MAX_ENCOUNTER_WAVES = 10;
export const MAX_ENCOUNTER_ENEMIES_PER_WAVE = 6;
export const MAX_ENEMY_TRAITS = 6;
export const MAX_ENEMY_GEMS = 6;
export const MAX_GEM_PROPERTIES = 3;

const SIM_SCENARIOS: readonly SimScenario[] = ['dummy', 'realm', 'boss', 'library', 'custom'];

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore
  }
  return null;
}

function asFiniteNumber(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampNumber(v: unknown, fallback: number, min: number, max: number): number {
  return asFiniteNumber(v, fallback, min, max);
}

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  return Math.round(asFiniteNumber(v, fallback, min, max));
}

function trimString(v: unknown, maxLen = 200): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function normalizeOptionalLevel(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(100000, Math.round(n)));
}

function sanitizeStringList(v: unknown, max: number, itemMaxLen = 200): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (out.length >= max) break;
    const s = trimString(raw, itemMaxLen);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function sanitizeGems(v: unknown): SimEnemyGem[] {
  if (!Array.isArray(v)) return [];
  const out: SimEnemyGem[] = [];
  for (const raw of v) {
    if (out.length >= MAX_ENEMY_GEMS) break;
    if (!raw || typeof raw !== 'object') continue;
    const g = raw as { spellId?: unknown; tier?: unknown; propertyIds?: unknown };
    const spellId = trimString(g.spellId, 200);
    if (!spellId) continue;
    const tier = clampInt(g.tier, 1, 1, 15);
    const propIds = sanitizeStringList(g.propertyIds, MAX_GEM_PROPERTIES, 200);
    const gem: SimEnemyGem = { spellId, tier };
    if (propIds.length) gem.propertyIds = propIds;
    out.push(gem);
  }
  return out;
}

function sanitizeProxyStats(v: unknown): ScenarioEnemySpec['proxyStats'] | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const p = v as Record<string, unknown>;
  const keys = ['health', 'attack', 'intelligence', 'defense', 'speed'] as const;
  const out: { health: number; attack: number; intelligence: number; defense: number; speed: number } = {
    health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0,
  };
  for (const k of keys) {
    const n = typeof p[k] === 'number' ? p[k] as number : typeof p[k] === 'string' ? Number(p[k]) : NaN;
    if (!Number.isFinite(n)) return undefined;
    out[k] = Math.max(0, Math.min(1e15, n));
  }
  return out;
}

function sanitizeEnemy(raw: unknown): ScenarioEnemySpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const creatureId = trimString(o.creatureId, 200);
  if (!creatureId) return null;

  const spec: ScenarioEnemySpec = {
    creatureId,
    fusionId: trimString(o.fusionId, 200),
    traitIds: sanitizeStringList(o.traitIds, MAX_ENEMY_TRAITS, 200),
    gems: sanitizeGems(o.gems),
    level: normalizeOptionalLevel(o.level),
    statScale: clampNumber(o.statScale, 1, 0.01, 100),
    isBoss: o.isBoss === true,
  };
  const label = trimString(o.label, 120);
  if (label) spec.label = label;
  const proxyStats = sanitizeProxyStats(o.proxyStats);
  if (proxyStats) spec.proxyStats = proxyStats;
  const proxyClass = trimString(o.proxyClass, 60);
  if (proxyClass) spec.proxyClass = proxyClass;
  if (o.artifactTier != null && typeof o.artifactTier !== 'boolean') {
    const n = Number(o.artifactTier);
    if (Number.isFinite(n)) spec.artifactTier = Math.max(1, Math.min(50, Math.round(n)));
  }
  return spec;
}

/** Sanitize a custom-builder encounter payload. Returns null when no usable enemy remains. */
export function normalizeSimEncounter(input: unknown): SimEncounter | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as { waves?: unknown; label?: unknown };
  if (!Array.isArray(raw.waves)) return null;

  const waves: ScenarioEnemySpec[][] = [];
  for (const rawWave of raw.waves.slice(0, MAX_ENCOUNTER_WAVES)) {
    let rawEnemies: unknown;
    if (Array.isArray(rawWave)) {
      rawEnemies = rawWave;
    } else if (rawWave && typeof rawWave === 'object') {
      rawEnemies = (rawWave as { enemies?: unknown }).enemies;
    } else {
      continue;
    }
    if (!Array.isArray(rawEnemies)) continue;
    const enemies: ScenarioEnemySpec[] = [];
    for (const rawEnemy of rawEnemies) {
      if (enemies.length >= MAX_ENCOUNTER_ENEMIES_PER_WAVE) break;
      const enemy = sanitizeEnemy(rawEnemy);
      if (enemy) enemies.push(enemy);
    }
    if (enemies.length > 0) waves.push(enemies);
  }
  if (waves.length === 0) return null;

  const label = trimString(raw.label, 120);
  return label ? { label, waves } : { waves };
}

export function normalizeSimOptions(input: unknown): SimOptions {
  const obj = (input && typeof input === 'object' ? input : {}) as Partial<SimOptions>;
  const baselineIn = (obj.baseline && typeof obj.baseline === 'object' ? obj.baseline : {}) as Partial<BaselineOptions>;
  const dummyIn = (obj.dummy && typeof obj.dummy === 'object' ? obj.dummy : {}) as Partial<SimOptions['dummy']>;
  const scenario: SimScenario = SIM_SCENARIOS.includes(obj.scenario as SimScenario)
    ? (obj.scenario as SimScenario)
    : DEFAULT_SIM_OPTIONS.scenario;
  const gearMode: GearMode = obj.gearMode === 'max' ? 'max' : 'benchmark';
  return {
    level: clampInt(obj.level, DEFAULT_SIM_OPTIONS.level, 1, 100000),
    horizon: clampInt(obj.horizon, DEFAULT_SIM_OPTIONS.horizon, 1, 20),
    scenario,
    gearMode,
    baseline: {
      guildBonuses: baselineIn.guildBonuses == null ? DEFAULT_SIM_OPTIONS.baseline.guildBonuses : !!baselineIn.guildBonuses,
      mastery: baselineIn.mastery == null ? DEFAULT_SIM_OPTIONS.baseline.mastery : !!baselineIn.mastery,
      knowledge: baselineIn.knowledge == null ? DEFAULT_SIM_OPTIONS.baseline.knowledge : !!baselineIn.knowledge,
      personality: baselineIn.personality == null ? DEFAULT_SIM_OPTIONS.baseline.personality : !!baselineIn.personality,
    },
    dummy: {
      hp: dummyIn.hp == null ? null : Math.round(asFiniteNumber(dummyIn.hp, 1000, 1, 1_000_000_000)),
      defense: dummyIn.defense == null ? null : Math.round(asFiniteNumber(dummyIn.defense, 0, 0, 1_000_000_000)),
    },
    scenarioId: trimString(obj.scenarioId, 200),
    realmDepth: clampInt(obj.realmDepth, DEFAULT_SIM_OPTIONS.realmDepth, 1, 99999),
    enemyLevel: normalizeOptionalLevel(obj.enemyLevel),
    encounter: normalizeSimEncounter(obj.encounter),
    difficulty: clampInt(obj.difficulty, DEFAULT_SIM_OPTIONS.difficulty ?? 0, 0, 10),
    instability: clampInt(obj.instability, DEFAULT_SIM_OPTIONS.instability ?? 0, 0, 5),
    objective: obj.objective === 'no-loss' || obj.objective === 'survival' ? obj.objective : 'clear',
    survivalTurns: clampInt(obj.survivalTurns, DEFAULT_SIM_OPTIONS.survivalTurns ?? 5, 1, 20),
  };
}

/** Settings/Run override helper: merge overrides into a copy and normalize everything. */
export function withSimOverrides(
  options: SimOptions,
  overrides: Partial<Pick<SimOptions,
    'level' | 'horizon' | 'gearMode' | 'realmDepth' | 'enemyLevel' | 'difficulty' | 'instability' | 'objective' | 'survivalTurns'
  >>,
): SimOptions {
  return normalizeSimOptions({ ...options, ...overrides });
}

function readStoredJson(storage: StorageLike, key: string): unknown | undefined {
  const raw = storage.getItem(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

export function loadSimOptions(storage: StorageLike | null = defaultStorage()): SimOptions {
  if (!storage) return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  try {
    const current = readStoredJson(storage, SIM_OPTIONS_KEY);
    if (current !== undefined && current !== null && typeof current === 'object' && !Array.isArray(current)) {
      return normalizeSimOptions(current);
    }
    for (const legacyKey of [LEGACY_SIM_OPTIONS_V2_KEY, LEGACY_SIM_OPTIONS_KEY]) {
      const legacy = readStoredJson(storage, legacyKey);
      if (legacy !== undefined && legacy !== null && typeof legacy === 'object' && !Array.isArray(legacy)) {
        if (isLegacyDefaultSimOptions(legacy)) continue;
        return normalizeSimOptions(legacy);
      }
    }
    return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  } catch {
    return normalizeSimOptions(DEFAULT_SIM_OPTIONS);
  }
}

export function saveSimOptions(options: SimOptions, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(SIM_OPTIONS_KEY, JSON.stringify(normalizeSimOptions(options)));
  } catch {
    /* ignore quota */
  }
}
