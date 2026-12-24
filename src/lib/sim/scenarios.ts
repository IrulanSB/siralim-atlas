import type { AppData, DataIndexes, ScenarioDef as DataScenarioDef } from '../types';
import { GATE_ALLY_LEVEL, gateEnemyLevel } from './assumptions';
import {
  type DifficultyApplication, normalizeDifficultySetting, resolveDifficultyApplication,
} from './difficulty';
import {
  type InstabilityMetadata, instabilityExtraProperties, instabilityFusionChance, instabilityFusionChancePct,
  normalizeInstabilityLevel, resolveInstabilityMetadata,
} from './instability';
import { normalizeObjectiveMode, normalizeSurvivalTurns, objectiveLabel } from './objectives';
import { normalizeSimEncounter } from './settings';
import type {
  ResolvedScenario, ScenarioEnemySpec, ScenarioObjective, SimEncounter, SimEnemyGem, SimObjectiveMode, SimOptions,
} from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

const MAX_LEVEL = 100000;
const MAX_REALM_DEPTH = 99999;

export const SCENARIO_CATEGORY_LABELS: Record<DataScenarioDef['category'], string> = {
  realm: 'Realm',
  story: 'Story',
  nether: 'Nether boss',
  gate: 'Gate of the Gods',
  master: 'Master',
  falsegod: 'False God',
};

export const SCENARIO_KIND_LABELS: Record<ResolvedScenario['kind'], string> = {
  dummy: 'Dummy',
  'legacy-realm': 'Legacy realm',
  'legacy-boss': 'Legacy boss',
  library: 'Library',
  custom: 'Custom',
  'fallback-dummy': 'Fallback dummy',
};

const CONFIDENCE_LABELS: Record<DataScenarioDef['confidence'], string> = {
  verified: 'Data-backed',
  template: 'Wiki template',
  profile: 'Profile',
  derived: 'Derived',
  proxy: 'Proxy template',
};

const STATS_POLICY_LABELS: Record<DataScenarioDef['statsPolicy'], string> = {
  'data-backed': 'Data-backed stats',
  mixed: 'Mixed stats',
  proxy: 'Proxy stats',
  'profile-only': 'Profile only',
};

function clampAllyLevel(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_SIM_OPTIONS.level;
  return Math.max(1, Math.min(MAX_LEVEL, Math.round(n)));
}

function clampEnemyLevel(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(MAX_LEVEL, Math.round(n)));
}

function clampOptionalEnemyOverride(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(MAX_LEVEL, Math.round(n)));
}

function clampRealmDepth(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_SIM_OPTIONS.realmDepth;
  return Math.max(1, Math.min(MAX_REALM_DEPTH, Math.round(n)));
}

function cloneEnemySpec(raw: ScenarioEnemySpec): ScenarioEnemySpec {
  const spec: ScenarioEnemySpec = { ...raw };
  if (raw.traitIds) spec.traitIds = [...raw.traitIds];
  if (raw.gems) {
    spec.gems = raw.gems.map((g): SimEnemyGem => ({
      spellId: g.spellId,
      tier: g.tier,
      ...(g.propertyIds ? { propertyIds: [...g.propertyIds] } : {}),
    }));
  }
  if (raw.proxyStats) spec.proxyStats = { ...raw.proxyStats };
  return spec;
}

function collectLibraryWaves(def: DataScenarioDef): ScenarioEnemySpec[][] {
  const waves: ScenarioEnemySpec[][] = [];
  const defWaves = Array.isArray(def.waves) ? def.waves : [];
  for (const wave of defWaves) {
    const rawEnemies = wave && Array.isArray(wave.enemies) ? wave.enemies : [];
    const enemies: ScenarioEnemySpec[] = [];
    for (const raw of rawEnemies) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as ScenarioEnemySpec;
      enemies.push(cloneEnemySpec({
        ...e,
        creatureId: typeof e.creatureId === 'string' ? e.creatureId : null,
        ...(Array.isArray(e.traitIds) ? { traitIds: e.traitIds.filter((x) => typeof x === 'string') } : {}),
        ...(Array.isArray(e.gems) ? {
          gems: e.gems
            .filter((g) => g && typeof g === 'object' && typeof g.spellId === 'string')
            .map((g) => ({ spellId: g.spellId, tier: g.tier, ...(Array.isArray(g.propertyIds) ? { propertyIds: g.propertyIds.filter((x) => typeof x === 'string') } : {}) })),
        } : {}),
      }));
    }
    if (enemies.length > 0) waves.push(enemies);
  }
  return waves;
}

function resolvedScenarioNotes(def: DataScenarioDef): string[] {
  const notes = Array.isArray(def.unmodeled) ? def.unmodeled : [];
  if (def.category !== 'gate') return [...notes];
  const pct = def.gateModifiers?.indirectDamageReductionPct;
  const traitLabel = def.traitName
    ? `'${def.traitName}'${def.traitId ? ` (${def.traitId})` : ''}`
    : 'The Gate challenge trait';
  return notes.map((note) => {
    if (/indirect (?:damage )?reduction|indirect DR/i.test(note) && /not (?:yet )?(?:simulated|consumed|modeled)/i.test(note)) {
      return pct != null
        ? `The wiki's global Gate modifier — a ${pct}% indirect damage reduction on all enemies — is applied to every Gate enemy in the simulation.`
        : note;
    }
    if (/challenge trait/i.test(note) && /not simulated|documented but/i.test(note)) {
      return `Gate challenge trait ${traitLabel} is attached to the Gate god proxy enemy and modeled via effect IR; any unmodeled clauses are reported in enemy coverage.`;
    }
    return note;
  });
}

function dummyWavesCount(waves: ScenarioEnemySpec[][]): { waves: number; enemies: number } {
  return { waves: waves.length, enemies: waves.reduce((n, w) => n + w.length, 0) };
}

interface ResolutionMeta {
  category?: DataScenarioDef['category'] | null;
  scenarioId?: string | null;
  scenarioDifficulty?: number | null;
  difficultySetting: number;
  instability: InstabilityMetadata;
  objectiveMode: SimObjectiveMode;
  survivalTurns: number;
  extraWarnings?: string[];
}

function resolveMeta(options: SimOptions, meta: Omit<ResolutionMeta, 'difficultySetting' | 'instability' | 'objectiveMode' | 'survivalTurns'>): ResolutionMeta {
  return {
    ...meta,
    difficultySetting: normalizeDifficultySetting(options.difficulty),
    instability: resolveInstabilityMetadata(options.instability),
    objectiveMode: normalizeObjectiveMode(options.objective),
    survivalTurns: normalizeSurvivalTurns(options.survivalTurns),
  };
}

function difficultyApplicationFor(meta: ResolutionMeta): DifficultyApplication {
  return resolveDifficultyApplication({
    setting: meta.difficultySetting,
    category: meta.category ?? null,
    scenarioId: meta.scenarioId ?? null,
    scenarioDifficulty: meta.scenarioDifficulty ?? null,
  });
}

function metaWarnings(meta: ResolutionMeta, application: DifficultyApplication): string[] {
  const warnings: string[] = [];
  if (meta.difficultySetting > 0 && !application.applicable) {
    warnings.push(`Difficulty ${meta.difficultySetting} applies to Gate of the Gods D1-D10 only; ignored for this non-Gate scenario.`);
  }
  if (meta.instability.level > 0) {
    warnings.push(
      `Realm Instability ${meta.instability.level} is partially modeled: approx ${instabilityFusionChancePct(meta.instability.level)}% enemy fusion chance for eligible non-boss enemies (exact game chance undocumented); `
      + `${instabilityExtraProperties(meta.instability.level)} extra Realm Properties are present but their effects are not simulated; no flat enemy stat/level multiplier is applied.`,
    );
  }
  return warnings;
}

/**
 * Honest unmodeled notes for Realm Instability > 0. Realm Properties, cross-realm spawns,
 * reward scaling and Gate companion randomization are not simulated; enemy fusion is modeled
 * as an explicit deterministic approximation.
 */
export function instabilityUnmodeledNotes(level: unknown): string[] {
  const l = normalizeInstabilityLevel(level);
  if (l <= 0) return [];
  return [
    `Realm Instability ${l}: enemy fusion chance is a labeled modeling approximation (${instabilityFusionPctLabel(l)}; exact game chance not published).`,
    `Realm Instability ${l}: ${instabilityExtraProperties(l)} extra Realm Properties (wiki: 2 per level, one shown + one hidden) are present; property effects are not simulated.`,
    `Realm Instability ${l}: cross-realm creature spawns, greater rewards and Gate companion randomization are not modeled.`,
  ];
}

function instabilityFusionPctLabel(level: number): string {
  return `${instabilityFusionChancePct(level)}% (15% per level, capped at 75%)`;
}

function hash01(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Mulberry-ish finalizer for a uniform-enough deterministic draw.
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic Realm Instability fusion approximation: eligible non-boss enemies without an
 * existing fusion have a level-scaled chance (15% per level, capped 75%) to be fused with
 * another real creature from the same wave. Returns cloned waves; never mutates inputs.
 */
function applyInstabilityFusion(
  waves: ScenarioEnemySpec[][],
  args: { level: number; scenarioId: string; enemyLevel: number; realmDepth: number; allowFusion: boolean },
): { waves: ScenarioEnemySpec[][]; fusedCount: number; eligibleCount: number } {
  const chance = args.allowFusion ? instabilityFusionChance(args.level) : 0;
  const cloned = waves.map((wave) => wave.map(cloneEnemySpec));
  if (chance <= 0) return { waves: cloned, fusedCount: 0, eligibleCount: 0 };
  let fusedCount = 0;
  let eligibleCount = 0;
  for (let wi = 0; wi < cloned.length; wi += 1) {
    const wave = cloned[wi]!;
    for (let ei = 0; ei < wave.length; ei += 1) {
      const enemy = wave[ei]!;
      if (!enemy.creatureId || enemy.isBoss === true || enemy.proxyStats || enemy.fusionId) continue;
      eligibleCount += 1;
      // Deterministic partner: next valid different creature id in this wave (cyclic).
      let partnerId: string | null = null;
      for (let step = 1; step < wave.length; step += 1) {
        const other = wave[(ei + step) % wave.length]!;
        if (other.creatureId && other.creatureId !== enemy.creatureId) { partnerId = other.creatureId; break; }
      }
      if (!partnerId) continue;
      const key = `${args.scenarioId}|${args.realmDepth}|${args.enemyLevel}|${args.level}|${wi}|${ei}|${enemy.creatureId}`;
      if (hash01(key) < chance) {
        enemy.fusionId = partnerId;
        fusedCount += 1;
      }
    }
  }
  return { waves: cloned, fusedCount, eligibleCount };
}

function instabilityAllowFusion(category: DataScenarioDef['category'] | null | undefined, kind: ResolvedScenario['kind']): boolean {
  if (kind === 'custom') return true;
  return category === 'realm' || category === 'master';
}

/* ---------------------------------------------------------------------------
 * Default real-scenario helpers (shared by Settings, Numbers, Optimize, Compare)
 * ------------------------------------------------------------------------- */

export function getScenarioDefs(data: AppData | null | undefined): DataScenarioDef[] {
  const carrier = data as unknown as { scenarios?: { scenarios?: DataScenarioDef[] } | DataScenarioDef[] } | null | undefined;
  const raw = carrier?.scenarios;
  if (Array.isArray(raw)) return raw;
  const list = (raw as { scenarios?: DataScenarioDef[] } | undefined)?.scenarios;
  return Array.isArray(list) ? list : [];
}

export function isScenarioDefSimulatable(def: DataScenarioDef | null | undefined): boolean {
  if (!def || def.statsPolicy === 'profile-only') return false;
  const waves = Array.isArray(def.waves) ? def.waves : [];
  return waves.some((w) => Array.isArray(w?.enemies) && w.enemies.length > 0);
}

function depthDistance(def: DataScenarioDef, targetRd: number): number {
  const rd = typeof def.realmDepth === 'number' && Number.isFinite(def.realmDepth) ? def.realmDepth : targetRd;
  return Math.abs(rd - targetRd);
}

function rankDefaultDefs(defs: DataScenarioDef[], targetRd: number, preferDataBacked: boolean): DataScenarioDef[] {
  return [...defs].sort((a, b) => {
    if (preferDataBacked) {
      const pa = a.statsPolicy === 'data-backed' ? 0 : 1;
      const pb = b.statsPolicy === 'data-backed' ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    const da = depthDistance(a, targetRd);
    const db = depthDistance(b, targetRd);
    if (da !== db) return da - db;
    const ra = a.realmDepth ?? Number.MAX_SAFE_INTEGER;
    const rb = b.realmDepth ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    const ca = a.statsPolicy === 'data-backed' ? 0 : 1;
    const cb = b.statsPolicy === 'data-backed' ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Default real scenario: nearest simulatable real Realm pack to the target depth.
 * Prefers data-backed packs over labeled proxy templates; deterministic tie-break by id.
 */
export function pickDefaultScenario(data: AppData | null | undefined, realmDepth: number): DataScenarioDef | null {
  const target = clampRealmDepth(realmDepth);
  const defs = getScenarioDefs(data).filter(isScenarioDefSimulatable);
  const realm = defs.filter((d) => d.category === 'realm');
  const dataBackedRealm = realm.filter((d) => d.statsPolicy === 'data-backed');
  if (dataBackedRealm.length > 0) return rankDefaultDefs(dataBackedRealm, target, true)[0] ?? null;
  if (realm.length > 0) return rankDefaultDefs(realm, target, true)[0] ?? null;
  const dataBacked = defs.filter((d) => d.statsPolicy === 'data-backed');
  if (dataBacked.length > 0) return rankDefaultDefs(dataBacked, target, true)[0] ?? null;
  return rankDefaultDefs(defs, target, true)[0] ?? null;
}

/**
 * Default real boss check: nearest simulatable Nether Boss template to depth, else a Gate god
 * template, else a False God template. Proxy/template labels remain on the scenario.
 */
export function pickDefaultBossScenario(data: AppData | null | undefined, realmDepth: number): DataScenarioDef | null {
  const target = clampRealmDepth(realmDepth);
  const defs = getScenarioDefs(data).filter(isScenarioDefSimulatable);
  const nether = defs.filter((d) => d.category === 'nether');
  if (nether.length > 0) {
    const proxies = nether.filter((d) => d.proxy === true || d.statsPolicy === 'proxy');
    return rankDefaultDefs(proxies.length > 0 ? proxies : nether, target, false)[0] ?? null;
  }
  const gate = defs.filter((d) => d.category === 'gate');
  if (gate.length > 0) {
    const d1 = gate.find((d) => d.id === 'gate:4080:d1');
    if (d1) return d1;
    return rankDefaultDefs(gate, 1, false)[0] ?? null;
  }
  const falsegod = defs.filter((d) => d.category === 'falsegod');
  if (falsegod.length > 0) return rankDefaultDefs(falsegod, target, false)[0] ?? null;
  return null;
}

export function resolveDefaultScenarioId(data: AppData | null | undefined, realmDepth: number): string | null {
  return pickDefaultScenario(data, realmDepth)?.id ?? null;
}

function metaFields(options: SimOptions, meta: Omit<ResolutionMeta, 'difficultySetting' | 'instability' | 'objectiveMode' | 'survivalTurns'>) {
  const full = resolveMeta(options, meta);
  const difficultyApplication = difficultyApplicationFor(full);
  const warnings = metaWarnings(full, difficultyApplication);
  return {
    full,
    difficultyApplication,
    warnings,
    fields: {
      difficultyApplication,
      instability: full.instability,
      objectiveMode: full.objectiveMode,
      survivalTurns: full.survivalTurns,
    },
  };
}

function dummyResolution(params: {
  id: string;
  name: string;
  kind: ResolvedScenario['kind'];
  level: number;
  realmDepth: number;
  description: string;
  warnings?: string[];
  tags?: string[];
  metadata?: Partial<Pick<ResolvedScenario, 'statsPolicy' | 'confidence' | 'category' | 'group' | 'realm' | 'unmodeled' | 'scenarioDef' | 'profileOnly'>>;
  metaFields?: Partial<Pick<ResolvedScenario, 'difficultyApplication' | 'instability' | 'objectiveMode' | 'survivalTurns' | 'proxy' | 'proxyKind' | 'schemaFlags'>>;
}): ResolvedScenario {
  return {
    id: params.id,
    name: params.name,
    kind: params.kind,
    objective: 'dummy',
    allyLevel: params.level,
    enemyLevel: params.level,
    realmDepth: params.realmDepth,
    waves: [],
    statsPolicy: params.metadata?.statsPolicy ?? null,
    confidence: params.metadata?.confidence ?? null,
    category: params.metadata?.category,
    group: params.metadata?.group ?? null,
    realm: params.metadata?.realm ?? null,
    description: params.description,
    warnings: [...(params.warnings ?? [])],
    unmodeled: [...(params.metadata?.unmodeled ?? [])],
    tags: [...(params.tags ?? ['dummy'])],
    profileOnly: params.metadata?.profileOnly,
    scenarioDef: params.metadata?.scenarioDef,
    ...(params.metaFields ?? {}),
  };
}

function findLibraryScenario(
  wantedId: string,
  data: AppData,
  index: DataIndexes,
): DataScenarioDef | undefined {
  if (!wantedId) return undefined;
  const indexCarrier = index as unknown as { scenarioById?: Map<string, DataScenarioDef> } | null | undefined;
  const fromIndex = indexCarrier?.scenarioById && typeof indexCarrier.scenarioById.get === 'function'
    ? indexCarrier.scenarioById.get(wantedId)
    : undefined;
  if (fromIndex) return fromIndex;
  const dataCarrier = data as unknown as { scenarios?: { scenarios?: DataScenarioDef[] } } | null | undefined;
  const list = dataCarrier?.scenarios?.scenarios;
  if (Array.isArray(list)) return list.find((s) => s && s.id === wantedId);
  return undefined;
}

export function resolveSimScenario(options: SimOptions, data: AppData, index: DataIndexes): ResolvedScenario {
  const level = clampAllyLevel(options.level);
  const realmDepth = clampRealmDepth((options as Partial<SimOptions>).realmDepth);
  const enemyOverride = clampOptionalEnemyOverride(options.enemyLevel);
  const scenario = options.scenario;

  if (scenario === 'dummy' || scenario == null) {
    const meta = metaFields(options, { category: null, scenarioId: 'dummy' });
    return dummyResolution({
      id: 'dummy',
      name: 'Training Dummy',
      kind: 'dummy',
      level,
      realmDepth,
      description: 'Training dummy with no enemy turns; measures damage output over the horizon.',
      warnings: meta.warnings,
      tags: ['dummy'],
      metaFields: meta.fields,
    });
  }

  if (scenario === 'realm' || scenario === 'boss') {
    const meta = metaFields(options, { category: null, scenarioId: scenario });
    const enemyLevel = enemyOverride ?? level;
    return {
      id: scenario === 'realm' ? 'legacy-realm' : 'legacy-boss',
      name: scenario === 'realm' ? 'Legacy realm preset' : 'Legacy boss preset',
      kind: scenario === 'realm' ? 'legacy-realm' : 'legacy-boss',
      objective: 'clear',
      allyLevel: level,
      enemyLevel,
      realmDepth,
      waves: [],
      statsPolicy: null,
      confidence: null,
      category: undefined,
      group: null,
      realm: null,
      description: scenario === 'realm'
        ? 'Legacy realm preset: six synthetic enemies at the averaged realm stat line.'
        : 'Legacy boss preset: one synthetic benchmark boss with elevated stats.',
      warnings: meta.warnings,
      unmodeled: [],
      tags: ['legacy', scenario],
      legacyPreset: scenario,
      ...meta.fields,
    };
  }

  if (scenario === 'custom') {
    const meta = metaFields(options, { category: null, scenarioId: 'custom' });
    const encounter: SimEncounter | null = normalizeSimEncounter((options as Partial<SimOptions>).encounter);
    if (!encounter) {
      return dummyResolution({
        id: 'fallback-dummy',
        name: 'Training Dummy (fallback)',
        kind: 'fallback-dummy',
        level,
        realmDepth,
        description: 'Fallback training dummy: the custom encounter has no usable enemies.',
        warnings: ['Custom encounter has no usable enemies; using the training dummy instead.', ...meta.warnings],
        tags: ['dummy', 'custom', 'fallback'],
        metaFields: meta.fields,
      });
    }
    const enemyLevel = enemyOverride ?? level;
    const instability = meta.full.instability;
    const fusion = applyInstabilityFusion(encounter.waves, {
      level: instability.level,
      scenarioId: 'custom',
      enemyLevel,
      realmDepth,
      allowFusion: instabilityAllowFusion(null, 'custom'),
    });
    const waves = fusion.waves;
    const hasProxy = waves.some((w) => w.some((e) => !!e.proxyStats));
    const label = encounter.label?.trim();
    const counts = dummyWavesCount(waves);
    const warnings = [
      ...(hasProxy ? ['Custom encounter includes proxy stat overrides; those enemy stats are approximations.'] : []),
      ...meta.warnings,
      ...(fusion.fusedCount > 0
        ? [`Realm Instability ${instability.level}: modeled as an approx ${instabilityFusionChancePct(instability.level)}% chance; ${fusion.fusedCount} of ${fusion.eligibleCount} eligible non-boss enemies fused with another real creature from their wave.`]
        : []),
    ];
    return {
      id: 'custom',
      name: label || 'Custom encounter',
      kind: 'custom',
      objective: 'clear',
      allyLevel: level,
      enemyLevel,
      realmDepth,
      waves,
      statsPolicy: hasProxy ? 'mixed' : 'data-backed',
      confidence: null,
      category: undefined,
      group: null,
      realm: null,
      description: `Custom builder encounter with ${counts.waves} wave${counts.waves === 1 ? '' : 's'} and ${counts.enemies} enem${counts.enemies === 1 ? 'y' : 'ies'}.`,
      warnings,
      unmodeled: instabilityUnmodeledNotes(instability.level),
      tags: ['custom'],
      instabilityFusedCount: fusion.fusedCount,
      instabilityFusionChancePct: instabilityFusionChancePct(instability.level),
      instabilityExtraProperties: instabilityExtraProperties(instability.level),
      ...meta.fields,
    };
  }

  if (scenario === 'library') {
    const wantedId = typeof options.scenarioId === 'string' ? options.scenarioId.trim() : '';
    const autoSelected = wantedId === '';
    const def = autoSelected ? pickDefaultScenario(data, realmDepth) : findLibraryScenario(wantedId, data, index);
    if (!def) {
      const meta = metaFields(options, { category: null, scenarioId: wantedId || null });
      return dummyResolution({
        id: 'fallback-dummy',
        name: 'Training Dummy (fallback)',
        kind: 'fallback-dummy',
        level,
        realmDepth,
        description: autoSelected
          ? 'Fallback training dummy: no simulatable scenario library entry is available.'
          : 'Fallback training dummy: the selected scenario was not found in the scenario library.',
        warnings: [
          autoSelected
            ? 'No simulatable scenario library entry is available; using the training dummy instead.'
            : `Scenario "${wantedId || '(none)'}" was not found in the scenario library; using the training dummy instead.`,
          ...meta.warnings,
        ],
        tags: ['dummy', 'library', 'fallback'],
        metaFields: meta.fields,
      });
    }

    const baseDefWaves = collectLibraryWaves(def);
    const scenarioRealmDepth = clampRealmDepth(def.realmDepth ?? realmDepth);
    const meta = metaFields(options, {
      category: def.category,
      scenarioId: def.id,
      scenarioDifficulty: def.difficulty ?? null,
    });
    const instability = meta.full.instability;
    const fusion = applyInstabilityFusion(baseDefWaves, {
      level: instability.level,
      scenarioId: def.id,
      enemyLevel: def.enemyLevel ?? clampEnemyLevel(def.allyLevel, level),
      realmDepth: scenarioRealmDepth,
      allowFusion: instabilityAllowFusion(def.category, 'library'),
    });
    const defWaves = fusion.waves;
    const instabilityNotes = instabilityUnmodeledNotes(instability.level);
    if (fusion.fusedCount > 0) {
      meta.warnings.push(`Realm Instability ${instability.level}: modeled as an approx ${instabilityFusionChancePct(instability.level)}% chance; ${fusion.fusedCount} of ${fusion.eligibleCount} eligible non-boss enemies fused with another real creature from their wave.`);
    }
    const proxyFields = {
      ...(def.proxy === true ? { proxy: true } : {}),
      ...(def.proxyKind ? { proxyKind: def.proxyKind } : {}),
      ...(def.schemaFlags ? { schemaFlags: def.schemaFlags } : {}),
    };
    const baseMeta = {
      statsPolicy: def.statsPolicy,
      confidence: def.confidence,
      category: def.category,
      group: def.group ?? null,
      realm: def.realm ?? null,
      unmodeled: [...resolvedScenarioNotes(def), ...instabilityNotes],
      scenarioDef: def,
      // Only profile-only definitions carry this marker; data-backed/mixed/proxy
      // entries with empty or malformed waves still fall back safely to the dummy
      // with their distinct warning and metadata, but are not labeled "Profile only".
      profileOnly: false,
    };

    if (def.statsPolicy === 'profile-only') {
      return dummyResolution({
        id: def.id,
        name: def.name,
        kind: 'fallback-dummy',
        level,
        realmDepth: scenarioRealmDepth,
        description: def.description,
        warnings: [`Scenario "${def.name}" is profile-only and cannot be simulated; using the training dummy instead.`, ...meta.warnings],
        tags: [...(def.tags ?? []), 'fallback'],
        metadata: { ...baseMeta, profileOnly: true },
        metaFields: { ...meta.fields, ...proxyFields },
      });
    }
    if (defWaves.length === 0) {
      return dummyResolution({
        id: def.id,
        name: def.name,
        kind: 'fallback-dummy',
        level,
        realmDepth: scenarioRealmDepth,
        description: def.description,
        warnings: [`Scenario "${def.name}" has no modeled enemy waves; using the training dummy instead.`, ...meta.warnings],
        tags: [...(def.tags ?? []), 'fallback'],
        metadata: baseMeta,
        metaFields: { ...meta.fields, ...proxyFields },
      });
    }

    const diffApp = meta.difficultyApplication;
    const allyLevel = def.allyLevel != null
      ? clampEnemyLevel(def.allyLevel, level)
      : def.category === 'gate'
        ? GATE_ALLY_LEVEL
        : level;

    let enemyLevel: number;
    if (enemyOverride != null) enemyLevel = enemyOverride;
    else if (def.category === 'gate') {
      // Difficulty 1..10 overrides the Gate tier; 0/None keeps the scenario's own tier/table.
      if (diffApp.isOverride) enemyLevel = gateEnemyLevel(diffApp.tier ?? 1);
      else if (def.enemyLevel != null) enemyLevel = clampEnemyLevel(def.enemyLevel, allyLevel);
      else enemyLevel = gateEnemyLevel(def.difficulty);
    } else if (def.enemyLevel != null) enemyLevel = clampEnemyLevel(def.enemyLevel, allyLevel);
    else enemyLevel = allyLevel;

    const warnings: string[] = [];
    if (def.statsPolicy === 'proxy') {
      if (def.category === 'gate' && (def.avatarBacked || def.gateModifiers || def.traitName || def.companionPoolSize != null)) {
        const bits: string[] = [def.avatarBacked ? 'Avatar-backed god template' : 'Gate proxy template'];
        if (def.companionPoolSize != null) bits.push(`companions are a representative sample from a ${def.companionPoolSize}-creature pool (no fixed companion roster)`);
        if (def.gateModifiers?.indirectDamageReductionPct != null) bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR applied to all enemies`);
        if (def.traitName) bits.push(`challenge trait ${def.traitName} modeled on the Gate god proxy`);
        if (diffApp.isOverride) bits.push(`Difficulty override D${diffApp.tier} (enemy Lv ${enemyLevel})`);
        warnings.push(`Scenario "${def.name}": ${bits.join('; ')}; enemy numbers are approximations.`);
      } else if (def.proxy === true) {
        if (def.proxyKind === 'nether-boss-template') {
          warnings.push(`Scenario "${def.name}" is a labeled proxy Nether Boss template (real creatures in a synthetic class/race roster; core boss uses benchmark isBoss multipliers); numbers are approximations.`);
        } else if (def.proxyKind === 'false-god-template') {
          warnings.push(`Scenario "${def.name}" is a labeled proxy False God template (real creatures mapped to six documented body parts; core part uses benchmark isBoss multipliers); numbers are approximations.`);
        } else {
          warnings.push(`Scenario "${def.name}" is a labeled proxy depth pack (real data-backed creatures in a synthetic roster filling RD 100-239 coverage); encounter composition is an approximation.`);
        }
      } else {
        warnings.push(`Scenario "${def.name}" uses proxy enemy stats; enemy numbers are approximations.`);
      }
    } else if (def.statsPolicy === 'mixed') {
      warnings.push(`Scenario "${def.name}" mixes data-backed and proxy enemy stats; proxy enemies are approximations.`);
    }
    warnings.push(...meta.warnings);

    return {
      id: def.id,
      name: def.name,
      kind: 'library',
      objective: 'clear',
      allyLevel,
      enemyLevel,
      realmDepth: scenarioRealmDepth,
      waves: defWaves,
      statsPolicy: def.statsPolicy,
      confidence: def.confidence,
      category: def.category,
      group: def.group ?? null,
      realm: def.realm ?? null,
      description: def.description,
      warnings,
      unmodeled: [...resolvedScenarioNotes(def), ...instabilityNotes],
      tags: [...(def.tags ?? [])],
      scenarioDef: def,
      gateDifficulty: def.category === 'gate' ? diffApp.tier : null,
      instabilityFusedCount: fusion.fusedCount,
      instabilityFusionChancePct: instabilityFusionChancePct(instability.level),
      instabilityExtraProperties: instabilityExtraProperties(instability.level),
      ...meta.fields,
      ...proxyFields,
    };
  }

  const meta = metaFields(options, { category: null, scenarioId: null });
  return dummyResolution({
    id: 'fallback-dummy',
    name: 'Training Dummy (fallback)',
    kind: 'fallback-dummy',
    level,
    realmDepth,
    description: 'Fallback training dummy: unknown scenario type.',
    warnings: [`Unknown scenario "${String(scenario)}"; using the training dummy instead.`, ...meta.warnings],
    tags: ['dummy', 'fallback'],
    metaFields: meta.fields,
  });
}

export interface ScenarioSummary {
  label: string;
  detail: string;
  objective: ScenarioObjective;
  badges: string[];
}

export function describeScenario(resolved: ResolvedScenario): ScenarioSummary {
  const levelText = resolved.allyLevel === resolved.enemyLevel
    ? `Lv ${resolved.allyLevel}`
    : `Ally Lv ${resolved.allyLevel} vs enemy Lv ${resolved.enemyLevel}`;
  const counts = dummyWavesCount(resolved.waves);
  const objectiveMode: SimObjectiveMode = resolved.objectiveMode ?? (resolved.objective === 'dummy' ? 'clear' : 'clear');
  const objectiveText = resolved.objective === 'dummy'
    ? 'No enemy turns'
    : objectiveMode === 'clear'
      ? 'clear'
      : objectiveLabel(objectiveMode, resolved.survivalTurns);
  let detail: string;
  if (resolved.kind === 'dummy' || resolved.kind === 'fallback-dummy') {
    detail = `Training dummy · no enemy turns · ${levelText}`;
  } else if (resolved.legacyPreset) {
    detail = `Legacy ${resolved.legacyPreset} preset · ${objectiveText} · ${levelText} · RD ${resolved.realmDepth}`;
  } else {
    const cat = resolved.category ? SCENARIO_CATEGORY_LABELS[resolved.category] : (resolved.kind === 'custom' ? 'Custom' : 'Scenario');
    const realmText = resolved.realm ? ` · ${resolved.realm}` : '';
    const waveText = counts.waves > 0
      ? ` · ${counts.waves} wave${counts.waves === 1 ? '' : 's'} / ${counts.enemies} enem${counts.enemies === 1 ? 'y' : 'ies'}`
      : '';
    const gateText = resolved.category === 'gate' && resolved.gateDifficulty != null ? ` · Gate D${resolved.gateDifficulty}` : '';
    const instText = resolved.instability && resolved.instability.level > 0
      ? ` · Instability ${resolved.instability.level}${resolved.instabilityFusedCount != null ? ` (${resolved.instabilityFusedCount} fused)` : ''}`
      : '';
    detail = `${cat}${realmText} · ${objectiveText}${waveText} · ${levelText} · RD ${resolved.realmDepth}${gateText}${instText}`;
  }

  const badges: string[] = [];
  const addBadge = (b: string | null | undefined) => {
    if (b && !badges.includes(b)) badges.push(b);
  };
  addBadge(SCENARIO_KIND_LABELS[resolved.kind]);
  if (resolved.category) addBadge(SCENARIO_CATEGORY_LABELS[resolved.category]);
  if (resolved.objective === 'dummy') addBadge('No enemy turns');
  else if (objectiveMode === 'clear') addBadge('Clear · damage capped at HP');
  else if (objectiveMode === 'no-loss') addBadge('No-loss · 0 deaths');
  else addBadge(`Survival ${resolved.survivalTurns ?? 5} turns`);
  if (resolved.category === 'gate' && resolved.gateDifficulty != null) addBadge(`Gate D${resolved.gateDifficulty}`);
  if (resolved.difficultyApplication && resolved.difficultyApplication.setting > 0 && resolved.difficultyApplication.status === 'not-applicable') {
    addBadge('Difficulty N/A · Gate only');
  }
  if (resolved.instability && resolved.instability.level > 0) {
    const lvl = resolved.instability.level;
    const fused = resolved.instabilityFusedCount != null ? ` · ${resolved.instabilityFusedCount} fused` : '';
    addBadge(`Instability ${lvl} · fusion ~${instabilityFusionChancePct(lvl)}%${fused}`);
  }
  if (resolved.proxy === true) addBadge('Labeled proxy');
  if (resolved.confidence) addBadge(CONFIDENCE_LABELS[resolved.confidence]);
  if (resolved.statsPolicy) addBadge(STATS_POLICY_LABELS[resolved.statsPolicy]);
  if (resolved.profileOnly) addBadge('Profile only');
  if (resolved.warnings.length > 0) addBadge(`${resolved.warnings.length} warning${resolved.warnings.length === 1 ? '' : 's'}`);

  return {
    label: resolved.name,
    detail,
    objective: resolved.objective,
    badges,
  };
}

export function scenarioSummary(options: SimOptions, data: AppData, index: DataIndexes): ScenarioSummary {
  return describeScenario(resolveSimScenario(options, data, index));
}

export function scenarioObjective(options: SimOptions, data: AppData, index: DataIndexes): ScenarioObjective {
  return resolveSimScenario(options, data, index).objective;
}
