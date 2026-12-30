/**
 * Exact Siralim Wiki (wiki.gg) page URLs.
 *
 * The committed snapshot `data/snapshots/2026-12-19/wiki/*.json` records the resolved
 * page title MediaWiki returned for every creature, spell, god, realm and False God page.
 * The override maps below preserve the non-identity titles (avatar "/Avatar" pages,
 * spelling variants, disambiguation suffixes and the `Colorwave` multi-spell page) so a
 * deterministic name → URL mapping resolves the exact page, never a generic category.
 *
 * `resolveClaimEvidenceUrl` upgrades acquisition/source claims whose stored URL points at
 * a generic table page (for example `.../wiki/Creatures` on an Assassination Mission
 * claim that names its target creature) to the exact page for the named thing. It is used
 * by SourceCard (source tooltips, peeks + Codex), the Data explorer and the Acquisition checklist.
 */
import { safeSourceUrl } from './sourceLabels';

export const WIKI_BASE = 'https://siralimultimate.wiki.gg/wiki/';

/** Data name → resolved wiki page title (only names whose page title differs). */
export const CREATURE_WIKI_TITLES: Readonly<Record<string, string>> = {
  '4080': '4080/Avatar',
  Aeolian: 'Aeolian/Avatar',
  Alexandria: 'Alexandria/Avatar',
  Anneltha: 'Anneltha/Avatar',
  Apocranox: 'Apocranox/Avatar',
  Ariamaki: 'Ariamaki/Avatar',
  Aurum: 'Aurum/Avatar',
  'Avaritia Sin': 'Avarita Sin',
  Azural: 'Azural/Avatar',
  Caliban: 'Caliban/Avatar',
  Erebyss: 'Erebyss/Avatar',
  Friden: 'Friden/Avatar',
  Genaros: 'Genaros/Avatar',
  Gloopdiator: 'Gloopidator',
  Gonfurian: 'Gonfurian/Avatar',
  "Grom'Met": 'Grom\u2019met',
  Lister: 'Lister/Avatar',
  'Manticore Conqueror': 'Manticore Conquerer',
  Meraxis: 'Meraxis/Avatar',
  Mortem: 'Mortem/Avatar',
  Muse: 'Muse/Avatar',
  Nightmare: 'Nightmare (Creature)',
  Perdition: 'Perdition/Avatar',
  'Phenominal Possum': 'Phenomenal Possum',
  Reclusa: 'Reclusa/Avatar',
  Regalis: 'Regalis/Avatar',
  Shallan: 'Shallan/Avatar',
  Surathli: 'Surathli/Avatar',
  "T'mere M'rgo": "T'mere M'rgo/Avatar",
  Tartarith: 'Tartarith/Avatar',
  Tenebris: 'Tenebris/Avatar',
  Torun: 'Torun/Avatar',
  Venedon: 'Venedon/Avatar',
  Vertraag: 'Vertraag/Avatar',
  Vulcanar: 'Vulcanar/Avatar',
  Yseros: 'Yseros/Avatar',
  Zonte: 'Zonte/Avatar',
};

export const SPELL_WIKI_TITLES: Readonly<Record<string, string>> = {
  Apocalypse: 'Apocalypse (spell)',
  'Colorwave (Chaos)': 'Colorwave',
  'Colorwave (Death)': 'Colorwave',
  'Colorwave (Life)': 'Colorwave',
  'Colorwave (Nature)': 'Colorwave',
  'Colorwave (Sorcery)': 'Colorwave',
  Concoction: 'Concoction (spell)',
};

export const REALM_WIKI_TITLES: Readonly<Record<string, string>> = {
  'Land of Breath and Balance': 'Land of Breath & Balance',
};

export const GOD_WIKI_TITLES: Readonly<Record<string, string>> = {};

export const FALSE_GOD_WIKI_TITLES: Readonly<Record<string, string>> = {};

/** False God names present in the committed reference shard (used to spot generic-table claims). */
export const FALSE_GOD_NAMES: readonly string[] = [
  'Caliban the Unredeemed',
  'Hydranox',
  'Imp Impington Reborn',
  'Jotun',
  'Loid Prime',
  'Lost Construct',
  'Mindwurm',
  'Nebodar',
  'Saint Althea',
  'The Ancestor',
];

/**
 * Turn a MediaWiki page title into the canonical wiki.gg URL.
 * Spaces become underscores; apostrophes and parentheses stay literal (matching the
 * committed evidence URLs), non-ASCII characters are percent-encoded, and `&` is escaped.
 */
export function wikiUrlForTitle(title: string): string {
  const clean = String(title ?? '').trim();
  if (!clean) return WIKI_BASE;
  const encoded = encodeURI(clean.replace(/\s+/g, '_')).replace(/&/g, '%26');
  return `${WIKI_BASE}${encoded}`;
}

function titleFor(map: Readonly<Record<string, string>>, name: string): string {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  return map[clean] ?? clean;
}

export function creatureWikiUrl(name: string): string {
  return wikiUrlForTitle(titleFor(CREATURE_WIKI_TITLES, name));
}

export function spellWikiUrl(name: string): string {
  return wikiUrlForTitle(titleFor(SPELL_WIKI_TITLES, name));
}

export function godWikiUrl(name: string): string {
  return wikiUrlForTitle(titleFor(GOD_WIKI_TITLES, name));
}

export function realmWikiUrl(name: string): string {
  return wikiUrlForTitle(titleFor(REALM_WIKI_TITLES, name));
}

export function falseGodWikiUrl(name: string): string {
  return wikiUrlForTitle(titleFor(FALSE_GOD_WIKI_TITLES, name));
}

export interface ClaimUrlLike {
  kind?: string | null;
  label?: string | null;
  detail?: string | null;
  evidenceUrl?: string | null;
  sourceUrl?: string | null;
}

/** Extract the named creature target from an Assassination Mission claim label. */
export function parseMissionTarget(label: string | null | undefined): string | null {
  const raw = String(label ?? '').trim();
  if (!raw) return null;
  const match = /target\s+(.+?)\s*$/i.exec(raw);
  return match ? match[1].trim() : null;
}

function findFalseGodName(text: string): string | null {
  const haystack = text.toLowerCase();
  for (const name of FALSE_GOD_NAMES) {
    if (haystack.includes(name.toLowerCase())) return name;
  }
  return null;
}

/** Extract the False God named by a source claim label/detail, if any. */
export function parseFalseGodName(claim: Pick<ClaimUrlLike, 'kind' | 'label' | 'detail'>): string | null {
  const label = String(claim.label ?? '').trim();
  const detail = String(claim.detail ?? '').trim();
  const dash = /\u2014\s*(.+?)\s*$/.exec(label);
  if (dash) {
    const candidate = dash[1].trim();
    const known = findFalseGodName(candidate);
    if (known) return known;
  }
  return findFalseGodName(`${label} ${detail}`);
}

/**
 * Resolve a source claim's external evidence URL to the exact wiki page for the thing it
 * describes. Falls back to the stored URL (validated http/https) when no exact mapping is
 * known; returns undefined when neither exists.
 */
export function resolveClaimEvidenceUrl(claim: ClaimUrlLike | null | undefined): string | undefined {
  if (!claim) return undefined;
  const kind = String(claim.kind ?? '').toLowerCase();
  if (kind === 'mission') {
    const target = parseMissionTarget(claim.label);
    if (target) return creatureWikiUrl(target);
  }
  if (kind.includes('falsegod')) {
    const name = parseFalseGodName(claim) ?? findFalseGodName(`${claim.label ?? ''} ${claim.detail ?? ''}`);
    if (name) return falseGodWikiUrl(name);
  }
  if (kind === 'falsegod') {
    const name = parseFalseGodName(claim);
    if (name) return falseGodWikiUrl(name);
  }
  return safeSourceUrl(claim.evidenceUrl ?? claim.sourceUrl);
}
