import type { AppData, ScenarioDef } from '../types';
import { GATE_ALLY_LEVEL, gateEnemyLevel } from './assumptions';
import { DIFFICULTY_NOT_APPLICABLE_LABEL, GATE_DIFFICULTY_TIERS } from './difficulty';

export type ScenarioCategory = ScenarioDef['category'];
export const SCENARIO_CATEGORIES: ScenarioCategory[] = ['realm', 'story', 'nether', 'gate', 'master', 'falsegod'];
export type ScenarioReadiness = 'data-backed' | 'mixed' | 'proxy' | 'profile-only';

export interface ScenarioCategoryCoverage {
  total: number;
  simulatable: number;
  profileOnly: number;
  dataBacked: number;
  proxy: number;
  mixed: number;
  /** Labeled proxy templates added for coverage (proxy flag true). */
  proxyTemplates: number;
}

export interface ScenarioCoverageSummary {
  total: number;
  simulatable: number;
  profileOnly: number;
  dataBacked: number;
  mixed: number;
  proxy: number;
  proxyTemplates: number;
  profileOnlyEntries: ScenarioDef[];
  byCategory: Record<ScenarioCategory, ScenarioCategoryCoverage>;
  byConfidence: Record<string, number>;
  byReadiness: Record<ScenarioReadiness, number>;
}

export interface ScenarioDepthBandCoverage {
  id: 'rd-1-25' | 'rd-26-64' | 'rd-65-99' | 'rd-100-239' | 'rd-240-414' | 'rd-415-plus' | 'unset';
  label: string;
  min: number | null;
  max: number | null;
  total: number;
  simulatable: number;
  profileOnly: number;
  proxy: number;
  dataBacked: number;
  byCategory: Record<ScenarioCategory, number>;
  realmPackCount: number;
  realmProxyPackCount: number;
  enemyInstances: number;
  enemyClassMix: Record<string, number>;
}

export interface GateGodCoverage {
  slug: string;
  god: string;
  realm: string | null;
  scenarios: number;
  simulatable: number;
  proxy: boolean;
  difficulties: number[];
  difficultyLevels: { difficulty: number; enemyLevel: number | null }[];
}

export interface BossCoverage {
  gateGods: {
    total: number;
    enabled: number;
    scenarios: number;
    simulatable: number;
    byGod: GateGodCoverage[];
  };
  netherBosses: {
    totalBosses: number;
    profileEntries: number;
    proxyEntries: number;
    simulatableBosses: number;
    byTier: Record<string, { total: number; profileOnly: number; proxy: number; simulatable: number }>;
  };
  falseGods: {
    total: number;
    profileEntries: number;
    proxyEntries: number;
    simulatable: number;
  };
  storyBosses: {
    total: number;
    profileOnly: number;
    simulatable: number;
  };
  masters: {
    total: number;
    simulatable: number;
  };
}

export interface ScenarioChartData {
  catalog: {
    total: number;
    categoryCounts: { category: ScenarioCategory; count: number; simulatable: number; profileOnly: number }[];
    readinessStacked: { category: ScenarioCategory; 'data-backed': number; proxy: number; 'profile-only': number; mixed: number }[];
    confidence: Record<string, number>;
    statsPolicy: Record<string, number>;
    wavesHistogram: { waves: number; label: string; count: number }[];
  };
  depthBands: ScenarioDepthBandCoverage[];
  difficulty: {
    scope: 'gate-only';
    nonGateLabel: string;
    gateTiers: { tier: number; enemyLevel: number; allyLevel: number; indirectDamageReductionPct: number; scenarioCount: number }[];
  };
  enemyClassMix: {
    byCategory: Record<ScenarioCategory, Record<string, number>>;
    byBand: Record<string, Record<string, number>>;
  };
  bossCoverage: BossCoverage;
}

const BAND_DEFS: { id: ScenarioDepthBandCoverage['id']; label: string; min: number | null; max: number | null }[] = [
  { id: 'rd-1-25', label: 'RD 1-25', min: 1, max: 25 },
  { id: 'rd-26-64', label: 'RD 26-64', min: 26, max: 64 },
  { id: 'rd-65-99', label: 'RD 65-99', min: 65, max: 99 },
  { id: 'rd-100-239', label: 'RD 100-239', min: 100, max: 239 },
  { id: 'rd-240-414', label: 'RD 240-414', min: 240, max: 414 },
  { id: 'rd-415-plus', label: 'RD 415+', min: 415, max: 99999 },
  { id: 'unset', label: 'No Realm Depth', min: null, max: null },
];

function defsOf(data: AppData | null | undefined): ScenarioDef[] {
  return Array.isArray(data?.scenarios?.scenarios) ? data!.scenarios.scenarios : [];
}

export function scenarioReadinessOf(def: ScenarioDef): ScenarioReadiness {
  if (def.statsPolicy === 'data-backed') return 'data-backed';
  if (def.statsPolicy === 'mixed') return 'mixed';
  if (def.statsPolicy === 'proxy') return 'proxy';
  return 'profile-only';
}

export function isSimulatableScenario(def: ScenarioDef | null | undefined): boolean {
  if (!def || def.statsPolicy === 'profile-only') return false;
  return Array.isArray(def.waves) && def.waves.some((w) => Array.isArray(w?.enemies) && w.enemies.length > 0);
}

function emptyCategoryCounts(): Record<ScenarioCategory, number> {
  return { realm: 0, story: 0, nether: 0, gate: 0, master: 0, falsegod: 0 };
}

function emptyCategoryCoverage(): Record<ScenarioCategory, ScenarioCategoryCoverage> {
  const out = {} as Record<ScenarioCategory, ScenarioCategoryCoverage>;
  for (const c of SCENARIO_CATEGORIES) {
    out[c] = { total: 0, simulatable: 0, profileOnly: 0, dataBacked: 0, proxy: 0, mixed: 0, proxyTemplates: 0 };
  }
  return out;
}

function addCategoryCounts(def: ScenarioDef, cov: ScenarioCategoryCoverage, sim: boolean): void {
  cov.total += 1;
  if (sim) cov.simulatable += 1;
  if (def.statsPolicy === 'profile-only') cov.profileOnly += 1;
  else if (def.statsPolicy === 'data-backed') cov.dataBacked += 1;
  else if (def.statsPolicy === 'proxy') cov.proxy += 1;
  else if (def.statsPolicy === 'mixed') cov.mixed += 1;
  if (isProxyTemplateDef(def)) cov.proxyTemplates += 1;
}

/** True when a scenario is an explicitly labeled proxy/approximation template (incl. Gate god templates). */
export function isProxyTemplateDef(def: ScenarioDef): boolean {
  return def.proxy === true || def.statsPolicy === 'proxy';
}

export function getScenarioCoverage(data: AppData): ScenarioCoverageSummary {
  const defs = defsOf(data);
  const byCategory = emptyCategoryCoverage();
  const byConfidence: Record<string, number> = {};
  const byReadiness: Record<ScenarioReadiness, number> = { 'data-backed': 0, mixed: 0, proxy: 0, 'profile-only': 0 };
  let simulatable = 0;
  let profileOnly = 0;
  let proxyTemplates = 0;
  const profileOnlyEntries: ScenarioDef[] = [];
  for (const def of defs) {
    const sim = isSimulatableScenario(def);
    if (sim) simulatable += 1;
    if (def.statsPolicy === 'profile-only') {
      profileOnly += 1;
      profileOnlyEntries.push(def);
    }
    if (isProxyTemplateDef(def)) proxyTemplates += 1;
    const cat = (SCENARIO_CATEGORIES.includes(def.category) ? def.category : 'realm') as ScenarioCategory;
    addCategoryCounts(def, byCategory[cat], sim);
    byConfidence[def.confidence] = (byConfidence[def.confidence] ?? 0) + 1;
    const ready = scenarioReadinessOf(def);
    byReadiness[ready] += 1;
  }
  return {
    total: defs.length,
    simulatable,
    profileOnly,
    dataBacked: byReadiness['data-backed'],
    mixed: byReadiness.mixed,
    proxy: byReadiness.proxy,
    proxyTemplates,
    profileOnlyEntries,
    byCategory,
    byConfidence,
    byReadiness,
  };
}

function bandOf(def: ScenarioDef): ScenarioDepthBandCoverage['id'] {
  const rd = def.realmDepth;
  if (typeof rd !== 'number' || !Number.isFinite(rd)) return 'unset';
  for (const b of BAND_DEFS) {
    if (b.min == null || b.max == null) continue;
    if (rd >= b.min && rd <= b.max) return b.id;
  }
  return rd < 1 ? 'rd-1-25' : 'rd-415-plus';
}

function classOfEnemy(def: ScenarioDef, enemy: ScenarioDef['waves'][number]['enemies'][number], byId: Map<string, NonNullable<AppData['creatures'][number]>>): string {
  if (enemy.proxyClass) return enemy.proxyClass;
  const c = enemy.creatureId ? byId.get(enemy.creatureId) : undefined;
  return c?.klass || 'unknown';
}

function enemyClassMixOf(def: ScenarioDef, byId: Map<string, NonNullable<AppData['creatures'][number]>>): { count: number; mix: Record<string, number> } {
  const mix: Record<string, number> = {};
  let count = 0;
  for (const wave of def.waves ?? []) {
    for (const enemy of wave?.enemies ?? []) {
      const klass = classOfEnemy(def, enemy, byId);
      mix[klass] = (mix[klass] ?? 0) + 1;
      count += 1;
    }
  }
  return { count, mix };
}

function mergeMix(target: Record<string, number>, source: Record<string, number>): void {
  for (const [k, v] of Object.entries(source)) target[k] = (target[k] ?? 0) + v;
}

export function getScenarioDepthBands(data: AppData): ScenarioDepthBandCoverage[] {
  const defs = defsOf(data);
  const byId = new Map((data?.creatures ?? []).map((c) => [c.id, c]));
  const out: ScenarioDepthBandCoverage[] = BAND_DEFS.map((b) => ({
    id: b.id,
    label: b.label,
    min: b.min,
    max: b.max,
    total: 0,
    simulatable: 0,
    profileOnly: 0,
    proxy: 0,
    dataBacked: 0,
    byCategory: emptyCategoryCounts(),
    realmPackCount: 0,
    realmProxyPackCount: 0,
    enemyInstances: 0,
    enemyClassMix: {},
  }));
  const map = new Map(out.map((b) => [b.id, b]));
  for (const def of defs) {
    const band = map.get(bandOf(def))!;
    band.total += 1;
    const sim = isSimulatableScenario(def);
    if (sim) band.simulatable += 1;
    if (def.statsPolicy === 'profile-only') band.profileOnly += 1;
    if (def.statsPolicy === 'proxy') band.proxy += 1;
    if (def.statsPolicy === 'data-backed') band.dataBacked += 1;
    band.byCategory[def.category] = (band.byCategory[def.category] ?? 0) + 1;
    if (def.category === 'realm' && (def.id.startsWith('realm:pack:') || def.id.startsWith('realm:proxy:'))) {
      if (def.id.startsWith('realm:proxy:')) band.realmProxyPackCount += 1;
      else band.realmPackCount += 1;
    }
    const mix = enemyClassMixOf(def, byId);
    band.enemyInstances += mix.count;
    mergeMix(band.enemyClassMix, mix.mix);
  }
  return out;
}

function godSlugOf(def: ScenarioDef): string | null {
  const m = /^gate:(.+):d(\d+)$/.exec(def.id);
  return m ? m[1]! : null;
}

function netherKeyOf(def: ScenarioDef): string | null {
  const m = /^nether:(?:proxy:)?(.+):t([123])$/.exec(def.id);
  return m ? m[1]! : null;
}

export function getBossCoverage(data: AppData): BossCoverage {
  const defs = defsOf(data);
  const gateMap = new Map<string, GateGodCoverage>();
  let netherProfile = 0;
  let netherProxy = 0;
  const netherKeys = new Set<string>();
  const netherProxyKeys = new Set<string>();
  const netherByTier: Record<string, { total: number; profileOnly: number; proxy: number; simulatable: number }> = {
    1: { total: 0, profileOnly: 0, proxy: 0, simulatable: 0 },
    2: { total: 0, profileOnly: 0, proxy: 0, simulatable: 0 },
    3: { total: 0, profileOnly: 0, proxy: 0, simulatable: 0 },
  };
  let fgProfile = 0;
  let fgProxy = 0;
  let storyProfile = 0;
  let storySim = 0;
  let masterTotal = 0;
  let masterSim = 0;

  for (const def of defs) {
    const sim = isSimulatableScenario(def);
    if (def.category === 'gate') {
      const slug = godSlugOf(def);
      if (!slug) continue;
      let entry = gateMap.get(slug);
      if (!entry) {
        entry = {
          slug,
          god: def.name.split(' — ')[0] ?? def.name,
          realm: def.realm ?? null,
          scenarios: 0,
          simulatable: 0,
          proxy: def.statsPolicy === 'proxy',
          difficulties: [],
          difficultyLevels: [],
        };
        gateMap.set(slug, entry);
      }
      entry.scenarios += 1;
      if (sim) entry.simulatable += 1;
      if (Number.isFinite(def.difficulty)) {
        entry.difficulties.push(def.difficulty as number);
        entry.difficultyLevels.push({ difficulty: def.difficulty as number, enemyLevel: def.enemyLevel ?? null });
      }
      continue;
    }
    if (def.category === 'nether') {
      const key = netherKeyOf(def);
      if (key) netherKeys.add(key);
      if (def.proxy === true || (def.statsPolicy === 'proxy' && sim)) {
        netherProxy += 1;
        if (key) netherProxyKeys.add(key);
      } else if (def.statsPolicy === 'profile-only') {
        netherProfile += 1;
      }
      if (def.tier === 1 || def.tier === 2 || def.tier === 3) {
        const t = netherByTier[String(def.tier)]!;
        t.total += 1;
        if (def.statsPolicy === 'profile-only') t.profileOnly += 1;
        if (def.statsPolicy === 'proxy') t.proxy += 1;
        if (sim) t.simulatable += 1;
      }
      continue;
    }
    if (def.category === 'falsegod') {
      if (def.proxy === true || (def.statsPolicy === 'proxy' && sim)) fgProxy += 1;
      else if (def.statsPolicy === 'profile-only') fgProfile += 1;
      continue;
    }
    if (def.category === 'story') {
      if (def.statsPolicy === 'profile-only') storyProfile += 1;
      if (sim) storySim += 1;
      continue;
    }
    if (def.category === 'master') {
      masterTotal += 1;
      if (sim) masterSim += 1;
    }
  }

  const byGod = [...gateMap.values()]
    .map((g) => ({
      ...g,
      difficulties: [...new Set(g.difficulties)].sort((a, b) => a - b),
      difficultyLevels: [...g.difficultyLevels].sort((a, b) => a.difficulty - b.difficulty),
    }))
    .sort((a, b) => a.god.localeCompare(b.god) || a.slug.localeCompare(b.slug));
  const enabled = byGod.filter((g) => g.difficulties.length === 10 && g.simulatable === 10).length;
  const gateScenarios = byGod.reduce((n, g) => n + g.scenarios, 0);
  const gateSimulatable = byGod.reduce((n, g) => n + g.simulatable, 0);

  return {
    gateGods: {
      total: byGod.length,
      enabled,
      scenarios: gateScenarios,
      simulatable: gateSimulatable,
      byGod,
    },
    netherBosses: {
      totalBosses: netherKeys.size,
      profileEntries: netherProfile,
      proxyEntries: netherProxy,
      simulatableBosses: netherProxyKeys.size,
      byTier: netherByTier,
    },
    falseGods: {
      total: fgProfile,
      profileEntries: fgProfile,
      proxyEntries: fgProxy,
      simulatable: fgProxy,
    },
    storyBosses: {
      total: storyProfile,
      profileOnly: storyProfile,
      simulatable: storySim,
    },
    masters: {
      total: masterTotal,
      simulatable: masterSim,
    },
  };
}

/** Chart-ready aggregates for the Data / Compare / Scenario UI charts. */
export function getScenarioChartData(data: AppData): ScenarioChartData {
  const defs = defsOf(data);
  const coverage = getScenarioCoverage(data);
  const bands = getScenarioDepthBands(data);
  const byId = new Map((data?.creatures ?? []).map((c) => [c.id, c]));
  const statsPolicy: Record<string, number> = {};
  const wavesHistogram: Record<number, number> = {};
  const enemyByCategory: Record<ScenarioCategory, Record<string, number>> = {
    realm: {}, story: {}, nether: {}, gate: {}, master: {}, falsegod: {},
  };
  for (const def of defs) {
    statsPolicy[def.statsPolicy] = (statsPolicy[def.statsPolicy] ?? 0) + 1;
    const waves = Array.isArray(def.waves) ? def.waves.length : 0;
    wavesHistogram[waves] = (wavesHistogram[waves] ?? 0) + 1;
    mergeMix(enemyByCategory[def.category], enemyClassMixOf(def, byId).mix);
  }
  const gateCounts = new Map<number, number>();
  for (const def of defs) {
    if (def.category === 'gate' && typeof def.difficulty === 'number') {
      gateCounts.set(def.difficulty, (gateCounts.get(def.difficulty) ?? 0) + 1);
    }
  }
  const enemyByBand: Record<string, Record<string, number>> = {};
  for (const b of bands) enemyByBand[b.id] = { ...b.enemyClassMix };
  return {
    catalog: {
      total: defs.length,
      categoryCounts: SCENARIO_CATEGORIES.map((category) => ({
        category,
        count: coverage.byCategory[category].total,
        simulatable: coverage.byCategory[category].simulatable,
        profileOnly: coverage.byCategory[category].profileOnly,
      })),
      readinessStacked: SCENARIO_CATEGORIES.map((category) => ({
        category,
        'data-backed': coverage.byCategory[category].dataBacked,
        proxy: coverage.byCategory[category].proxy,
        'profile-only': coverage.byCategory[category].profileOnly,
        mixed: coverage.byCategory[category].mixed,
      })),
      confidence: { ...coverage.byConfidence },
      statsPolicy,
      wavesHistogram: Object.keys(wavesHistogram)
        .map((k) => Number(k))
        .sort((a, b) => a - b)
        .map((waves) => ({
          waves,
          label: waves === 0 ? 'No waves (profile-only)' : waves === 1 ? '1 wave (modeled)' : `${waves} waves`,
          count: wavesHistogram[waves] ?? 0,
        })),
    },
    depthBands: bands,
    difficulty: {
      scope: 'gate-only',
      nonGateLabel: DIFFICULTY_NOT_APPLICABLE_LABEL,
      gateTiers: GATE_DIFFICULTY_TIERS.map((t) => ({
        tier: t.tier,
        enemyLevel: t.enemyLevel,
        allyLevel: GATE_ALLY_LEVEL,
        indirectDamageReductionPct: t.indirectDamageReductionPct,
        scenarioCount: gateCounts.get(t.tier) ?? 0,
      })),
    },
    enemyClassMix: { byCategory: enemyByCategory, byBand: enemyByBand },
    bossCoverage: getBossCoverage(data),
  };
}

export interface ScenarioQueryFilters {
  category?: ScenarioCategory | null;
  readiness?: ScenarioReadiness | null;
  realm?: string | null;
  band?: ScenarioDepthBandCoverage['id'] | null;
  depthMin?: number | null;
  depthMax?: number | null;
  simulatableOnly?: boolean;
  profileOnly?: boolean;
  proxy?: boolean;
  bossOnly?: boolean;
  difficulty?: number | null;
  search?: string | null;
}

/** Simple pure filter query for UI scenario lists (coverage-aware). */
export function queryScenarios(data: AppData, filters: ScenarioQueryFilters = {}): ScenarioDef[] {
  const search = (filters.search ?? '').trim().toLowerCase();
  return defsOf(data).filter((def) => {
    if (filters.category && def.category !== filters.category) return false;
    if (filters.readiness && scenarioReadinessOf(def) !== filters.readiness) return false;
    if (filters.realm && def.realm !== filters.realm) return false;
    if (filters.band && bandOf(def) !== filters.band) return false;
    if (filters.depthMin != null && (typeof def.realmDepth !== 'number' || def.realmDepth < filters.depthMin)) return false;
    if (filters.depthMax != null && (typeof def.realmDepth !== 'number' || def.realmDepth > filters.depthMax)) return false;
    if (filters.simulatableOnly === true && !isSimulatableScenario(def)) return false;
    if (filters.profileOnly === true && def.statsPolicy !== 'profile-only') return false;
    if (filters.proxy === true && !(def.proxy === true || def.statsPolicy === 'proxy')) return false;
    if (filters.bossOnly === true && !(def.category === 'gate' || def.category === 'nether' || def.category === 'falsegod' || def.category === 'story')) return false;
    if (filters.difficulty != null && def.difficulty !== filters.difficulty) return false;
    if (search) {
      const blob = `${def.id} ${def.name} ${def.realm ?? ''} ${(def.tags ?? []).join(' ')} ${def.description ?? ''}`.toLowerCase();
      if (!blob.includes(search)) return false;
    }
    return true;
  });
}

export { gateEnemyLevel };
