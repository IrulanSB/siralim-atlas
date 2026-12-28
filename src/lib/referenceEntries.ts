/**
 * Complete Codex reference catalog (Workstream F / N1).
 *
 * Every row in the committed reference shard — the nine Codex reference tables plus the
 * 30 realm detail rows — gets a stable deep-link id, a searchable summary and exact wiki
 * links where the snapshot records a page. Both the Codex Reference tab and the Data
 * explorer use these ids, so every reference row can be opened, linked and explained.
 */
import type { ReferenceData, ReferenceRealm } from './types';
import type { SourceLabel, SourceTone } from './sourceLabels';
import { creatureWikiUrl, falseGodWikiUrl, godWikiUrl, realmWikiUrl } from './wikiLinks';

export type ReferenceSectionId =
  | 'gods' | 'avatars' | 'guilds' | 'falseGods' | 'statuses' | 'minions'
  | 'realmProperties' | 'nemesis' | 'favor' | 'realms';

export interface ReferenceSectionMeta {
  id: ReferenceSectionId;
  label: string;
  tableLabel: string;
  roman: string;
}

export const REFERENCE_SECTIONS: readonly ReferenceSectionMeta[] = [
  { id: 'gods', label: 'Gods & realms', tableLabel: 'Gods & realms', roman: 'I' },
  { id: 'avatars', label: 'Avatars', tableLabel: 'Avatars', roman: 'II' },
  { id: 'guilds', label: 'Guilds', tableLabel: 'Guilds', roman: 'III' },
  { id: 'falseGods', label: 'False Gods', tableLabel: 'False Gods', roman: 'IV' },
  { id: 'statuses', label: 'Status effects', tableLabel: 'Status effects', roman: 'V' },
  { id: 'minions', label: 'Minions', tableLabel: 'Minions', roman: 'VI' },
  { id: 'realmProperties', label: 'Realm properties', tableLabel: 'Realm properties', roman: 'VII' },
  { id: 'nemesis', label: 'Nemesis modifiers', tableLabel: 'Nemesis modifiers', roman: 'VIII' },
  { id: 'favor', label: 'Favor ranks', tableLabel: 'Favor ranks', roman: 'IX' },
  { id: 'realms', label: 'Realm details', tableLabel: 'Realm details', roman: 'X' },
];

export function referenceSectionMeta(section: ReferenceSectionId): ReferenceSectionMeta {
  return REFERENCE_SECTIONS.find((item) => item.id === section) ?? REFERENCE_SECTIONS[0];
}

export interface ReferenceRelated {
  /** How to resolve the target in the Codex. */
  kind: 'creature' | 'spec' | 'spell' | 'term' | 'reference';
  /** Entity name (creature/spec/spell/term) or canonical reference entry id. */
  target: string;
  label: string;
}

export interface ReferenceWikiLink {
  label: string;
  url: string;
}

export interface ReferenceField {
  label: string;
  value: string;
}

export interface ReferenceEntry {
  /** Stable Codex detail id (e.g. `god:aeolian`, `status:agile`, `realmprop:...`). */
  id: string;
  section: ReferenceSectionId;
  sectionLabel: string;
  name: string;
  subtitle: string;
  text: string;
  source: SourceLabel;
  tone: SourceTone;
  fields: ReferenceField[];
  related: ReferenceRelated[];
  wikiUrls: ReferenceWikiLink[];
  badges: string[];
  /** Lower-cased search blob for the Reference tab filter. */
  search: string;
}

export function slugifyReference(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown';
}

export const referenceIdBuilders = {
  godRealm: (god: string) => `god:${slugifyReference(god)}`,
  realm: (name: string) => `realmref:${slugifyReference(name)}`,
  avatar: (avatar: string) => `avatar:${slugifyReference(avatar)}`,
  guild: (id: string) => `guild:${slugifyReference(id)}`,
  falseGod: (name: string) => `falsegodref:${slugifyReference(name)}`,
  status: (name: string) => `status:${slugifyReference(name)}`,
  minion: (name: string) => `minion:${slugifyReference(name)}`,
  realmProperty: (name: string) => `realmprop:${slugifyReference(name)}`,
  nemesis: (name: string) => `nemesis:${slugifyReference(name)}`,
  favorRank: (rank: number | null) => `favorrank:${rank ?? 'unknown'}`,
};

type GodRealmRow = {
  god: string;
  realm: string;
  classes?: string[];
  roamingRaces?: string[];
  objectEncounters?: Array<{ race: string; object: string }>;
  godShopRaces?: string[];
  sourceUrl?: string;
};

function objectLines(rows: Array<{ race: string; object: string }> | undefined): string {
  return (rows ?? []).map((row) => `${row.race} — ${row.object}`).join(' · ');
}

function joinList(values: readonly string[] | undefined): string {
  return (values ?? []).filter(Boolean).join(' · ') || 'Not documented';
}

function metaDuration(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.defaultDuration;
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number') return String(value);
  return null;
}

function metaChance(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.chanceToLeave;
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number') return `${value}%`;
  return null;
}

function metaSummary(meta: Record<string, unknown> | null | undefined): string {
  return Object.entries(meta ?? {})
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' · ');
}

function searchBlob(entry: Omit<ReferenceEntry, 'search'>): string {
  return [
    entry.name,
    entry.subtitle,
    entry.sectionLabel,
    entry.text,
    ...entry.fields.flatMap((field) => [field.label, field.value]),
    ...entry.related.map((rel) => rel.label),
    entry.id,
  ].join('\n').toLowerCase();
}

function finish(entry: Omit<ReferenceEntry, 'search'>): ReferenceEntry {
  return { ...entry, search: searchBlob(entry) };
}

function makeRawBuilder(): { build: (reference: ReferenceData) => ReferenceEntry[] } {
  return {
    build(reference) {
      const out: ReferenceEntry[] = [];
      const used = new Set<string>();
      const push = (entry: Omit<ReferenceEntry, 'search'>) => {
        let id = entry.id;
        let n = 2;
        while (used.has(id)) {
          id = `${entry.id}-${n}`;
          n += 1;
        }
        used.add(id);
        out.push(finish({ ...entry, id }));
      };

      const realmByName = new Map<string, ReferenceRealm>();
      for (const realm of reference.realms ?? []) realmByName.set(realm.name, realm);
      const avatarByRealm = new Map<string, { avatar: string; godspawn: string; realm: string; ultimateSpell: string; dumplingSkin: string }>();
      for (const avatar of reference.avatars ?? []) avatarByRealm.set(avatar.realm, avatar);

      for (const raw of (reference.godsAndRealms ?? []) as GodRealmRow[]) {
        const realmRow = realmByName.get(raw.realm);
        const classes = raw.classes ?? realmRow?.classes;
        const roamingRaces = raw.roamingRaces ?? realmRow?.roamingRaces;
        const encounters = raw.objectEncounters ?? realmRow?.objectEncounters;
        const godShopRaces = raw.godShopRaces ?? realmRow?.godShopRaces;
        const avatar = avatarByRealm.get(raw.realm);
        const wikiUrls: ReferenceWikiLink[] = [
          { label: `${raw.god} god page`, url: godWikiUrl(raw.god) },
          { label: `${raw.realm} realm page`, url: realmWikiUrl(raw.realm) },
        ];
        push({
          id: referenceIdBuilders.godRealm(raw.god),
          section: 'gods',
          sectionLabel: 'Gods & realms',
          name: raw.god,
          subtitle: `God · ${raw.realm}`,
          text: '',
          source: 'Game + Wiki',
          tone: 'both',
          fields: [
            { label: 'God', value: raw.god },
            { label: 'Realm', value: raw.realm },
            { label: 'Classes', value: joinList(classes) },
            { label: 'Roaming races', value: joinList(roamingRaces) },
            { label: 'God shop races', value: joinList(godShopRaces) },
            ...(encounters && encounters.length > 0 ? [{ label: 'Object encounters', value: objectLines(encounters) }] : []),
          ],
          related: [
            { kind: 'reference', target: referenceIdBuilders.realm(raw.realm), label: `Realm details: ${raw.realm}` },
            ...(avatar ? [{ kind: 'reference' as const, target: referenceIdBuilders.avatar(avatar.avatar), label: `Avatar: ${avatar.avatar}` }] : []),
          ],
          wikiUrls,
          badges: ['God', raw.realm],
        });
      }

      for (const realmRaw of reference.realms ?? []) {
        const realm = realmRaw as ReferenceRealm;
        push({
          id: referenceIdBuilders.realm(realm.name),
          section: 'realms',
          sectionLabel: 'Realm details',
          name: realm.name,
          subtitle: `Realm · ${realm.god}`,
          text: '',
          source: 'Game + Wiki',
          tone: 'both',
          fields: [
            { label: 'Realm', value: realm.name },
            { label: 'God', value: realm.god },
            { label: 'Classes', value: joinList(realm.classes) },
            { label: 'Roaming races', value: joinList(realm.roamingRaces) },
            { label: 'God shop races', value: joinList(realm.godShopRaces) },
            { label: 'Object encounters', value: objectLines(realm.objectEncounters) || 'Not documented' },
          ],
          related: [
            { kind: 'reference', target: referenceIdBuilders.godRealm(realm.god), label: `God: ${realm.god}` },
          ],
          wikiUrls: [{ label: `${realm.name} realm page`, url: realmWikiUrl(realm.name) }],
          badges: ['Realm', realm.god],
        });
      }

      for (const avatar of reference.avatars ?? []) {
        push({
          id: referenceIdBuilders.avatar(avatar.avatar),
          section: 'avatars',
          sectionLabel: 'Avatars',
          name: avatar.avatar,
          subtitle: `Avatar · ${avatar.realm}`,
          text: '',
          source: 'Game + Wiki',
          tone: 'both',
          fields: [
            { label: 'Avatar', value: avatar.avatar },
            { label: 'Godspawn', value: avatar.godspawn || 'Not documented' },
            { label: 'Realm', value: avatar.realm || 'Not documented' },
            { label: 'Ultimate spell', value: avatar.ultimateSpell || 'Not documented' },
            { label: 'Dumpling skin', value: avatar.dumplingSkin || 'Not documented' },
          ],
          related: [
            { kind: 'creature', target: avatar.avatar, label: `Creature entry: ${avatar.avatar}` },
            ...(avatar.ultimateSpell ? [{ kind: 'spell' as const, target: avatar.ultimateSpell, label: `Spell: ${avatar.ultimateSpell}` }] : []),
            ...(realmByName.has(avatar.realm) ? [{ kind: 'reference' as const, target: referenceIdBuilders.realm(avatar.realm), label: `Realm: ${avatar.realm}` }] : []),
          ],
          wikiUrls: [
            { label: `${avatar.avatar} avatar page`, url: godWikiUrl(avatar.avatar) },
            { label: `${avatar.avatar} creature page`, url: creatureWikiUrl(avatar.avatar) },
          ],
          badges: ['Avatar', avatar.realm],
        });
      }

      for (const guild of reference.guilds ?? []) {
        push({
          id: referenceIdBuilders.guild(guild.id),
          section: 'guilds',
          sectionLabel: 'Guilds',
          name: guild.name,
          subtitle: `Guild · ${guild.currency}`,
          text: guild.unlock ?? '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [
            { label: 'Guild', value: guild.name },
            { label: 'Currency', value: guild.currency || 'Not documented' },
            { label: 'Receptionist', value: guild.receptionist || 'Not documented' },
            { label: 'Bonuses', value: joinList(guild.bonuses) },
            { label: 'Unlock', value: guild.unlock || 'Not documented' },
          ],
          related: [
            ...(guild.currency ? [{ kind: 'term' as const, target: guild.currency, label: `Glossary: ${guild.currency}` }] : []),
          ],
          wikiUrls: [{ label: 'Guilds wiki page', url: 'https://siralimultimate.wiki.gg/wiki/Guilds' }],
          badges: ['Guild', guild.currency],
        });
      }

      for (const god of reference.falseGods ?? []) {
        push({
          id: referenceIdBuilders.falseGod(god.name),
          section: 'falseGods',
          sectionLabel: 'False Gods',
          name: god.name,
          subtitle: 'False God',
          text: '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [
            { label: 'False God', value: god.name },
            { label: 'Bounty cost', value: god.bountyCost || 'Not documented' },
            { label: 'Specializations', value: joinList(god.specs) },
            { label: 'Inscriptions', value: joinList(god.inscriptions) },
          ],
          related: [
            ...(god.specs ?? []).map((spec) => ({ kind: 'spec' as const, target: spec, label: `Specialization: ${spec}` })),
            ...(god.inscriptions ?? []).map((spell) => ({ kind: 'spell' as const, target: spell, label: `Spell: ${spell}` })),
          ],
          wikiUrls: [{ label: `${god.name} False God page`, url: falseGodWikiUrl(god.name) }],
          badges: ['False God'],
        });
      }

      for (const status of reference.statuses ?? []) {
        const duration = metaDuration(status.meta);
        push({
          id: referenceIdBuilders.status(status.name),
          section: 'statuses',
          sectionLabel: 'Status effects',
          name: status.name,
          subtitle: `${status.kind} status`,
          text: status.text ?? '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [
            { label: 'Kind', value: status.kind },
            ...(duration ? [{ label: 'Default duration', value: duration }] : []),
            ...(metaSummary(status.meta) ? [{ label: 'Meta', value: metaSummary(status.meta) }] : []),
            { label: 'Record id', value: status.id },
          ],
          related: [{ kind: 'term', target: status.name, label: `Glossary: ${status.name}` }],
          wikiUrls: [],
          badges: [status.kind, 'Status'],
        });
      }

      for (const minion of reference.minions ?? []) {
        const chance = metaChance(minion.meta);
        push({
          id: referenceIdBuilders.minion(minion.name),
          section: 'minions',
          sectionLabel: 'Minions',
          name: minion.name,
          subtitle: 'Minion',
          text: minion.text ?? '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [
            { label: 'Minion', value: minion.name },
            ...(chance ? [{ label: 'Chance to leave', value: chance }] : []),
            ...(metaSummary(minion.meta) ? [{ label: 'Meta', value: metaSummary(minion.meta) }] : []),
            { label: 'Record id', value: minion.id },
          ],
          related: [],
          wikiUrls: [],
          badges: ['Minion'],
        });
      }

      for (const prop of reference.realmProperties ?? []) {
        push({
          id: referenceIdBuilders.realmProperty(prop.name),
          section: 'realmProperties',
          sectionLabel: 'Realm properties',
          name: prop.name,
          subtitle: `${prop.target} realm property`,
          text: prop.text ?? '',
          source: 'Game + Wiki',
          tone: 'both',
          fields: [
            { label: 'Target', value: prop.target },
            { label: 'Hidden', value: prop.hidden ? 'Yes' : 'No' },
            ...(prop.tag ? [{ label: 'Tag', value: prop.tag }] : []),
          ],
          related: [],
          wikiUrls: [],
          badges: [prop.target, prop.hidden ? 'Hidden' : 'Visible'],
        });
      }

      for (const modifier of reference.nemesisModifiers ?? []) {
        push({
          id: referenceIdBuilders.nemesis(modifier.name),
          section: 'nemesis',
          sectionLabel: 'Nemesis modifiers',
          name: modifier.name,
          subtitle: 'Nemesis modifier',
          text: modifier.text ?? '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [{ label: 'Modifier', value: modifier.name }],
          related: [],
          wikiUrls: [],
          badges: ['Nemesis'],
        });
      }

      for (const row of reference.favorRanks ?? []) {
        push({
          id: referenceIdBuilders.favorRank(row.rank),
          section: 'favor',
          sectionLabel: 'Favor ranks',
          name: `Favor Rank ${row.rank ?? '—'}`,
          subtitle: 'Favor rank',
          text: '',
          source: 'Wiki',
          tone: 'wiki',
          fields: [
            { label: 'Rank', value: row.rank != null ? String(row.rank) : '—' },
            { label: 'Favor needed', value: row.favorNeeded != null ? String(row.favorNeeded) : '—' },
            { label: 'Total favor', value: row.totalFavor != null ? String(row.totalFavor) : '—' },
          ],
          related: [],
          wikiUrls: [],
          badges: ['Favor'],
        });
      }

      return out;
    },
  };
}

const catalogCache = new WeakMap<ReferenceData, ReferenceEntry[]>();
const byIdCache = new WeakMap<ReferenceData, Map<string, ReferenceEntry>>();

/** Every Codex reference entry (324 table rows + 30 realm detail rows = 354). */
export function referenceEntries(reference: ReferenceData | null | undefined): ReferenceEntry[] {
  if (!reference) return [];
  const cached = catalogCache.get(reference);
  if (cached) return cached;
  const built = makeRawBuilder().build(reference);
  catalogCache.set(reference, built);
  return built;
}

export function referenceEntryById(reference: ReferenceData | null | undefined, id: string | null | undefined): ReferenceEntry | null {
  if (!reference || !id) return null;
  let map = byIdCache.get(reference);
  if (!map) {
    map = new Map(referenceEntries(reference).map((entry) => [entry.id, entry]));
    byIdCache.set(reference, map);
  }
  return map.get(id) ?? null;
}

/** Filter reference entries by lower-cased search tokens (AND). */
export function filterReferenceEntries(entries: readonly ReferenceEntry[], tokens: readonly string[]): ReferenceEntry[] {
  if (tokens.length === 0) return [...entries];
  return entries.filter((entry) => tokens.every((token) => entry.search.includes(token)));
}

export function referenceEntryCount(reference: ReferenceData | null | undefined): number {
  return referenceEntries(reference).length;
}

/** Section counts over an entry list. */
export function referenceEntrySectionCounts(entries: readonly ReferenceEntry[]): Record<ReferenceSectionId, number> {
  const out = Object.fromEntries(REFERENCE_SECTIONS.map((section) => [section.id, 0])) as Record<ReferenceSectionId, number>;
  for (const entry of entries) out[entry.section] += 1;
  return out;
}
