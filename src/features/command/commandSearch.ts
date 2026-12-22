/**
 * Pure command-palette index + search helpers.
 *
 * Pages, commands, saved builds, Atlas guides and Codex entities are indexed lazily from the
 * loaded app data and searched with rankSearch()/tokenizeQuery() from src/lib/searchText.tsx.
 */
import type { AppData, Build, DataIndexes } from '../../lib/types';
import type { IconKind } from '../../lib/gameIcons';
import { rankSearch, tokenizeQuery } from '../../lib/searchText';
import { ATLAS_GUIDE_TAG_LABELS } from '../../lib/atlasGuides';
import type { DetailTab } from '../codex/codexUtils';

function atlasTagLabel(tag: string): string {
  return (ATLAS_GUIDE_TAG_LABELS as Record<string, string>)[tag] ?? tag.replace(/-/g, ' ');
}

export type CommandGroupId =
  | 'pages'
  | 'commands'
  | 'builds'
  | 'guides'
  | 'creatures'
  | 'traits'
  | 'spells'
  | 'relics'
  | 'perks'
  | 'statuses';

export type LucideIconName =
  | 'compass'
  | 'command'
  | 'hammer'
  | 'book-open'
  | 'scale'
  | 'library'
  | 'database'
  | 'send'
  | 'graduation-cap'
  | 'plus'
  | 'upload'
  | 'settings'
  | 'download'
  | 'file-text'
  | 'paw'
  | 'sparkles'
  | 'wand'
  | 'gem'
  | 'shield'
  | 'activity'
  | 'clock';

export type PaletteIcon =
  | { type: 'lucide'; name: LucideIconName }
  | { type: 'game'; kind: IconKind; id: string }
  | { type: 'sprite'; name: string; sprite: string | null; klass: string | null };

export type PaletteAction =
  | { type: 'navigate'; to: string; state?: { chooseSpec: true } }
  | { type: 'new-build' }
  | { type: 'open-settings' }
  | { type: 'export-backup' };

export interface PaletteItem {
  id: string;
  group: CommandGroupId;
  label: string;
  sublabel?: string;
  icon: PaletteIcon;
  /** Optional keyboard hint rendered as Kbd chips. */
  shortcut?: string[];
  action: PaletteAction;
  score?: number;
}

export interface CommandIndexEntry {
  item: PaletteItem;
  primary: string[];
  secondary: string[];
  keywords: string[];
  /** Longer description used for match-context snippets when the static sublabel lacks the query. */
  detail?: string;
  haystack: string;
  compact: string;
}

export interface CommandIndex {
  pages: CommandIndexEntry[];
  commands: CommandIndexEntry[];
  builds: CommandIndexEntry[];
  guides: CommandIndexEntry[];
  creatures: CommandIndexEntry[];
  traits: CommandIndexEntry[];
  spells: CommandIndexEntry[];
  relics: CommandIndexEntry[];
  perks: CommandIndexEntry[];
  statuses: CommandIndexEntry[];
  recentBuilds: PaletteItem[];
  buildCount: number;
}

export interface CommandGroup {
  id: CommandGroupId;
  label: string;
  icon: PaletteIcon;
  items: PaletteItem[];
  total: number;
  more: number;
}

export interface CommandSearchResult {
  query: string;
  groups: CommandGroup[];
  flat: PaletteItem[];
  totalMatches: number;
}

export const PALETTE_GROUP_LIMIT = 5;
export const RECENT_BUILDS_LIMIT = 4;

const GROUP_ORDER: readonly CommandGroupId[] = [
  'pages', 'commands', 'builds', 'guides', 'creatures', 'traits', 'spells', 'relics', 'perks', 'statuses',
];

const GROUP_ICONS: Record<CommandGroupId, PaletteIcon> = {
  pages: { type: 'lucide', name: 'compass' },
  commands: { type: 'lucide', name: 'command' },
  builds: { type: 'lucide', name: 'hammer' },
  guides: { type: 'lucide', name: 'book-open' },
  creatures: { type: 'lucide', name: 'paw' },
  traits: { type: 'lucide', name: 'sparkles' },
  spells: { type: 'lucide', name: 'wand' },
  relics: { type: 'lucide', name: 'gem' },
  perks: { type: 'lucide', name: 'shield' },
  statuses: { type: 'lucide', name: 'activity' },
};

function groupLabel(id: CommandGroupId, emptyQuery: boolean): string {
  switch (id) {
    case 'pages': return 'Jump to';
    case 'commands': return 'Commands';
    case 'builds': return emptyQuery ? 'Recent builds' : 'Saved builds';
    case 'guides': return 'Atlas guides';
    case 'creatures': return 'Creatures';
    case 'traits': return 'Traits';
    case 'spells': return 'Spells';
    case 'relics': return 'Relics';
    case 'perks': return 'Perks';
    case 'statuses': return 'Status effects';
    default: return id;
  }
}

function normalizeHay(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ')
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface EntryFields {
  primary?: Array<string | null | undefined>;
  secondary?: Array<string | null | undefined>;
  keywords?: Array<string | null | undefined>;
  detail?: string;
}

function makeEntry(item: PaletteItem, fields: EntryFields): CommandIndexEntry {
  const clean = (values?: Array<string | null | undefined>) => (values ?? [])
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());
  const primary = clean(fields.primary);
  const secondary = clean(fields.secondary);
  const keywords = clean(fields.keywords);
  const detail = fields.detail?.replace(/\s+/g, ' ').trim() || undefined;
  const haystack = normalizeHay([...primary, ...secondary, ...keywords]);
  return { item, primary, secondary, keywords, detail, haystack, compact: haystack.replace(/ /g, '') };
}

/** Codex deep link that opens a detail sheet directly on the matching tab. */
export function codexEntryUrl(tab: Extract<DetailTab, 'creatures' | 'traits' | 'spells' | 'relics' | 'perks'>, id: string): string {
  const params = new URLSearchParams();
  params.set('tab', tab);
  params.set('entryTab', tab);
  params.set('entry', id);
  return `/codex?${params.toString()}`;
}

/** Codex reference link that filters the reference tables to a status name. */
export function codexReferenceSearchUrl(query: string): string {
  const params = new URLSearchParams();
  params.set('tab', 'reference');
  params.set('q', query);
  return `/codex?${params.toString()}`;
}

function tagsToText(tags: Record<string, string[]> | null | undefined): string {
  if (!tags) return '';
  return Object.values(tags).flat().join(' ');
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildOriginLabel(build: Build, data: AppData, index: DataIndexes): string {
  if (build.originGuideId) {
    const guide = index.atlasGuideById?.get(build.originGuideId)
      ?? (data.atlasGuides?.guides ?? []).find((g) => g.id === build.originGuideId);
    return guide?.name ?? 'Atlas guide';
  }
  if (build.originSharedId) {
    const shared = index.sharedBuildById?.get(build.originSharedId);
    return shared?.name ? `Shared: ${shared.name}` : 'Shared build';
  }
  return 'Local build';
}

function buildItems(data: AppData, index: DataIndexes, builds: readonly Build[]): {
  entries: CommandIndexEntry[];
  recent: PaletteItem[];
} {
  const entries: CommandIndexEntry[] = [];
  const recent: PaletteItem[] = [];
  const partySize = 6;
  for (const build of builds) {
    const specId = build.specializationId ?? null;
    const specName = (specId && index.specById.get(specId)?.name) || 'No specialization';
    const creatureNames: string[] = [];
    const fusionNames: string[] = [];
    let filled = 0;
    for (const slot of build.party ?? []) {
      const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
      const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
      if (creature || fusion || slot.creatureId) filled += 1;
      if (creature?.name) creatureNames.push(creature.name);
      if (fusion?.name) fusionNames.push(fusion.name);
    }
    const origin = buildOriginLabel(build, data, index);
    const item: PaletteItem = {
      id: `build:${build.id}`,
      group: 'builds',
      label: build.name || 'Untitled build',
      sublabel: `${specName} · ${filled}/${partySize} slots · ${origin}`,
      icon: specId
        ? { type: 'game', kind: 'spec', id: specId }
        : { type: 'lucide', name: 'file-text' },
      action: { type: 'navigate', to: `/build/${encodeURIComponent(build.id)}` },
    };
    entries.push(makeEntry(item, {
      primary: [build.name, specName, ...creatureNames, ...fusionNames],
      secondary: [build.notes],
      keywords: ['saved build'],
      detail: build.notes,
    }));
    recent.push(item);
  }
  // Recent builds: newest updatedAt first (stable for ties).
  const order = new Map(builds.map((build, i) => [build.id, i]));
  const sorted = builds.slice().sort((a, b) => {
    const byDate = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    return byDate || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  });
  const byId = new Map(recent.map((item) => [item.id, item]));
  const recentSorted = sorted
    .slice(0, RECENT_BUILDS_LIMIT)
    .map((build) => byId.get(`build:${build.id}`))
    .filter((item): item is PaletteItem => Boolean(item));
  return { entries, recent: recentSorted };
}

const PAGE_DEFS: Array<{ id: string; label: string; sublabel: string; to: string; icon: LucideIconName; keywords: string[] }> = [
  { id: 'page:builds', label: 'Builds', sublabel: 'Saved builds and library', to: '/', icon: 'hammer', keywords: ['saved home library'] },
  { id: 'page:guides', label: 'Atlas builds', sublabel: 'Curated stage-by-stage guides', to: '/?tab=guides', icon: 'book-open', keywords: ['guides atlas curated'] },
  { id: 'page:compare', label: 'Compare', sublabel: 'Compare builds side by side', to: '/compare', icon: 'scale', keywords: ['compare builds'] },
  { id: 'page:codex', label: 'Codex', sublabel: 'Creatures, traits, spells, relics, reference', to: '/codex', icon: 'library', keywords: ['creatures traits spells relics perks reference'] },
  { id: 'page:data', label: 'Data', sublabel: 'Snapshot, coverage and sources', to: '/data', icon: 'database', keywords: ['snapshot coverage sources ledger'] },
  { id: 'page:submit', label: 'Submit', sublabel: 'Send a build for review', to: '/submit', icon: 'send', keywords: ['share submit review'] },
  { id: 'page:tutorial', label: 'Tutorial', sublabel: 'Feature tour and walkthrough', to: '/tutorial', icon: 'graduation-cap', keywords: ['help tour walkthrough video'] },
];

const COMMAND_DEFS: Array<{
  id: string;
  label: string;
  sublabel: string;
  icon: LucideIconName;
  action: PaletteAction;
  shortcut?: string[];
  keywords: string[];
}> = [
  {
    id: 'cmd:new-build',
    label: 'New build',
    sublabel: 'Start a blank build and choose a specialization',
    icon: 'plus',
    action: { type: 'new-build' },
    keywords: ['create blank add new'],
  },
  {
    id: 'cmd:import-build',
    label: 'Import build',
    sublabel: 'Paste a share code, share link, or .atlas.json',
    icon: 'upload',
    action: { type: 'navigate', to: '/?import=1' },
    keywords: ['import share code json load'],
  },
  {
    id: 'cmd:open-settings',
    label: 'Open settings',
    sublabel: 'Backup, import, reset, updates',
    icon: 'settings',
    action: { type: 'open-settings' },
    shortcut: ['Ctrl', ','],
    keywords: ['settings preferences backup export reset updates'],
  },
  {
    id: 'cmd:export-backup',
    label: 'Export backup',
    sublabel: 'Download all local builds and preferences',
    icon: 'download',
    action: { type: 'export-backup' },
    keywords: ['export backup download save json data'],
  },
];

/** Build the searchable palette index. Call lazily when the palette first opens. */
export function buildCommandIndex(data: AppData, index: DataIndexes, builds: readonly Build[]): CommandIndex {
  const pages = PAGE_DEFS.map((page) => makeEntry({
    id: page.id,
    group: 'pages',
    label: page.label,
    sublabel: page.sublabel,
    icon: { type: 'lucide', name: page.icon },
    action: { type: 'navigate', to: page.to },
  }, {
    primary: [page.label],
    secondary: [page.sublabel],
    keywords: page.keywords,
  }));

  const commands = COMMAND_DEFS.map((command) => makeEntry({
    id: command.id,
    group: 'commands',
    label: command.label,
    sublabel: command.sublabel,
    icon: { type: 'lucide', name: command.icon },
    ...(command.shortcut ? { shortcut: command.shortcut } : {}),
    action: command.action,
  }, {
    primary: [command.label],
    secondary: [command.sublabel],
    keywords: command.keywords,
  }));

  const { entries: buildEntries, recent: recentBuilds } = buildItems(data, index, builds);

  const guides = (data.atlasGuides?.guides ?? []).map((guide) => {
    const tagLabels = (guide.tags ?? []).map(atlasTagLabel);
    const item: PaletteItem = {
      id: `guide:${guide.id}`,
      group: 'guides',
      label: guide.name,
      sublabel: `${guide.specName} · ${guide.summary}`,
      icon: { type: 'game', kind: 'spec', id: guide.specializationId },
      action: { type: 'navigate', to: `/guides/${encodeURIComponent(guide.slug)}` },
    };
    return makeEntry(item, {
      primary: [guide.name, guide.specName, ...tagLabels, ...(guide.tags ?? [])],
      secondary: [guide.summary],
      keywords: ['atlas', 'guide', 'curated', ...(guide.tags ?? []), ...tagLabels],
      detail: guide.summary,
    });
  });

  const creatures = data.creatures.map((creature) => {
    const traitText = index.traitById.get(creature.traitId)?.text ?? '';
    const descriptor = [creature.family, creature.race, creature.klass].filter(Boolean).join(' · ');
    const sublabel = `${descriptor}${creature.traitName ? ` · ${creature.traitName}` : ''}`;
    const item: PaletteItem = {
      id: `creature:${creature.id}`,
      group: 'creatures',
      label: creature.name,
      sublabel,
      icon: { type: 'sprite', name: creature.name, sprite: creature.sprite, klass: creature.klass },
      action: { type: 'navigate', to: codexEntryUrl('creatures', creature.id) },
    };
    return makeEntry(item, {
      primary: [creature.name, creature.traitName, creature.family, creature.race, creature.klass],
      secondary: [traitText, creature.materialName],
      keywords: [creature.family, creature.race, creature.klass, 'creature'],
      detail: traitText,
    });
  });

  const traits = data.traits.map((trait) => {
    const item: PaletteItem = {
      id: `trait:${trait.id}`,
      group: 'traits',
      label: trait.name,
      sublabel: `${trait.class || 'Any class'} · ${trait.materialName || 'No material'}`,
      icon: trait.class
        ? { type: 'game', kind: 'class', id: trait.class }
        : { type: 'lucide', name: 'sparkles' },
      action: { type: 'navigate', to: codexEntryUrl('traits', trait.id) },
    };
    return makeEntry(item, {
      primary: [trait.name, trait.materialName],
      secondary: [trait.text],
      keywords: [trait.class, trait.family, 'trait', trait.materialName],
      detail: trait.text,
    });
  });

  const spells = data.spells.map((spell) => {
    const item: PaletteItem = {
      id: `spell:${spell.id}`,
      group: 'spells',
      label: spell.name,
      sublabel: `${spell.klass}${spell.charges != null ? ` · ${spell.charges} charges` : ''}`,
      icon: spell.klass
        ? { type: 'game', kind: 'class', id: spell.klass }
        : { type: 'lucide', name: 'wand' },
      action: { type: 'navigate', to: codexEntryUrl('spells', spell.id) },
    };
    return makeEntry(item, {
      primary: [spell.name, spell.klass],
      secondary: [spell.text],
      keywords: [spell.klass, tagsToText(spell.tags), 'spell'],
      detail: spell.text,
    });
  });

  const relics = data.relics.map((relic) => {
    const rankText = (relic.ranks ?? []).map((rank) => rank.text).join(' ');
    const item: PaletteItem = {
      id: `relic:${relic.id}`,
      group: 'relics',
      label: relic.name,
      sublabel: relic.title && relic.title !== relic.name ? relic.title : `${relic.god} · ${relic.statBonus}`,
      icon: { type: 'game', kind: 'relic', id: relic.id },
      action: { type: 'navigate', to: codexEntryUrl('relics', relic.id) },
    };
    return makeEntry(item, {
      primary: [relic.name, relic.title, relic.god, relic.statBonus],
      secondary: [rankText],
      keywords: ['relic', relic.god, relic.statBonus],
      detail: rankText,
    });
  });

  const perks = data.perks.map((perk) => {
    const item: PaletteItem = {
      id: `perk:${perk.id}`,
      group: 'perks',
      label: perk.name,
      sublabel: perk.specName || 'Perk',
      icon: perk.specId
        ? { type: 'game', kind: 'spec', id: perk.specId }
        : { type: 'lucide', name: 'shield' },
      action: { type: 'navigate', to: codexEntryUrl('perks', perk.id) },
    };
    return makeEntry(item, {
      primary: [perk.name, perk.specName],
      secondary: [perk.text],
      keywords: [perk.specName, perk.specId, tagsToText(perk.tags), 'perk'],
      detail: perk.text,
    });
  });

  const statuses = (data.reference?.statuses ?? []).map((status) => {
    const item: PaletteItem = {
      id: `status:${status.id}`,
      group: 'statuses',
      label: status.name,
      sublabel: `${capitalize(status.kind || 'status')} · reference`,
      icon: { type: 'game', kind: 'status', id: status.id },
      action: { type: 'navigate', to: codexReferenceSearchUrl(status.name) },
    };
    return makeEntry(item, {
      primary: [status.name, status.kind],
      secondary: [status.text],
      keywords: [status.kind, 'status', 'reference', status.id],
      detail: status.text,
    });
  });

  return {
    pages,
    commands,
    builds: buildEntries,
    guides,
    creatures,
    traits,
    spells,
    relics,
    perks,
    statuses,
    recentBuilds,
    buildCount: builds.length,
  };
}

/** Extract a short, single-line excerpt around the earliest query term match. */
export function snippetAroundMatch(text: string, query: string, maxLen = 96): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const tokens = tokenizeQuery(query);
  const lower = clean.toLowerCase();
  let hit = -1;
  for (const token of tokens) {
    const at = lower.indexOf(token);
    if (at >= 0 && (hit < 0 || at < hit)) hit = at;
  }
  if (hit < 0) return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
  let start = Math.max(0, hit - Math.floor(maxLen / 3));
  let end = Math.min(clean.length, start + maxLen);
  if (end === clean.length) start = Math.max(0, end - maxLen);
  const slice = clean.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${slice}${end < clean.length ? '…' : ''}`;
}

/** Swap the static sublabel for a match-context excerpt when the query only appears in the detail text. */
function finalizeItem(entry: CommandIndexEntry, query: string): PaletteItem {
  const { item, detail } = entry;
  if (!detail) return item;
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return item;
  const visible = `${item.label} ${item.sublabel ?? ''}`.toLowerCase();
  const hiddenMatch = tokens.some((token) => !visible.includes(token) && detail.toLowerCase().includes(token));
  if (!hiddenMatch) return item;
  return { ...item, sublabel: snippetAroundMatch(detail, query, 96) };
}

function searchGroup(
  id: CommandGroupId,
  entries: readonly CommandIndexEntry[],
  query: string,
  tokens: readonly string[],
  compactQuery: string,
  limit: number,
  labelOverride?: string,
): CommandGroup {
  const matches: Array<{ entry: CommandIndexEntry; score: number }> = [];
  for (const entry of entries) {
    const allTokens = tokens.every((token) => entry.haystack.includes(token));
    const compactHit = compactQuery.length > 0 && entry.compact.includes(compactQuery);
    if (!allTokens && !compactHit) continue;
    const match = rankSearch(query, {
      primary: entry.primary,
      secondary: entry.secondary,
      keywords: entry.keywords,
    });
    if (!match.matched) continue;
    matches.push({ entry, score: match.score });
  }
  matches.sort((a, b) => (
    b.score - a.score
    || a.entry.item.label.localeCompare(b.entry.item.label, undefined, { sensitivity: 'base' })
    || a.entry.item.id.localeCompare(b.entry.item.id)
  ));
  const shown = matches.slice(0, limit).map(({ entry, score }) => ({
    ...finalizeItem(entry, query),
    score,
  }));
  return {
    id,
    label: labelOverride ?? groupLabel(id, false),
    icon: GROUP_ICONS[id],
    items: shown,
    total: matches.length,
    more: Math.max(0, matches.length - shown.length),
  };
}

/**
 * Search the palette index. An empty query yields Jump-to pages, all commands, and up to four
 * recent builds. A non-empty query caps every group at `limit` and reports `+N more`.
 */
export function searchCommandIndex(index: CommandIndex, rawQuery: string, limit: number = PALETTE_GROUP_LIMIT): CommandSearchResult {
  const query = rawQuery.trim();
  const tokens = tokenizeQuery(query);
  const groups: CommandGroup[] = [];

  if (!tokens.length) {
    groups.push({
      id: 'pages',
      label: groupLabel('pages', true),
      icon: GROUP_ICONS.pages,
      items: index.pages.map((entry) => entry.item),
      total: index.pages.length,
      more: 0,
    });
    groups.push({
      id: 'commands',
      label: groupLabel('commands', true),
      icon: GROUP_ICONS.commands,
      items: index.commands.map((entry) => entry.item),
      total: index.commands.length,
      more: 0,
    });
    if (index.recentBuilds.length > 0) {
      groups.push({
        id: 'builds',
        label: groupLabel('builds', true),
        icon: GROUP_ICONS.builds,
        items: index.recentBuilds,
        total: index.buildCount,
        more: Math.max(0, index.buildCount - index.recentBuilds.length),
      });
    }
  } else {
    const compactQuery = tokens.join('');
    const entriesById: Record<CommandGroupId, readonly CommandIndexEntry[]> = {
      pages: index.pages,
      commands: index.commands,
      builds: index.builds,
      guides: index.guides,
      creatures: index.creatures,
      traits: index.traits,
      spells: index.spells,
      relics: index.relics,
      perks: index.perks,
      statuses: index.statuses,
    };
    for (const id of GROUP_ORDER) {
      const group = searchGroup(id, entriesById[id], query, tokens, compactQuery, limit);
      if (group.items.length > 0) groups.push(group);
    }
  }

  const flat = groups.flatMap((group) => group.items);
  const totalMatches = groups.reduce((sum, group) => sum + group.total, 0);
  return { query, groups, flat, totalMatches };
}
