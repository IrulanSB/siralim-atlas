import type { AppData, Build, Creature, DataIndexes, Trait } from '../types';
import {
  ARCHETYPE_BY_ID,
  ARCHETYPE_DEFS,
  ARCHETYPE_IDS,
  archetypeCreatureIds,
  archetypeReadiness,
  archetypeReadinessFor,
  archetypeTraitMatches,
  creatureMatchesArchetype,
  isArchetypeId,
  type ArchetypeId,
  type ArchetypeReadiness,
} from './optimizerArchetypes';

export {
  ARCHETYPE_BY_ID,
  ARCHETYPE_DEFS,
  ARCHETYPE_IDS,
  archetypeCreatureIds,
  archetypeReadiness,
  archetypeReadinessFor,
  archetypeTraitMatches,
  creatureMatchesArchetype,
  isArchetypeId,
  type ArchetypeId,
  type ArchetypeReadiness,
};

/** Legacy status themes (kept for existing pools/tests). */
export type LegacyThemeId = 'burning' | 'poison' | 'bleed' | 'frozen' | 'debuffs' | 'dodge' | 'barrier' | 'minions';
/** Every theme/archetype pool id usable after `theme:`. */
export type ThemeId = LegacyThemeId | Exclude<ArchetypeId, 'dodge' | 'barrier' | 'minions'>;
export type OriginId = 'godspawn' | 'exotic' | 'guild' | 'special';
export type CandidateMode =
  | 'all'
  | 'build'
  | 'party-family'
  | 'party-class'
  | `theme:${ThemeId}`
  | `class:${string}`
  | `family:${string}`
  | `origin:${OriginId}`
  | 'custom'
  /** Legacy optimizer mode, normalized to `theme:burning`. */
  | 'efreet-burning'
  /** Encoded multi-pool selection + fine-grained filters (see encodeCandidatePoolMode). */
  | `multi:${string}`;

export interface CandidatePoolSelection {
  /** Selected pool ids combined with OR (union). Empty = invalid/empty pool. */
  modes: CandidateMode[];
  /** Fine-grained filters applied after pool match (empty = no restriction). */
  classes: string[];
  families: string[];
  origins: OriginId[];
}

function dedupeStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const v of values) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const s = v.trim();
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

function cleanSelection(input: Partial<CandidatePoolSelection> | null | undefined): CandidatePoolSelection {
  let modes = dedupeStrings(input?.modes).map((m) => (m === 'efreet-burning' ? 'theme:burning' : m)) as CandidateMode[];
  if (modes.length === 0) modes = ['all'];
  // "All creatures" swallows any other pool selection (union would be all anyway).
  if (modes.includes('all')) modes = ['all'];
  const origins = dedupeStrings(input?.origins).filter((o): o is OriginId => (ORIGIN_IDS as readonly string[]).includes(o));
  return {
    modes,
    classes: dedupeStrings(input?.classes),
    families: dedupeStrings(input?.families),
    origins,
  };
}

/** Parse a CandidateMode (single mode or encoded multi-pool selection) into its parts. */
export function parseCandidatePoolMode(mode: CandidateMode | string | null | undefined): CandidatePoolSelection {
  const raw = typeof mode === 'string' ? mode.trim() : '';
  if (!raw) return { modes: ['all'], classes: [], families: [], origins: [] };
  if (raw.startsWith('multi:')) {
    try {
      const parsed = JSON.parse(decodeURIComponent(raw.slice('multi:'.length))) as Partial<CandidatePoolSelection>;
      return cleanSelection(parsed);
    } catch {
      return { modes: ['all'], classes: [], families: [], origins: [] };
    }
  }
  return cleanSelection({ modes: [raw as CandidateMode] });
}

/** Encode a multi-pool selection with optional class/family/origin filters. */
export function encodeCandidatePoolMode(input: Partial<CandidatePoolSelection> | null | undefined): CandidateMode {
  const sel = cleanSelection(input);
  const hasFilters = sel.classes.length > 0 || sel.families.length > 0 || sel.origins.length > 0;
  if (sel.modes.length === 1 && !hasFilters) return sel.modes[0]!;
  return `multi:${encodeURIComponent(JSON.stringify(sel))}`;
}

export function candidateModeIsAll(mode: CandidateMode | string | null | undefined): boolean {
  const sel = parseCandidatePoolMode(mode);
  return sel.modes.length === 1 && sel.modes[0] === 'all' && sel.classes.length === 0 && sel.families.length === 0 && sel.origins.length === 0;
}

export function candidateModeIsBuild(mode: CandidateMode | string | null | undefined): boolean {
  const sel = parseCandidatePoolMode(mode);
  return sel.modes.length === 1 && sel.modes[0] === 'build' && sel.classes.length === 0 && sel.families.length === 0 && sel.origins.length === 0;
}

export function candidateModeIncludesCustom(mode: CandidateMode | string | null | undefined): boolean {
  return parseCandidatePoolMode(mode).modes.includes('custom');
}

export interface PoolDef {
  id: CandidateMode;
  label: string;
  group: 'general' | 'archetypes' | 'themes' | 'classes' | 'families' | 'origins' | 'custom';
  description: string;
  tags?: string[];
  archetype?: ArchetypeId;
}

export const THEME_IDS: readonly LegacyThemeId[] = [
  'burning', 'poison', 'bleed', 'frozen', 'debuffs', 'dodge', 'barrier', 'minions',
];

export const LEGACY_STATUS_THEME_IDS: readonly LegacyThemeId[] = ['burning', 'poison', 'bleed', 'frozen', 'debuffs'];

export const ORIGIN_IDS: readonly OriginId[] = ['godspawn', 'exotic', 'guild', 'special'];

export const CLASS_NAMES: readonly string[] = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'];

/** All creature families with at least one statted creature in the current data snapshot, sorted alphabetically. */
export const FAMILY_NAMES: readonly string[] = [
  'Abomination', 'Alemental', 'Amaranth', 'Amphisbaena', 'Angel', 'Animation', 'Animatus', 'Apis',
  'Apocalypse', 'Arachnalisk', 'Arbiter', 'Aspect', 'Asura', 'Automaton', 'Avatar', 'Banshee', 'Bard', 'Basilisk',
  'Bat', 'Beacon', 'Brownie', 'Calumnier', 'Carbuncle', 'Carnage', 'Carver', 'Cataclysm', 'Centaur',
  'Cerberus', 'Cherub', 'Chimera', 'Clockwork', 'Clutcher', 'Cockatrice', 'Concoction', 'Construct',
  'Cruncher', 'Crusader', 'Demigod', 'Denizen', 'Devil', 'Diabolic Horde', 'Djinn', 'Doom Fortress',
  'Doomguard', 'Dragon', 'Dryad', 'Dumpling', 'Effigy', 'Efreet', 'Eft', 'Eggxotic', 'Electropod',
  'Elementasaur', 'Elf', 'Ent', 'Exotic', 'Fae', 'Familiar', 'Fiend', 'Forsaken', 'Gargantuan',
  'Gargoyle', 'Gemling', 'Ghoul', 'Giant', 'Godspawn', 'Golem', 'Gorgon', 'Griffon', 'Grimoire',
  'Guardian', 'Harpy', 'Hemomancer', 'Herbling', 'Hound', 'Hunter', 'Imler', 'Imling', 'Imp',
  'Inquisitor', 'Koloss', 'Kraken', 'Leech', 'Leper', 'Lich', 'Lucanian', 'Luckmantria', 'Maniac',
  'Manticore', 'Marionette', 'Masochist', 'Mimic', 'Minotaur', 'Mireling', 'Mite', 'Modron', 'Mogwai',
  'Mummy', 'Mythicant', 'Nephilim', 'Nihilist', 'Nix', 'Occultist', 'Ophan', 'Ossein', 'Paragon',
  'Phase Warrior', 'Phoenix', 'Pilwiz', 'Pit Worm', 'Pit Wraith', 'Plague Doctor', 'Priest',
  'Purrghast', 'Raven', 'Reaper', 'Revenant', 'Rift Dancer', 'Robodomi', 'Salamander', 'Sanctus',
  'Satyr', 'Sea Shambler', 'Seraph', 'Shade', 'Shadow', 'Shapeshifter', 'Sin', 'Siren', 'Skeleton',
  'Slime', 'Smith', 'Smog', 'Snaptrap', 'Soulflayer', 'Spacecat', 'Sparktail', 'Spectre',
  'Spelljuggler', 'Spellmane', 'Sphinx', 'Spirit', 'Stag', 'Storm', 'Tanukrook', 'Toxdweller',
  'Tremor', 'Troll', 'Underdweller', 'Unguided', 'Unicorn', 'Uralos', 'Valkyrie', 'Voidlord',
  'Vortex', 'Vulpes', 'Warhog', 'Waspid', 'Watcher', 'Wight', 'Wisp', 'Wolpertinger', 'Wyvern',
  'Yeti',
];

const THEME_DEFS: Record<LegacyThemeId, { label: string; description: string; tags: string[] }> = {
  burning: {
    label: 'Burning theme',
    description: 'Creatures whose innate trait mentions Burning, plus all Efreets and Master of Efreets.',
    tags: ['burn', 'fire', 'efreet'],
  },
  poison: {
    label: 'Poison theme',
    description: 'Creatures whose innate trait mentions Poison or Poisoned.',
    tags: ['poisoned', 'toxin'],
  },
  bleed: {
    label: 'Bleed theme',
    description: 'Creatures whose innate trait mentions Bleeding.',
    tags: ['bleeding', 'blood'],
  },
  frozen: {
    label: 'Frozen theme',
    description: 'Creatures whose innate trait mentions Frozen or Freeze.',
    tags: ['freeze', 'ice'],
  },
  debuffs: {
    label: 'Debuffs theme',
    description: 'Creatures whose innate trait afflicts and mentions debuffs.',
    tags: ['status', 'ailment', 'afflict'],
  },
  dodge: {
    label: 'Dodge theme',
    description: 'Creatures whose innate trait mentions dodging.',
    tags: ['evasion', 'agile'],
  },
  barrier: {
    label: 'Barrier theme',
    description: 'Creatures whose innate trait mentions Barrier.',
    tags: ['shield', 'defense'],
  },
  minions: {
    label: 'Minions theme',
    description: 'Creatures whose innate trait mentions minions or summoning.',
    tags: ['minion', 'summon'],
  },
};

const ORIGIN_DEFS: Record<OriginId, { label: string; description: string; tags: string[] }> = {
  godspawn: {
    label: 'Godspawn origin',
    description: 'Creatures in the Godspawn family.',
    tags: ['godspawn', 'family'],
  },
  exotic: {
    label: 'Exotic origin',
    description: 'Creatures in the Exotic family.',
    tags: ['exotic', 'family'],
  },
  guild: {
    label: 'Guild origin',
    description: 'Creatures with a guild acquisition source.',
    tags: ['guild', 'acquisition'],
  },
  special: {
    label: 'Special origin',
    description: 'Creatures with a special acquisition source.',
    tags: ['special', 'acquisition'],
  },
};

/** Built-in pool definitions in display group order. The UI appends the Custom pool itself. */
export const BUILTIN_POOLS: PoolDef[] = [
  {
    id: 'all',
    label: 'All creatures',
    group: 'general',
    description: 'Every creature with base stats, before acquisition or ban filters.',
    tags: ['all', 'everything'],
  },
  {
    id: 'build',
    label: 'Current build',
    group: 'general',
    description: 'Only creatures already used in the current build as primaries or fusions.',
    tags: ['build', 'current'],
  },
  {
    id: 'party-family',
    label: 'Party families',
    group: 'general',
    description: "Creatures from the same families as the current build's primaries and fusions.",
    tags: ['party', 'family', 'team'],
  },
  {
    id: 'party-class',
    label: 'Party classes',
    group: 'general',
    description: "Creatures from the same classes as the current build's primaries and fusions.",
    tags: ['party', 'class', 'team'],
  },
  ...ARCHETYPE_DEFS.map((def): PoolDef => ({
    id: `theme:${def.id}`,
    label: def.label,
    group: 'archetypes',
    description: def.description,
    tags: ['archetype', def.id, ...def.tags],
    archetype: def.id,
  })),
  ...LEGACY_STATUS_THEME_IDS.map((theme): PoolDef => ({
    id: `theme:${theme}`,
    label: THEME_DEFS[theme].label,
    group: 'themes',
    description: THEME_DEFS[theme].description,
    tags: ['theme', theme, ...THEME_DEFS[theme].tags],
  })),
  ...CLASS_NAMES.map((klass): PoolDef => ({
    id: `class:${klass}`,
    label: `${klass} class`,
    group: 'classes',
    description: `${klass}-class creatures.`,
    tags: ['class', klass.toLowerCase()],
  })),
  ...FAMILY_NAMES.map((family): PoolDef => ({
    id: `family:${family}`,
    label: `${family} family`,
    group: 'families',
    description: `${family} family creatures.`,
    tags: ['family', family.toLowerCase()],
  })),
  ...ORIGIN_IDS.map((origin): PoolDef => ({
    id: `origin:${origin}`,
    label: ORIGIN_DEFS[origin].label,
    group: 'origins',
    description: ORIGIN_DEFS[origin].description,
    tags: ['origin', ...ORIGIN_DEFS[origin].tags],
  })),
];

const ALL_THEME_IDS = new Set<string>([
  ...THEME_IDS,
  ...ARCHETYPE_IDS,
]);

const THEME_PATTERNS: Record<LegacyThemeId, RegExp> = {
  burning: /burn|efreet/i,
  poison: /poison/i,
  bleed: /bleed/i,
  frozen: /frozen|freez/i,
  // "Afflicts" and "debuff(s)" both appear in the trait text, in either order.
  debuffs: /^(?=[\s\S]*debuff)(?=[\s\S]*afflict)/i,
  dodge: /dodge/i,
  barrier: /barrier/i,
  minions: /minion|summon/i,
};

function normalizeKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isEfreet(c: Creature): boolean {
  return /efreet/i.test(c.family || '') || /efreet/i.test(c.name || '') || /efreet/i.test(c.race || '');
}

function innateTrait(c: Creature, index: DataIndexes): { name: string; text: string } | undefined {
  const trait = index.traitById.get(c.traitId);
  if (trait) return { name: trait.name, text: trait.text };
  if (c.traitName) return { name: c.traitName, text: '' };
  return undefined;
}

function buildUsedIds(build: Build): Set<string> {
  const ids = new Set<string>();
  for (const slot of build.party || []) {
    if (slot.creatureId) ids.add(slot.creatureId);
    if (slot.fusionId) ids.add(slot.fusionId);
  }
  return ids;
}

export function creatureMatchesTheme(c: Creature, theme: ThemeId, index: DataIndexes): boolean {
  // Archetype pools are tag-driven (IR + data tags + narrow text fallback).
  if (isArchetypeId(theme)) return archetypeTraitMatches(innateTraitObject(c, index), theme);
  const trait = innateTrait(c, index);
  if (themeTraitMatches(trait, theme)) return true;
  if (theme === 'burning') {
    if (isEfreet(c)) return true;
    if (trait && normalizeKey(trait.name) === 'master of efreets') return true;
  }
  return false;
}

function innateTraitObject(c: Creature, index: DataIndexes): Trait | undefined {
  if (c.traitId) {
    const t = index.traitById.get(c.traitId);
    if (t) return t;
  }
  if (c.traitName) {
    return {
      id: `inline:${c.id}:${c.traitName}`,
      name: c.traitName,
      text: '',
      textConfidence: 'community',
      class: c.klass,
      family: c.family,
      creature: c.name,
      materialName: '',
      materialId: '',
      slots: [],
      doesNotStack: false,
      tags: {},
      acquisition: [],
    };
  }
  return undefined;
}

export function themeTraitMatches(trait: { name: string; text: string } | undefined, theme: ThemeId): boolean {
  if (!trait) return false;
  const pattern = THEME_PATTERNS[theme as LegacyThemeId];
  if (!pattern) return false;
  return pattern.test(`${trait.name ?? ''} ${trait.text ?? ''}`);
}

export function themeForMode(mode: CandidateMode): ThemeId | null {
  if (mode === 'efreet-burning') return 'burning';
  if (!mode.startsWith('theme:')) return null;
  const theme = mode.slice('theme:'.length);
  return ALL_THEME_IDS.has(theme) ? (theme as ThemeId) : null;
}

export function creatureUnlockRd(c: Creature): number {
  let rd = 999;
  for (const cl of c.acquisition || []) {
    const k = cl.kind;
    let v = 999;
    if (k === 'starter') v = 0;
    else if (k === 'realm') v = typeof c.realmDepth === 'number' ? c.realmDepth : 1;
    else if (k === 'exotic' || k === 'stardust') v = 30;
    else if (k === 'gotg') v = 240;
    else if (k === 'guild' || k === 'special') v = 415;
    else if (k === 'unknown') v = 999;
    else v = typeof c.realmDepth === 'number' ? c.realmDepth : 240;
    if (v < rd) rd = v;
  }
  if (typeof c.realmDepth === 'number') rd = Math.min(rd, c.realmDepth);
  return rd;
}

function creatureMatchesSingleMode(
  c: Creature,
  mode: CandidateMode,
  build: Build,
  index: DataIndexes,
  customIds?: ReadonlySet<string>,
): boolean {
  if (!c.baseStats) return false;

  if (mode === 'all') return true;

  if (mode === 'build') {
    return buildUsedIds(build).has(c.id);
  }

  if (mode === 'party-family') {
    const families = new Set<string>();
    for (const id of buildUsedIds(build)) {
      const used = index.creatureById.get(id);
      if (used) families.add(normalizeKey(used.family));
    }
    return families.has(normalizeKey(c.family));
  }

  if (mode === 'party-class') {
    const classes = new Set<string>();
    for (const id of buildUsedIds(build)) {
      const used = index.creatureById.get(id);
      if (used) classes.add(normalizeKey(used.klass));
    }
    return classes.has(normalizeKey(c.klass));
  }

  if (mode === 'custom') return !!customIds?.has(c.id);

  const theme = themeForMode(mode);
  if (theme) return creatureMatchesTheme(c, theme, index);

  if (mode.startsWith('class:')) {
    return c.klass === mode.slice('class:'.length);
  }

  if (mode.startsWith('family:')) {
    return c.family === mode.slice('family:'.length);
  }

  if (mode.startsWith('origin:')) {
    const origin = mode.slice('origin:'.length) as OriginId;
    if (origin === 'godspawn') return c.family === 'Godspawn';
    if (origin === 'exotic') return c.family === 'Exotic';
    if (origin === 'guild') return (c.acquisition || []).some((cl) => cl.kind === 'guild');
    if (origin === 'special') return (c.acquisition || []).some((cl) => cl.kind === 'special');
    return false;
  }

  return false;
}

/** Match a creature against a parsed multi-pool selection + fine-grained filters. */
export function creatureMatchesSelection(
  c: Creature,
  selection: CandidatePoolSelection,
  build: Build,
  index: DataIndexes,
  customIds?: ReadonlySet<string>,
): boolean {
  if (!c.baseStats) return false;
  if (selection.classes.length > 0 && !selection.classes.includes(c.klass)) return false;
  if (selection.families.length > 0 && !selection.families.includes(c.family)) return false;
  if (selection.origins.length > 0) {
    const okOrigin = selection.origins.some((origin) => creatureMatchesSingleMode(c, `origin:${origin}` as CandidateMode, build, index, customIds));
    if (!okOrigin) return false;
  }
  if (selection.modes.length === 0) return false;
  if (selection.modes.includes('all')) return true;
  return selection.modes.some((mode) => creatureMatchesSingleMode(c, mode, build, index, customIds));
}

export function creatureMatchesPool(
  c: Creature,
  mode: CandidateMode,
  build: Build,
  index: DataIndexes,
  customIds?: ReadonlySet<string>,
): boolean {
  const selection = parseCandidatePoolMode(mode);
  return creatureMatchesSelection(c, selection, build, index, customIds);
}

function poolLabelForMode(mode: CandidateMode): string {
  if (mode === 'efreet-burning') {
    const def = BUILTIN_POOLS.find((p) => p.id === 'theme:burning');
    return def?.label ?? 'Burning theme';
  }
  const def = BUILTIN_POOLS.find((p) => p.id === mode);
  if (def) return def.label;
  if (mode === 'custom') return 'Custom pool';
  if (mode.startsWith('class:')) return `${mode.slice('class:'.length)} class`;
  if (mode.startsWith('family:')) return `${mode.slice('family:'.length)} family`;
  if (mode.startsWith('origin:')) {
    const origin = mode.slice('origin:'.length);
    return `${origin.charAt(0).toUpperCase()}${origin.slice(1)} origin`;
  }
  return mode;
}

function poolLabelForSelection(selection: CandidatePoolSelection): string {
  const parts = selection.modes.map((m) => poolLabelForMode(m));
  const filters: string[] = [];
  if (selection.classes.length > 0) filters.push(`${selection.classes.join(' / ')} class only`);
  if (selection.families.length > 0) filters.push(`${selection.families.join(' / ')} family only`);
  if (selection.origins.length > 0) filters.push(`${selection.origins.join(' / ')} origin only`);
  return [...parts, ...filters].join(' + ');
}

export function resolveCandidatePool(args: {
  data: AppData;
  index: DataIndexes;
  build: Build;
  mode: CandidateMode;
  customIds?: string[];
  hardMaxRd: number | null;
  bannedCreatureIds?: ReadonlySet<string>;
  requiredCreatureIds?: readonly string[];
}): {
  creatures: Creature[];
  eligibleCount: number;
  totalCount: number;
  skippedNoStats: number;
  theme: ThemeId | null;
  poolLabel: string;
} {
  const {
    data, index, build, mode, customIds, hardMaxRd, bannedCreatureIds, requiredCreatureIds,
  } = args;
  const customSet = customIds ? new Set(customIds) : undefined;
  const selection = parseCandidatePoolMode(mode);

  let totalCount = 0;
  let skippedNoStats = 0;
  const eligible: Creature[] = [];

  for (const c of data.creatures) {
    if (!c.baseStats) {
      skippedNoStats++;
      continue;
    }
    totalCount++;
    if (bannedCreatureIds?.has(c.id)) continue;
    if (hardMaxRd != null && creatureUnlockRd(c) > hardMaxRd) continue;
    if (!creatureMatchesSelection(c, selection, build, index, customSet)) continue;
    eligible.push(c);
  }

  const creatures = [...eligible];
  const included = new Set(eligible.map((c) => c.id));
  for (const id of requiredCreatureIds || []) {
    if (included.has(id)) continue;
    if (bannedCreatureIds?.has(id)) continue;
    const c = index.creatureById.get(id);
    if (!c || !c.baseStats) continue;
    if (hardMaxRd != null && creatureUnlockRd(c) > hardMaxRd) continue;
    included.add(id);
    creatures.push(c);
  }

  const singleTheme = selection.modes.length === 1
    && selection.classes.length === 0 && selection.families.length === 0 && selection.origins.length === 0
    ? themeForMode(selection.modes[0]!)
    : null;
  return {
    creatures,
    eligibleCount: eligible.length,
    totalCount,
    skippedNoStats,
    theme: singleTheme,
    poolLabel: poolLabelForSelection(selection),
  };
}

function creatureIdFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const slug = name
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `creature:${slug}` : null;
}

export function poolTraitAllowed(
  trait: Trait,
  args: {
    mode: CandidateMode;
    poolCreatureIds: ReadonlySet<string>;
    requiredTraitIds?: readonly string[];
  },
): boolean {
  const selection = parseCandidatePoolMode(args.mode);
  const themes = selection.modes.map((m) => themeForMode(m));
  // Trait selection is scoped only when EVERY selected pool is a theme pool.
  if (themes.length === 0 || themes.some((t) => t == null)) return true;
  if (args.requiredTraitIds?.includes(trait.id)) return true;
  for (const theme of themes as ThemeId[]) {
    if (isArchetypeId(theme)) {
      if (archetypeTraitMatches(trait, theme)) return true;
    } else if (themeTraitMatches(trait, theme)) {
      return true;
    }
    if (theme === 'burning' && normalizeKey(trait.name) === 'master of efreets') return true;
  }

  const ownerId = creatureIdFromName(trait.creature);
  return !!ownerId && args.poolCreatureIds.has(ownerId);
}

/** Map innate trait id -> creature ids that own it. */
export function traitOwnerIds(data: AppData): Map<string, string[]> {
  const owners = new Map<string, string[]>();
  for (const c of data.creatures) {
    if (!c.traitId) continue;
    const list = owners.get(c.traitId);
    if (list) {
      if (!list.includes(c.id)) list.push(c.id);
    } else {
      owners.set(c.traitId, [c.id]);
    }
  }
  return owners;
}

/** Resolve UI-entered creature names into unique, valid statted creature ids. */
export function customPoolFromNames(names: string[], data: AppData, index: DataIndexes): string[] {
  void data;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const key = normalizeKey(typeof raw === 'string' ? raw : '');
    if (!key) continue;
    const c = index.creatureByName.get(key);
    if (!c || !c.baseStats) continue;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    ids.push(c.id);
  }
  return ids;
}
