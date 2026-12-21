import type { Perk, Spec } from '../../lib/types';

export type SpecFilterId = 'all' | 'starter' | 'new' | 'challenge';

export interface SpecFilterDef {
  id: SpecFilterId;
  label: string;
}

export const SPEC_FILTERS: readonly SpecFilterDef[] = [
  { id: 'all', label: 'All' },
  { id: 'starter', label: 'Starter-eligible' },
  { id: 'new', label: 'New in 2.0' },
  { id: 'challenge', label: 'Challenge' },
];

export const DEFAULT_SPEC_FILTER: SpecFilterId = 'all';

/** Abbreviation for the SpecSeal, deriving initials when the data leaves `abbreviation` blank. */
export function specAbbr(spec: Pick<Spec, 'name' | 'abbreviation'>): string {
  const raw = (spec.abbreviation ?? '').trim();
  if (raw) return raw.toUpperCase().slice(0, 4);
  const words = (spec.name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Search name, abbreviation, description, unlock text and unlock claim labels/details. */
export function specSearchHaystack(spec: Spec): string {
  const unlock = (spec.unlock ?? [])
    .map((claim) => `${claim.kind ?? ''} ${claim.label ?? ''} ${claim.detail ?? ''} ${claim.evidence ?? ''}`)
    .join(' ');
  return [
    spec.name,
    spec.abbreviation ?? '',
    spec.description ?? '',
    spec.unlockText ?? '',
    unlock,
  ].join(' ').toLowerCase();
}

export function specMatchesQuery(spec: Spec, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = specSearchHaystack(spec);
  return terms.every((term) => hay.includes(term));
}

export function specMatchesFilter(spec: Spec, filter: SpecFilterId): boolean {
  switch (filter) {
    case 'starter': return spec.starterAllowed === true;
    case 'new': return spec.isNew2_0 === true;
    case 'challenge': return spec.isChallenge === true;
    case 'all':
    default: return true;
  }
}

/** Stable sort: starter-eligible specializations first, then A–Z by name, then id. */
export function sortSpecsForChooser(specs: readonly Spec[]): Spec[] {
  return [...specs].sort((a, b) => (
    Number(!!b.starterAllowed) - Number(!!a.starterAllowed)
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    || a.name.localeCompare(b.name)
    || a.id.localeCompare(b.id)
  ));
}

export function filterSpecs(specs: readonly Spec[], query: string, filter: SpecFilterId): Spec[] {
  return sortSpecsForChooser(specs.filter((spec) => specMatchesFilter(spec, filter) && specMatchesQuery(spec, query)));
}

export function specFilterCounts(specs: readonly Spec[]): Record<SpecFilterId, number> {
  const counts: Record<SpecFilterId, number> = { all: specs.length, starter: 0, new: 0, challenge: 0 };
  for (const spec of specs) {
    if (spec.starterAllowed) counts.starter += 1;
    if (spec.isNew2_0) counts.new += 1;
    if (spec.isChallenge) counts.challenge += 1;
  }
  return counts;
}

/** Perks belonging to a spec, in the spec's own perk order (falls back to specId match). */
export function specPerksFor(
  spec: Pick<Spec, 'id' | 'perkIds'>,
  allPerks: readonly Perk[],
  perkById?: ReadonlyMap<string, Perk>,
): Perk[] {
  const byId = perkById ?? new Map(allPerks.map((perk) => [perk.id, perk]));
  const fromIds = (Array.isArray(spec.perkIds) ? spec.perkIds : [])
    .map((id) => byId.get(id))
    .filter((perk): perk is Perk => !!perk);
  if (fromIds.length > 0) return fromIds;
  return allPerks.filter((perk) => perk.specId === spec.id);
}

/** Display-ready tag list for a spec card (no invented roles/recommendations). */
export function specTags(spec: Spec): { id: 'current' | 'new' | 'challenge' | 'starter'; label: string; tone: 'gold' | 'blue' | 'red' | 'neutral' }[] {
  const tags: { id: 'current' | 'new' | 'challenge' | 'starter'; label: string; tone: 'gold' | 'blue' | 'red' | 'neutral' }[] = [];
  if (spec.isNew2_0) tags.push({ id: 'new', label: 'New in 2.0', tone: 'blue' });
  if (spec.isChallenge) tags.push({ id: 'challenge', label: 'Challenge', tone: 'red' });
  if (spec.starterAllowed) tags.push({ id: 'starter', label: 'Starter', tone: 'neutral' });
  return tags;
}
