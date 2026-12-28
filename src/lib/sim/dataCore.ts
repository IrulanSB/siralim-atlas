import type {
  AppData, ArtifactMod, ArtifactType, CardSet, Creature, DataIndexes, GemProp,
  Material, Perk, Relic, ScenarioDef, ScenariosData, SourceClaim, Spec, Spell, Trait,
} from '../types';

/** Shards needed by the Home/Workbench/Playbook shell before first paint. */
export const CORE_SHARDS = [
  'meta', 'creatures', 'traits', 'spells', 'specs', 'perks', 'relics',
  'cards', 'artifactMods', 'gemProps', 'reference', 'rules', 'sharedBuilds',
] as const;

/**
 * Heavy shards only needed by simulation/Codex/Data pages. They are fetched on demand by the
 * DataProvider and merged in place so the boot render only waits for CORE_SHARDS.
 */
export const DEFERRED_SHARDS = ['materials', 'scenarios'] as const;
export type DeferredShard = (typeof DEFERRED_SHARDS)[number];

const ALL_SHARDS = [
  'meta', 'creatures', 'traits', 'materials', 'spells', 'specs', 'perks', 'relics',
  'cards', 'artifactMods', 'gemProps', 'reference', 'rules', 'sharedBuilds', 'scenarios',
] as const;

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolveDataBaseUrl(baseUrl?: string): string {
  if (baseUrl) return baseUrl;
  const loc = typeof window !== 'undefined' ? window.location.href : (typeof self !== 'undefined' ? self.location.href : 'http://localhost/');
  return new URL(import.meta.env.BASE_URL || '/', loc).href;
}

function loadShard<T>(name: string, baseUrl: string): Promise<T> {
  const url = new URL(`data/${name}.json`, baseUrl).href;
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
    return res.json() as Promise<T>;
  });
}

/** Loads all 15 shards. Kept intact for tests and non-shell callers. */
export async function loadAppData(baseUrl?: string): Promise<AppData> {
  const base = resolveDataBaseUrl(baseUrl);
  const entries = await Promise.all(
    ALL_SHARDS.map(async (name) => [name, await loadShard(name, base)] as const),
  );
  return Object.fromEntries(entries) as unknown as AppData;
}

function emptyScenarios(snapshot = ''): ScenariosData {
  return {
    meta: { snapshot, ruleset: '', gameBuildId: '', counts: {} },
    scenarios: [],
  };
}

/**
 * Loads only the shell-critical shards. Deferred shards are present as empty placeholders so
 * `buildIndexes` and synchronous consumers stay safe until `loadDeferredShard` fills them in.
 */
export async function loadCoreAppData(baseUrl?: string): Promise<AppData> {
  const base = resolveDataBaseUrl(baseUrl);
  const entries = await Promise.all(
    CORE_SHARDS.map(async (name) => [name, await loadShard(name, base)] as const),
  );
  const data = Object.fromEntries(entries) as unknown as AppData;
  data.materials = [];
  data.scenarios = emptyScenarios(data.meta?.snapshot ?? '');
  return data;
}

export async function loadDeferredShard<K extends DeferredShard>(
  name: K,
  baseUrl?: string,
): Promise<AppData[K]> {
  return loadShard<AppData[K]>(name, resolveDataBaseUrl(baseUrl));
}

/**
 * Merges a deferred shard into the existing data/index objects in place. Keeping object identity
 * avoids re-rendering every `useAppData()` consumer (and recomputing advisor/validation memos)
 * when a lazy shard arrives.
 */
export function mergeDeferredShard(
  data: AppData,
  index: DataIndexes,
  patch: Partial<Pick<AppData, DeferredShard>>,
): void {
  if (patch.materials !== undefined) {
    data.materials = patch.materials;
    index.materialById.clear();
    for (const material of patch.materials) index.materialById.set(material.id, material);
  }
  if (patch.scenarios !== undefined) {
    data.scenarios = patch.scenarios;
    index.scenarioById.clear();
    for (const scenario of patch.scenarios.scenarios) index.scenarioById.set(scenario.id, scenario);
  }
}

export function buildIndexes(data: AppData): DataIndexes {
  const artifactTypeById = new Map<string, ArtifactType>(data.rules.artifactTypes.map((t) => [t.id, t]));
  return {
    creatureById: new Map<string, Creature>(data.creatures.map((x) => [x.id, x])),
    creatureByName: new Map<string, Creature>(data.creatures.map((x) => [normKey(x.name), x])),
    traitById: new Map<string, Trait>(data.traits.map((x) => [x.id, x])),
    materialById: new Map<string, Material>(data.materials.map((x) => [x.id, x])),
    spellById: new Map<string, Spell>(data.spells.map((x) => [x.id, x])),
    spellByName: new Map<string, Spell>(data.spells.map((x) => [normKey(x.name), x])),
    specById: new Map<string, Spec>(data.specs.map((x) => [x.id, x])),
    perkById: new Map<string, Perk>(data.perks.map((x) => [x.id, x])),
    relicById: new Map<string, Relic>(data.relics.map((x) => [x.id, x])),
    cardByName: new Map<string, CardSet>(data.cards.map((x) => [normKey(x.family), x])),
    cardById: new Map<string, CardSet>(data.cards.map((x) => [x.id, x])),
    artModById: new Map<string, ArtifactMod>(data.artifactMods.map((x) => [x.id, x])),
    gemPropById: new Map<string, GemProp>(data.gemProps.map((x) => [x.id, x])),
    artifactTypeById,
    sharedBuildById: new Map(data.sharedBuilds.builds.map((x) => [x.id, x])),
    scenarioById: new Map<string, ScenarioDef>(data.scenarios.scenarios.map((x) => [x.id, x])),
  };
}

/** Source methods live under `acquisition` on most records and `unlock` on specs. */
export function getClaims(entity: { acquisition?: SourceClaim[]; unlock?: SourceClaim[] } | null | undefined): SourceClaim[] {
  if (!entity) return [];
  return entity.acquisition ?? entity.unlock ?? [];
}
