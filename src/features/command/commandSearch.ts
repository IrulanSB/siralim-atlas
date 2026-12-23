/**
 * Pure command-palette index + search helpers for the v4 Siralim Industrial command center.
 *
 * The index is built lazily when the palette opens from the loaded app data, saved builds and
 * recent-use history. Scopes (Go / Builds / Codex / Actions) define what a tab searches and
 * surfaces; typed result tabs carry exact counts for every matching type in the active scope.
 */
import type { AppData, Build, DataIndexes } from '../../lib/types';
import type { IconKind } from '../../lib/gameIcons';
import { rankSearch, tokenizeQuery } from '../../lib/searchText';
import type { DetailTab } from '../codex/codexUtils';
import { SETTINGS_SECTIONS, settingsSectionPath } from '../settings/settingsSections';

/* --------------------------------------------------------------------------
   Public types
   -------------------------------------------------------------------------- */

export type PaletteScope = 'go' | 'builds' | 'codex' | 'actions';

export interface PaletteScopeDef {
  id: PaletteScope;
  label: string;
  hint: string;
}

export const PALETTE_SCOPES: readonly PaletteScopeDef[] = [
  { id: 'go', label: 'Go', hint: 'Places, build tools, actions, settings, data tools and recents' },
  { id: 'builds', label: 'Builds', hint: 'Saved builds and build tools' },
  { id: 'codex', label: 'Codex', hint: 'Creatures, traits, spells, relics, perks and statuses' },
  { id: 'actions', label: 'Actions', hint: 'Commands and build tools' },
];

export type CommandType =
  | 'places'
  | 'tools'
  | 'actions'
  | 'settings'
  | 'data-tools'
  | 'builds'
  | 'creatures'
  | 'traits'
  | 'spells'
  | 'relics'
  | 'perks'
  | 'statuses';

export type CommandGroupId = CommandType | 'recents';

export type ResultTypeFilter = 'all' | CommandGroupId;

export type LucideIconName =
  | 'compass'
  | 'command'
  | 'hammer'
  | 'scale'
  | 'library'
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
  | 'clock'
  | 'refresh'
  | 'book'
  | 'share'
  | 'send'
  | 'wrench'
  | 'database'
  | 'cap'
  | 'history'
  | 'flask'
  | 'lightbulb'
  | 'keyboard'
  | 'sliders'
  | 'hard-drive'
  | 'chart'
  | 'star';

export type PaletteIcon =
  | { type: 'lucide'; name: LucideIconName }
  | { type: 'game'; kind: IconKind; id: string }
  | { type: 'sprite'; name: string; sprite: string | null; klass: string | null };

export type BuildToolId = 'numbers' | 'optimize' | 'upgrade' | 'playbook' | 'compare' | 'share' | 'submit';

export type PaletteAction =
  | { type: 'navigate'; to: string; state?: { chooseSpec: true } }
  | { type: 'new-build' }
  | { type: 'export-backup' }
  | { type: 'check-updates' }
  | { type: 'build-tool'; tool: BuildToolId; buildId: string | null }
  | { type: 'show-type'; resultType: CommandType };

export interface PaletteItem {
  id: string;
  group: CommandGroupId;
  label: string;
  sublabel?: string;
  icon: PaletteIcon;
  /** Right-aligned plain tag, e.g. "Edit", "This build", "Pick a build". */
  hint?: string;
  /** Optional keyboard hint rendered as Kbd chips ('Mod' resolves to Ctrl or ⌘). */
  shortcut?: string[];
  action: PaletteAction;
  score?: number;
  /** Synthetic "Show all N …" row appended after a truncated group preview. */
  isMore?: boolean;
}

export interface CommandIndexEntry {
  item: PaletteItem;
  primary: string[];
  secondary: string[];
  keywords: string[];
  /** Longer description used for match-context snippets when the query only appears there. */
  detail?: string;
  haystack: string;
  compact: string;
}

export interface CommandIndex {
  entries: Record<CommandType, CommandIndexEntry[]>;
  recentIds: string[];
  recentItems: PaletteItem[];
  buildCount: number;
  currentBuildId: string | null;
  currentBuildName: string | null;
}

export interface CommandGroup {
  id: CommandGroupId;
  label: string;
  icon: PaletteIcon;
  /** Preview rows (All view) or every match (typed tab). May include a synthetic "Show all" row. */
  items: PaletteItem[];
  /** Exact number of real matches in this type. */
  total: number;
  /** True when this is a truncated preview followed by a "Show all" row. */
  preview: boolean;
}

export interface TypeTab {
  id: ResultTypeFilter;
  label: string;
  count: number;
}

export interface CommandSearchResult {
  query: string;
  scope: PaletteScope;
  /** Effective type filter (falls back to 'all' when the requested type has no matches). */
  type: ResultTypeFilter;
  hasQuery: boolean;
  groups: CommandGroup[];
  flat: PaletteItem[];
  typeTabs: TypeTab[];
  /** Exact number of matches across all types in the active scope. */
  totalMatches: number;
  /** Rows actually rendered in `flat` (may include synthetic "Show all" rows). */
  shownMatches: number;
}

export interface SearchOptions {
  scope?: PaletteScope;
  type?: ResultTypeFilter;
  /**
   * Keep the requested `type` even when it has no matches (returns an empty result for that
   * type instead of falling back to `all`). Used by the in-palette build picker.
   */
  strict?: boolean;
}

export interface BuildIndexContext {
  currentBuildId?: string | null;
  currentBuildName?: string | null;
  recentIds?: readonly string[];
}

/* --------------------------------------------------------------------------
   Constants
   -------------------------------------------------------------------------- */

export const PREVIEW_PER_GROUP = 4;
export const RECENTS_LIMIT = 8;

export const TYPE_LABELS: Record<CommandGroupId, string> = {
  places: 'Places',
  tools: 'Tools',
  actions: 'Actions',
  settings: 'Settings',
  'data-tools': 'Data tools',
  builds: 'Builds',
  creatures: 'Creatures',
  traits: 'Traits',
  spells: 'Spells',
  relics: 'Relics',
  perks: 'Perks',
  statuses: 'Statuses',
  recents: 'Recents',
};

const GROUP_LABELS: Record<CommandGroupId, string> = {
  ...TYPE_LABELS,
  tools: 'Build tools',
  builds: 'Saved builds',
  recents: 'Recents',
};

const GROUP_ICONS: Record<CommandGroupId, PaletteIcon> = {
  places: { type: 'lucide', name: 'compass' },
  tools: { type: 'lucide', name: 'wrench' },
  actions: { type: 'lucide', name: 'command' },
  settings: { type: 'lucide', name: 'settings' },
  'data-tools': { type: 'lucide', name: 'database' },
  builds: { type: 'lucide', name: 'hammer' },
  creatures: { type: 'lucide', name: 'paw' },
  traits: { type: 'lucide', name: 'sparkles' },
  spells: { type: 'lucide', name: 'wand' },
  relics: { type: 'lucide', name: 'gem' },
  perks: { type: 'lucide', name: 'shield' },
  statuses: { type: 'lucide', name: 'activity' },
  recents: { type: 'lucide', name: 'history' },
};

/**
 * Typed result tab order: builds and Codex types first, then navigation/tool groups, recents last.
 * Builds and Actions scopes override this with their own local order.
 */
export const TAB_ORDER: readonly CommandGroupId[] = [
  'builds', 'creatures', 'traits', 'spells', 'relics', 'perks', 'statuses',
  'places', 'tools', 'actions', 'settings', 'data-tools', 'recents',
];

const SCOPE_TAB_ORDER: Record<PaletteScope, readonly CommandGroupId[]> = {
  go: TAB_ORDER,
  builds: ['builds', 'tools'],
  codex: ['creatures', 'traits', 'spells', 'relics', 'perks', 'statuses'],
  actions: ['actions', 'tools'],
};

const SCOPE_QUERY_GROUPS: Record<PaletteScope, readonly CommandType[]> = {
  go: [
    'places', 'tools', 'actions', 'settings', 'data-tools', 'builds',
    'creatures', 'traits', 'spells', 'relics', 'perks', 'statuses',
  ],
  builds: ['builds', 'tools'],
  codex: ['creatures', 'traits', 'spells', 'relics', 'perks', 'statuses'],
  actions: ['actions', 'tools'],
};

const SCOPE_INVENTORY_GROUPS: Record<PaletteScope, readonly CommandGroupId[]> = {
  go: ['places', 'tools', 'recents', 'actions', 'settings', 'data-tools'],
  builds: ['builds', 'tools'],
  codex: [],
  actions: ['actions', 'tools'],
};

/* --------------------------------------------------------------------------
   Definitions: places, actions, build tools, settings, data tools
   -------------------------------------------------------------------------- */

interface PlaceDef {
  id: string;
  label: string;
  sublabel: string;
  to: string;
  icon: LucideIconName;
  keywords: string;
}

const PLACE_DEFS: readonly PlaceDef[] = [
  { id: 'builds', label: 'Builds', sublabel: 'Saved and shared builds', to: '/', icon: 'hammer', keywords: 'saved home library shared builds' },
  { id: 'compare', label: 'Compare', sublabel: 'Compare builds side by side', to: '/compare', icon: 'scale', keywords: 'compare versus arena builds' },
  { id: 'codex', label: 'Codex', sublabel: 'Creatures, traits, spells, relics, perks, reference', to: '/codex', icon: 'library', keywords: 'codex creatures traits spells relics perks reference' },
  { id: 'data', label: 'Data', sublabel: 'Coverage, sources, scenarios, materials', to: '/codex?tab=data', icon: 'database', keywords: 'data explorer coverage sources trust scenarios materials records' },
  { id: 'tutorial', label: 'Tutorial', sublabel: 'Walkthrough video and step-by-step tutorials', to: '/tutorial', icon: 'cap', keywords: 'tutorial help guide learn walkthrough video steps' },
  { id: 'settings', label: 'Settings', sublabel: 'Backup, sim, optimizer, playbook, shortcuts, updates', to: '/settings', icon: 'settings', keywords: 'settings preferences config options backup storage updates about' },
];

export interface BuildToolDef {
  id: BuildToolId;
  label: string;
  description: string;
  icon: LucideIconName;
  keywords: string;
}

export const BUILD_TOOL_DEFS: readonly BuildToolDef[] = [
  { id: 'numbers', label: 'Numbers', description: 'Simulate a fight and replay turns', icon: 'activity', keywords: 'numbers sim simulate simulation battle replay turns run' },
  { id: 'optimize', label: 'Optimize', description: 'Search parties, specs and gear', icon: 'sparkles', keywords: 'optimize optimizer search solver improve party' },
  { id: 'upgrade', label: 'Upgrade', description: 'Paste a code or link and apply upgrades', icon: 'upload', keywords: 'upgrade migrate update paste target snapshot' },
  { id: 'playbook', label: 'Playbook', description: 'Print, save PDF, or export a playbook', icon: 'book', keywords: 'playbook print pdf export sheet share' },
  { id: 'compare', label: 'Compare', description: 'Compare this build against another', icon: 'scale', keywords: 'compare versus diff arena build' },
  { id: 'share', label: 'Share', description: 'Copy a share link or code', icon: 'share', keywords: 'share link code copy export' },
  { id: 'submit', label: 'Submit', description: 'Submit this build for review', icon: 'send', keywords: 'submit publish review community shared' },
];

interface ActionDef {
  id: string;
  label: string;
  sublabel: string;
  icon: LucideIconName;
  action: PaletteAction;
  shortcut?: string[];
  keywords: string;
}

const ACTION_DEFS: readonly ActionDef[] = [
  {
    id: 'new-build',
    label: 'New build',
    sublabel: 'Start a blank build and choose a specialization',
    icon: 'plus',
    action: { type: 'new-build' },
    keywords: 'new create blank add start build',
  },
  {
    id: 'import-build',
    label: 'Import build',
    sublabel: 'Paste a share code, share link, or .atlas.json',
    icon: 'upload',
    action: { type: 'navigate', to: '/?import=1' },
    keywords: 'import load paste share code json file build',
  },
  {
    id: 'export-backup',
    label: 'Export backup',
    sublabel: 'Download saved builds and preferences as JSON',
    icon: 'download',
    action: { type: 'export-backup' },
    keywords: 'export backup download save json data copy',
  },
  {
    id: 'open-settings',
    label: 'Open settings',
    sublabel: 'Backup, sim, optimizer, playbook, shortcuts, updates',
    icon: 'settings',
    action: { type: 'navigate', to: '/settings' },
    shortcut: ['Mod', ','],
    keywords: 'open settings preferences config options backup storage updates about',
  },
  {
    id: 'check-updates',
    label: 'Check updates',
    sublabel: 'Ask the service worker for a new version',
    icon: 'refresh',
    action: { type: 'check-updates' },
    keywords: 'check updates update refresh version service worker pwa offline',
  },
];

const SETTINGS_ICONS: Record<string, LucideIconName> = {
  sim: 'flask',
  optimize: 'sparkles',
  playbook: 'book',
  advisor: 'lightbulb',
  compare: 'scale',
  storage: 'database',
  shortcuts: 'keyboard',
  about: 'refresh',
};

interface DataToolDef {
  id: string;
  label: string;
  description: string;
  keywords: string;
}

/** Mirrors DATA_TOOL_GROUPS in Settings → Storage & backup (clearable local data groups). */
const DATA_TOOL_DEFS: readonly DataToolDef[] = [
  { id: 'codex', label: 'Codex favorites & recents', description: 'Clear starred and recently viewed Codex entries', keywords: 'codex favorites recents clear entries' },
  { id: 'picker', label: 'Picker recents', description: 'Clear recently picked creatures, spells, traits and relics', keywords: 'picker recents clear search' },
  { id: 'optimizer', label: 'Optimizer presets, config & results', description: 'Clear presets, configs, saved results and pins', keywords: 'optimizer presets config results pins clear' },
  { id: 'playbook', label: 'Playbook progress, defaults & overrides', description: 'Clear check-offs, defaults, overrides and snapshots', keywords: 'playbook progress defaults overrides snapshots clear' },
  { id: 'advisor', label: 'Advisor dismissals & prefs', description: 'Clear advisor filters and dismissed advice', keywords: 'advisor dismissals prefs clear' },
  { id: 'compare', label: 'Compare saved picks & sets', description: 'Clear saved picks, scenario sets and session picks', keywords: 'compare picks sets clear' },
  { id: 'submissions', label: 'Submission drafts & receipts', description: 'Clear local submission drafts and receipts', keywords: 'submission drafts receipts clear' },
  { id: 'sprites', label: 'Cached sprite images', description: 'Clear the runtime sprite and icon cache', keywords: 'sprites sprite cache images clear cachestorage' },
  { id: 'storage', label: 'Storage breakdown', description: 'Local storage size and key count by group', keywords: 'storage breakdown size keys storage usage' },
];

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */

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

/** Route for a build tool, or null for Share (handled by the share modal). */
export function buildToolRoute(tool: BuildToolId, buildId: string): string | null {
  const id = encodeURIComponent(buildId);
  switch (tool) {
    case 'numbers': return `/build/${id}/numbers`;
    case 'optimize': return `/build/${id}/optimize`;
    case 'upgrade': return `/build/${id}/upgrade`;
    case 'playbook': return `/build/${id}/playbook`;
    case 'compare': return `/build/${id}/compare`;
    case 'submit': return `/build/${id}/submit`;
    case 'share': return null;
  }
}

export function buildToolLabel(tool: BuildToolId): string {
  return BUILD_TOOL_DEFS.find((def) => def.id === tool)?.label ?? tool;
}

/** Platform-aware primary modifier label for keyboard hints. */
export function detectModKey(platform = '', userAgent = ''): '⌘' | 'Ctrl' {
  const haystack = `${platform} ${userAgent}`;
  return /Mac|iPhone|iPad|iPod/i.test(haystack) ? '⌘' : 'Ctrl';
}

/** Replace the 'Mod' shortcut token with the OS-aware modifier label. */
export function formatShortcut(parts: readonly string[], modLabel: string): string[] {
  return parts.map((part) => (part === 'Mod' ? modLabel : part));
}

export function scopeLabel(scope: PaletteScope): string {
  return PALETTE_SCOPES.find((s) => s.id === scope)?.label ?? scope;
}

export function cycleScope(current: PaletteScope, direction: 1 | -1): PaletteScope {
  const idx = PALETTE_SCOPES.findIndex((s) => s.id === current);
  const base = idx < 0 ? 0 : idx;
  return PALETTE_SCOPES[(base + direction + PALETTE_SCOPES.length) % PALETTE_SCOPES.length].id;
}

export function cycleTypeTab(
  tabs: readonly TypeTab[],
  current: ResultTypeFilter,
  direction: 1 | -1,
): ResultTypeFilter {
  if (tabs.length === 0) return 'all';
  const idx = tabs.findIndex((tab) => tab.id === current);
  if (idx < 0) return direction > 0 ? tabs[0].id : tabs[tabs.length - 1].id;
  return tabs[(idx + direction + tabs.length) % tabs.length].id;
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

function tagsToText(tags: Record<string, string[]> | null | undefined): string {
  if (!tags) return '';
  return Object.values(tags).flat().join(' ');
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildOriginLabel(build: Build, index: DataIndexes): string {
  if (build.originSharedId) {
    const shared = index.sharedBuildById?.get(build.originSharedId);
    return shared?.name ? `Shared: ${shared.name}` : 'Shared build';
  }
  return 'Local build';
}

/* --------------------------------------------------------------------------
   Index builders
   -------------------------------------------------------------------------- */

function buildItems(index: DataIndexes, builds: readonly Build[]): CommandIndexEntry[] {
  const entries: CommandIndexEntry[] = [];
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
    const origin = buildOriginLabel(build, index);
    const item: PaletteItem = {
      id: `build:${build.id}`,
      group: 'builds',
      label: build.name || 'Untitled build',
      sublabel: `${specName} · ${filled}/${partySize} slots · ${origin}`,
      hint: 'Edit',
      icon: specId
        ? { type: 'game', kind: 'spec', id: specId }
        : { type: 'lucide', name: 'file-text' },
      action: { type: 'navigate', to: `/build/${encodeURIComponent(build.id)}` },
    };
    entries.push(makeEntry(item, {
      primary: [build.name, specName, ...creatureNames, ...fusionNames],
      secondary: [build.notes],
      keywords: ['saved build', 'edit', origin],
      detail: build.notes,
    }));
  }
  return entries;
}

/** Saved builds ordered newest-updated first, stable for ties and invalid dates. */
function sortBuildsByRecent(builds: readonly Build[]): Build[] {
  const order = new Map(builds.map((build, i) => [build.id, i]));
  return builds.slice().sort((a, b) => {
    const byDate = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    return byDate || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  });
}

function toolItem(def: BuildToolDef, context: BuildIndexContext): PaletteItem {
  const buildId = context.currentBuildId || null;
  return {
    id: `tool:${def.id}`,
    group: 'tools',
    label: def.label,
    sublabel: def.description,
    icon: { type: 'lucide', name: def.icon },
    hint: buildId ? 'This build' : 'Pick a build',
    action: { type: 'build-tool', tool: def.id, buildId },
  };
}

function submitActionItem(context: BuildIndexContext): PaletteItem {
  const buildId = context.currentBuildId || null;
  return {
    id: 'action:submit-build',
    group: 'actions',
    label: 'Submit build',
    sublabel: 'Submit a saved build for review',
    icon: { type: 'lucide', name: 'send' },
    hint: buildId ? 'This build' : 'Pick a build',
    action: { type: 'build-tool', tool: 'submit', buildId },
  };
}

/** Build the searchable palette index. Call lazily when the palette opens. */
export function buildCommandIndex(
  data: AppData,
  index: DataIndexes,
  builds: readonly Build[],
  context: BuildIndexContext = {},
): CommandIndex {
  const currentBuildId = context.currentBuildId || null;
  const currentBuildName = context.currentBuildId ? context.currentBuildName || null : null;
  const effectiveContext: BuildIndexContext = { currentBuildId, currentBuildName };

  const places = PLACE_DEFS.map((place) => makeEntry({
    id: `place:${place.id}`,
    group: 'places',
    label: place.label,
    sublabel: place.sublabel,
    icon: { type: 'lucide', name: place.icon },
    action: { type: 'navigate', to: place.to },
  }, {
    primary: [place.label],
    secondary: [place.sublabel],
    keywords: ['place go jump', place.keywords],
  }));

  const tools = BUILD_TOOL_DEFS.map((def) => makeEntry(toolItem(def, effectiveContext), {
    primary: [def.label, def.id],
    secondary: [def.description],
    keywords: ['build tool current build', def.keywords],
  }));

  const actionEntries: CommandIndexEntry[] = [];
  for (const def of ACTION_DEFS) {
    if (def.id === 'export-backup') {
      // "Submit build" sits between Import and Export so action order matches the product copy.
      const submitItem = submitActionItem(effectiveContext);
      actionEntries.push(makeEntry(submitItem, {
        primary: [submitItem.label],
        secondary: [submitItem.sublabel],
        keywords: ['action build', 'submit publish review community shared upload'],
      }));
    }
    const item: PaletteItem = {
      id: `action:${def.id}`,
      group: 'actions',
      label: def.label,
      sublabel: def.sublabel,
      icon: { type: 'lucide', name: def.icon },
      ...(def.shortcut ? { shortcut: [...def.shortcut] } : {}),
      action: def.action,
    };
    actionEntries.push(makeEntry(item, {
      primary: [def.label],
      secondary: [def.sublabel],
      keywords: ['action command', def.keywords],
    }));
  }

  const settings = SETTINGS_SECTIONS.map((section) => makeEntry({
    id: `setting:${section.id}`,
    group: 'settings',
    label: section.label,
    sublabel: section.description,
    icon: { type: 'lucide', name: SETTINGS_ICONS[section.id] ?? 'settings' },
    action: { type: 'navigate', to: settingsSectionPath(section.id) },
  }, {
    primary: [section.label],
    secondary: [section.description],
    keywords: ['settings section preferences', section.id, ...section.keywords],
  }));

  const storagePath = settingsSectionPath('storage');
  const dataTools = DATA_TOOL_DEFS.map((tool) => makeEntry({
    id: `data-tool:${tool.id}`,
    group: 'data-tools',
    label: tool.label,
    sublabel: tool.description,
    icon: { type: 'lucide', name: 'database' as LucideIconName },
    action: { type: 'navigate', to: storagePath },
  }, {
    primary: [tool.label],
    secondary: [tool.description],
    keywords: ['data tool clear storage backup settings', tool.id, tool.keywords],
  }));

  const buildEntries = buildItems(index, sortBuildsByRecent(builds));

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

  const entries: Record<CommandType, CommandIndexEntry[]> = {
    places,
    tools,
    actions: actionEntries,
    settings,
    'data-tools': dataTools,
    builds: buildEntries,
    creatures,
    traits,
    spells,
    relics,
    perks,
    statuses,
  };

  // Resolve recent-use history ids against the live index (deleted builds/items drop out).
  const byId = new Map<string, CommandIndexEntry>();
  for (const list of Object.values(entries)) {
    for (const entry of list) byId.set(entry.item.id, entry);
  }
  const recentIds: string[] = [];
  for (const raw of context.recentIds ?? []) {
    if (typeof raw !== 'string') continue;
    const id = raw.trim();
    if (!id || recentIds.includes(id) || !byId.has(id)) continue;
    recentIds.push(id);
    if (recentIds.length >= RECENTS_LIMIT) break;
  }
  const recentItems = recentIds.map((id) => byId.get(id)!.item);

  return {
    entries,
    recentIds,
    recentItems,
    buildCount: builds.length,
    currentBuildId,
    currentBuildName,
  };
}

/* --------------------------------------------------------------------------
   Search
   -------------------------------------------------------------------------- */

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

interface ScoredMatch {
  entry: CommandIndexEntry;
  score: number;
}

/** Small ranking boost so open-build tools beat look-alike Settings sections and places. */
const CURRENT_BUILD_TOOL_BOOST = 75;

function compareMatches(a: ScoredMatch, b: ScoredMatch): number {
  return b.score - a.score
    || a.entry.item.label.localeCompare(b.entry.item.label, undefined, { sensitivity: 'base' })
    || a.entry.item.id.localeCompare(b.entry.item.id);
}

function matchEntries(
  entries: readonly CommandIndexEntry[],
  query: string,
  tokens: readonly string[],
  compactQuery: string,
): ScoredMatch[] {
  const matches: ScoredMatch[] = [];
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
  matches.sort(compareMatches);
  return matches;
}

function tabOrderIndex(scope: PaletteScope, id: CommandGroupId): number {
  const order = SCOPE_TAB_ORDER[scope];
  const idx = order.indexOf(id);
  return idx < 0 ? order.length : idx;
}

function inventoryGroup(index: CommandIndex, id: CommandGroupId): CommandGroup | null {
  if (id === 'recents') {
    if (index.recentItems.length === 0) return null;
    return {
      id,
      label: GROUP_LABELS.recents,
      icon: GROUP_ICONS.recents,
      items: index.recentItems.slice(),
      total: index.recentItems.length,
      preview: false,
    };
  }
  const entries = index.entries[id];
  if (entries.length === 0) return null;
  return {
    id,
    label: GROUP_LABELS[id],
    icon: GROUP_ICONS[id],
    items: entries.map((entry) => entry.item),
    total: entries.length,
    preview: false,
  };
}

function moreItem(id: CommandType, total: number): PaletteItem {
  return {
    id: `show-all:${id}`,
    group: id,
    label: `Show all ${total} ${TYPE_LABELS[id].toLowerCase()}`,
    icon: GROUP_ICONS[id],
    hint: 'Tab',
    action: { type: 'show-type', resultType: id },
    isMore: true,
  };
}

function buildTypeTabs(groups: readonly CommandGroup[], totalMatches: number): TypeTab[] {
  if (groups.length === 0) return [];
  return [
    { id: 'all', label: 'All', count: totalMatches },
    ...groups.map((group) => ({
      id: group.id,
      label: TYPE_LABELS[group.id],
      count: group.total,
    })),
  ];
}

function emptyQueryResult(
  index: CommandIndex,
  scope: PaletteScope,
  requestedType: ResultTypeFilter,
  query: string,
  strict = false,
): CommandSearchResult {
  const inventory: CommandGroup[] = [];
  for (const id of SCOPE_INVENTORY_GROUPS[scope]) {
    const group = inventoryGroup(index, id);
    if (group) inventory.push(group);
  }
  // Type tabs use the scope's canonical order (e.g. Builds before Tools in the Builds scope).
  const tabGroups = inventory.slice().sort((a, b) => tabOrderIndex(scope, a.id) - tabOrderIndex(scope, b.id));
  const totalMatches = inventory.reduce((sum, group) => sum + group.total, 0);
  const typeTabs = buildTypeTabs(tabGroups, totalMatches);
  const present = new Set(tabGroups.map((group) => group.id));
  const type: ResultTypeFilter = requestedType !== 'all' && (strict || present.has(requestedType))
    ? requestedType
    : 'all';
  const groups = type === 'all' ? inventory : inventory.filter((group) => group.id === type);
  const flat = groups.flatMap((group) => group.items);
  return {
    query,
    scope,
    type,
    hasQuery: false,
    groups,
    flat,
    typeTabs,
    totalMatches,
    shownMatches: flat.length,
  };
}

/**
 * Search the palette index within a scope.
 *
 * - Empty query: returns that scope's curated inventory (Go places/tools/recents/actions/settings/
 *   data tools, all saved builds, all actions, or the Codex hint state).
 * - Non-empty query: searches every type in the scope. `All` shows a dense preview per type followed
 *   by a clickable "Show all N …" row (no dead counts); a typed tab renders every match of that type.
 */
export function searchCommandIndex(
  index: CommandIndex,
  rawQuery: string,
  options: SearchOptions = {},
): CommandSearchResult {
  const scope: PaletteScope = options.scope && options.scope in SCOPE_QUERY_GROUPS ? options.scope : 'go';
  const requestedType: ResultTypeFilter = options.type ?? 'all';
  const strict = Boolean(options.strict);
  const query = rawQuery.trim();
  const tokens = tokenizeQuery(query);

  if (tokens.length === 0) return emptyQueryResult(index, scope, requestedType, query, strict);

  const compactQuery = tokens.join('');
  const matched: Array<{ id: CommandType; matches: ScoredMatch[]; total: number; best: number; preview: boolean }> = [];
  for (const id of SCOPE_QUERY_GROUPS[scope]) {
    const entries = index.entries[id];
    if (entries.length === 0) continue;
    const matches = matchEntries(entries, query, tokens, compactQuery);
    if (matches.length === 0) continue;
    if (index.currentBuildId) {
      let boosted = false;
      for (const match of matches) {
        const action = match.entry.item.action;
        if (action.type === 'build-tool' && action.buildId === index.currentBuildId) {
          match.score += CURRENT_BUILD_TOOL_BOOST;
          boosted = true;
        }
      }
      if (boosted) matches.sort(compareMatches);
    }
    matched.push({ id, matches, total: matches.length, best: matches[0].score, preview: false });
  }

  if (matched.length === 0) {
    return {
      query,
      scope,
      type: 'all',
      hasQuery: true,
      groups: [],
      flat: [],
      typeTabs: [],
      totalMatches: 0,
      shownMatches: 0,
    };
  }

  const totalMatches = matched.reduce((sum, group) => sum + group.total, 0);
  const canonicalOrder = matched.slice().sort((a, b) => tabOrderIndex(scope, a.id) - tabOrderIndex(scope, b.id));
  const typeTabs = buildTypeTabs(
    canonicalOrder.map((group) => ({
      id: group.id,
      label: GROUP_LABELS[group.id],
      icon: GROUP_ICONS[group.id],
      items: [],
      total: group.total,
      preview: false,
    })),
    totalMatches,
  );
  const present = new Set<CommandGroupId>(matched.map((group) => group.id));
  const type: ResultTypeFilter = requestedType !== 'all' && (strict || present.has(requestedType))
    ? requestedType
    : 'all';

  const selected = type === 'all'
    // All view: strongest group first so exact-name hits are not buried below generic matches.
    ? matched.slice().sort((a, b) => b.best - a.best || tabOrderIndex(scope, a.id) - tabOrderIndex(scope, b.id))
    : matched.filter((group) => group.id === type);

  const groups: CommandGroup[] = selected.map((group) => {
    if (type !== 'all') {
      return {
        id: group.id,
        label: GROUP_LABELS[group.id],
        icon: GROUP_ICONS[group.id],
        items: group.matches.map(({ entry, score }) => ({ ...finalizeItem(entry, query), score })),
        total: group.total,
        preview: false,
      };
    }
    const preview = group.total > PREVIEW_PER_GROUP;
    const items: PaletteItem[] = group.matches
      .slice(0, PREVIEW_PER_GROUP)
      .map(({ entry, score }) => ({ ...finalizeItem(entry, query), score }));
    if (preview) items.push(moreItem(group.id, group.total));
    return {
      id: group.id,
      label: GROUP_LABELS[group.id],
      icon: GROUP_ICONS[group.id],
      items,
      total: group.total,
      preview,
    };
  });

  const flat = groups.flatMap((group) => group.items);
  return {
    query,
    scope,
    type,
    hasQuery: true,
    groups,
    flat,
    typeTabs,
    totalMatches,
    shownMatches: flat.length,
  };
}
