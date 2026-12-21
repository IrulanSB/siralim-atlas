import type { AppData, DataIndexes, ScenarioDef as DataScenarioDef } from '../types';
import { GATE_ALLY_LEVEL, gateEnemyLevel } from './assumptions';
import { normalizeSimEncounter } from './settings';
import type {
  ResolvedScenario, ScenarioEnemySpec, ScenarioObjective, SimEncounter, SimEnemyGem, SimOptions,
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
    return dummyResolution({
      id: 'dummy',
      name: 'Training Dummy',
      kind: 'dummy',
      level,
      realmDepth,
      description: 'Training dummy with no enemy turns; measures damage output over the horizon.',
      tags: ['dummy'],
    });
  }

  if (scenario === 'realm' || scenario === 'boss') {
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
      warnings: [],
      unmodeled: [],
      tags: ['legacy', scenario],
      legacyPreset: scenario,
    };
  }

  if (scenario === 'custom') {
    const encounter: SimEncounter | null = normalizeSimEncounter((options as Partial<SimOptions>).encounter);
    if (!encounter) {
      return dummyResolution({
        id: 'fallback-dummy',
        name: 'Training Dummy (fallback)',
        kind: 'fallback-dummy',
        level,
        realmDepth,
        description: 'Fallback training dummy: the custom encounter has no usable enemies.',
        warnings: ['Custom encounter has no usable enemies; using the training dummy instead.'],
        tags: ['dummy', 'custom', 'fallback'],
      });
    }
    const waves = encounter.waves.map((wave) => wave.map(cloneEnemySpec));
    const hasProxy = waves.some((w) => w.some((e) => !!e.proxyStats));
    const enemyLevel = enemyOverride ?? level;
    const label = encounter.label?.trim();
    const counts = dummyWavesCount(waves);
    const warnings = hasProxy ? ['Custom encounter includes proxy stat overrides; those enemy stats are approximations.'] : [];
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
      unmodeled: [],
      tags: ['custom'],
    };
  }

  if (scenario === 'library') {
    const wantedId = typeof options.scenarioId === 'string' ? options.scenarioId.trim() : '';
    const def = findLibraryScenario(wantedId, data, index);
    if (!def) {
      return dummyResolution({
        id: 'fallback-dummy',
        name: 'Training Dummy (fallback)',
        kind: 'fallback-dummy',
        level,
        realmDepth,
        description: 'Fallback training dummy: the selected scenario was not found in the scenario library.',
        warnings: [`Scenario "${wantedId || '(none)'}" was not found in the scenario library; using the training dummy instead.`],
        tags: ['dummy', 'library', 'fallback'],
      });
    }

    const defWaves = collectLibraryWaves(def);
    const scenarioRealmDepth = clampRealmDepth(def.realmDepth ?? realmDepth);
    const baseMeta = {
      statsPolicy: def.statsPolicy,
      confidence: def.confidence,
      category: def.category,
      group: def.group ?? null,
      realm: def.realm ?? null,
      unmodeled: resolvedScenarioNotes(def),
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
        warnings: [`Scenario "${def.name}" is profile-only and cannot be simulated; using the training dummy instead.`],
        tags: [...(def.tags ?? []), 'fallback'],
        metadata: { ...baseMeta, profileOnly: true },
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
        warnings: [`Scenario "${def.name}" has no modeled enemy waves; using the training dummy instead.`],
        tags: [...(def.tags ?? []), 'fallback'],
        metadata: baseMeta,
      });
    }

    const allyLevel = def.allyLevel != null
      ? clampEnemyLevel(def.allyLevel, level)
      : def.category === 'gate'
        ? GATE_ALLY_LEVEL
        : level;

    let enemyLevel: number;
    if (enemyOverride != null) enemyLevel = enemyOverride;
    else if (def.enemyLevel != null) enemyLevel = clampEnemyLevel(def.enemyLevel, allyLevel);
    else if (def.category === 'gate') enemyLevel = gateEnemyLevel(def.difficulty);
    else enemyLevel = allyLevel;

    const warnings: string[] = [];
    if (def.statsPolicy === 'proxy') {
      if (def.category === 'gate' && (def.avatarBacked || def.gateModifiers || def.traitName || def.companionPoolSize != null)) {
        const bits: string[] = [def.avatarBacked ? 'Avatar-backed god template' : 'Gate proxy template'];
        if (def.companionPoolSize != null) bits.push(`companions are a representative sample from a ${def.companionPoolSize}-creature pool (no fixed companion roster)`);
        if (def.gateModifiers?.indirectDamageReductionPct != null) bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR applied to all enemies`);
        if (def.traitName) bits.push(`challenge trait ${def.traitName} modeled on the Gate god proxy`);
        warnings.push(`Scenario "${def.name}": ${bits.join('; ')}; enemy numbers are approximations.`);
      } else {
        warnings.push(`Scenario "${def.name}" uses proxy enemy stats; enemy numbers are approximations.`);
      }
    } else if (def.statsPolicy === 'mixed') {
      warnings.push(`Scenario "${def.name}" mixes data-backed and proxy enemy stats; proxy enemies are approximations.`);
    }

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
      unmodeled: resolvedScenarioNotes(def),
      tags: [...(def.tags ?? [])],
      scenarioDef: def,
    };
  }

  return dummyResolution({
    id: 'fallback-dummy',
    name: 'Training Dummy (fallback)',
    kind: 'fallback-dummy',
    level,
    realmDepth,
    description: 'Fallback training dummy: unknown scenario type.',
    warnings: [`Unknown scenario "${String(scenario)}"; using the training dummy instead.`],
    tags: ['dummy', 'fallback'],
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
  let detail: string;
  if (resolved.kind === 'dummy' || resolved.kind === 'fallback-dummy') {
    detail = `Training dummy · no enemy turns · ${levelText}`;
  } else if (resolved.legacyPreset) {
    detail = `Legacy ${resolved.legacyPreset} preset · clear · ${levelText} · RD ${resolved.realmDepth}`;
  } else {
    const cat = resolved.category ? SCENARIO_CATEGORY_LABELS[resolved.category] : (resolved.kind === 'custom' ? 'Custom' : 'Scenario');
    const realmText = resolved.realm ? ` · ${resolved.realm}` : '';
    const waveText = counts.waves > 0
      ? ` · ${counts.waves} wave${counts.waves === 1 ? '' : 's'} / ${counts.enemies} enem${counts.enemies === 1 ? 'y' : 'ies'}`
      : '';
    detail = `${cat}${realmText} · clear${waveText} · ${levelText} · RD ${resolved.realmDepth}`;
  }

  const badges: string[] = [];
  const addBadge = (b: string | null | undefined) => {
    if (b && !badges.includes(b)) badges.push(b);
  };
  addBadge(SCENARIO_KIND_LABELS[resolved.kind]);
  if (resolved.category) addBadge(SCENARIO_CATEGORY_LABELS[resolved.category]);
  addBadge(resolved.objective === 'clear' ? 'Clear · damage capped at HP' : 'No enemy turns');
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
