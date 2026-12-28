/**
 * Central perk-activity rules shared by validation, advisor, simulator-adjacent
 * helpers and gem capacity.
 *
 * A specialization perk is active for its own specialization when
 * `build.perkRanks[perkId]` is a positive rank (clamped to the perk's rank cap).
 * An Anointment applies its perk without requiring the home specialization;
 * consistent with the rest of Atlas, an Anointment contributes rank 1 when it
 * is not also ranked in the active specialization.
 */
import type { AppData, Build, DataIndexes, Perk, Spec } from './types';

const perkIndexCache = new WeakMap<object, Map<string, Perk>>();
const specIndexCache = new WeakMap<object, Map<string, Spec>>();

function perkById(data: Pick<AppData, 'perks' | 'specs'> | null | undefined, perkId: string): Perk | undefined {
  const perks = data?.perks;
  if (!perks) return undefined;
  let map = perkIndexCache.get(perks);
  if (!map) {
    map = new Map(perks.map((p) => [p.id, p]));
    perkIndexCache.set(perks, map);
  }
  return map.get(perkId);
}

function specById(data: Pick<AppData, 'perks' | 'specs'> | null | undefined, specId: string): Spec | undefined {
  const specs = data?.specs;
  if (!specs) return undefined;
  let map = specIndexCache.get(specs);
  if (!map) {
    map = new Map(specs.map((s) => [s.id, s]));
    specIndexCache.set(specs, map);
  }
  return map.get(specId);
}

export function clampPerkRank(perk: Pick<Perk, 'ranks'> | null | undefined, raw: unknown): number {
  const max = Math.max(0, Math.round(Number(perk?.ranks) || 0));
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.round(n)));
}

/** Active rank (0 when inactive) of a perk for the build's specialization or Anointments. */
export function activePerkRank(build: Build, data: Pick<AppData, 'perks' | 'specs'> | null | undefined, perkId: string): number {
  const perk = perkById(data, perkId);
  if (!perk) return 0;
  const ownSpec = !!build.specializationId && build.specializationId === perk.specId;
  const spec = ownSpec && build.specializationId ? specById(data, build.specializationId) : null;
  const belongsToSpec = ownSpec && (!spec || spec.perkIds.includes(perkId));
  const specRank = belongsToSpec ? clampPerkRank(perk, build.perkRanks?.[perkId] ?? 0) : 0;
  const anointed = Array.isArray(build.anointments) && build.anointments.includes(perkId);
  return anointed ? Math.max(specRank, Math.min(1, Math.max(0, Math.round(perk.ranks || 0)))) : specRank;
}

export function activePerkIds(build: Build, data: Pick<AppData, 'perks' | 'specs'> | null | undefined, index?: Pick<DataIndexes, 'perkById'>): Set<string> {
  const out = new Set<string>();
  const perks = index ? [...index.perkById.values()] : (data?.perks ?? []);
  for (const perk of perks) {
    if (activePerkRank(build, data, perk.id) > 0) out.add(perk.id);
  }
  return out;
}

/** Convenience: active rank for a known perk object using indexes where available. */
export function activeRankForPerk(
  build: Build,
  data: Pick<AppData, 'perks' | 'specs'>,
  index: Pick<DataIndexes, 'perkById'>,
  perkId: string,
): number {
  const perk = index.perkById.get(perkId);
  if (!perk) return 0;
  return activePerkRank(build, data, perkId);
}
