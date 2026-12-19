/* Pure helpers for the Codex: tab parsing, search matching, tag wording and reference filtering. */
import { formatNumber } from '../../lib/format';
import type { DataIndexes, Perk, ReferenceData, Spec, SourceClaim } from '../../lib/types';

export const CODEX_TABS = [
  'creatures', 'traits', 'spells', 'materials', 'gems', 'relics', 'specs', 'perks', 'cards', 'reference',
] as const;
export type CodexTab = (typeof CODEX_TABS)[number];

export function isCodexTab(value: string | null | undefined): value is CodexTab {
  return value != null && (CODEX_TABS as readonly string[]).includes(value);
}

export type DetailTab = Exclude<CodexTab, 'reference'>;
export interface DetailRef {
  tab: DetailTab;
  id: string;
}

export const PAGE_SIZE = 60;

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export function queryTokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Build one lower-cased search blob from any number of optional fields. */
export function makeHaystack(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n')
    .toLowerCase();
}

/** Every search token must appear in the haystack (AND semantics). */
export function allTokensMatch(haystack: string, tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (!haystack.includes(token)) return false;
  }
  return true;
}

export function tagText(tags: Record<string, string[]> | null | undefined): string {
  if (!tags) return '';
  return Object.values(tags).flat().join(' ');
}

export function claimsText(claims: readonly SourceClaim[] | null | undefined): string {
  if (!claims?.length) return '';
  return claims.map((claim) => `${claim.label} ${claim.kind}`).join(' ');
}

/* ------------------------------------------------------------------ */
/* Classes                                                             */
/* ------------------------------------------------------------------ */

export const CLASS_FILTERS = ['All', 'Chaos', 'Death', 'Life', 'Nature', 'Sorcery', 'Other'] as const;
export type ClassFilter = (typeof CLASS_FILTERS)[number];

const CLASS_NAMES = new Set(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);

export function matchesClass(klass: string | null | undefined, filter: ClassFilter): boolean {
  const value = klass ?? '';
  if (filter === 'All') return true;
  if (filter === 'Other') return !CLASS_NAMES.has(value);
  return value === filter;
}

export function classCounts(values: ReadonlyArray<string | null | undefined>): Record<ClassFilter, number> {
  const counts: Record<ClassFilter, number> = { All: values.length, Chaos: 0, Death: 0, Life: 0, Nature: 0, Sorcery: 0, Other: 0 };
  for (const raw of values) {
    const value = raw ?? '';
    if (value === 'Chaos' || value === 'Death' || value === 'Life' || value === 'Nature' || value === 'Sorcery') {
      counts[value] += 1;
    } else {
      counts.Other += 1;
    }
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Wording helpers                                                     */
/* ------------------------------------------------------------------ */

function titleWords(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** "start_of_battle" -> "Start Of Battle"; "Vulnerable|triggers_off" -> "Vulnerable · Triggers Off". */
export function humanizeTag(value: string): string {
  if (value.includes('|')) {
    const [status, action] = value.split('|');
    const statusLabel = status === '*' ? 'Any status' : titleWords(status ?? '');
    return `${statusLabel} · ${titleWords(action ?? '')}`;
  }
  return titleWords(value);
}

export function tierLabel(tier: number): string {
  const roman = ['I', 'II', 'III', 'IV', 'V'][tier - 1];
  return roman ? `Tier ${roman}` : `Tier ${tier}`;
}

/** Deterministic hue so each jewel material keeps the same tint everywhere. */
export function hashHue(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) hash = (hash * 31 + input.charCodeAt(i)) % 360;
  return hash;
}

/* ------------------------------------------------------------------ */
/* Trait slots                                                         */
/* ------------------------------------------------------------------ */

export const SLOT_ORDER = ['innate', 'fusion', 'artifact', 'nether'] as const;
export type SlotKey = (typeof SLOT_ORDER)[number];

export const SLOT_LABELS: Record<string, string> = {
  innate: 'Innate', fusion: 'Fusion', artifact: 'Artifact', nether: 'Nether',
};

export const SLOT_LONG: Record<string, string> = {
  innate: 'Innate trait',
  fusion: 'Fusion trait',
  artifact: 'Artifact Trait Slot',
  nether: 'Nether Stone roll',
};

export function orderedSlots(slots: readonly string[] | null | undefined): string[] {
  if (!slots?.length) return [];
  const known = SLOT_ORDER.filter((slot) => slots.includes(slot));
  const extra = slots.filter((slot) => !(SLOT_ORDER as readonly string[]).includes(slot));
  return [...known, ...extra];
}

export function hasArtifactSlot(slots: readonly string[] | null | undefined): boolean {
  return !!slots?.includes('artifact');
}

/* ------------------------------------------------------------------ */
/* Perks, specs, cards                                                 */
/* ------------------------------------------------------------------ */

export function perkRankLabel(perk: Pick<Perk, 'ranks' | 'costPerRank'>): string {
  return `${formatNumber(perk.ranks)} ${perk.ranks === 1 ? 'rank' : 'ranks'} × ${formatNumber(perk.costPerRank)}`;
}

/** Two-letter archive stamp for a specialization. New 2.0 specs have no printed abbreviation. */
export function specStamp(spec: Pick<Spec, 'abbreviation' | 'name' | 'isNew2_0'>): string {
  if (spec.abbreviation) return spec.abbreviation;
  if (spec.isNew2_0) return '2.0';
  const parts = spec.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return (parts[0] ?? '?').slice(0, 2).toUpperCase();
}

export function orderedSpecPerks(spec: Pick<Spec, 'perkIds'>, index: DataIndexes): Perk[] {
  const out: Perk[] = [];
  for (const id of spec.perkIds ?? []) {
    const perk = index.perkById.get(id);
    if (perk) out.push(perk);
  }
  return out;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/* ------------------------------------------------------------------ */
/* Reference data                                                      */
/* ------------------------------------------------------------------ */

export function refDuration(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.defaultDuration;
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number') return String(value);
  return null;
}

export function refChance(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.chanceToLeave;
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number') return `${value}%`;
  return null;
}

export interface FilteredReference {
  gods: ReferenceData['godsAndRealms'];
  avatars: ReferenceData['avatars'];
  guilds: ReferenceData['guilds'];
  falseGods: ReferenceData['falseGods'];
  statuses: ReferenceData['statuses'];
  minions: ReferenceData['minions'];
  realmProperties: ReferenceData['realmProperties'];
  nemesis: ReferenceData['nemesisModifiers'];
  favor: ReferenceData['favorRanks'];
}

export const REF_SECTIONS = [
  { key: 'gods', label: 'Gods & realms', roman: 'I' },
  { key: 'avatars', label: 'Avatars', roman: 'II' },
  { key: 'guilds', label: 'Guilds', roman: 'III' },
  { key: 'falseGods', label: 'False Gods', roman: 'IV' },
  { key: 'statuses', label: 'Status effects', roman: 'V' },
  { key: 'minions', label: 'Minions', roman: 'VI' },
  { key: 'realmProperties', label: 'Realm properties', roman: 'VII' },
  { key: 'nemesis', label: 'Nemesis modifiers', roman: 'VIII' },
  { key: 'favor', label: 'Favor ranks', roman: 'IX' },
] as const satisfies ReadonlyArray<{ key: keyof FilteredReference; label: string; roman: string }>;

export type RefSectionKey = (typeof REF_SECTIONS)[number]['key'];

export function filterReference(reference: ReferenceData, tokens: readonly string[]): FilteredReference {
  const hit = (...parts: Array<string | null | undefined>) => allTokensMatch(makeHaystack(parts), tokens);
  return {
    gods: reference.godsAndRealms.filter((row) => hit(row.god, row.realm)),
    avatars: reference.avatars.filter((row) => hit(row.avatar, row.godspawn, row.realm, row.ultimateSpell, row.dumplingSkin)),
    guilds: reference.guilds.filter((row) => hit(row.name, row.currency, row.receptionist, ...row.bonuses, row.unlock)),
    falseGods: reference.falseGods.filter((row) => hit(row.name, row.bountyCost, ...row.specs, ...row.inscriptions)),
    statuses: reference.statuses.filter((row) => hit(row.name, row.kind, row.text, refDuration(row.meta))),
    minions: reference.minions.filter((row) => hit(row.name, row.text, refChance(row.meta))),
    realmProperties: reference.realmProperties.filter((row) => hit(row.target, row.name, row.text, row.hidden ? 'hidden' : 'visible')),
    nemesis: reference.nemesisModifiers.filter((row) => hit(row.name, row.text)),
    favor: reference.favorRanks.filter((row) => hit(
      row.rank != null ? `rank ${row.rank}` : '',
      row.favorNeeded != null ? `${row.favorNeeded} ${formatNumber(row.favorNeeded)} favor needed` : '',
      row.totalFavor != null ? `${row.totalFavor} ${formatNumber(row.totalFavor)} total favor` : '',
    )),
  };
}

export function referenceRowTotal(reference: ReferenceData): number {
  return (
    reference.godsAndRealms.length + reference.avatars.length + reference.guilds.length
    + reference.falseGods.length + reference.statuses.length + reference.minions.length
    + reference.realmProperties.length + reference.nemesisModifiers.length + reference.favorRanks.length
  );
}

export function referenceMatchTotal(filtered: FilteredReference): number {
  return (
    filtered.gods.length + filtered.avatars.length + filtered.guilds.length
    + filtered.falseGods.length + filtered.statuses.length + filtered.minions.length
    + filtered.realmProperties.length + filtered.nemesis.length + filtered.favor.length
  );
}
