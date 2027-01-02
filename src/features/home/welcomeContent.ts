/**
 * Content models for the Director's Cut Living Portal homepage (v5.2.0):
 * Daily featured pick (deterministic local date among real approved Shared builds),
 * Explorer catalogue counts, "More like your builds" matching against approved Shared builds
 * only, Community approved-only model and the colorful Codex visual modules.
 * Everything is derived from committed real data + the live approved Shared feed.
 */
import type { AppData, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { gameIconUrl } from '../../lib/gameIcons';
import { formatNumber } from '../../lib/format';
import { mergeSharedBuilds } from '../../lib/iruApi';
import { FILM_BAND_SPRITE_IDS, type FxKey } from './showcaseFx';
import {
  approvedBuildCards, atlasTotals, buildClassName, paletteForClass,
  type ApprovedBuildCard, type ClassPalette,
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
   Daily featured — deterministic pick among real approved Shared builds
   -------------------------------------------------------------------------- */

/** Local calendar date as `YYYY-MM-DD` (used as the deterministic daily seed). */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Stable djb2 hash of the date key → card index. Same date always picks the same build. */
export function dailyFeaturedIndex(dateKey: string, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  let hash = 5381;
  for (let i = 0; i < dateKey.length; i += 1) {
    hash = (((hash * 33) ^ dateKey.charCodeAt(i)) >>> 0);
  }
  return hash % count;
}

export interface DailyFeatured {
  card: ApprovedBuildCard;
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

/**
 * Pick one real approved Shared build for the local calendar day. Stable all day and as
 * long as the approved pool is unchanged; rotates as the pool changes or the date rolls.
 * Returns null when no approved Shared builds exist (the tile is hidden).
 */
export function dailyFeaturedCard(
  cards: readonly ApprovedBuildCard[],
  date: Date = new Date(),
): DailyFeatured | null {
  if (cards.length === 0) return null;
  const dateKey = localDateKey(date);
  const card = cards[dailyFeaturedIndex(dateKey, cards.length)];
  if (!card) return null;
  return { card, dateKey, dateLabel: dailyDateLabel(date) };
}

/* --------------------------------------------------------------------------
   More like your builds — saved builds matched against real approved Shared builds
   -------------------------------------------------------------------------- */

export type LikeReasonKind = 'spec' | 'class' | 'theme';

export interface MoreLikeMatch {
  key: string;
  kind: 'community';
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
  owner: string | null;
  /** Optional real metadata present on the record (stage / RD / tags). */
  extra: string[];
}

/** Real optional metadata labels for a card (era, realm depth, tags) — only when present. */
export function cardExtraMeta(card: Pick<ApprovedBuildCard, 'stageLabel' | 'rd' | 'tags'>): string[] {
  const out: string[] = [];
  if (card.stageLabel) out.push(card.stageLabel);
  if (card.rd != null) out.push(`RD ${card.rd}`);
  for (const tag of card.tags) out.push(tag);
  return out;
}

const THEME_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'you', 'build', 'builds', 'save', 'saved', 'endgame', 'mid',
  'starter', 'that', 'this', 'from', 'into', 'one', 'all', 'are', 'not', 'but', 'its', 'their',
  'shared', 'community', 'approved', 'this', 'have', 'will', 'can', 'when', 'then', 'than',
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
  card: ApprovedBuildCard;
  order: number;
  tokens: string[];
  className: string;
  classKey: string;
  sprites: string[];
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
  /** Approved Shared builds only (seed + live merged); real builds are the only candidates. */
  community?: readonly SharedBuildRecord[] | null;
  index: DataIndexes;
  /** Max matches returned (default 6). */
  limit?: number;
}

/**
 * Rank real approved Shared builds against the player's saved builds:
 * exact specialization (300) > same class (150) > shared theme/tag/description words
 * (40 + 10 per shared word). Saved builds are the query, never candidates; a candidate that
 * duplicates a saved build's title is skipped. Ties keep the approved feed order.
 */
export function moreLikeYours({
  savedBuilds, community, index, limit = 6,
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
      tokens: themeTokens(build.name, specName, className, build.notes),
    };
  });

  const candidates: LikeCandidate[] = [];
  let order = 0;
  for (const card of approvedBuildCards(community, index)) {
    if (savedTitles.has(normTitle(card.title)) || savedTitles.has(normTitle(card.buildName))) continue;
    const classKey = card.classKey;
    candidates.push({
      card,
      order: order++,
      tokens: themeTokens(
        card.title, card.specName, card.className, ...card.tags, card.buildName, card.description,
      ),
      className: card.className,
      classKey,
      sprites: (card.heroSprites.length > 0 ? card.heroSprites : card.sprites).slice(0, 4),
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
    const card = candidate.card;
    let best: Scored | null = null;
    for (const profile of profiles) {
      let score = 0;
      let reasonKind: LikeReasonKind = 'theme';
      let reasonText = '';
      if (card.specId && profile.specId && card.specId === profile.specId) {
        score = 300;
        reasonKind = 'spec';
        reasonText = 'Same spec · Community';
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
    return a.candidate.order - b.candidate.order;
  });

  return scored.slice(0, Math.max(0, limit)).map(({ candidate, reasonKind, reasonText }) => {
    const card = candidate.card;
    return {
      key: `community:${card.key}`,
      kind: 'community',
      title: card.title,
      specName: card.specName,
      className: card.className,
      classKey: candidate.classKey,
      palette: card.palette,
      specIconUrl: card.specIconUrl,
      classIconUrl: card.classIconUrl,
      sprites: candidate.sprites,
      href: card.href,
      reasonKind,
      reasonText,
      owner: card.owner,
      extra: cardExtraMeta(card),
    };
  });
}

/* --------------------------------------------------------------------------
   Community — real approved Shared builds ONLY (no curated fallback)
   -------------------------------------------------------------------------- */

export type CommunityStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface CommunityCardModel {
  key: string;
  kind: 'approved';
  title: string;
  specName: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specIconUrl: string | null;
  classIconUrl: string | null;
  sprites: string[];
  href: string;
  badge: 'Community';
  owner: string;
  stageLabel: string | null;
  rd: number | null;
  tags: string[];
}

export type CommunityMode = 'approved' | 'empty';

export interface CommunityModel {
  mode: CommunityMode;
  status: CommunityStatus;
  cards: CommunityCardModel[];
  note: string;
  approvedCount: number;
}

export const COMMUNITY_LIMIT = 4;

/** Honest lean one-line note for the empty / loading / error Community states. */
export function communityNoteFor(status: CommunityStatus, approvedCount: number): string {
  if (approvedCount > 0) {
    return `${approvedCount} approved Shared build${approvedCount === 1 ? '' : 's'} — Community picks shown.`;
  }
  if (status === 'loading' || status === 'idle') return 'Loading approved community builds…';
  if (status === 'error') return "Couldn't load community builds.";
  return 'No approved community builds yet.';
}

export interface CommunityArgs {
  seed: readonly SharedBuildRecord[] | null | undefined;
  live: readonly SharedBuildRecord[] | null | undefined;
  status: CommunityStatus;
  index: DataIndexes;
  limit?: number;
}

export function communityCardFromApproved(card: ApprovedBuildCard): CommunityCardModel {
  return {
    key: `community:${card.key}`,
    kind: 'approved',
    title: card.title,
    specName: card.specName,
    className: card.className,
    classKey: card.classKey,
    palette: card.palette,
    specIconUrl: card.specIconUrl,
    classIconUrl: card.classIconUrl,
    sprites: card.sprites.slice(0, 4),
    href: card.href,
    badge: 'Community',
    owner: card.owner,
    stageLabel: card.stageLabel,
    rd: card.rd,
    tags: card.tags,
  };
}

/**
 * Approved Shared records (bundled shard merged with the live feed) only. When none exist
 * the model stays empty with an honest loading / error / empty note — no curated builds are
 * ever shown on the homepage.
 */
export function communityShowcaseModel({
  seed, live, status, index, limit = COMMUNITY_LIMIT,
}: CommunityArgs): CommunityModel {
  const approved = approvedBuildCards(mergeSharedBuilds(seed, live), index);
  const cards = approved.slice(0, Math.max(0, limit)).map(communityCardFromApproved);
  const resolvedStatus: CommunityStatus = approved.length > 0
    ? 'ready'
    : status === 'ready' ? 'empty' : status;
  return {
    mode: approved.length > 0 ? 'approved' : 'empty',
    status: resolvedStatus,
    cards,
    note: communityNoteFor(resolvedStatus, approved.length),
    approvedCount: approved.length,
  };
}

/** Build the approved-only Community model directly from mapped cards (page convenience). */
export function communityModelFromCards(
  cards: readonly ApprovedBuildCard[],
  status: CommunityStatus,
  limit = COMMUNITY_LIMIT,
): CommunityModel {
  const shown = cards.slice(0, Math.max(0, limit)).map(communityCardFromApproved);
  const resolvedStatus: CommunityStatus = cards.length > 0
    ? 'ready'
    : status === 'ready' ? 'empty' : status;
  return {
    mode: cards.length > 0 ? 'approved' : 'empty',
    status: resolvedStatus,
    cards: shown,
    note: communityNoteFor(resolvedStatus, cards.length),
    approvedCount: cards.length,
  };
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

export const SHOWCASE_SPELLS: readonly { id: string; fx: FxKey; offset: number; accent: string }[] = [
  { id: 'spell:firestorm', fx: 'firestorm', offset: 0, accent: '232,126,76' },
  { id: 'spell:holy-explosion', fx: 'holyexplosion', offset: 300, accent: '226,196,122' },
  { id: 'spell:lightning-storm', fx: 'lightningstorm', offset: 600, accent: '112,172,232' },
  { id: 'spell:meteor-shower', fx: 'meteorshower', offset: 900, accent: '188,140,232' },
];

export const SHOWCASE_CREATURE_IDS: readonly string[] = [
  'creature:asura-bonebreaker', 'creature:lich-king', 'creature:kaito-seraph',
  'creature:herbling', 'creature:wildfire-efreet', 'creature:storm-cataclysm',
];

export const SHOWCASE_REALMS: readonly { entry: string; label: string; emblem: string; accent: string }[] = [
  { entry: 'realm:pack:caustic-reactor:rd7', label: 'Caustic Reactor', emblem: 'venedon', accent: '206,140,92' },
  { entry: 'realm:pack:amalgam-gardens:rd64', label: 'Amalgam Gardens', emblem: 'tmeremrgo', accent: '168,188,104' },
  { entry: 'realm:pack:unsullied-meadows:rd49', label: 'Unsullied Meadows', emblem: 'aeolian', accent: '142,196,152' },
  { entry: 'realm:pack:overgrown-temple:rd64', label: 'Overgrown Temple', emblem: 'genaros', accent: '120,176,110' },
  { entry: 'realm:pack:azure-dream:rd25', label: 'Azure Dream', emblem: 'surathli', accent: '110,164,224' },
  { entry: 'realm:pack:blood-grove:rd1', label: 'Blood Grove', emblem: 'apocranox', accent: '204,104,104' },
  { entry: 'realm:pack:frostbite-caverns:rd4', label: 'Frostbite Caverns', emblem: 'azural', accent: '128,190,222' },
  { entry: 'realm:pack:temple-of-lies:rd28', label: 'Temple of Lies', emblem: 'aurum', accent: '212,182,112' },
];

export const SHOWCASE_RELIC_FX: readonly { id: string; fx: FxKey; offset: number; accent: string }[] = [
  { id: 'relic:blazefury', fx: 'relicblazefury', offset: 0, accent: '232,132,84' },
  { id: 'relic:arbiter', fx: 'relicarbiter', offset: 260, accent: '182,144,232' },
  { id: 'relic:5740-ng', fx: 'relic5740ng', offset: 520, accent: '118,194,220' },
];

export const SHOWCASE_RELIC_ICONS: readonly string[] = ['relic:starwrath', 'relic:whisper', 'relic:ferro'];
const SHOWCASE_RELIC_ICON_ACCENTS: readonly string[] = ['218,184,104', '196,160,112', '158,198,188'];

export const SHOWCASE_STATUSES: readonly { name: string; icon: string; entry: string; accent: string }[] = [
  { name: 'Burning', icon: 'burning', entry: 'status:burning', accent: '232,128,80' },
  { name: 'Frozen', icon: 'frozen', entry: 'status:frozen', accent: '118,186,226' },
  { name: 'Poisoned', icon: 'poisoned', entry: 'status:poisoned', accent: '134,196,112' },
  { name: 'Bleeding', icon: 'bleeding', entry: 'status:bleeding', accent: '212,96,100' },
  { name: 'Sleeping', icon: 'sleeping', entry: 'status:sleeping', accent: '162,148,222' },
  { name: 'Confused', icon: 'confused', entry: 'status:confused', accent: '212,132,204' },
  { name: 'Savage', icon: 'savage', entry: 'status:savage', accent: '222,182,104' },
  { name: 'Barrier', icon: 'barrier', entry: 'status:barrier', accent: '124,178,212' },
];

export interface CodexClassItem {
  name: string;
  key: string;
  iconUrl: string | null;
  sprites: string[];
  href: string;
  palette: ClassPalette;
}
export interface CodexSpecItem { id: string; name: string; iconUrl: string | null; href: string; }
export interface CodexSpellItem { id: string; name: string; fx: FxKey; offset: number; href: string; accent: string; }
export interface CodexCreatureItem {
  id: string; name: string; sprite: string | null; meta: string; href: string; palette: ClassPalette;
}
export interface CodexRealmItem { entry: string; label: string; iconUrl: string | null; href: string; accent: string; }
export interface CodexRelicItem {
  id: string; name: string; iconUrl: string | null; fx: FxKey | null; offset: number; href: string; accent: string;
}
export interface CodexStatusItem { name: string; entry: string; iconUrl: string | null; href: string; accent: string; }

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
    palette: paletteForClass(entry.name),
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
    accent: spell.accent,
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
      palette: paletteForClass(creature?.klass),
    };
  });
}

export function codexRealmItems(): CodexRealmItem[] {
  return SHOWCASE_REALMS.map((realm) => ({
    entry: realm.entry,
    label: realm.label,
    iconUrl: gameIconUrl('emblem', realm.emblem),
    href: `/codex?entry=${realm.entry}`,
    accent: realm.accent,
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
    accent: relic.accent,
  }));
  const icons = SHOWCASE_RELIC_ICONS.map((id, i) => ({
    id,
    name: index.relicById.get(id)?.name ?? titleFromId(id),
    iconUrl: gameIconUrl('relic', id),
    fx: null,
    offset: 0,
    href: `/codex?entry=${id}`,
    accent: SHOWCASE_RELIC_ICON_ACCENTS[i % SHOWCASE_RELIC_ICON_ACCENTS.length],
  }));
  return [...fx, ...icons];
}

export function codexStatusItems(): CodexStatusItem[] {
  return SHOWCASE_STATUSES.map((status) => ({
    name: status.name,
    entry: status.entry,
    iconUrl: gameIconUrl('status', status.icon),
    href: `/codex?entry=${status.entry}`,
    accent: status.accent,
  }));
}

export type { ApprovedBuildCard };
