import type { AppData, Build } from '../types';
import { creatureUnlockRd } from './candidatePools';
import { pickDefaultBossScenario, pickDefaultScenario } from './scenarios';
import { normalizeSimOptions } from './settings';
import type { SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

/**
 * Party-aware default resolution shared by Numbers, Optimize, Compare and Settings.
 *
 * Real-game facts:
 *  - The Teleportation Shrine lets the player choose any reached Realm Depth; the save tracks
 *    the highest-ever depth, and creature unlocks are gated by Creature.realmDepth.
 *  - There is no published Realm Depth -> enemy level curve in the snapshot, so depth stays
 *    availability/label metadata and never invents an enemy level.
 *
 * Rules implemented here:
 *  - Default Realm Depth is at least the party's highest creature acquisition/unlock depth.
 *  - A default scenario (scenario === 'library' with no scenarioId) is resolved to the nearest
 *    real simulatable data-backed Realm encounter at that depth (never Training Dummy/synthetic).
 *  - Any explicit user choice (scenarioId, custom encounter, dummy, legacy preset) is preserved.
 */

/** Highest acquisition/unlock depth among the creatures used by the build (primaries + fusions). */
export function partyMaxAcquisitionDepth(build: Build | null | undefined, data: AppData | null | undefined): number {
  if (!build || !data || !Array.isArray(build.party)) return 1;
  const byId = new Map(data.creatures.map((c) => [c.id, c]));
  let highest = 1;
  const seen = new Set<string>();
  for (const slot of build.party) {
    if (!slot) continue;
    for (const id of [slot.creatureId, slot.fusionId]) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const c = byId.get(id);
      if (!c) continue;
      const rd = creatureUnlockRd(c);
      if (Number.isFinite(rd)) highest = Math.max(highest, Math.round(rd));
    }
  }
  return Math.max(1, highest);
}

/**
 * Resolve party-aware defaults for a SimOptions snapshot:
 *  - bumps realmDepth to at least the party's highest acquisition depth;
 *  - fills library scenarioId (when empty) with the nearest real data-backed Realm encounter.
 * Returns a normalized copy; the input is never mutated.
 */
export function resolveDefaultSimOptions(
  sim: SimOptions | null | undefined,
  build: Build | null | undefined,
  data: AppData | null | undefined,
): SimOptions {
  const base = normalizeSimOptions(sim ?? DEFAULT_SIM_OPTIONS);
  const partyDepth = partyMaxAcquisitionDepth(build, data);
  const realmDepth = Math.max(1, base.realmDepth || 1, partyDepth);
  if (base.scenario === 'library' && !base.scenarioId) {
    const def = pickDefaultScenario(data, realmDepth);
    if (def) {
      const scenarioDepth = typeof def.realmDepth === 'number' && Number.isFinite(def.realmDepth) ? Math.max(1, Math.round(def.realmDepth)) : realmDepth;
      return normalizeSimOptions({ ...base, realmDepth: Math.max(realmDepth, scenarioDepth), scenarioId: def.id });
    }
  }
  return normalizeSimOptions({ ...base, realmDepth });
}

/** Fresh default SimOptions for a build/party (real default scenario + party-derived depth). */
export function defaultSimOptionsForParty(build: Build | null | undefined, data: AppData | null | undefined): SimOptions {
  return resolveDefaultSimOptions(DEFAULT_SIM_OPTIONS, build, data);
}

/** Real default boss check for a party/depth (nearest Nether template, else Gate / False God template). */
export function defaultBossScenarioForParty(
  build: Build | null | undefined,
  data: AppData | null | undefined,
  base?: SimOptions | null,
): { scenarioId: string | null; realmDepth: number } {
  const partyDepth = partyMaxAcquisitionDepth(build, data);
  const realmDepth = Math.max(1, base?.realmDepth || 1, partyDepth);
  const def = pickDefaultBossScenario(data, realmDepth);
  return { scenarioId: def?.id ?? null, realmDepth };
}

export { pickDefaultBossScenario, pickDefaultScenario };
