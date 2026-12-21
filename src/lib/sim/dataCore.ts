import type {
  AppData, ArtifactMod, ArtifactType, AtlasGuideLibrary, AtlasGuideRecord, CardSet, Creature, DataIndexes, GemProp,
  Material, Perk, Relic, ScenarioDef, SourceClaim, Spec, Spell, Trait,
} from '../types';

const SHARDS = [
  'meta', 'creatures', 'traits', 'materials', 'spells', 'specs', 'perks', 'relics',
  'cards', 'artifactMods', 'gemProps', 'reference', 'rules', 'sharedBuilds', 'scenarios',
] as const;

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function loadShard<T>(name: string, baseUrl: string): Promise<T> {
  const url = new URL(`data/${name}.json`, baseUrl).href;
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
    return res.json() as Promise<T>;
  });
}

/** Optional shard loader: a missing/broken optional shard falls back to an empty library. */
async function loadOptionalShard<T>(name: string, baseUrl: string): Promise<T | null> {
  try {
    const url = new URL(`data/${name}.json`, baseUrl).href;
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function fallbackAtlasGuideLibrary(): AtlasGuideLibrary {
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '',
      count: 0,
      reviewPolicy: 'atlas-curated-build-guides',
      note: 'Atlas builds: curated Atlas build guides compiled from data/guides/*.json. Curated Atlas guides are not player submissions and are separate from Shared builds.',
    },
    guides: [],
  };
}

function isAtlasGuideLibrary(value: unknown): value is AtlasGuideLibrary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as { meta?: unknown; guides?: unknown };
  return !!obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta) && Array.isArray(obj.guides);
}

export async function loadAppData(baseUrl?: string): Promise<AppData> {
  let base = baseUrl;
  if (!base) {
    const loc = typeof window !== 'undefined' ? window.location.href : (typeof self !== 'undefined' ? self.location.href : 'http://localhost/');
    base = new URL(import.meta.env.BASE_URL || '/', loc).href;
  }
  const [entries, atlasGuidesRaw] = await Promise.all([
    Promise.all(SHARDS.map(async (name) => [name, await loadShard(name, base!)] as const)),
    loadOptionalShard<AtlasGuideLibrary>('atlasGuides', base!),
  ]);
  const data = Object.fromEntries(entries) as unknown as AppData;
  data.atlasGuides = isAtlasGuideLibrary(atlasGuidesRaw) ? atlasGuidesRaw : fallbackAtlasGuideLibrary();
  return data;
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
    atlasGuideById: new Map<string, AtlasGuideRecord>((data.atlasGuides?.guides ?? []).map((x) => [x.id, x])),
  };
}

/** Source methods live under `acquisition` on most records and `unlock` on specs. */
export function getClaims(entity: { acquisition?: SourceClaim[]; unlock?: SourceClaim[] } | null | undefined): SourceClaim[] {
  if (!entity) return [];
  return entity.acquisition ?? entity.unlock ?? [];
}
