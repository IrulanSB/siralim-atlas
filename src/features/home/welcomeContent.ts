/**
 * Content models for the Director's Cut Living Portal homepage: Daily featured pick,
 * Explorer catalogue counts, "More like your builds" matching, Community approved-vs-fallback
 * selection and the Codex visual modules. Everything is derived from committed real data.
 */
import type { AppData, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { gameIconUrl } from '../../lib/gameIcons';
import { formatNumber } from '../../lib/format';
import { mergeSharedBuilds } from '../../lib/iruApi';
import { FILM_BAND_SPRITE_IDS, type FxKey } from './showcaseFx';
import {
  artSpritesForBuild, atlasTotals, buildClassName, paletteForClass, type ClassPalette,
  type ShowcaseSlide,
} from './welcomeShowcase';

/* --------------------------------------------------------------------------
   Explorer — catalogue counts (never personal streaks)
   -------------------------------------------------------------------------- */

export interface ExplorerCatalogue {
  creatures: string;
  specs: string;
  scenarios: string;
}

/** Real catalogue-level Explorer counts: creatures, specializations and scenarios (no records total). */
export function explorerCatalogue(data: AppData): ExplorerCatalogue {
  const totals = atlasTotals(data);
  return {
    creatures: formatNumber(totals.creatures),
    specs: formatNumber(totals.specs),
    scenarios: formatNumber(totals.scenarios),
  };
}

/* --------------------------------------------------------------------------
   Daily featured — deterministic editorial pick keyed by the local date
   -------------------------------------------------------------------------- */

/** Local calendar date as `YYYY-MM-DD` (used as the deterministic daily seed). */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Stable djb2 hash of the date key → slide index. Same date always picks the same build. */
export function dailyFeaturedIndex(dateKey: string, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  let hash = 5381;
  for (let i = 0; i < dateKey.length; i += 1) {
    hash = (((hash * 33) ^ dateKey.charCodeAt(i)) >>> 0);
  }
  return hash % count;
}

export interface DailyFeatured {
  slide: ShowcaseSlide;
  dateKey: string;
  /** Short local date label shown on the tile, e.g. "Dec 31". */
  dateLabel: string;
}

function dailyDateLabel(date: Date): string {
  try {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return localDateKey(date);
  }
}

export function dailyFeaturedSlide(
  slides: readonly ShowcaseSlide[],
  date: Date = new Date(),
): DailyFeatured | null {
  if (slides.length === 0) return null;
  const dateKey = localDateKey(date);
  const slide = slides[dailyFeaturedIndex(dateKey, slides.length)];
  return { slide, dateKey, dateLabel: dailyDateLabel(date) };
}

/* --------------------------------------------------------------------------
   More like your builds — saved builds matched against curated + approved builds
   -------------------------------------------------------------------------- */

export type LikeReasonKind = 'spec' | 'class' | 'theme';

export interface MoreLikeMatch {
  key: string;
  kind: 'curated' | 'community';
  title: string;
  specName: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specIconUrl: string | null;
  classIconUrl: string | null;
  sprites: string[];
  href: string;
  reasonKind: LikeReasonKind;
  reasonText: string;
  badge: 'Curated' | 'Community';
  owner: string | null;
  /** Curated slide key so the rail can attach cached Simulated metrics. */
  slideKey: string | null;
}

const THEME_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'you', 'build', 'builds', 'save', 'saved', 'endgame', 'mid',
  'starter', 'that', 'this', 'from', 'into', 'one', 'all', 'are', 'not', 'but', 'its', 'their',
]);

/** Lower-cased meaningful words (>= 4 chars) used for theme/tag overlap. */
export function themeTokens(...parts: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const part of parts) {
    for (const raw of String(part ?? '').toLowerCase().split(/[^a-z0-9]+/)) {
      const word = raw.trim();
      if (word.length < 4 || THEME_STOP_WORDS.has(word) || out.includes(word)) continue;
      out.push(word);
      if (out.length >= 14) return out;
    }
  }
  return out;
}

const normTitle = (value: string | null | undefined): string => String(value ?? '').trim().toLowerCase();

interface LikeCandidate {
  key: string;
  kind: 'curated' | 'community';
  order: number;
  title: string;
  specId: string | null;
  specName: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specIconUrl: string | null;
  classIconUrl: string | null;
  sprites: string[];
  href: string;
  badge: 'Curated' | 'Community';
  owner: string | null;
  slideKey: string | null;
  tokens: string[];
}

interface SavedProfile {
  title: string;
  specId: string | null;
  specName: string;
  className: string;
  classKey: string;
  tokens: string[];
}

export interface MoreLikeArgs {
  savedBuilds: readonly import('../../lib/types').Build[] | null | undefined;
  curated: readonly ShowcaseSlide[];
  /** Approved Shared builds only (seed + live merged); the curated fallback is never a candidate. */
  community?: readonly SharedBuildRecord[] | null;
  data: AppData;
  index: DataIndexes;
  /** Max matches returned (default 6). */
  limit?: number;
}

/**
 * Rank curated + approved Shared builds against the player's saved builds:
 * exact specialization (300) > same class (150) > shared theme/tag words (40 + 10 per word).
 * Saved builds are the query, never candidates; a candidate that duplicates a saved build's
 * title is skipped; ties prefer Community builds so the starter deck is not repeated needlessly.
 */
export function moreLikeYours({
  savedBuilds, curated, community, data, index, limit = 6,
}: MoreLikeArgs): MoreLikeMatch[] {
  const saved = [...(savedBuilds ?? [])].filter(Boolean);
  if (saved.length === 0) return [];
  const savedTitles = new Set(saved.map((build) => normTitle(build.name)).filter(Boolean));
  const profiles: SavedProfile[] = saved.map((build) => {
    const specId = build.specializationId ?? null;
    const spec = specId ? index.specById.get(specId) : null;
    const specName = spec?.name ?? 'No specialization';
    const className = buildClassName(build, index);
    const classKey = className.toLowerCase();
    return {
      title: normTitle(build.name),
      specId,
      specName,
      className,
      classKey,
      tokens: themeTokens(build.name, specName, className),
    };
  });

  const candidates: LikeCandidate[] = [];
  let order = 0;
  for (const slide of curated) {
    if (savedTitles.has(normTitle(slide.title)) || savedTitles.has(normTitle(slide.build.name))) continue;
    candidates.push({
      key: `curated:${slide.key}`,
      kind: 'curated',
      order: order++,
      title: slide.title,
      specId: slide.specId,
      specName: slide.specName,
      className: slide.className,
      classKey: slide.classKey,
      palette: slide.palette,
      specIconUrl: slide.specIconUrl,
      classIconUrl: slide.classIconUrl,
      sprites: slide.heroSprites.length > 0 ? slide.heroSprites.slice(0, 4) : slide.sprites.slice(0, 4),
      href: slide.ctaTo,
      badge: 'Curated',
      owner: null,
      slideKey: slide.key,
      tokens: themeTokens(slide.title, slide.tagline, slide.specName, slide.className),
    });
  }
  for (const record of community ?? []) {
    if (!record || !record.build) continue;
    const title = record.name || record.buildName || 'Shared build';
    if (savedTitles.has(normTitle(title)) || savedTitles.has(normTitle(record.buildName))) continue;
    const className = buildClassName(record.build, index);
    const specId = record.specId ?? record.build.specializationId ?? null;
    const spec = specId ? index.specById.get(specId) : null;
    const specName = record.specName ?? spec?.name ?? 'Any specialization';
    const classKey = className.toLowerCase();
    candidates.push({
      key: `community:${record.id}`,
      kind: 'community',
      order: order++,
      title,
      specId,
      specName,
      className: className || 'No class',
      classKey,
      palette: paletteForClass(className),
      specIconUrl: specId ? gameIconUrl('spec', specId) : null,
      classIconUrl: className ? gameIconUrl('class', className) : null,
      sprites: artSpritesForBuild(record.build, index).slice(0, 4),
      href: `/shared/${encodeURIComponent(record.slug || record.id)}`,
      badge: 'Community',
      owner: record.author || record.credit || 'Unknown submitter',
      slideKey: null,
      tokens: themeTokens(record.name, record.specName, className, ...(record.tags ?? [])),
    });
  }

  interface Scored {
    candidate: LikeCandidate;
    score: number;
    reasonKind: LikeReasonKind;
    reasonText: string;
  }
  const scored: Scored[] = [];
  for (const candidate of candidates) {
    let best: Scored | null = null;
    for (const profile of profiles) {
      let score = 0;
      let reasonKind: LikeReasonKind = 'theme';
      let reasonText = '';
      if (candidate.specId && profile.specId && candidate.specId === profile.specId) {
        score = 300;
        reasonKind = 'spec';
        reasonText = candidate.kind === 'curated' ? 'Same spec · curated' : 'Same spec · Community';
      } else if (candidate.classKey && profile.classKey && candidate.classKey === profile.classKey) {
        score = 150;
        reasonKind = 'class';
        const label = profile.specName && profile.specName !== 'No specialization'
          ? profile.specName
          : (profile.className || 'class');
        reasonText = `Matches your ${label} save`;
      } else {
        const shared = candidate.tokens.find((token) => profile.tokens.includes(token));
        if (shared) {
          score = 40 + 10 * candidate.tokens.filter((token) => profile.tokens.includes(token)).length;
          reasonKind = 'theme';
          reasonText = `Shares your ${shared} theme`;
        }
      }
      if (score > 0 && (!best || score > best.score)) best = { candidate, score, reasonKind, reasonText };
    }
    if (best) scored.push(best);
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // Prefer approved Community builds on ties (starter-deck curated builds are already shown above).
    if (a.candidate.kind !== b.candidate.kind) return a.candidate.kind === 'community' ? -1 : 1;
    return a.candidate.order - b.candidate.order;
  });

  return scored.slice(0, Math.max(0, limit)).map(({ candidate, reasonKind, reasonText }) => ({
    key: candidate.key,
    kind: candidate.kind,
    title: candidate.title,
    specName: candidate.specName,
    className: candidate.className,
    classKey: candidate.classKey,
    palette: candidate.palette,
    specIconUrl: candidate.specIconUrl,
    classIconUrl: candidate.classIconUrl,
    sprites: candidate.sprites,
    href: candidate.href,
    reasonKind,
    reasonText,
    badge: candidate.badge,
    owner: candidate.owner,
    slideKey: candidate.slideKey,
  }));
}

/* --------------------------------------------------------------------------
   Community — approved Shared builds, curated fallback when none are approved
   -------------------------------------------------------------------------- */

export type CommunityStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface CommunityCardModel {
  key: string;
  kind: 'approved' | 'fallback';
  title: string;
  specName: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specIconUrl: string | null;
  classIconUrl: string | null;
  sprites: string[];
  href: string;
  badge: 'Community' | 'Curated fallback';
  owner: string | null;
  slideKey: string | null;
}

export interface CommunityModel {
  mode: 'approved' | 'fallback';
  status: CommunityStatus;
  cards: CommunityCardModel[];
  note: string;
  approvedCount: number;
}

export const COMMUNITY_LIMIT = 4;

/** Honest one-line note for the current Community state. */
export function communityNoteFor(status: CommunityStatus, approvedCount: number): string {
  if (approvedCount > 0) {
    return `${approvedCount} approved Shared build${approvedCount === 1 ? '' : 's'} — Community picks shown.`;
  }
  if (status === 'loading') return 'Loading approved Shared builds — curated fallback shown.';
  if (status === 'error') return 'Shared feed unavailable — curated fallback shown.';
  return '0 approved Shared builds in this snapshot — curated fallback shown.';
}

export interface CommunityArgs {
  seed: readonly SharedBuildRecord[] | null | undefined;
  live: readonly SharedBuildRecord[] | null | undefined;
  status: CommunityStatus;
  curated: readonly ShowcaseSlide[];
  data: AppData;
  index: DataIndexes;
  limit?: number;
}

/**
 * Approved Shared records (bundled shard merged with the live Worker feed) win whenever any
 * exist; otherwise real curated builds are shown explicitly badged `Curated fallback`.
 * Loading/failed/empty feeds never invent community submissions.
 */
export function communityShowcaseModel({
  seed, live, status, curated, index, limit = COMMUNITY_LIMIT,
}: CommunityArgs): CommunityModel {
  const approved = mergeSharedBuilds(seed, live).filter((record) => record && record.build);
  if (approved.length > 0) {
    const cards: CommunityCardModel[] = approved.slice(0, limit).map((record) => {
      const className = buildClassName(record.build, index);
      const specId = record.specId ?? record.build.specializationId ?? null;
      const spec = specId ? index.specById.get(specId) : null;
      const specName = record.specName ?? spec?.name ?? 'Any specialization';
      return {
        key: `community:${record.id}`,
        kind: 'approved',
        title: record.name || record.buildName || 'Shared build',
        specName,
        className: className || 'No class',
        classKey: className.toLowerCase(),
        palette: paletteForClass(className),
        specIconUrl: specId ? gameIconUrl('spec', specId) : null,
        classIconUrl: className ? gameIconUrl('class', className) : null,
        sprites: artSpritesForBuild(record.build, index).slice(0, 4),
        href: `/shared/${encodeURIComponent(record.slug || record.id)}`,
        badge: 'Community',
        owner: record.author || record.credit || 'Unknown submitter',
        slideKey: null,
      };
    });
    return { mode: 'approved', status, cards, note: communityNoteFor(status, approved.length), approvedCount: approved.length };
  }
  // Curated fallback: four real curated builds (everything after the hero's first slide).
  const fallbackSlides = [...curated.slice(1), ...curated.slice(0, 1)].slice(0, limit);
  const cards: CommunityCardModel[] = fallbackSlides.map((slide) => ({
    key: `fallback:${slide.key}`,
    kind: 'fallback',
    title: slide.title,
    specName: slide.specName,
    className: slide.className,
    classKey: slide.classKey,
    palette: slide.palette,
    specIconUrl: slide.specIconUrl,
    classIconUrl: slide.classIconUrl,
    sprites: slide.heroSprites.length > 0 ? slide.heroSprites.slice(0, 3) : slide.sprites.slice(0, 3),
    href: slide.ctaTo,
    badge: 'Curated fallback',
    owner: null,
    slideKey: slide.key,
  }));
  return { mode: 'fallback', status, cards, note: communityNoteFor(status, 0), approvedCount: 0 };
}

/* --------------------------------------------------------------------------
   Codex visual modules (ids checked against committed data)
   -------------------------------------------------------------------------- */

export const SHOWCASE_CLASSES: readonly { name: string; key: string; spriteA: number; spriteB: number }[] = [
  { name: 'Chaos', key: 'chaos', spriteA: 2126, spriteB: 1635 },
  { name: 'Death', key: 'death', spriteA: 1868, spriteB: 1454 },
  { name: 'Life', key: 'life', spriteA: 2708, spriteB: 2080 },
  { name: 'Nature', key: 'nature', spriteA: 3601, spriteB: 3582 },
  { name: 'Sorcery', key: 'sorcery', spriteA: 2298, spriteB: 2294 },
];

export const SHOWCASE_SPEC_IDS: readonly string[] = [
  'spec:hell-knight', 'spec:animator', 'spec:cleric', 'spec:grovetender', 'spec:pyromancer',
  'spec:necromancer', 'spec:paladin', 'spec:monk', 'spec:toxicologist', 'spec:astrologer',
];

export const SHOWCASE_SPELLS: readonly { id: string; fx: FxKey; offset: number }[] = [
  { id: 'spell:firestorm', fx: 'firestorm', offset: 0 },
  { id: 'spell:holy-explosion', fx: 'holyexplosion', offset: 300 },
  { id: 'spell:lightning-storm', fx: 'lightningstorm', offset: 600 },
  { id: 'spell:meteor-shower', fx: 'meteorshower', offset: 900 },
];

export const SHOWCASE_CREATURE_IDS: readonly string[] = [
  'creature:asura-bonebreaker', 'creature:lich-king', 'creature:kaito-seraph',
  'creature:herbling', 'creature:wildfire-efreet', 'creature:storm-cataclysm',
];

export const SHOWCASE_REALMS: readonly { entry: string; label: string; emblem: string }[] = [
  { entry: 'realm:pack:caustic-reactor:rd7', label: 'Caustic Reactor', emblem: 'venedon' },
  { entry: 'realm:pack:amalgam-gardens:rd64', label: 'Amalgam Gardens', emblem: 'tmeremrgo' },
  { entry: 'realm:pack:unsullied-meadows:rd49', label: 'Unsullied Meadows', emblem: 'aeolian' },
  { entry: 'realm:pack:overgrown-temple:rd64', label: 'Overgrown Temple', emblem: 'genaros' },
  { entry: 'realm:pack:azure-dream:rd25', label: 'Azure Dream', emblem: 'surathli' },
  { entry: 'realm:pack:blood-grove:rd1', label: 'Blood Grove', emblem: 'apocranox' },
  { entry: 'realm:pack:frostbite-caverns:rd4', label: 'Frostbite Caverns', emblem: 'azural' },
  { entry: 'realm:pack:temple-of-lies:rd28', label: 'Temple of Lies', emblem: 'aurum' },
];

export const SHOWCASE_RELIC_FX: readonly { id: string; fx: FxKey; offset: number }[] = [
  { id: 'relic:blazefury', fx: 'relicblazefury', offset: 0 },
  { id: 'relic:arbiter', fx: 'relicarbiter', offset: 260 },
  { id: 'relic:5740-ng', fx: 'relic5740ng', offset: 520 },
];

export const SHOWCASE_RELIC_ICONS: readonly string[] = ['relic:starwrath', 'relic:whisper', 'relic:ferro'];

export const SHOWCASE_STATUSES: readonly { name: string; icon: string; entry: string }[] = [
  { name: 'Burning', icon: 'burning', entry: 'status:burning' },
  { name: 'Frozen', icon: 'frozen', entry: 'status:frozen' },
  { name: 'Poisoned', icon: 'poisoned', entry: 'status:poisoned' },
  { name: 'Bleeding', icon: 'bleeding', entry: 'status:bleeding' },
  { name: 'Sleeping', icon: 'sleeping', entry: 'status:sleeping' },
  { name: 'Confused', icon: 'confused', entry: 'status:confused' },
  { name: 'Savage', icon: 'savage', entry: 'status:savage' },
  { name: 'Barrier', icon: 'barrier', entry: 'status:barrier' },
];

export interface CodexClassItem { name: string; key: string; iconUrl: string | null; sprites: string[]; href: string; }
export interface CodexSpecItem { id: string; name: string; iconUrl: string | null; href: string; }
export interface CodexSpellItem { id: string; name: string; fx: FxKey; offset: number; href: string; }
export interface CodexCreatureItem { id: string; name: string; sprite: string | null; meta: string; href: string; }
export interface CodexRealmItem { entry: string; label: string; iconUrl: string | null; href: string; }
export interface CodexRelicItem { id: string; name: string; iconUrl: string | null; fx: FxKey | null; offset: number; href: string; }
export interface CodexStatusItem { name: string; entry: string; iconUrl: string | null; href: string; }

export function filmBandSpritePaths(): string[] {
  return FILM_BAND_SPRITE_IDS.map((id) => `sprites/spr_crits_battle_${id}.png`);
}

export function codexClassItems(): CodexClassItem[] {
  return SHOWCASE_CLASSES.map((entry) => ({
    name: entry.name,
    key: entry.key,
    iconUrl: gameIconUrl('class', entry.key),
    sprites: [`sprites/spr_crits_battle_${entry.spriteA}.png`, `sprites/spr_crits_battle_${entry.spriteB}.png`],
    href: `/codex?tab=creatures&cClass=${entry.name}`,
  }));
}

function titleFromId(id: string): string {
  const bare = id.includes(':') ? id.slice(id.indexOf(':') + 1) : id;
  return bare.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

export function codexSpecItems(index: DataIndexes): CodexSpecItem[] {
  return SHOWCASE_SPEC_IDS.map((id) => ({
    id,
    name: index.specById.get(id)?.name ?? titleFromId(id),
    iconUrl: gameIconUrl('spec', id),
    href: `/codex?entry=${id}`,
  }));
}

export function codexSpellItems(index: DataIndexes): CodexSpellItem[] {
  return SHOWCASE_SPELLS.map((spell) => ({
    id: spell.id,
    name: index.spellById.get(spell.id)?.name ?? titleFromId(spell.id),
    fx: spell.fx,
    offset: spell.offset,
    href: `/codex?entry=${spell.id}`,
  }));
}

export function codexCreatureItems(index: DataIndexes): CodexCreatureItem[] {
  return SHOWCASE_CREATURE_IDS.map((id) => {
    const creature = index.creatureById.get(id);
    const meta = creature ? `${creature.klass} · ${creature.family}` : 'Creature';
    return {
      id,
      name: creature?.name ?? titleFromId(id),
      sprite: creature?.sprite ?? null,
      meta,
      href: `/codex?entry=${id}`,
    };
  });
}

export function codexRealmItems(): CodexRealmItem[] {
  return SHOWCASE_REALMS.map((realm) => ({
    entry: realm.entry,
    label: realm.label,
    iconUrl: gameIconUrl('emblem', realm.emblem),
    href: `/codex?entry=${realm.entry}`,
  }));
}

export function codexRelicItems(index: DataIndexes): CodexRelicItem[] {
  const fx = SHOWCASE_RELIC_FX.map((relic) => ({
    id: relic.id,
    name: index.relicById.get(relic.id)?.name ?? titleFromId(relic.id),
    iconUrl: null,
    fx: relic.fx,
    offset: relic.offset,
    href: `/codex?entry=${relic.id}`,
  }));
  const icons = SHOWCASE_RELIC_ICONS.map((id) => ({
    id,
    name: index.relicById.get(id)?.name ?? titleFromId(id),
    iconUrl: gameIconUrl('relic', id),
    fx: null,
    offset: 0,
    href: `/codex?entry=${id}`,
  }));
  return [...fx, ...icons];
}

export function codexStatusItems(): CodexStatusItem[] {
  return SHOWCASE_STATUSES.map((status) => ({
    name: status.name,
    entry: status.entry,
    iconUrl: gameIconUrl('status', status.icon),
    href: `/codex?entry=${status.entry}`,
  }));
}
