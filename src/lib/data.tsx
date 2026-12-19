import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AppData, ArtifactMod, ArtifactType, CardSet, Creature, DataIndexes, GemProp, Material, Perk, Relic, SourceClaim, Spec, Spell, Trait,
} from './types';

const SHARDS = [
  'meta', 'creatures', 'traits', 'materials', 'spells', 'specs', 'perks', 'relics',
  'cards', 'artifactMods', 'gemProps', 'reference', 'rules', 'communityBuilds',
] as const;

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function loadShard<T>(name: string): Promise<T> {
  const url = `${import.meta.env.BASE_URL}data/${name}.json`;
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
    return res.json() as Promise<T>;
  });
}

export async function loadAppData(): Promise<AppData> {
  const entries = await Promise.all(SHARDS.map(async (name) => [name, await loadShard(name)] as const));
  return Object.fromEntries(entries) as unknown as AppData;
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
  };
}

/** Source methods live under `acquisition` on most records and `unlock` on specs. */
export function getClaims(entity: { acquisition?: SourceClaim[]; unlock?: SourceClaim[] } | null | undefined): SourceClaim[] {
  if (!entity) return [];
  return entity.acquisition ?? entity.unlock ?? [];
}

interface DataContextValue {
  data: AppData;
  index: DataIndexes;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAppData()
      .then((d) => { if (!cancelled) setData(d); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); });
    return () => { cancelled = true; };
  }, []);

  const index = useMemo(() => (data ? buildIndexes(data) : null), [data]);

  if (error) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="eyebrow">Data load failed</div>
          <h1>The archive could not be opened.</h1>
          <p>{error}</p>
          <p className="muted">Try reloading. If this is a local file, serve the app through Vite or a static server.</p>
        </div>
      </div>
    );
  }
  if (!data || !index) {
    return (
      <div className="boot-screen">
        <div className="boot-card boot-loading">
          <div className="boot-mark">A</div>
          <div>
            <div className="eyebrow">Siralim Atlas</div>
            <h1>Opening the archive…</h1>
            <p className="muted">Loading the 2.0 build data and source registry.</p>
          </div>
        </div>
      </div>
    );
  }
  return <DataContext.Provider value={{ data, index }}>{children}</DataContext.Provider>;
}

export function useAppData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useAppData must be used inside DataProvider');
  return ctx;
}
