import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type RefObject,
} from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { RELIC_ICONS } from '../../../lib/gameIcons';
import './optimizeLiveStage.css';

/* ==========================================================================
   Siralim Atlas v4.0.0 — Q44 FINAL Optimize live stage
   Phase Pipeline base + Formation Bay + Swap Bench + Fusion Crucible +
   Battle Line Live, wired to real optimizer progress and real game assets.
   Stage is decorative (aria-hidden): the parent keeps the accessible phase
   text, detail line and progressbar.
   ========================================================================== */

export type GearPolicyId = 'free' | 'upgrade' | 'keep';

export interface VariantLaneProp {
  key?: string;
  label?: string;
  pct?: number;
  phase?: string;
  done?: boolean;
}

export interface OptimizeLiveStageProps {
  /** Real optimizer progress percentage 0..100. */
  pct?: number;
  /** Real optimizer phase label (verbatim). Missing/blank turns on the Efreet golden showcase loop. */
  phase?: string;
  /** Real progress detail line. */
  detail?: string;
  /** Source build (fallback: request.build). */
  build?: any;
  /** OptimizerRequestInput (or OptimizeJob-like object with .request). */
  request?: any;
  /** OptimizerResultV2 — only displayed as accepted state/outcome on phase 'Done'. */
  result?: any;
  /** Per-variant task progress for the four real workers (Balanced / Fusion-focused / Roster-focused / Gear-focused). */
  variants?: VariantLaneProp[];
  running?: boolean;
  /** Optional AppData for resolving arbitrary creatures/spells/relics not in the built-in fixture catalog. */
  data?: any;
  /** Pool label override (fallback: request.poolLabel / candidateMode). */
  poolLabel?: string;
  /** Force showcase mode (Efreet golden fixture loop). */
  demo?: boolean;
  /** Freeze showcase at a fixed millisecond for previews/tests (0..12400). */
  demoAtMs?: number;
  /** Override prefers-reduced-motion (tests / previews). */
  reducedMotion?: boolean;
  className?: string;
}

/* --------------------------------------------------------------------------
   Real asset catalog (Efreet golden fixture / 27 Burning-theme creatures)
   -------------------------------------------------------------------------- */

export interface CreatureInfo {
  id: string;
  name: string;
  klass: string | null;
  traitName: string;
  sprite: string | null;
}

export interface ArtifactView {
  typeName: string;
  tier: number;
  extraUpgrade: boolean;
  spellName: string | null;
}

export interface GemView {
  spellName: string;
  tier: number;
}

export interface RelicView {
  id: string;
  name: string;
  icon: string | null;
  rank: number;
}

export interface PartySlotView {
  primary: CreatureInfo | null;
  fusion: CreatureInfo | null;
  artifact: ArtifactView | null;
  artifactTrait: string | null;
  nether: string[];
  gems: GemView[];
  relic: RelicView | null;
  probe: Record<string, boolean>;
  locked: Record<string, boolean>;
}

type CreatureTuple = [id: string, name: string, klass: string, family: string, traitName: string, sprite: string | null];

const CREATURE_ROWS: CreatureTuple[] = [
  ['creature:ashbone-efreet', 'Ashbone Efreet', 'Sorcery', 'Efreet', 'Infinite Inferno', 'sprites/spr_crits_battle_2292.png'],
  ['creature:dreadful-efreet', 'Dreadful Efreet', 'Sorcery', 'Efreet', 'Stoke', 'sprites/spr_crits_battle_2293.png'],
  ['creature:flametongue-efreet', 'Flametongue Efreet', 'Sorcery', 'Efreet', 'In Flames', 'sprites/spr_crits_battle_2294.png'],
  ['creature:frostfire-efreet', 'Frostfire Efreet', 'Sorcery', 'Efreet', 'Living Flame', 'sprites/spr_crits_battle_2295.png'],
  ['creature:obsidian-efreet', 'Obsidian Efreet', 'Sorcery', 'Efreet', 'Snuff', 'sprites/spr_crits_battle_2296.png'],
  ['creature:volcanic-efreet', 'Volcanic Efreet', 'Sorcery', 'Efreet', 'Smolder', 'sprites/spr_crits_battle_2297.png'],
  ['creature:wildfire-efreet', 'Wildfire Efreet', 'Sorcery', 'Efreet', 'Ashes to Ashes', 'sprites/spr_crits_battle_2298.png'],
  ['creature:flamehook-pilwiz', 'Flamehook Pilwiz', 'Nature', 'Pilwiz', 'Kindling', 'sprites/spr_crits_battle_1592.png'],
  ['creature:plague-soothsayer', 'Plague Soothsayer', 'Sorcery', 'Plague Doctor', 'Metaphor', 'sprites/spr_crits_battle_1620.png'],
  ['creature:firewound-angel', 'Firewound Angel', 'Life', 'Angel', 'Pyre', 'sprites/spr_crits_battle_2082.png'],
  ['creature:flamegrip-clutcher', 'Flamegrip Clutcher', 'Chaos', 'Clutcher', 'Vehemence', 'sprites/spr_crits_battle_2198.png'],
  ['creature:maniac-huntsman', 'Maniac Huntsman', 'Chaos', 'Maniac', 'Bad Blood', 'sprites/spr_crits_battle_2338.png'],
  ['creature:mite-skirmisher', 'Mite Skirmisher', 'Nature', 'Mite', 'Intensify', 'sprites/spr_crits_battle_2343.png'],
  ['creature:mite-plaguespreader', 'Mite Plaguespreader', 'Nature', 'Mite', 'Villainy Thrives', 'sprites/spr_crits_battle_2345.png'],
  ['creature:incendiary-smog', 'Incendiary Smog', 'Chaos', 'Smog', 'Vex', 'sprites/spr_crits_battle_2434.png'],
  ['creature:magma-golem', 'Magma Golem', 'Chaos', 'Golem', 'Cataclysm', 'sprites/spr_crits_battle_2816.png'],
  ['creature:gravewood-ghost', 'Gravewood Ghost', 'Death', 'Exotic', 'Inoculant', 'sprites/spr_crits_battle_2950.png'],
  ['creature:singerbread-man', 'Singerbread Man', 'Chaos', 'Exotic', 'Sugar and Slice', 'sprites/spr_crits_battle_2984.png'],
  ['creature:pyro-grimoire', 'Pyro Grimoire', 'Sorcery', 'Grimoire', 'Book of the Arsonist', 'sprites/spr_crits_battle_1396.png'],
  ['creature:lavalotl', 'Lavalotl', 'Chaos', 'Exotic', 'Cauterize the Wound', 'sprites/spr_crits_battle_3035.png'],
  ['creature:surya-cherub', 'Surya Cherub', 'Life', 'Cherub', 'Triple Suns', 'sprites/spr_crits_battle_3083.png'],
  ['creature:dancing-effigy', 'Dancing Effigy', 'Death', 'Effigy', 'Jungle Boogie', null],
  ['creature:furious-frank', 'Furious Frank', 'Chaos', 'Exotic', 'Barbecue Time', null],
  ['creature:hot-lips', 'Hot Lips', 'Chaos', 'Exotic', 'Red Hot Kiss', null],
  ['creature:noble-effigy', 'Noble Effigy', 'Death', 'Effigy', 'Malediction', null],
  ['creature:ol-nog', "Ol' Nog", 'Chaos', 'Exotic', 'Bang-A-Rang', null],
  ['creature:solaris', 'Solaris', 'Life', 'Exotic', 'Unrelenting Sun', null],
];

const CREATURE_CATALOG = new Map<string, CreatureInfo>(
  CREATURE_ROWS.map(([id, name, klass, , traitName, sprite]) => [id, { id, name, klass, traitName, sprite }]),
);
/** All 27 real Burning-theme pool creatures (21 sprites + 6 initials fallbacks). */
export const BURNING_THEME_IDS: readonly string[] = CREATURE_ROWS.map((r) => r[0]);

const FIXTURE_SOURCE_IDS = [
  'creature:wildfire-efreet',
  'creature:volcanic-efreet',
  'creature:frostfire-efreet',
  'creature:ashbone-efreet',
  'creature:dreadful-efreet',
  'creature:obsidian-efreet',
];

const FIXTURE_FUSION_IDS = [
  'creature:pyro-grimoire',
  'creature:mite-skirmisher',
  'creature:hot-lips',
  'creature:mite-skirmisher',
  'creature:mite-skirmisher',
  'creature:mite-skirmisher',
];

const FIXTURE_ARTIFACTS: { typeId: string; spellId: string }[] = [
  { typeId: 'staff', spellId: 'spell:balance-in-all-things' },
  { typeId: 'staff', spellId: 'spell:balance-in-all-things' },
  { typeId: 'sword', spellId: 'spell:blitz-howl' },
  { typeId: 'staff', spellId: 'spell:blitz-howl' },
  { typeId: 'helmet', spellId: 'spell:avalanche' },
  { typeId: 'staff', spellId: 'spell:avalanche' },
];

const FIXTURE_ARTIFACT_TRAITS = [
  'trait:infinite-inferno',
  'trait:ember-soul',
  'trait:ashes-to-ashes',
  'trait:bad-blood',
  'trait:firedevil-s-will',
  'trait:vehemence',
];

const FIXTURE_NETHER_TRAITS: string[][] = [
  ['trait:triple-suns', 'trait:master-of-efreets', 'trait:pyre'],
  ['trait:jungle-boogie', 'trait:cataclysm', 'trait:sugar-and-slice'],
  ['trait:metaphor', 'trait:barbecue-time', 'trait:ceaseless-flame'],
  ['trait:master-of-effigies', 'trait:inoculant', 'trait:flubris-s-engulfing'],
  ['trait:unrelenting-sun', 'trait:book-of-the-arsonist', 'trait:red-hot-kiss'],
  ['trait:intensify', 'trait:cauterize-the-wound', 'trait:spoonor-s-other-breath'],
];

const FIXTURE_GEM_SPELLS: string[][] = [
  ['spell:blinding-beam', 'spell:big-bang', 'spell:frost-hammer'],
  ['spell:magma-shower', 'spell:avalanche', 'spell:boulder-crush'],
  ['spell:napalm', 'spell:blitz-howl', 'spell:searing-flames'],
  ['spell:magma-shower', 'spell:avalanche', 'spell:boulder-crush'],
  ['spell:concussive-hailstorm', 'spell:avalanche', 'spell:boulder-crush'],
  ['spell:magma-shower', 'spell:avalanche', 'spell:concussive-hailstorm'],
];

const FIXTURE_GEM_PROPS: string[][][] = [
  [['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing'], ['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing'], ['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing']],
  [['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack']],
  [['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack']],
  [['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack']],
  [['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing'], ['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing'], ['gemprop:castsonextraenemy', 'gemprop:defensepenetration', 'gemprop:increasedhealing']],
  [['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack'], ['gemprop:defensepenetration', 'gemprop:potencyspeed', 'gemprop:potencyattack']],
];

const FIXTURE_RELICS = [
  { relicId: 'relic:ribcracker', bearer: 0, rank: 100 },
  { relicId: 'relic:brambleskin', bearer: 1, rank: 100 },
  { relicId: 'relic:blazefury', bearer: 2, rank: 100 },
  { relicId: 'relic:5740-ng', bearer: 3, rank: 100 },
  { relicId: 'relic:amalgam', bearer: 4, rank: 100 },
  { relicId: 'relic:whisper', bearer: 5, rank: 100 },
];

const FIXTURE_ANOINTMENT_IDS = [
  'perk:pyromancer:firestarter',
  'perk:hell-knight:enduring-rage',
  'perk:sorcerer:unity',
  'perk:toxicologist:carcinogen',
  'perk:inquisitor:condemn',
];

const FIXTURE_CARDS = [
  { slug: 'amphisbaena', name: 'Amphisbaena', tier: 3 },
  { slug: 'arbiter', name: 'Arbiter', tier: 3 },
  { slug: 'gargantuan', name: 'Gargantuan', tier: 3 },
  { slug: 'phoenix', name: 'Phoenix', tier: 3 },
];

const SPEC_SAMPLE_NAMES = ['Pyromancer', 'Hell Knight', 'Sorcerer', 'Toxicologist', 'Inquisitor'];

const SPELL_NAME_MAP: Record<string, string> = {
  'blinding-beam': 'Blinding Beam',
  'big-bang': 'Big Bang',
  'frost-hammer': 'Frost Hammer',
  'magma-shower': 'Magma Shower',
  avalanche: 'Avalanche',
  'boulder-crush': 'Boulder Crush',
  napalm: 'Napalm',
  'blitz-howl': 'Blitz Howl',
  'searing-flames': 'Searing Flames',
  'concussive-hailstorm': 'Concussive Hailstorm',
  'balance-in-all-things': 'Balance In All Things',
};

const GEM_PROP_NAMES: Record<string, string> = {
  castsonextraenemy: 'Casts on Extra Target',
  defensepenetration: 'Defense Penetration',
  increasedhealing: 'Increased Healing',
  potencyspeed: 'Potency Based on Speed',
  potencyattack: 'Potency Based on Attack',
};

const TRAIT_NAME_MAP: Record<string, string> = {
  'infinite-inferno': 'Infinite Inferno',
  'ember-soul': 'Ember Soul',
  'ashes-to-ashes': 'Ashes to Ashes',
  'bad-blood': 'Bad Blood',
  'firedevil-s-will': "Firedevil's Will",
  vehemence: 'Vehemence',
  'triple-suns': 'Triple Suns',
  'master-of-efreets': 'Master of Efreets',
  pyre: 'Pyre',
  'jungle-boogie': 'Jungle Boogie',
  cataclysm: 'Cataclysm',
  'sugar-and-slice': 'Sugar and Slice',
  metaphor: 'Metaphor',
  'barbecue-time': 'Barbecue Time',
  'ceaseless-flame': 'Ceaseless Flame',
  'master-of-effigies': 'Master of Effigies',
  inoculant: 'Inoculant',
  'flubris-s-engulfing': "Flubris's Engulfing",
  'unrelenting-sun': 'Unrelenting Sun',
  'book-of-the-arsonist': 'Book of the Arsonist',
  'red-hot-kiss': 'Red Hot Kiss',
  intensify: 'Intensify',
  'cauterize-the-wound': 'Cauterize the Wound',
  'spoonor-s-other-breath': "Spoonor's Other Breath",
};

const RELIC_NAME_MAP: Record<string, string> = {
  ribcracker: 'Ribcracker',
  brambleskin: 'Brambleskin',
  blazefury: 'Blazefury',
  '5740-ng': '5740-NG',
  amalgam: 'Amalgam',
  whisper: 'Whisper',
  'moonfire-sunfury': 'Moonfire & Sunfury',
  triumvir: 'Triumvir',
};

const PERK_NAME_MAP: Record<string, string> = {
  firestarter: 'Firestarter',
  'enduring-rage': 'Enduring Rage',
  unity: 'Unity',
  carcinogen: 'Carcinogen',
  condemn: 'Condemn',
};

const BURNING_STATUS_ICON = 'sprites/icons/statuses/burning.png';

function assetUrl(relative: string | null | undefined): string {
  if (!relative) return '';
  if (/^(?:https?:|data:|\/\/)/i.test(relative)) return relative;
  const base = (import.meta as any).env?.BASE_URL ?? './';
  const prefix = String(base).endsWith('/') ? String(base) : `${base}/`;
  return `${prefix}${relative.replace(/^\/+/, '')}`;
}

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function titleCase(value: string): string {
  return value
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function idSlug(id: string | null | undefined): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return raw.includes(':') ? raw.slice(raw.lastIndexOf(':') + 1) : raw;
}

function nameFromId(id: string | null | undefined, map?: Record<string, string>): string {
  const slug = idSlug(id);
  if (!slug) return '';
  const hit = map?.[slug] ?? map?.[slug.toLowerCase()];
  if (hit) return hit;
  const parts = slug.split('-');
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.toLowerCase() === 's' && out.length > 0) {
      out[out.length - 1] = `${out[out.length - 1]}'s`;
    } else {
      out.push(part.length ? part[0].toUpperCase() + part.slice(1) : part);
    }
  }
  return out.join(' ');
}

function creatureInitials(name: string | null | undefined): string {
  const words = String(name ?? '')
    .replace(/['\u2019]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function hashInt(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fmtInt(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const fmt = (n: number, suffix: string) => {
    const rounded = Math.round(n * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${text}${suffix}`;
  };
  if (abs >= 1e9) return fmt(value / 1e9, 'B');
  if (abs >= 1e6) return fmt(value / 1e6, 'M');
  if (abs >= 1e3) return fmt(value / 1e3, 'K');
  return String(Math.round(value));
}

function artifactTypeName(typeId: string | null | undefined): string {
  const slug = idSlug(typeId).toLowerCase();
  if (slug === 'staff') return 'Staff';
  if (slug === 'sword') return 'Sword';
  if (slug === 'helmet') return 'Helmet';
  if (slug === 'shield') return 'Shield';
  if (slug === 'boots') return 'Boots';
  return slug ? titleCase(slug) : '';
}

function artifactAbbr(typeName: string | null | undefined): string {
  const k = String(typeName ?? '').trim().toLowerCase();
  if (k.startsWith('staff')) return 'St';
  if (k.startsWith('sword')) return 'Sw';
  if (k.startsWith('helmet')) return 'He';
  if (k.startsWith('shield')) return 'Sh';
  if (k.startsWith('boots')) return 'Bo';
  return k ? k.slice(0, 2).replace(/^./, (c) => c.toUpperCase()) : 'A';
}

function classTint(klass: string | null | undefined): string {
  const k = String(klass ?? '').trim().toLowerCase();
  if (k === 'chaos') return 'var(--class-chaos, #cf7a66)';
  if (k === 'death') return 'var(--class-death, #9f92cf)';
  if (k === 'life') return 'var(--class-life, #8fb37f)';
  if (k === 'nature') return 'var(--class-nature, #b8aa62)';
  if (k === 'sorcery') return 'var(--class-sorcery, #7a9fb0)';
  return 'var(--muted, #99a190)';
}

/* --------------------------------------------------------------------------
   Pipeline model (verbatim optimizer phases)
   -------------------------------------------------------------------------- */

export type MoveId = 'roster' | 'fusions' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics' | 'perks' | 'cards';

const ALL_MOVES_TRUE: Record<MoveId, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

export type BeatKind =
  | 'scoring' | 'spec-check' | 'roster' | 'pairing' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics'
  | 'perks' | 'cards' | 'refine-fusion' | 'refine-roster' | 'refine-gear' | 'spec-revisit'
  | 'ranking' | 'enriching' | 'merging' | 'done' | 'infeasible' | 'queued' | 'starting' | 'error' | 'scan';

export interface PhaseDef {
  key: string;
  phase: string;
  short: string;
  kind: BeatKind;
  order: number;
}

/** Canonical optimizer phase order (verbatim labels from optimizer.ts / optimizeJobsCore.ts). */
export const PHASE_DEFS: readonly PhaseDef[] = [
  { key: 'scoring', phase: 'Scoring candidate pools', short: 'Scoring', kind: 'scoring', order: 1 },
  { key: 'spec-check', phase: 'Checking specializations', short: 'Spec check', kind: 'spec-check', order: 2 },
  { key: 'roster', phase: 'Searching creature roster & fusions', short: 'Roster & fusions', kind: 'roster', order: 3 },
  { key: 'pairing', phase: 'Pairing fusion partners', short: 'Pairing', kind: 'pairing', order: 4 },
  { key: 'order', phase: 'Searching party order', short: 'Party order', kind: 'order', order: 5 },
  { key: 'traits', phase: 'Searching trait placement', short: 'Traits', kind: 'traits', order: 6 },
  { key: 'gems', phase: 'Searching Spell Gems', short: 'Spell Gems', kind: 'gems', order: 7 },
  { key: 'artifacts', phase: 'Searching Artifacts', short: 'Artifacts', kind: 'artifacts', order: 8 },
  { key: 'relics', phase: 'Searching Relics', short: 'Relics', kind: 'relics', order: 9 },
  { key: 'perks', phase: 'Searching Perks & Anointments', short: 'Perks & Anoint.', kind: 'perks', order: 10 },
  { key: 'cards', phase: 'Searching Cards & Guilds', short: 'Cards & Guilds', kind: 'cards', order: 11 },
  { key: 'refine-fusion', phase: 'Refining fusion pairings after gear', short: 'Refine fusions', kind: 'refine-fusion', order: 12 },
  { key: 'refine-roster', phase: 'Refining roster & fusions', short: 'Refine roster', kind: 'refine-roster', order: 13 },
  { key: 'refine-gear', phase: 'Refining gear after structure', short: 'Refine gear', kind: 'refine-gear', order: 14 },
  { key: 'spec-revisit', phase: 'Revisiting specializations', short: 'Spec revisit', kind: 'spec-revisit', order: 15 },
  { key: 'ranking', phase: 'Ranking results', short: 'Ranking', kind: 'ranking', order: 16 },
  { key: 'enriching', phase: 'Enriching finalists', short: 'Finalists', kind: 'enriching', order: 17 },
  { key: 'merging', phase: 'Merging variant results', short: 'Merging', kind: 'merging', order: 18 },
  { key: 'done', phase: 'Done', short: 'Done', kind: 'done', order: 19 },
];

const PHASE_DEF_BY_KEY = new Map(PHASE_DEFS.map((d) => [d.key, d]));
const PHASE_DEF_BY_PHASE = new Map(PHASE_DEFS.map((d) => [d.phase, d]));

export const INFEASIBLE_PHASE = 'No candidate satisfies requirements';
export const VARIANT_ERROR_PHASE = 'Handling variant error';
export const MERGING_PHASE = 'Merging variant results';

const BEAT_ORDER: Record<BeatKind, number> = {
  queued: 0, error: 0, infeasible: 0, scan: 0, starting: 1, scoring: 1, 'spec-check': 2, roster: 3, pairing: 4,
  order: 5, traits: 6, gems: 7, artifacts: 8, relics: 9, perks: 10, cards: 11, 'refine-fusion': 12,
  'refine-roster': 13, 'refine-gear': 14, 'spec-revisit': 15, ranking: 16, enriching: 17, merging: 18, done: 19,
};

const HUB_CAPTIONS: Record<BeatKind, string> = {
  queued: 'QUEUED', error: 'ERROR', infeasible: 'STOP', scan: 'SCANNING', starting: 'STARTING', scoring: 'SCORING',
  'spec-check': 'SPEC', roster: 'ROSTER', pairing: 'FUSION', order: 'ORDER', traits: 'TRAITS', gems: 'SPELL GEMS',
  artifacts: 'ARTIFACTS', relics: 'RELICS', perks: 'ANOINT.', cards: 'CARDS', 'refine-fusion': 'REFINING',
  'refine-roster': 'REFINING', 'refine-gear': 'REFINING', 'spec-revisit': 'SPEC', ranking: 'RANKING',
  enriching: 'FINALISTS', merging: 'MERGING', done: 'DONE',
};

export interface RibbonCell {
  key: string;
  phase: string;
  short: string;
  kind: BeatKind;
  /** True when the optimizer emits the phase label but the move is disabled (e.g. party order). */
  gated?: boolean;
  /** Gear policy tag applied to gear phases ('keep' | 'upgrade'). */
  policy?: 'keep' | 'upgrade';
}

export interface RibbonContext {
  moves?: Partial<Record<MoveId, boolean>>;
  specMode?: 'lock' | 'choose';
  /** True when the Fusion-focused variant (extra fusion pairing pass) is part of the run. */
  hasFusionVariant?: boolean;
  gearPolicy?: GearPolicyId;
  phase?: string;
}

/**
 * Build the visible ribbon cells for a request. Disabled moves remove their cells
 * (never greyed out); party order stays as a gated cell because the optimizer always
 * emits its label; 'Checking/Revisiting specializations' only exist in choose mode.
 */
export function buildRibbonCells(ctx: RibbonContext = {}): RibbonCell[] {
  const moves: Record<MoveId, boolean> = { ...ALL_MOVES_TRUE, ...(ctx.moves ?? {}) };
  const specMode = ctx.specMode === 'choose' ? 'choose' : 'lock';
  const hasFusionVariant = ctx.hasFusionVariant !== false;
  const policyTag = ctx.gearPolicy === 'keep' || ctx.gearPolicy === 'upgrade' ? ctx.gearPolicy : undefined;
  const cells: RibbonCell[] = [];
  const push = (key: string, opts: { gated?: boolean; policy?: 'keep' | 'upgrade' } = {}) => {
    const def = PHASE_DEF_BY_KEY.get(key);
    if (!def) return;
    cells.push({ key: def.key, phase: def.phase, short: def.short, kind: def.kind, ...opts });
  };
  push('scoring');
  if (specMode === 'choose') push('spec-check');
  if (moves.roster || moves.fusions) push('roster');
  if ((moves.roster || moves.fusions) && moves.fusions) push('pairing');
  push('order', { gated: !moves.order });
  if (moves.traits) push('traits', { policy: policyTag });
  if (moves.gems) push('gems', { policy: policyTag });
  if (moves.artifacts) push('artifacts', { policy: policyTag });
  if (moves.relics) push('relics', { policy: policyTag });
  if (moves.perks) push('perks', { policy: policyTag });
  if (moves.cards) push('cards', { policy: policyTag });
  if (moves.fusions && hasFusionVariant) push('refine-fusion', { policy: policyTag });
  push('refine-roster');
  push('refine-gear', { policy: policyTag });
  if (specMode === 'choose') push('spec-revisit');
  push('ranking');
  push('enriching');
  push('merging');
  push('done');
  const rawPhase = String(ctx.phase ?? '').trim();
  if (rawPhase === INFEASIBLE_PHASE) {
    cells.push({ key: 'infeasible', phase: INFEASIBLE_PHASE, short: 'No candidate', kind: 'infeasible' });
  }
  return cells;
}

/**
 * Resolve a real progress.phase string to the index of its ribbon cell.
 * - exact verbatim match first
 * - job-level phases map to their cell (Queued has no cell -> -1)
 * - hidden/disabled-move phases fall back to the nearest preceding visible cell
 * - unknown phase strings return -1 (no detached highlight)
 */
export function phaseToCellIndex(cells: readonly RibbonCell[], phase: string | null | undefined): number {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw || raw === 'Queued') return -1;
  if (raw === 'Starting worker' || raw === 'Starting workers') return cells.length > 0 ? 0 : -1;
  if (raw === VARIANT_ERROR_PHASE) return -1;
  if (raw === INFEASIBLE_PHASE) {
    const idx = cells.findIndex((c) => c.phase === INFEASIBLE_PHASE);
    return idx;
  }
  const exact = cells.findIndex((c) => c.phase === raw);
  if (exact >= 0) return exact;
  if (raw === 'Refining fusion pairings after gear') {
    const alias = cells.findIndex((c) => c.phase === 'Refining roster & fusions');
    if (alias >= 0) return alias;
  }
  // Embedded verbatim label (e.g. "Balanced: Searching Relics — ..."), longest match wins.
  let embedded = -1;
  let embeddedLen = 0;
  for (let i = 0; i < cells.length; i += 1) {
    const label = cells[i].phase;
    if (raw.includes(label) && label.length > embeddedLen) {
      embedded = i;
      embeddedLen = label.length;
    }
  }
  if (embedded >= 0) return embedded;
  // Hidden/disabled move phase: find its canonical def, snap to nearest preceding visible cell.
  let def = PHASE_DEF_BY_PHASE.get(raw);
  if (!def) {
    let defLen = 0;
    for (const d of PHASE_DEFS) {
      if (raw.includes(d.phase) && d.phase.length > defLen) {
        def = d;
        defLen = d.phase.length;
      }
    }
  }
  if (def) {
    let fallback = -1;
    for (let i = 0; i < cells.length; i += 1) {
      const cellDef = PHASE_DEF_BY_PHASE.get(cells[i].phase);
      if (cellDef && cellDef.order <= def.order) fallback = i;
    }
    if (fallback >= 0) return fallback;
    return cells.length > 0 ? 0 : -1;
  }
  return -1;
}

/** Short ribbon label for a phase string (used by variant lanes). */
export function shortLabelForPhase(phase: string | null | undefined): string {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw) return '';
  const def = PHASE_DEF_BY_PHASE.get(raw);
  if (def) return def.short;
  if (raw === 'Starting worker' || raw === 'Starting workers') return 'Starting';
  if (raw === 'Queued') return 'Queued';
  if (raw === VARIANT_ERROR_PHASE) return 'Error';
  if (raw === INFEASIBLE_PHASE) return 'No candidate';
  if (raw === 'Refining fusion pairings after gear') return 'Refine fusions';
  return raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
}

/** Normalize per-variant task progress from a stage phase string. */
export function beatKindForPhase(phase: string | null | undefined, cells: readonly RibbonCell[] = []): BeatKind {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw) return 'scan';
  if (raw === 'Queued') return 'queued';
  if (raw === 'Starting worker' || raw === 'Starting workers') return 'starting';
  if (raw === VARIANT_ERROR_PHASE) return 'error';
  if (raw === INFEASIBLE_PHASE) return 'infeasible';
  const idx = phaseToCellIndex(cells, raw);
  if (idx >= 0 && cells[idx]) return cells[idx].kind;
  const def = PHASE_DEF_BY_PHASE.get(raw);
  if (def) return def.kind;
  if (raw === MERGING_PHASE) return 'merging';
  if (raw === 'Done') return 'done';
  return 'scan';
}

/** 8-segment rule: returns 8 fill fractions (0..1) for the real pct. */
export function segmentsForPct(pct: number): number[] {
  const safe = typeof pct === 'number' && Number.isFinite(pct) ? clampNum(pct, 0, 100) : 0;
  return Array.from({ length: 8 }, (_, i) => clampNum((safe - i * 12.5) / 12.5, 0, 1));
}

/** Test whether a phase string represents the accepted/terminal Done state. */
export function isDonePhase(phase: string | null | undefined): boolean {
  return typeof phase === 'string' && phase.trim() === 'Done';
}

/* --------------------------------------------------------------------------
   Detail parsing + pool resolution
   -------------------------------------------------------------------------- */

const EVALUATED_RE = /(\d[\d,]*)\s+evaluated/gi;
export function parseEvaluated(detail: string | null | undefined): number | null {
  const text = typeof detail === 'string' ? detail : '';
  if (!text) return null;
  let last: string | null = null;
  EVALUATED_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EVALUATED_RE.exec(text)) !== null) last = m[1];
  if (!last) return null;
  const n = Number(last.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function parseVariantCounts(detail: string | null | undefined): { done: number; total: number } | null {
  const m = /(\d+)\s*\/\s*(\d+)\s+variants?\s+done/i.exec(String(detail ?? ''));
  if (!m) return null;
  const done = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isFinite(done) || !Number.isFinite(total)) return null;
  return { done: Math.max(0, done), total: Math.max(1, total) };
}

function parseEligible(detail: string | null | undefined): number | null {
  const m = /([\d,]+)\s+eligible/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseStatted(detail: string | null | undefined): number | null {
  const m = /([\d,]+)\s+statted/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseTraitPool(detail: string | null | undefined): number | null {
  const m = /\bpool\s+(\d+)/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseFinalistCount(detail: string | null | undefined): number | null {
  const m = /(\d+)\s+candidates?\s+with\s+full/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

export interface PoolCoreInfo {
  isBurning: boolean;
  label: string;
  short: string;
  eligible: number | null;
  statted: number | null;
  detailEligible: number | null;
  detailStatted: number | null;
}

function poolLabelForMode(candidateMode: string): string {
  const raw = candidateMode.trim();
  const lower = raw.toLowerCase();
  if (lower === 'theme:burning' || lower === 'efreet-burning') return 'Burning theme';
  if (lower === 'all') return 'All creatures';
  if (lower === 'build') return 'Current build';
  if (lower === 'party-family') return 'Party families';
  if (lower === 'party-class') return 'Party classes';
  if (lower === 'custom') return 'Custom pool';
  if (lower.startsWith('theme:')) return `${titleCase(raw.slice(6))} theme`;
  if (lower.startsWith('class:')) return `${titleCase(raw.slice(6))} class`;
  if (lower.startsWith('family:')) return `${titleCase(raw.slice(7))} family`;
  if (lower.startsWith('origin:')) return `${titleCase(raw.slice(7))} origin`;
  return raw ? titleCase(raw) : 'All creatures';
}

/** Resolve the active candidate pool: Burning pool badge/candidates only for Burning theme. */
export function resolvePoolInfo(
  request: any,
  detail?: string,
  poolLabelOverride?: string,
  known?: { eligible?: number | null; statted?: number | null },
): PoolCoreInfo {
  const rawMode = String(request?.candidateMode ?? 'all').trim();
  const lower = rawMode.toLowerCase();
  const isBurning = lower === 'theme:burning' || lower === 'efreet-burning';
  const label = (poolLabelOverride && poolLabelOverride.trim()) || (request?.poolLabel && String(request.poolLabel).trim()) || poolLabelForMode(rawMode);
  const detailEligible = parseEligible(detail);
  const detailStatted = parseStatted(detail);
  const eligible = detailEligible ?? (known?.eligible ?? null);
  const statted = detailStatted ?? (known?.statted ?? null);
  return {
    isBurning,
    label,
    short: isBurning ? 'BURNING POOL' : label.toUpperCase(),
    eligible,
    statted,
    detailEligible,
    detailStatted,
  };
}

/* --------------------------------------------------------------------------
   Variant lanes
   -------------------------------------------------------------------------- */

export interface VariantDef {
  key: 'balanced' | 'fusion' | 'roster' | 'gear';
  label: string;
  initial: string;
}

export const VARIANT_DEFS: readonly VariantDef[] = [
  { key: 'balanced', label: 'Balanced', initial: 'B' },
  { key: 'fusion', label: 'Fusion-focused', initial: 'F' },
  { key: 'roster', label: 'Roster-focused', initial: 'R' },
  { key: 'gear', label: 'Gear-focused', initial: 'G' },
];

export type LaneState = 'pending' | 'running' | 'done' | 'error';

export interface LaneInfo {
  key: string;
  label: string;
  initial: string;
  pct: number;
  phase: string;
  done: boolean;
  state: LaneState;
  lead: boolean;
}

function variantDefFor(input: { key?: string; label?: string }): VariantDef | null {
  const key = String(input.key ?? '').trim().toLowerCase();
  const label = String(input.label ?? '').trim().toLowerCase();
  for (const def of VARIANT_DEFS) {
    if (key === def.key || key === def.label.toLowerCase() || label === def.label.toLowerCase() || key.startsWith(def.key) || label.startsWith(def.label.toLowerCase())) {
      return def;
    }
  }
  return null;
}

/** Parse "Label: phase — detail · Label: phase" aggregate parts from progress.detail. */
function parseAggregateVariantPhases(detail: string): { key: string; phase: string }[] {
  const text = String(detail ?? '');
  if (!text) return [];
  const hits: { key: string; phase: string; at: number }[] = [];
  for (const def of VARIANT_DEFS) {
    const needle = `${def.label}: `;
    const at = text.indexOf(needle);
    if (at < 0) continue;
    let rest = text.slice(at + needle.length);
    const cuts: number[] = [];
    const dash = rest.indexOf(' — ');
    if (dash >= 0) cuts.push(dash);
    for (const other of VARIANT_DEFS) {
      const next = rest.indexOf(` · ${other.label}: `);
      if (next >= 0) cuts.push(next);
    }
    const cut = cuts.length ? Math.min(...cuts) : rest.length;
    rest = rest.slice(0, cut).trim();
    if (rest) hits.push({ key: def.key, phase: rest, at });
  }
  hits.sort((a, b) => a.at - b.at);
  return hits.map(({ key, phase }) => ({ key, phase }));
}

export interface DeriveLanesArgs {
  variants?: VariantLaneProp[];
  detail?: string;
  pct: number;
  phase: string;
  isDone?: boolean;
}

/**
 * Resolve the four real variant worker lanes (Balanced / Fusion-focused /
 * Roster-focused / Gear-focused) from explicit per-task progress or from the
 * aggregate progress.detail string emitted by optimizeJobsCore.
 */
export function deriveLanes(args: DeriveLanesArgs): LaneInfo[] {
  const phase = String(args.phase ?? '').trim();
  const outerDone = args.isDone === true || phase === 'Done';
  const outerPct = Number.isFinite(args.pct) ? clampNum(args.pct, 0, 100) : 0;
  const provided = (args.variants ?? []).filter((v): v is VariantLaneProp => !!v);

  if (provided.length > 0) {
    const lanes: LaneInfo[] = provided.map((v, idx) => {
      const def = variantDefFor(v);
      const key = def?.key ?? String(v.key ?? `v${idx}`);
      const label = def?.label ?? String(v.label ?? v.key ?? `Variant ${idx + 1}`);
      const done = outerDone || v.done === true || String(v.phase ?? '').trim() === 'Done';
      const rawPct = toNumber(v.pct);
      const pct = done ? 100 : clampNum(rawPct ?? outerPct, 0, 100);
      const vPhase = done ? (String(v.phase ?? '').trim() || 'Done') : String(v.phase ?? '').trim();
      let state: LaneState;
      if (done) state = 'done';
      else if (phase === 'Queued') state = 'pending';
      else if (vPhase || rawPct != null) state = vPhase || pct > 0 || outerPct > 0 || phase.startsWith('Starting') ? 'running' : 'pending';
      else state = 'pending';
      return {
        key,
        label,
        initial: def?.initial ?? (label.trim().charAt(0).toUpperCase() || '?'),
        pct,
        phase: vPhase || (state === 'running' ? phase : ''),
        done,
        state,
        lead: false,
      };
    });
    // Lead = most advanced running lane; ties keep canonical B/F/R/G order.
    let leadIdx = -1;
    for (let i = 0; i < lanes.length; i += 1) {
      if (lanes[i].state !== 'running') continue;
      if (leadIdx < 0 || lanes[i].pct > lanes[leadIdx].pct + 1e-9) leadIdx = i;
    }
    if (leadIdx >= 0) lanes[leadIdx].lead = true;
    return lanes;
  }

  const counts = parseVariantCounts(args.detail);
  const parsed = parseAggregateVariantPhases(String(args.detail ?? ''));
  const total = clampInt(counts?.total ?? 4, 1, 4);
  const doneCount = outerDone ? total : clampInt(counts?.done ?? 0, 0, total);
  const lanes: LaneInfo[] = VARIANT_DEFS.slice(0, total).map((def) => ({
    key: def.key,
    label: def.label,
    initial: def.initial,
    pct: 0,
    phase: '',
    done: false,
    state: 'pending' as LaneState,
    lead: false,
  }));
  const parsedKeys = new Set<string>();
  for (const p of parsed) {
    const lane = lanes.find((l) => l.key === p.key);
    if (!lane) continue;
    parsedKeys.add(p.key);
    const done = p.phase === 'Done';
    lane.phase = p.phase;
    lane.done = done;
    lane.state = done ? 'done' : 'running';
    lane.pct = done ? 100 : clampNum(outerPct, 1, 99);
  }
  let unparsedDone = doneCount;
  for (const lane of lanes) {
    if (parsedKeys.has(lane.key)) continue;
    if (outerDone) {
      lane.done = true;
      lane.state = 'done';
      lane.pct = 100;
      lane.phase = 'Done';
    } else if (unparsedDone > 0) {
      lane.done = true;
      lane.state = 'done';
      lane.pct = 100;
      lane.phase = 'Done';
      unparsedDone -= 1;
    }
  }
  // If the aggregate phase is a worker phase but no lane parsed as running, the
  // single remaining un-finished lane is the one reporting it.
  const jobLevel = new Set(['Queued', 'Starting worker', 'Starting workers', 'Merging variant results', VARIANT_ERROR_PHASE, 'Done']);
  if (!outerDone && phase && !jobLevel.has(phase)) {
    const anyRunning = lanes.some((l) => l.state === 'running');
    if (!anyRunning) {
      const pending = lanes.find((l) => l.state === 'pending');
      if (pending) {
        pending.state = 'running';
        pending.phase = phase;
        pending.pct = clampNum(outerPct, 1, 99);
      }
    }
  } else if (phase === 'Starting worker' || phase === 'Starting workers') {
    const first = lanes.find((l) => l.state === 'pending');
    if (first) {
      first.state = 'running';
      first.phase = phase;
      first.pct = clampNum(outerPct, 1, 99);
    }
  }
  // Detail lists the most advanced running task first; use that as lead.
  let leadKey: string | null = parsed[0]?.key ?? null;
  if (leadKey) {
    const lane = lanes.find((l) => l.key === leadKey && l.state === 'running');
    if (lane) lane.lead = true;
    else leadKey = null;
  }
  if (!leadKey) {
    let leadIdx = -1;
    for (let i = 0; i < lanes.length; i += 1) {
      if (lanes[i].state !== 'running') continue;
      if (leadIdx < 0 || lanes[i].pct > lanes[leadIdx].pct + 1e-9) leadIdx = i;
    }
    if (leadIdx >= 0) lanes[leadIdx].lead = true;
  }
  return lanes;
}

export function variantReadout(lanes: readonly LaneInfo[]): string {
  const total = lanes.length;
  if (total === 0) return 'VARIANTS —';
  const done = lanes.filter((l) => l.done).length;
  const lead = lanes.find((l) => l.lead);
  if (done === total) return `VARIANTS ${done}/${total} DONE`;
  if (lead) {
    const prefix = done > 0 ? `VARIANTS ${done}/${total} DONE` : `VARIANTS 0/${total}`;
    return `${prefix} · ${lead.label.toUpperCase()} LEAD`;
  }
  return done > 0 ? `VARIANTS ${done}/${total} DONE` : `VARIANTS 0/${total}`;
}

/* --------------------------------------------------------------------------
   Efreet golden showcase loop (demo fallback when live props are absent)
   -------------------------------------------------------------------------- */

export const DEMO_LOOP_MS = 12400;
export const DEMO_DONE_AT = 11500;
export const DEMO_DONE_MS = 11800;
const DEMO_DONE_DETAIL = '2440 builds evaluated; complete · 2440 evaluated';

interface DemoBeat {
  start: number;
  end: number;
  phase: string;
  from: number;
  to: number;
  detail: string;
}

const DEMO_BEATS: DemoBeat[] = [
  { start: 0, end: 800, phase: 'Scoring candidate pools', from: 0, to: 3, detail: '27 shortlist / 27 partners from Burning theme (27 eligible, 1362 statted)' },
  { start: 800, end: 2000, phase: 'Searching creature roster & fusions', from: 12, to: 16, detail: 'shortlist 27 from Burning theme (27 in pool) · 1 start · 2 evaluated' },
  { start: 2000, end: 3000, phase: 'Pairing fusion partners', from: 26, to: 26, detail: 'partners 27 / wide 27 · 342 evaluated' },
  { start: 3000, end: 3400, phase: 'Searching party order', from: 34, to: 34, detail: '553 evaluated' },
  { start: 3400, end: 4400, phase: 'Searching trait placement', from: 40, to: 40, detail: 'pool 37 · 588 evaluated' },
  { start: 4400, end: 5500, phase: 'Searching Spell Gems', from: 42, to: 42, detail: 'spells, tiers, properties · 588 evaluated' },
  { start: 5500, end: 6500, phase: 'Searching Artifacts', from: 45, to: 45, detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated' },
  { start: 6500, end: 7500, phase: 'Searching Relics', from: 48, to: 48, detail: 'identity, bearer, rank · 732 evaluated' },
  { start: 7500, end: 8400, phase: 'Searching Perks & Anointments', from: 50, to: 50, detail: 'spec perk ranks, anointments · 769 evaluated' },
  { start: 8400, end: 9200, phase: 'Searching Cards & Guilds', from: 52, to: 52, detail: 'sets, tiers, guilds · 796 evaluated' },
  { start: 9200, end: 9800, phase: 'Refining roster & fusions', from: 64, to: 75, detail: 'widened round 1: wider pools & option windows · 1598 evaluated' },
  { start: 9800, end: 10600, phase: 'Refining gear after structure', from: 75, to: 84, detail: 're-converge after widened round 1 · 1959 evaluated' },
  { start: 10600, end: 10900, phase: 'Ranking results', from: 94, to: 94, detail: '2440 evaluated' },
  { start: 10900, end: 11200, phase: 'Enriching finalists', from: 96, to: 96, detail: '10 candidates with full expected/best/worst runs · 2440 evaluated' },
  { start: 11200, end: 11500, phase: MERGING_PHASE, from: 99, to: 99, detail: 'All 4 variant searches finished.' },
];

function demoBeatAt(t: number): { phase: string; pct: number; detail: string } {
  const clamped = clampNum(t, 0, DEMO_DONE_AT - 0.001);
  for (const b of DEMO_BEATS) {
    if (clamped >= b.start && clamped < b.end) {
      const frac = (clamped - b.start) / Math.max(1, b.end - b.start);
      return { phase: b.phase, pct: b.from + (b.to - b.from) * frac, detail: b.detail };
    }
  }
  const last = DEMO_BEATS[DEMO_BEATS.length - 1];
  return { phase: last.phase, pct: last.from, detail: last.detail };
}

function demoLaneAt(key: VariantDef['key'], t: number): { phase: string; pct: number; detail: string } {
  if (key === 'fusion') {
    if (t >= 9160 && t < 9800) {
      const base = demoBeatAt(t);
      return { phase: 'Refining fusion pairings after gear', pct: Math.min(90, base.pct + 4), detail: 'partners 27 / wide 27' };
    }
    return demoBeatAt(Math.min(DEMO_DONE_AT - 1, t + 260));
  }
  if (key === 'roster') return demoBeatAt(Math.min(DEMO_DONE_AT - 1, t + 130));
  if (key === 'gear') {
    const off = t >= 9800 ? 200 : t < 3400 ? -160 : 90;
    return demoBeatAt(clampNum(t + off, 0, DEMO_DONE_AT - 1));
  }
  return demoBeatAt(t);
}

function demoFocus(leadPhase: string, t: number): { slot: number; candidateIndex: number } {
  switch (leadPhase) {
    case 'Scoring candidate pools':
      return { slot: 0, candidateIndex: Math.floor(t / 110) % 10 };
    case 'Searching creature roster & fusions':
      return { slot: clampInt(Math.floor(((t - 800) / 1200) * 6), 0, 5), candidateIndex: 0 };
    case 'Pairing fusion partners':
      return { slot: clampInt(Math.floor(((t - 2000) / 1000) * 3), 0, 2), candidateIndex: 0 };
    case 'Searching party order':
      return { slot: clampInt(Math.floor(((t - 3000) / 400) * 6), 0, 5), candidateIndex: 0 };
    case 'Searching trait placement':
      return { slot: clampInt(Math.floor(((t - 3400) / 1000) * 6), 0, 5), candidateIndex: 0 };
    case 'Searching Spell Gems':
      return { slot: [1, 0, 2, 4, 5, 3][clampInt(Math.floor(((t - 4400) / 1100) * 6), 0, 5)], candidateIndex: 0 };
    case 'Searching Artifacts':
      return { slot: [0, 4, 2, 0, 4, 2][clampInt(Math.floor(((t - 5500) / 1000) * 6), 0, 5)], candidateIndex: 0 };
    case 'Searching Relics':
      return { slot: clampInt(Math.floor(((t - 6500) / 1000) * 6), 0, 5), candidateIndex: 0 };
    case 'Searching Perks & Anointments':
      return { slot: 0, candidateIndex: clampInt(Math.floor(((t - 7500) / 900) * 5), 0, 4) };
    case 'Searching Cards & Guilds':
      return { slot: 0, candidateIndex: clampInt(Math.floor(((t - 8400) / 800) * 4), 0, 3) };
    case 'Refining fusion pairings after gear':
      return { slot: clampInt(Math.floor(((t - 9160) / 640) * 6), 0, 5), candidateIndex: 0 };
    case 'Refining roster & fusions':
      return { slot: clampInt(Math.floor(((t - 9200) / 600) * 6), 0, 5), candidateIndex: 0 };
    case 'Refining gear after structure':
      return { slot: clampInt(Math.floor(((t - 9800) / 800) * 6), 0, 5), candidateIndex: clampInt(Math.floor(((t - 9800) / 400) * 4), 0, 3) };
    default:
      return { slot: 0, candidateIndex: 0 };
  }
}

export interface DemoFrame {
  ms: number;
  pct: number;
  phase: string;
  detail: string;
  variants: VariantLaneProp[];
  focusSlot: number;
  candidateIndex: number;
  done: boolean;
}

/** Deterministic Efreet-golden showcase frame at a given millisecond (0..12400 loop). */
export function demoFrameAt(ms: number): DemoFrame {
  const raw = Number.isFinite(ms) ? ms : 0;
  const t = ((raw % DEMO_LOOP_MS) + DEMO_LOOP_MS) % DEMO_LOOP_MS;
  const done = t >= DEMO_DONE_AT;
  if (done) {
    return {
      ms: t,
      pct: 100,
      phase: 'Done',
      detail: DEMO_DONE_DETAIL,
      variants: VARIANT_DEFS.map((d) => ({ key: d.key, label: d.label, pct: 100, phase: 'Done', done: true })),
      focusSlot: 0,
      candidateIndex: 0,
      done: true,
    };
  }
  const rawLanes = VARIANT_DEFS.map((d) => ({ def: d, ...demoLaneAt(d.key, t) }));
  const variants: VariantLaneProp[] = rawLanes.map((l) => ({
    key: l.def.key,
    label: l.def.label,
    pct: clampInt(l.pct, 0, 99),
    phase: l.phase,
    done: false,
  }));
  // Lead = most advanced running lane (ties keep canonical B/F/R/G order) — same rule as deriveLanes.
  let leadIdx = 0;
  for (let i = 1; i < variants.length; i += 1) {
    if ((variants[i].pct ?? 0) > (variants[leadIdx].pct ?? 0)) leadIdx = i;
  }
  const lead = rawLanes[leadIdx];
  const avg = rawLanes.reduce((sum, l) => sum + l.pct, 0) / rawLanes.length;
  const pct = clampInt(avg, 0, 99);
  const focus = demoFocus(lead.phase, t);
  return {
    ms: t,
    pct,
    phase: lead.phase,
    detail: lead.detail,
    variants,
    focusSlot: focus.slot,
    candidateIndex: focus.candidateIndex,
    done: false,
  };
}

/* --------------------------------------------------------------------------
   Fixture builds / requests / result (real Efreet golden data)
   -------------------------------------------------------------------------- */

function emptyArtifactPlan() {
  return { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
}

function emptyNetherPlan() {
  return { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' };
}

function buildFixtureSourceBuild(): any {
  return {
    id: 'test_efreet_golden',
    name: 'Efreet golden',
    createdAt: '',
    updatedAt: '',
    dataVersion: '',
    notes: '',
    specializationId: null,
    ascensionAllSpecs: false,
    perkRanks: {},
    perkOrder: [],
    anointments: [],
    relics: [],
    cardTargets: {},
    guildTargets: {},
    party: FIXTURE_SOURCE_IDS.map((id, i) => ({
      id: `slot_src_${i + 1}`,
      creatureId: id,
      fusionId: null,
      artifact: emptyArtifactPlan(),
      artifactTraitId: null,
      nether: emptyNetherPlan(),
      gems: [{ spellId: null, tier: 15, propertyIds: [null, null, null] }, { spellId: null, tier: 15, propertyIds: [null, null, null] }, { spellId: null, tier: 15, propertyIds: [null, null, null] }],
      notes: '',
    })),
  };
}

function buildFixtureFinalBuild(): any {
  return {
    id: 'test_efreet_golden_best',
    name: 'Efreet golden',
    createdAt: '',
    updatedAt: '',
    dataVersion: '',
    notes: '',
    specializationId: null,
    ascensionAllSpecs: false,
    perkRanks: {},
    perkOrder: [],
    anointments: [...FIXTURE_ANOINTMENT_IDS],
    relics: FIXTURE_RELICS.map((r) => ({ ...r })),
    cardTargets: {
      'cardset:amphisbaena': 3,
      'cardset:arbiter': 3,
      'cardset:gargantuan': 3,
      'cardset:phoenix': 3,
    },
    guildTargets: {},
    party: Array.from({ length: 6 }, (_, i) => ({
      id: `slot_final_${i + 1}`,
      creatureId: 'creature:volcanic-efreet',
      fusionId: FIXTURE_FUSION_IDS[i],
      artifact: {
        typeId: FIXTURE_ARTIFACTS[i].typeId,
        tier: 50,
        extraUpgrade: true,
        statSlots: [null, null, null],
        trickSlots: [null, null],
        spellSlotId: FIXTURE_ARTIFACTS[i].spellId,
      },
      artifactTraitId: FIXTURE_ARTIFACT_TRAITS[i],
      nether: {
        enabled: true,
        rarity: 0,
        traitIds: [...FIXTURE_NETHER_TRAITS[i]],
        spellIds: [null, null, null],
        extraGemSlots: 0,
        note: '',
      },
      gems: FIXTURE_GEM_SPELLS[i].map((spellId, g) => ({
        spellId,
        tier: 15,
        propertyIds: [...FIXTURE_GEM_PROPS[i][g]],
      })),
      notes: '',
    })),
  };
}

/** Efreet golden request (all moves on, Burning pool, free gear, spec lock). */
export const DEMO_REQUEST: any = {
  buildId: 'test_efreet_golden',
  build: buildFixtureSourceBuild(),
  sim: { level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark', realmDepth: 1 },
  goals: { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 },
  acquisition: { hardMaxRd: null, softCost: false, maxCost: null },
  moves: { ...ALL_MOVES_TRUE },
  specMode: 'lock',
  candidateMode: 'theme:burning',
  fusionPolicy: 'prefer',
  gearPolicy: 'free',
  partnerPoolScope: 'same',
  customPoolIds: [],
  locks: {},
  allowedSpecIds: null,
  stageId: null,
  gearCaps: null,
  constraints: {},
};

/** Efreet golden showcase result (real fixture metrics + final build). */
export const DEMO_RESULT: any = {
  judged: 2440,
  evaluatedCreatures: 1362,
  elapsedMs: 21213,
  specMode: 'lock',
  chosenSpecName: null,
  infeasible: false,
  best: {
    rank: 1,
    score: 496400,
    label: 'Volcanic Efreet + Pyro Grimoire / Volcanic Efreet + Mite Skirmisher / Volcanic Efreet + Hot Lips +3',
    summary: 'Dummy: 969,604,004 damage (kills in 1 turn); Enemy attack: 80.5% team HP left, 1 death.',
    metrics: {
      expectedDamage: 969604004,
      survivabilityPct: 80.5,
      ttkTurns: 1,
      consistencyPct: 100,
      fusedCount: 6,
    },
    build: buildFixtureFinalBuild(),
    changes: [],
  },
  alternatives: Array.from({ length: 9 }, (_, i) => ({ rank: i + 2, score: 0, metrics: {}, build: buildFixtureFinalBuild(), changes: [] })),
};

function demoFallbackBuild(): any {
  return DEMO_REQUEST.build;
}

/* --------------------------------------------------------------------------
   Build / request / result resolution
   -------------------------------------------------------------------------- */

export interface DataIdx {
  creatureById: Map<string, any>;
  relicById: Map<string, any>;
  spellById: Map<string, any>;
  traitById: Map<string, any>;
  spellsByClass: Map<string, any[]>;
  specs: any[];
}

function indexAppData(data: any): DataIdx {
  const idx: DataIdx = {
    creatureById: new Map(), relicById: new Map(), spellById: new Map(), traitById: new Map(), spellsByClass: new Map(), specs: [],
  };
  if (!data || typeof data !== 'object') return idx;
  for (const c of Array.isArray(data.creatures) ? data.creatures : []) if (c?.id) idx.creatureById.set(String(c.id), c);
  for (const r of Array.isArray(data.relics) ? data.relics : []) if (r?.id) idx.relicById.set(String(r.id), r);
  for (const s of Array.isArray(data.spells) ? data.spells : []) {
    if (!s?.id) continue;
    idx.spellById.set(String(s.id), s);
    const klass = String(s.klass ?? '').trim().toLowerCase();
    if (klass) {
      const list = idx.spellsByClass.get(klass) ?? [];
      list.push(s);
      idx.spellsByClass.set(klass, list);
    }
  }
  for (const t of Array.isArray(data.traits) ? data.traits : []) if (t?.id) idx.traitById.set(String(t.id), t);
  if (Array.isArray(data.specs)) idx.specs = data.specs;
  return idx;
}

function resolveCreatureById(id: string, dataIdx: DataIdx): CreatureInfo {
  const raw = String(id ?? '').trim();
  const catalog = CREATURE_CATALOG.get(raw);
  const dc = dataIdx.creatureById.get(raw);
  return {
    id: raw,
    name: catalog?.name ?? dc?.name ?? (nameFromId(raw) || 'Creature'),
    klass: catalog?.klass ?? dc?.klass ?? null,
    traitName: catalog?.traitName ?? dc?.traitName ?? '',
    sprite: catalog ? catalog.sprite : (dc?.sprite ?? null),
  };
}

function resolveCreatureFromRaw(raw: any, dataIdx: DataIdx): CreatureInfo | null {
  if (!raw) return null;
  if (typeof raw === 'string') return resolveCreatureById(raw, dataIdx);
  const id = String(raw.id ?? raw.creatureId ?? '').trim();
  const catalog = id ? CREATURE_CATALOG.get(id) : undefined;
  const dc = id ? dataIdx.creatureById.get(id) : undefined;
  const name = String(raw.name ?? catalog?.name ?? dc?.name ?? (id ? nameFromId(id) : '')).trim();
  if (!name && !id) return null;
  const spriteValue = raw.sprite !== undefined ? raw.sprite : (catalog ? catalog.sprite : (dc?.sprite ?? null));
  return {
    id: id || name,
    name: name || 'Creature',
    klass: raw.klass ?? catalog?.klass ?? dc?.klass ?? null,
    traitName: String(raw.traitName ?? catalog?.traitName ?? dc?.traitName ?? ''),
    sprite: spriteValue ? String(spriteValue) : null,
  };
}

function spellNameFromId(id: string | null | undefined, dataIdx: DataIdx): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return SPELL_NAME_MAP[idSlug(raw)] ?? dataIdx.spellById.get(raw)?.name ?? nameFromId(raw, SPELL_NAME_MAP);
}

function traitNameFromId(id: string | null | undefined, dataIdx: DataIdx): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return TRAIT_NAME_MAP[idSlug(raw)] ?? dataIdx.traitById.get(raw)?.name ?? nameFromId(raw, TRAIT_NAME_MAP);
}

function relicFromId(id: string | null | undefined, rank: number, dataIdx: DataIdx): RelicView | null {
  const raw = String(id ?? '').trim();
  if (!raw) return null;
  const slug = idSlug(raw);
  const name = RELIC_NAME_MAP[slug] ?? dataIdx.relicById.get(raw)?.name ?? nameFromId(slug, RELIC_NAME_MAP);
  const iconKey = RELIC_ICONS[raw] ? raw : `relic:${slug}`;
  const icon = RELIC_ICONS[iconKey] ?? null;
  return { id: raw, name, icon, rank: Number.isFinite(rank) ? rank : 100 };
}

function artifactFromRaw(art: any, dataIdx: DataIdx): ArtifactView | null {
  if (!art) return null;
  const typeId = art.typeId ?? null;
  let typeName = art.typeName ? artifactTypeName(art.typeName) : '';
  if (!typeName && typeId) typeName = artifactTypeName(typeId);
  if (!typeName) return null;
  const spellId = art.spellSlotId ?? null;
  const spellName = art.spellName ? String(art.spellName) : (spellId ? spellNameFromId(spellId, dataIdx) : null);
  return {
    typeName,
    tier: Math.max(1, Math.round(toNumber(art.tier) ?? 1)),
    extraUpgrade: !!art.extraUpgrade,
    spellName: spellName || null,
  };
}

function emptyProbeFlags(): Record<string, boolean> {
  return {};
}

function makeSlotView(): PartySlotView {
  return {
    primary: null, fusion: null, artifact: null, artifactTrait: null, nether: [], gems: [], relic: null,
    probe: emptyProbeFlags(), locked: emptyProbeFlags(),
  };
}

function resolvePartyFromBuild(build: any, dataIdx: DataIdx): PartySlotView[] {
  const rawParty: any[] = Array.isArray(build?.party) ? build.party : [];
  const rawRelics: any[] = Array.isArray(build?.relics) ? build.relics : [];
  const slots: PartySlotView[] = [];
  for (let i = 0; i < 6; i += 1) {
    const raw = rawParty[i] ?? null;
    const view = makeSlotView();
    if (raw) {
      if (raw.primary !== undefined) {
        view.primary = resolveCreatureFromRaw(raw.primary, dataIdx);
        view.fusion = raw.fusion ? resolveCreatureFromRaw(raw.fusion, dataIdx) : null;
      } else {
        view.primary = raw.creatureId ? resolveCreatureById(String(raw.creatureId), dataIdx) : null;
        view.fusion = raw.fusionId ? resolveCreatureById(String(raw.fusionId), dataIdx) : null;
      }
      view.artifact = artifactFromRaw(raw.artifact, dataIdx);
      const atRaw = raw.artifactTraitId ?? raw.artTrait?.id ?? null;
      const atName = raw.artTrait?.name ?? null;
      view.artifactTrait = atRaw ? traitNameFromId(atRaw, dataIdx) : (atName ? String(atName) : null);
      const netherIds: any[] = Array.isArray(raw.nether?.traitIds) ? raw.nether.traitIds : (Array.isArray(raw.netherTraitIds) ? raw.netherTraitIds : []);
      view.nether = netherIds.filter(Boolean).map((tid) => traitNameFromId(String(tid), dataIdx));
      const rawGems: any[] = Array.isArray(raw.gems) ? raw.gems : [];
      view.gems = rawGems
        .map((g: any) => {
          const name = g?.spellName ? String(g.spellName) : (g?.spellId ? spellNameFromId(String(g.spellId), dataIdx) : '');
          return name ? { spellName: name, tier: Math.max(1, Math.round(toNumber(g?.tier) ?? 15)) } : null;
        })
        .filter((g): g is GemView => g != null);
    }
    const rawRelic = rawRelics.find((r) => r && Number(r.bearer) === i);
    if (rawRelic?.relicId) view.relic = relicFromId(String(rawRelic.relicId), Math.round(toNumber(rawRelic.rank) ?? 100), dataIdx);
    slots.push(view);
  }
  return slots;
}

function cloneSlotView(slot: PartySlotView): PartySlotView {
  return {
    primary: slot.primary ? { ...slot.primary } : null,
    fusion: slot.fusion ? { ...slot.fusion } : null,
    artifact: slot.artifact ? { ...slot.artifact } : null,
    artifactTrait: slot.artifactTrait,
    nether: [...slot.nether],
    gems: slot.gems.map((g) => ({ ...g })),
    relic: slot.relic ? { ...slot.relic } : null,
    probe: { ...slot.probe },
    locked: { ...slot.locked },
  };
}

function normalizeMoves(input: any): Record<MoveId, boolean> {
  const out: Record<MoveId, boolean> = { ...ALL_MOVES_TRUE };
  if (input && typeof input === 'object') {
    for (const id of Object.keys(ALL_MOVES_TRUE) as MoveId[]) {
      if (input[id] !== undefined) out[id] = !!input[id];
    }
  }
  return out;
}

function normalizeGearPolicy(request: any): GearPolicyId {
  const raw = request?.gearPolicy;
  if (raw === 'upgrade' || raw === 'keep') return raw;
  return 'free';
}

function hasLock(locks: any, keys: string[], slot: number): boolean {
  if (!locks || typeof locks !== 'object') return false;
  for (const key of keys) {
    const arr = locks[key];
    if (Array.isArray(arr) && arr[slot]) return true;
  }
  return false;
}

function lockKeysForBeat(beat: BeatKind): string[] {
  switch (beat) {
    case 'roster': return ['creature'];
    case 'pairing': return ['fusion'];
    case 'order': return ['position'];
    case 'traits': return ['traits', 'gear'];
    case 'gems': return ['gems', 'gear'];
    case 'artifacts': return ['artifact', 'gear'];
    case 'relics': return ['relic', 'gear'];
    case 'refine-fusion': return ['fusion'];
    case 'refine-roster': return ['creature'];
    case 'refine-gear': return ['gear'];
    default: return [];
  }
}

function pickFocusSlot(desired: number, lockKeys: string[], locks: any): { slot: number; locked: boolean } {
  const base = clampInt(desired, 0, 5);
  if (lockKeys.length === 0) return { slot: base, locked: false };
  const open: number[] = [];
  for (let i = 0; i < 6; i += 1) if (!hasLock(locks, lockKeys, i)) open.push(i);
  if (open.length === 0) return { slot: base, locked: true };
  if (open.includes(base)) return { slot: base, locked: false };
  const next = open.find((i) => i > base) ?? open[0];
  return { slot: next, locked: false };
}

/* --------------------------------------------------------------------------
   Plates / bench model
   -------------------------------------------------------------------------- */

type PlateKind = 'creature' | 'glyph' | 'relic' | 'empty' | 'none';

interface BenchPlate {
  kind: PlateKind;
  creature?: CreatureInfo | null;
  glyph?: string;
  glyphTone?: string;
  relic?: RelicView | null;
  title: string;
  sub: string;
}

export type BenchKind = 'swap' | 'press' | 'insert' | 'kept' | 'order' | 'scan' | 'refine' | 'rank' | 'merge' | 'result' | 'status';

interface BenchModel {
  kind: BenchKind;
  verdict: string;
  status: string;
  curLabel: string;
  candLabel: string;
  current: BenchPlate;
  candidate: BenchPlate;
  caption: string;
  summary?: string;
}

function plateCreature(creature: CreatureInfo | null | undefined, sub = '', title?: string): BenchPlate {
  if (!creature) return { kind: 'empty', glyph: '—', title: title ?? 'None', sub };
  return { kind: 'creature', creature, title: title ?? creature.name, sub };
}

function plateGlyph(glyph: string, title: string, sub: string, glyphTone = 'neutral'): BenchPlate {
  return { kind: 'glyph', glyph, glyphTone, title, sub };
}

function plateEmpty(title: string, sub: string, glyph = '+'): BenchPlate {
  return { kind: 'empty', glyph, title, sub };
}

function plateRelic(relic: RelicView | null | undefined, title?: string, sub?: string): BenchPlate {
  if (!relic) return { kind: 'empty', glyph: '—', title: title ?? 'None', sub: sub ?? '' };
  return {
    kind: 'relic',
    relic,
    glyph: 'R',
    title: title ?? relic.name,
    sub: sub ?? `Rank ${relic.rank}`,
  };
}

function plateForAspectSource(aspect: 'traits' | 'gems' | 'artifacts' | 'relics', slot: PartySlotView, index: number): BenchPlate {
  if (aspect === 'traits') {
    return slot.artifactTrait
      ? plateGlyph('T', slot.artifactTrait, `Artifact Trait · Slot ${index + 1}`, 'trait')
      : plateEmpty('Empty trait', `Slot ${index + 1} · Artifact Trait`, 'T');
  }
  if (aspect === 'gems') {
    const gem = slot.gems[0];
    return gem
      ? plateGlyph('G1', gem.spellName, `T${gem.tier} · Slot ${index + 1} Gem 1`, 'gem')
      : plateEmpty('Empty gem', `Slot ${index + 1} · Gem 1`, 'G');
  }
  if (aspect === 'artifacts') {
    const art = slot.artifact;
    return art
      ? plateGlyph(artifactAbbr(art.typeName), `${art.typeName} T${art.tier}${art.extraUpgrade ? '+' : ''}`, art.spellName ? `Spell: ${art.spellName}` : 'No spell slot', 'artifact')
      : plateEmpty('Empty artifact', `Slot ${index + 1} · Artifact`, 'A');
  }
  const relic = slot.relic;
  return relic ? plateRelic(relic, relic.name, `Rank ${relic.rank} · Slot ${index + 1}`) : plateEmpty('Empty relic', `Slot ${index + 1} · Relic`, 'R');
}

function gemPropsForSlot(slotIndex: number): string[] {
  return FIXTURE_GEM_PROPS[slotIndex]?.[0]?.map((id) => GEM_PROP_NAMES[idSlug(id)] ?? nameFromId(id)) ?? [];
}

function slotFocusReadout(
  beat: BeatKind,
  slotIndex: number,
  party: PartySlotView[],
  sourceParty: PartySlotView[],
  focusLocked: boolean,
  moves: Record<MoveId, boolean>,
  pool: PoolCoreInfo,
  candidateIndex: number,
  gearPolicy: GearPolicyId = 'free',
): string {
  const slot = slotIndex + 1;
  const cur = party[slotIndex] ?? sourceParty[slotIndex];
  const src = sourceParty[slotIndex] ?? cur;
  if (beat === 'queued') return 'WAITING FOR ACTIVE JOB';
  if (beat === 'starting' || beat === 'scan') return '';
  if (beat === 'roster') {
    if (!moves.roster) return 'REPLACE CREATURES OFF · KEPT';
    if (focusLocked) return `SLOT ${slot} LOCKED · KEPT`;
    const cand = cur?.primary;
    if (cand && src?.primary?.id === cand.id) return `SLOT ${slot} · ${cand.name.toUpperCase()} KEPT`;
    return `SLOT ${slot} ← ${(cand?.name ?? 'CANDIDATE').toUpperCase()}`;
  }
  if (beat === 'pairing') {
    if (!moves.fusions) return 'FUSION PARTNERS OFF · KEPT';
    if (focusLocked) return `SLOT ${slot} FUSION LOCKED · KEPT`;
    const p = cur?.fusion;
    return `SLOT ${slot} + ${(p?.name ?? 'PARTNER').toUpperCase()}`;
  }
  if (beat === 'order') return moves.order ? 'ORDER 1-6 CHECKED · KEPT' : 'ORDER DISABLED · KEPT';
  if (beat === 'traits') {
    if (focusLocked) return `SLOT ${slot} LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    if (gearPolicy === 'upgrade' && !src?.artifactTrait && (src?.nether.length ?? 0) === 0) return 'NO EXISTING GEAR · KEPT';
    const t = cur?.artifactTrait;
    return `SLOT ${slot} ← ${(t ?? 'TRAIT PROBE').toUpperCase()}${gearPolicy === 'upgrade' ? ' · UPGRADE' : ''}`;
  }
  if (beat === 'gems') {
    if (focusLocked) return `SLOT ${slot} GEM LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    if (gearPolicy === 'upgrade' && (src?.gems.length ?? 0) === 0) return 'NO EXISTING GEAR · KEPT';
    const g = cur?.gems[0];
    return `SLOT ${slot} GEM 1 ← ${(g?.spellName ?? 'SPELL PROBE').toUpperCase()}${g ? ` T${g.tier}` : ''}${gearPolicy === 'upgrade' ? ' · UPGRADE' : ''}`;
  }
  if (beat === 'artifacts') {
    if (focusLocked) return `SLOT ${slot} ARTIFACT LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    if (gearPolicy === 'upgrade' && !src?.artifact) return 'NO EXISTING GEAR · KEPT';
    const a = cur?.artifact;
    return `SLOT ${slot} ← ${a ? `${a.typeName.toUpperCase()} T${a.tier}${a.extraUpgrade ? '+' : ''}` : 'ARTIFACT PROBE'}${gearPolicy === 'upgrade' ? ' · UPGRADE' : ''}`;
  }
  if (beat === 'relics') {
    if (focusLocked) return `SLOT ${slot} RELIC LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    if (gearPolicy === 'upgrade' && !src?.relic) return 'NO EXISTING GEAR · KEPT';
    const r = cur?.relic;
    return `SLOT ${slot} ← ${r ? `${r.name.toUpperCase()} R${r.rank}` : 'RELIC PROBE'}${gearPolicy === 'upgrade' ? ' · UPGRADE' : ''}`;
  }
  if (beat === 'perks') {
    const name = PERK_NAME_MAP[idSlug(FIXTURE_ANOINTMENT_IDS[candidateIndex % FIXTURE_ANOINTMENT_IDS.length])];
    return `ANOINTMENT ${name.toUpperCase()}`;
  }
  if (beat === 'cards') {
    const card = FIXTURE_CARDS[candidateIndex % FIXTURE_CARDS.length];
    return `${card.name.toUpperCase()} T${card.tier} · GUILDS NONE`;
  }
  if (beat === 'spec-check' || beat === 'spec-revisit') {
    const specName = SPEC_SAMPLE_NAMES[candidateIndex % SPEC_SAMPLE_NAMES.length];
    return specName.toUpperCase();
  }
  if (beat === 'refine-fusion') {
    const p = cur?.fusion;
    return `SLOT ${slot} + ${(p?.name ?? 'PARTNER').toUpperCase()}`;
  }
  if (beat === 'refine-roster') {
    const cand = pool.isBurning ? cur?.primary : cur?.primary;
    return `WIDER POOL · ${(cand?.name ?? 'CANDIDATE').toUpperCase()}`;
  }
  if (beat === 'refine-gear') {
    const g = cur?.gems[candidateIndex % 3] ?? cur?.gems[0];
    return `SLOT ${slot} · ${(g?.spellName ?? 'GEAR').toUpperCase()}${g ? ` T${g.tier}` : ''}`;
  }
  if (beat === 'ranking') return 'FINALISTS RANKED';
  if (beat === 'enriching') return 'FULL EXPECTED/BEST/WORST RUNS';
  if (beat === 'merging') return '4 VARIANTS MERGED';
  if (beat === 'infeasible') return INFEASIBLE_PHASE.toUpperCase();
  return '';
}

/* --------------------------------------------------------------------------
   Result parsing / accepted view
   -------------------------------------------------------------------------- */

export interface AcceptedView {
  party: PartySlotView[] | null;
  outcome: string | null;
  judged: number | null;
  finalists: number | null;
  summary: { fused: number; relics: number; cards: number; anointments: number };
  topSlot: PartySlotView | null;
}

export function formatOutcome(result: any): string | null {
  const metrics = result?.best?.metrics ?? result?.metrics ?? null;
  if (!metrics || typeof metrics !== 'object') return null;
  const parts: string[] = [];
  const dmg = toNumber(metrics.expectedDamage);
  if (dmg != null) parts.push(`DUMMY ${formatCompact(dmg)}`);
  const surv = toNumber(metrics.survivabilityPct);
  if (surv != null) {
    const rounded = Math.round(surv * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    parts.push(`ENEMY ${text}% HP`);
  }
  return parts.length ? parts.join(' · ') : null;
}

function deriveAccepted(result: any, dataIdx: DataIdx): AcceptedView | null {
  if (!result || typeof result !== 'object') return null;
  const best = result.best ?? result;
  const build = best?.build && typeof best.build === 'object' ? best.build : null;
  const party = build ? resolvePartyFromBuild(build, dataIdx) : null;
  const outcome = formatOutcome(result);
  const judgedRaw = toNumber(result.judged);
  const finalistsRaw = Array.isArray(result.alternatives) ? 1 + result.alternatives.length : null;
  if (!party && !outcome && judgedRaw == null) return null;
  let fused = 0;
  let relics = 0;
  if (party) {
    for (const s of party) {
      if (s.fusion) fused += 1;
      if (s.relic) relics += 1;
    }
  }
  const cards = build?.cardTargets && typeof build.cardTargets === 'object'
    ? Object.values(build.cardTargets).filter((v) => Number(v) > 0).length
    : 0;
  const anointments = Array.isArray(build?.anointments) ? build.anointments.length : 0;
  const topSlot = party?.find((s) => s.primary) ?? party?.[0] ?? null;
  return {
    party,
    outcome,
    judged: judgedRaw != null ? Math.round(judgedRaw) : null,
    finalists: finalistsRaw,
    summary: { fused, relics, cards, anointments },
    topSlot,
  };
}

function artifactLine(slot: PartySlotView | null | undefined): string {
  if (!slot?.artifact) return '';
  const art = slot.artifact;
  const base = `${art.typeName} T${art.tier}${art.extraUpgrade ? '+' : ''}`;
  return art.spellName ? `${base} · ${art.spellName}` : base;
}

/* --------------------------------------------------------------------------
   Stage model derivation (pure)
   -------------------------------------------------------------------------- */

interface StageModel {
  isDemo: boolean;
  phase: string;
  detail: string;
  pct: number;
  pctDisplay: number;
  isDone: boolean;
  beat: BeatKind;
  cells: RibbonCell[];
  activeIndex: number;
  pool: PoolCoreInfo & { candidates: CreatureInfo[] };
  lanes: LaneInfo[];
  variantsReadout: string;
  evaluated: number | null;
  traitPool: number | null;
  finalistCount: number | null;
  focusSlot: number;
  focusLocked: boolean;
  candidateIndex: number;
  sourceParty: PartySlotView[];
  workingParty: PartySlotView[];
  displayParty: PartySlotView[];
  accepted: AcceptedView | null;
  bench: BenchModel;
  hubCaption: string;
  blText: string;
  brText: string;
  moves: Record<MoveId, boolean>;
  gearPolicy: GearPolicyId;
  specMode: 'lock' | 'choose';
  locks: any;
  request: any;
  variantMode: 'demo' | 'live';
}

interface DerivedPool extends PoolCoreInfo {
  candidates: CreatureInfo[];
}

function burnCandidates(): CreatureInfo[] {
  return BURNING_THEME_IDS.map((id) => CREATURE_CATALOG.get(id)).filter((c): c is CreatureInfo => !!c);
}

function uniquePartyCreatures(party: PartySlotView[]): CreatureInfo[] {
  const seen = new Set<string>();
  const out: CreatureInfo[] = [];
  for (const slot of party) {
    const p = slot.primary;
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

interface BenchContext {
  beat: BeatKind;
  phase: string;
  detail: string;
  pct: number;
  moves: Record<MoveId, boolean>;
  gearPolicy: GearPolicyId;
  specMode: 'lock' | 'choose';
  locks: any;
  pool: DerivedPool;
  sourceParty: PartySlotView[];
  workingParty: PartySlotView[];
  focusSlot: number;
  focusLocked: boolean;
  candidateIndex: number;
  evaluated: number | null;
  finalistCount: number | null;
  accepted: AcceptedView | null;
  isDone: boolean;
  specNames: string[];
  requestScope?: string;
}

interface GearBenchPart {
  kind: BenchKind;
  verdict: string;
  curLabel: string;
  candLabel: string;
  current: BenchPlate;
  candidate: BenchPlate;
  caption: string;
}

function buildGearBench(
  aspect: 'traits' | 'gems' | 'artifacts' | 'relics',
  ctx: BenchContext,
  opts: { verdictOverride?: string; curLabelOverride?: string; candLabelOverride?: string; captionFallback?: string } = {},
): GearBenchPart {
  const slotIdx = ctx.focusSlot;
  const slotNo = slotIdx + 1;
  const slot = ctx.workingParty[slotIdx];
  const src = ctx.sourceParty[slotIdx];
  const policy = ctx.gearPolicy;
  const locked = ctx.focusLocked || hasLock(ctx.locks, aspect === 'artifacts' ? ['artifact', 'gear'] : aspect === 'relics' ? ['relic', 'gear'] : [aspect, 'gear'], slotIdx);
  const baseVerdict = opts.verdictOverride ?? 'INSERT';

  if (policy === 'keep') {
    return {
      kind: 'kept',
      verdict: 'KEPT',
      curLabel: opts.curLabelOverride ?? `${aspect.toUpperCase()} · SLOT ${slotNo}`,
      candLabel: opts.candLabelOverride ?? 'GEAR POLICY · KEEP',
      current: plateForAspectSource(aspect, src, slotIdx),
      candidate: plateForAspectSource(aspect, slot, slotIdx),
      caption: 'gear policy: keep existing · no gear changes',
    };
  }
  if (locked) {
    return {
      kind: 'kept',
      verdict: 'KEPT',
      curLabel: opts.curLabelOverride ?? `${aspect.toUpperCase()} · SLOT ${slotNo}`,
      candLabel: opts.candLabelOverride ?? 'SLOT LOCKED',
      current: plateForAspectSource(aspect, src, slotIdx),
      candidate: plateForAspectSource(aspect, src, slotIdx),
      caption: `slot ${slotNo} locked · ${aspect} kept`,
    };
  }

  // Empty / free-slot identities.
  const srcPlate = plateForAspectSource(aspect, src, slotIdx);
  const curLabel = opts.curLabelOverride
    ?? (aspect === 'gems' ? `GEM 1 · SLOT ${slotNo}` : `${aspect.slice(0, -1).toUpperCase()} · SLOT ${slotNo}`);
  const candLabel = opts.candLabelOverride
    ?? (aspect === 'traits' ? 'CANDIDATE · TRAIT'
      : aspect === 'gems' ? 'CANDIDATE · SPELL'
        : aspect === 'artifacts' ? 'CANDIDATE · ARTIFACT'
          : 'CANDIDATE · RELIC');

  if (policy === 'upgrade') {
    const hasExisting = aspect === 'traits'
      ? !!(src.artifactTrait || src.nether.length)
      : aspect === 'gems' ? src.gems.length > 0 : aspect === 'artifacts' ? !!src.artifact : !!src.relic;
    if (!hasExisting) {
      return {
        kind: 'kept',
        verdict: 'KEPT',
        curLabel,
        candLabel: 'GEAR POLICY · UPGRADE',
        current: srcPlate,
        candidate: plateEmpty('No existing gear', 'upgrade keeps gear identities', '—'),
        caption: 'gear policy: upgrade existing · empty socket kept',
      };
    }
    if (aspect === 'artifacts' && src.artifact) {
      const nextTier = Math.max(50, src.artifact.tier);
      const candArt: ArtifactView = { ...src.artifact, tier: nextTier, extraUpgrade: true };
      return {
        kind: 'insert',
        verdict: 'UPGRADE',
        curLabel,
        candLabel: opts.candLabelOverride ?? 'UPGRADE · SAME IDENTITY',
        current: plateGlyph(artifactAbbr(src.artifact.typeName), `${src.artifact.typeName} T${src.artifact.tier}${src.artifact.extraUpgrade ? '+' : ''}`, src.artifact.spellName ? `Spell: ${src.artifact.spellName}` : 'No spell slot', 'artifact'),
        candidate: plateGlyph(artifactAbbr(candArt.typeName), `${candArt.typeName} T${candArt.tier}+`, candArt.spellName ? `Spell: ${candArt.spellName}` : 'No spell slot', 'artifact'),
        caption: `T${src.artifact.tier} → T${nextTier}+ · identity kept`,
      };
    }
    if (aspect === 'gems' && src.gems[0]) {
      const g = src.gems[0];
      return {
        kind: 'insert',
        verdict: 'UPGRADE',
        curLabel,
        candLabel: opts.candLabelOverride ?? 'UPGRADE · SAME SPELL',
        current: plateGlyph('G1', g.spellName, `T${g.tier} · Slot ${slotNo} Gem 1`, 'gem'),
        candidate: plateGlyph('G1', g.spellName, `T15 · Slot ${slotNo} Gem 1`, 'gem'),
        caption: `T${g.tier} → T15 · same spell kept`,
      };
    }
    if (aspect === 'relics' && src.relic) {
      return {
        kind: 'insert',
        verdict: 'UPGRADE',
        curLabel,
        candLabel: opts.candLabelOverride ?? 'UPGRADE · SAME RELIC',
        current: plateRelic(src.relic, src.relic.name, `Rank ${src.relic.rank} · Slot ${slotNo}`),
        candidate: plateRelic(src.relic, src.relic.name, `Rank 100 · Slot ${slotNo}`),
        caption: `Rank ${src.relic.rank} → R100 · same relic kept`,
      };
    }
    // traits: identities kept
    return {
      kind: 'kept',
      verdict: 'KEPT',
      curLabel,
      candLabel: 'GEAR POLICY · UPGRADE',
      current: srcPlate,
      candidate: srcPlate,
      caption: 'trait identities kept · upgrade existing',
    };
  }

  // gearPolicy === 'free' (working state already applied the probe).
  if (aspect === 'traits') {
    const trait = slot.artifactTrait;
    const triad = slot.nether;
    if (!trait && triad.length === 0) {
      return {
        kind: 'kept', verdict: 'KEPT', curLabel, candLabel, current: srcPlate,
        candidate: plateEmpty('No trait candidate', `Slot ${slotNo}`), caption: 'trait pool empty for this slot',
      };
    }
    return {
      kind: 'insert',
      verdict: baseVerdict,
      curLabel,
      candLabel,
      current: srcPlate,
      candidate: plateGlyph('T', trait || 'Trait probe', triad.length ? `Nether: ${triad.join(' / ')}` : `Slot ${slotNo} · Artifact Trait`, 'trait'),
      caption: `Artifact: ${trait || '—'} · Nether: ${triad.join(' · ') || '—'}`,
    };
  }
  if (aspect === 'gems') {
    const gem = slot.gems[0];
    if (!gem) {
      return {
        kind: 'kept', verdict: 'KEPT', curLabel, candLabel, current: srcPlate,
        candidate: plateEmpty('No spell candidate', `Slot ${slotNo} Gem 1`), caption: 'spell pool empty for effective class',
      };
    }
    const props = gemPropsForSlot(slotIdx).join(' · ');
    const effectiveClass = slot.fusion?.klass ?? slot.primary?.klass ?? null;
    const classLabel = effectiveClass ? titleCase(effectiveClass) : '';
    return {
      kind: 'insert',
      verdict: baseVerdict,
      curLabel,
      candLabel: opts.candLabelOverride ?? 'CANDIDATE · SPELL',
      current: srcPlate,
      candidate: plateGlyph('G1', gem.spellName, `T${gem.tier}${classLabel ? ` · ${classLabel}` : ''} · Slot ${slotNo} Gem 1`, 'gem'),
      caption: props ? `Properties: ${props}` : `Slot ${slotNo} Gem 1 · T${gem.tier}`,
    };
  }
  if (aspect === 'artifacts') {
    const art = slot.artifact;
    if (!art) {
      return {
        kind: 'kept', verdict: 'KEPT', curLabel, candLabel, current: srcPlate,
        candidate: plateEmpty('No artifact candidate', `Slot ${slotNo}`), caption: 'artifact probe idle',
      };
    }
    const title = `${art.typeName} T${art.tier}${art.extraUpgrade ? '+' : ''}`;
    return {
      kind: 'insert',
      verdict: baseVerdict,
      curLabel,
      candLabel,
      current: srcPlate,
      candidate: plateGlyph(artifactAbbr(art.typeName), title, art.spellName ? `Spell: ${art.spellName}` : 'No spell slot', 'artifact'),
      caption: art.spellName ? `Spell: ${art.spellName} · ${title}` : title,
    };
  }
  // relics
  const relic = slot.relic;
  if (!relic) {
    return {
      kind: 'kept', verdict: 'KEPT', curLabel, candLabel, current: srcPlate,
      candidate: plateEmpty('No relic candidate', `Slot ${slotNo}`), caption: 'relic probe idle',
    };
  }
  return {
    kind: 'insert',
    verdict: baseVerdict,
    curLabel,
    candLabel,
    current: srcPlate,
    candidate: plateRelic(relic, relic.name, `Rank ${relic.rank} · Slot ${slotNo}`),
    caption: `Rank ${relic.rank} · bearer slot ${slotNo} · ${relic.name}`,
  };
}

function buildBenchModel(ctx: BenchContext): BenchModel {
  const {
    beat, phase, detail, moves, gearPolicy, specMode, pool, sourceParty, workingParty, focusSlot, focusLocked,
    candidateIndex, accepted, isDone, locks,
  } = ctx;
  const status = isDone ? (accepted ? 'RESULT' : '') : (beat === 'queued' ? '' : 'PROBE');
  const slotNo = focusSlot + 1;
  const srcSlot = sourceParty[focusSlot] ?? makeSlotView();
  const workSlot = workingParty[focusSlot] ?? srcSlot;

  if (beat === 'queued') {
    return {
      kind: 'status', verdict: 'QUEUED', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('…', 'Queued', 'Waiting for the active job.', 'neutral'),
      caption: detail || 'Waiting for the active optimizer job to finish.',
    };
  }
  if (beat === 'starting') {
    return {
      kind: 'status', verdict: 'START', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('»', 'Starting workers', 'Loading simulator data once per worker.', 'neutral'),
      caption: 'Starting background optimizer workers · data loads once per worker.',
    };
  }
  if (beat === 'infeasible') {
    return {
      kind: 'status', verdict: 'STOP', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('×', 'No candidate satisfies requirements', detail || 'Infeasible optimizer run.', 'danger'),
      caption: detail || INFEASIBLE_PHASE,
    };
  }
  if (beat === 'error') {
    return {
      kind: 'status', verdict: 'ERROR', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('!', phase, detail || 'Variant task failed.', 'danger'),
      caption: detail || phase,
    };
  }
  if (beat === 'done') {
    if (accepted && accepted.party) {
      const top = accepted.topSlot ?? accepted.party.find((s) => s.primary) ?? accepted.party[0];
      const primary = top?.primary ?? null;
      const partner = top?.fusion ?? null;
      const artText = artifactLine(top);
      const s = accepted.summary;
      const summaryBits: string[] = [];
      if (s.fused > 0) summaryBits.push(`${s.fused} fused`);
      if (s.cards > 0) summaryBits.push(`${s.cards} card sets`);
      if (s.anointments > 0) summaryBits.push(`${s.anointments} anointments`);
      const summary = summaryBits.join(' · ');
      const captionBits: string[] = [];
      if (summary) captionBits.push(summary);
      if (artText) captionBits.push(artText);
      return {
        kind: 'result',
        verdict: 'RESULT',
        status: 'RESULT',
        curLabel: 'RESULT · SLOT 1',
        candLabel: partner ? 'PARTNER · FUSED' : 'ACCEPTED BUILD',
        current: plateCreature(primary, primary ? (partner ? `Fused · ${partner.name}` : `${primary.klass ?? 'Creature'} · accepted`) : 'Finalist 1'),
        candidate: partner
          ? plateCreature(partner, partner.traitName || partner.klass || 'Partner')
          : (top ? plateForAspectSource('artifacts', top, 0) : plateEmpty('Accepted build', '')),
        caption: captionBits.join(' · ') || detail || 'Done',
        summary: summary || undefined,
      };
    }
    if (accepted && accepted.outcome) {
      return {
        kind: 'status', verdict: 'DONE', status: 'RESULT', curLabel: '', candLabel: '',
        current: { kind: 'none', title: '', sub: '' },
        candidate: plateGlyph('✓', 'Done', accepted.outcome, 'neutral'),
        caption: accepted.outcome,
      };
    }
    return {
      kind: 'status', verdict: 'DONE', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('✓', 'Done', detail || '100%', 'neutral'),
      caption: detail || 'Done',
    };
  }

  // Generic pool candidate cycling (real pool members only).
  const poolList = pool.candidates;
  let poolPick = poolList.length > 0 ? poolList[candidateIndex % poolList.length] : null;
  if (poolPick && srcSlot.primary && poolPick.id === srcSlot.primary.id && poolList.length > 1) {
    poolPick = poolList[(candidateIndex + 1) % poolList.length];
  }

  if (beat === 'scoring') {
    const cur = srcSlot.primary;
    return {
      kind: 'scan',
      verdict: 'SCAN',
      status,
      curLabel: 'CURRENT · SLOT 1',
      candLabel: `CANDIDATE · ${pool.short}`,
      current: plateCreature(cur, cur ? `Source · ${cur.klass ?? 'Creature'}` : 'Empty slot'),
      candidate: plateCreature(poolPick, poolPick ? `${poolPick.klass ?? 'Creature'} · ${pool.label}` : pool.label),
      caption: `shortlist / partners from ${pool.label}${pool.eligible != null ? ` · ${pool.eligible} eligible` : ''}`,
    };
  }
  if (beat === 'spec-check' || beat === 'spec-revisit') {
    const specs = ctx.specNames.length > 0 ? ctx.specNames : SPEC_SAMPLE_NAMES;
    const pick = specs[candidateIndex % specs.length] ?? SPEC_SAMPLE_NAMES[candidateIndex % SPEC_SAMPLE_NAMES.length];
    return {
      kind: 'scan',
      verdict: beat === 'spec-check' ? 'CHECK' : 'REVISIT',
      status,
      curLabel: 'SPECIALIZATION',
      candLabel: `ALLOWED · ${specs.length}`,
      current: plateGlyph('S', specMode === 'choose' ? 'Choose spec' : 'Any spec', specMode === 'choose' ? 'Optimizer chooses' : 'Locked', 'spec'),
      candidate: plateGlyph('S', pick, 'Allowed specialization', 'spec'),
      caption: detail || `${specs.length} allowed`,
    };
  }
  if (beat === 'roster') {
    if (!moves.roster) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `CURRENT · SLOT ${slotNo}`, candLabel: 'REPLACE CREATURES OFF',
        current: plateCreature(srcSlot.primary, srcSlot.primary ? `Source · Slot ${slotNo}` : 'Empty slot'),
        candidate: plateCreature(workSlot.primary, 'Fusion search continues'),
        caption: 'creature replacement disabled · fusion pairing next',
      };
    }
    const cur = srcSlot.primary;
    const cand = workSlot.primary;
    const same = !!cur && !!cand && cur.id === cand.id;
    const effLocked = focusLocked || hasLock(locks, ['creature'], focusSlot);
    if (effLocked || same) {
      return {
        kind: 'kept', verdict: 'KEPT', status,
        curLabel: `CURRENT · SLOT ${slotNo}`,
        candLabel: effLocked ? 'SLOT LOCKED' : `CANDIDATE · ${pool.short}`,
        current: plateCreature(cur, cur ? `Source · Slot ${slotNo}` : 'Empty slot'),
        candidate: plateCreature(cand, effLocked ? 'Creature locked' : 'Same creature kept'),
        caption: effLocked ? `slot ${slotNo} locked · creature kept` : `slot ${slotNo} · ${cand?.name ?? 'creature'} kept`,
      };
    }
    return {
      kind: 'swap', verdict: 'SWAP', status,
      curLabel: `CURRENT · SLOT ${slotNo}`,
      candLabel: `CANDIDATE · ${pool.short}`,
      current: plateCreature(cur, cur ? `Source · ${cur.klass ?? 'Creature'}` : 'Empty slot'),
      candidate: plateCreature(cand, cand ? `${cand.klass ?? 'Creature'} · ${cand.traitName || pool.label}` : pool.label),
      caption: `shortlist ${pool.eligible != null ? pool.eligible : '—'} · ${pool.label} · slot ${slotNo}`,
    };
  }
  if (beat === 'pairing' || beat === 'refine-fusion') {
    const isRefine = beat === 'refine-fusion';
    const primary = workSlot.primary ?? srcSlot.primary;
    const partner = workSlot.fusion;
    const scopeRaw = String(ctx.requestScope ?? 'same');
    const scopeLabel = scopeRaw === 'any' ? 'ANY CREATURE' : scopeRaw === 'current' ? 'CURRENT ONLY' : 'SAME AS POOL';
    if (!moves.fusions) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `PRIMARY · SLOT ${slotNo}`, candLabel: 'FUSION PARTNERS OFF',
        current: plateCreature(primary, primary?.traitName || 'Primary'),
        candidate: plateCreature(primary, 'No partner search'),
        caption: 'fusion partners disabled · single creatures kept',
      };
    }
    const effLocked = focusLocked || hasLock(locks, ['fusion'], focusSlot);
    if (effLocked || !partner) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `PRIMARY · SLOT ${slotNo}`, candLabel: effLocked ? 'FUSION LOCKED' : `PARTNER · ${pool.short}`,
        current: plateCreature(primary, primary?.traitName || 'Primary'),
        candidate: partner && !effLocked ? plateCreature(partner, `${partner.klass ?? ''} · ${partner.traitName}`) : plateCreature(srcSlot.fusion, 'Fusion kept'),
        caption: effLocked ? `slot ${slotNo} fusion locked · kept` : 'no partner candidate',
      };
    }
    return {
      kind: 'press',
      verdict: isRefine ? 'REFINE' : 'FUSE',
      status,
      curLabel: `${isRefine ? 'REFINE' : 'PRIMARY'} · SLOT ${slotNo}`,
      candLabel: `PARTNER · ${isRefine ? 'WIDE PAIRING' : scopeLabel}`,
      current: plateCreature(primary, primary ? `${primary.klass ?? 'Creature'} · ${primary.traitName || 'Primary'}` : 'Primary'),
      candidate: plateCreature(partner, `${partner.klass ?? 'Partner'} · ${partner.traitName || 'Partner'}`),
      caption: `Fused trait: ${partner.traitName || '—'} · Inherited class: ${partner.klass || '—'}`,
    };
  }
  if (beat === 'order') {
    const gated = !moves.order;
    const effLocked = !gated && hasLock(locks, ['position'], focusSlot);
    return {
      kind: gated || effLocked ? 'kept' : 'order',
      verdict: 'KEPT',
      status,
      curLabel: 'CURRENT · ORDER',
      candLabel: gated ? 'CANDIDATE · ORDER OFF' : 'CANDIDATE · ORDER',
      current: plateGlyph('1-6', 'Party order', 'Slots 1 2 3 4 5 6', 'order'),
      candidate: plateGlyph(gated ? '–' : '=', gated ? 'Order disabled' : 'No reorder', gated ? 'moves.order off · kept' : 'Slots 1–6 kept', 'order'),
      caption: gated ? 'party order move off · order kept' : effLocked ? `slot ${slotNo} position locked · kept` : 'order checked · no swap',
    };
  }
  if (beat === 'traits' || beat === 'gems' || beat === 'artifacts' || beat === 'relics') {
    const part = buildGearBench(beat, ctx);
    return { ...part, status };
  }
  if (beat === 'perks') {
    const idx = candidateIndex % FIXTURE_ANOINTMENT_IDS.length;
    const name = PERK_NAME_MAP[idSlug(FIXTURE_ANOINTMENT_IDS[idx])] ?? nameFromId(FIXTURE_ANOINTMENT_IDS[idx], PERK_NAME_MAP);
    const specLine = specMode === 'lock' ? 'Perks: none · any spec locked' : 'Perks & Anointments';
    const policy = gearPolicy;
    if (policy !== 'free') {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: 'ANOINTMENTS · 0/5', candLabel: `GEAR POLICY · ${policy.toUpperCase()}`,
        current: plateGlyph('5', 'Anointments', specLine, 'anoint'),
        candidate: plateGlyph('A', name, policy === 'upgrade' ? 'No existing anointment to upgrade' : 'No anointment inserts', 'anoint'),
        caption: `${specLine} · ${policy} keeps existing`,
      };
    }
    return {
      kind: 'insert', verdict: 'INSERT', status,
      curLabel: 'ANOINTMENTS · 0/5',
      candLabel: 'CANDIDATE · ANOINTMENT',
      current: plateGlyph('5', 'Anointments', specLine, 'anoint'),
      candidate: plateGlyph('A', name, `Anointment ${idx + 1}/5 · ${specLine}`, 'anoint'),
      caption: `${specLine} · anointment ${idx + 1}/5: ${name}`,
    };
  }
  if (beat === 'cards') {
    const idx = candidateIndex % FIXTURE_CARDS.length;
    const card = FIXTURE_CARDS[idx];
    const policy = gearPolicy;
    if (policy !== 'free') {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: 'CARDS · 0/4', candLabel: `GEAR POLICY · ${policy.toUpperCase()}`,
        current: plateGlyph('4', 'Card sets', 'Guilds: none', 'card'),
        candidate: plateGlyph('C', `${card.name} T${card.tier}`, policy === 'upgrade' ? 'No existing card set to upgrade' : 'No card inserts', 'card'),
        caption: `Guilds: none · ${policy} keeps existing`,
      };
    }
    return {
      kind: 'insert', verdict: 'INSERT', status,
      curLabel: 'CARDS · 0/4',
      candLabel: 'CANDIDATE · CARD SET',
      current: plateGlyph('4', 'Card sets', 'Guilds: none', 'card'),
      candidate: plateGlyph('C', `${card.name} T${card.tier}`, 'Card set · Guilds: none', 'card'),
      caption: `sets, tiers, guilds · ${card.name} T${card.tier} · Guilds: none`,
    };
  }
  if (beat === 'refine-roster') {
    const cand = poolList.length > 0 ? poolList[candidateIndex % poolList.length] : workSlot.primary;
    const cur = workSlot.primary ?? srcSlot.primary;
    return {
      kind: moves.roster ? 'refine' : 'kept',
      verdict: moves.roster ? 'REFINE' : 'KEPT',
      status,
      curLabel: `REFINE · SLOT ${slotNo}`,
      candLabel: 'WIDENED ROUND',
      current: plateCreature(cur, cur ? `${cur.klass ?? 'Creature'} · working` : 'No creature'),
      candidate: plateCreature(cand, pool.isBurning ? `${cand?.klass ?? 'Creature'} · ${pool.label}` : `wider ${pool.label}`),
      caption: detail || 'widened challenger round',
    };
  }
  if (beat === 'refine-gear') {
    const aspects: ('gems' | 'artifacts' | 'relics' | 'traits')[] = ['gems', 'artifacts', 'relics', 'traits'];
    const enabled = aspects.filter((a) => moves[a]);
    if (enabled.length === 0 || gearPolicy === 'keep') {
      return {
        kind: 'kept', verdict: 'KEPT', status,
        curLabel: `REFINE · SLOT ${slotNo}`,
        candLabel: gearPolicy === 'keep' ? 'GEAR POLICY · KEEP' : 'NO GEAR MOVES',
        current: plateCreature(workSlot.primary, workSlot.primary ? `Slot ${slotNo}` : ''),
        candidate: plateGlyph('—', 'Gear held', gearPolicy === 'keep' ? 'keep existing' : 'gear moves off', 'neutral'),
        caption: detail || 'gear refinement pass',
      };
    }
    const aspect = enabled[candidateIndex % enabled.length];
    const part = buildGearBench(aspect, ctx, {
      verdictOverride: 'REFINE',
      curLabelOverride: `REFINE · SLOT ${slotNo}`,
      candLabelOverride: aspect === 'gems' ? 'REFINE · SPELL'
        : aspect === 'artifacts' ? 'REFINE · ARTIFACT'
          : aspect === 'relics' ? 'REFINE · RELIC' : 'REFINE · TRAIT',
    });
    const effLocked = focusLocked || gearPolicy !== 'free';
    return {
      ...part,
      status,
      caption: detail || part.caption,
      kind: effLocked ? 'kept' : 'refine',
    };
  }
  if (beat === 'ranking') {
    const cur = workSlot.primary ?? srcSlot.primary;
    const count = ctx.finalistCount;
    return {
      kind: 'rank', verdict: 'RANK', status,
      curLabel: 'RANKING',
      candLabel: count != null ? `FINALISTS · ${count}` : 'FINALISTS',
      current: plateGlyph('#1', count != null ? `${count} finalists` : 'Finalists', 'Ranked by objective score', 'neutral'),
      candidate: plateCreature(cur, cur ? 'Top-ranked probe · settles on Done' : 'Awaiting Done', cur ? `${cur.name} · probe` : undefined),
      caption: detail || 'Ranking results',
    };
  }
  if (beat === 'enriching') {
    const count = ctx.finalistCount;
    return {
      kind: 'rank', verdict: 'ENRICH', status,
      curLabel: 'ENRICHING',
      candLabel: 'FULL BENCHMARK RUNS',
      current: plateGlyph('E', 'Finalists', 'Expected · Best · Worst', 'neutral'),
      candidate: plateGlyph('R', count != null ? `${count} candidates` : 'Finalists', 'full expected/best/worst runs', 'neutral'),
      caption: detail || 'full expected/best/worst runs',
    };
  }
  if (beat === 'merging') {
    return {
      kind: 'merge', verdict: 'MERGE', status,
      curLabel: 'VARIANTS',
      candLabel: 'MERGED RESULT',
      current: plateGlyph('BFRG', '4 variants', 'Balanced · Fusion · Roster · Gear', 'neutral'),
      candidate: plateGlyph('✓', 'Merged', 'All variant searches finished.', 'neutral'),
      caption: detail || 'All 4 variant searches finished.',
    };
  }
  // Unknown / neutral phase card.
  const cur = workSlot.primary ?? srcSlot.primary;
  return {
    kind: 'status', verdict: 'SCAN', status,
    curLabel: '', candLabel: '',
    current: { kind: 'none', title: '', sub: '' },
    candidate: plateCreature(cur, detail || phase, cur?.name ?? phase),
    caption: detail || phase,
  };
}

function buildDerivedPool(
  request: any,
  detail: string,
  poolLabelOverride: string | undefined,
  known: { eligible?: number | null; statted?: number | null },
  isBurningFallback: boolean,
  sourceParty: PartySlotView[],
): DerivedPool {
  const core = resolvePoolInfo(request, detail, poolLabelOverride, known);
  const isBurning = isBurningFallback || core.isBurning;
  const candidates = isBurning ? burnCandidates() : uniquePartyCreatures(sourceParty);
  return {
    ...core,
    isBurning,
    short: isBurning ? 'BURNING POOL' : core.short,
    candidates,
  };
}

function fixtureProbeSlot(i: number, dataIdx: DataIdx): PartySlotView {
  const slot = makeSlotView();
  slot.primary = CREATURE_CATALOG.get('creature:volcanic-efreet') ?? null;
  const partner = CREATURE_CATALOG.get(FIXTURE_FUSION_IDS[i]);
  slot.fusion = partner ? { ...partner } : null;
  const artDef = FIXTURE_ARTIFACTS[i];
  slot.artifact = {
    typeName: artifactTypeName(artDef.typeId),
    tier: 50,
    extraUpgrade: true,
    spellName: spellNameFromId(artDef.spellId, dataIdx),
  };
  slot.artifactTrait = traitNameFromId(FIXTURE_ARTIFACT_TRAITS[i], dataIdx);
  slot.nether = FIXTURE_NETHER_TRAITS[i].map((id) => traitNameFromId(id, dataIdx));
  slot.gems = FIXTURE_GEM_SPELLS[i].map((id) => ({ spellName: spellNameFromId(id, dataIdx), tier: 15 }));
  const relicDef = FIXTURE_RELICS[i];
  slot.relic = relicFromId(relicDef.relicId, relicDef.rank, dataIdx);
  return slot;
}

function deriveStageModel(args: {
  isDemo: boolean;
  demoFrame: DemoFrame | null;
  pctProp: number | undefined;
  phaseProp: string | undefined;
  detailProp: string | undefined;
  buildProp: any;
  requestProp: any;
  resultProp: any;
  variantsProp: VariantLaneProp[] | undefined;
  runningProp: boolean | undefined;
  dataIdx: DataIdx;
  poolLabelProp: string | undefined;
  cachedPool: { eligible: number | null; statted: number | null };
}): StageModel {
  const isDemo = args.isDemo;
  const frame = args.demoFrame;
  const request = args.requestProp ?? DEMO_REQUEST;
  const phase = isDemo ? (frame?.phase ?? 'Scoring candidate pools') : (String(args.phaseProp ?? '').trim() || 'Starting worker');
  const detail = isDemo ? (frame?.detail ?? '') : String(args.detailProp ?? '');
  const pctRaw = isDemo ? (frame?.pct ?? 0) : (toNumber(args.pctProp) ?? 0);
  const pct = clampNum(pctRaw, 0, 100);
  const pctDisplay = Math.round(pct);
  const isDone = isDonePhase(phase);
  const moves = normalizeMoves(request?.moves);
  const gearPolicy = normalizeGearPolicy(request);
  const specMode = request?.specMode === 'choose' ? 'choose' : 'lock';
  const locks = request?.locks && typeof request.locks === 'object' ? request.locks : {};
  // The job request carries the source build snapshot; explicit build prop is a fallback.
  const build = request?.build ?? args.buildProp ?? demoFallbackBuild();
  const result = isDemo ? (isDone && frame?.done ? DEMO_RESULT : undefined) : args.resultProp;

  const variantsProp = isDemo ? frame?.variants : args.variantsProp;
  const hasFusionVariant = isDemo
    ? true
    : (Array.isArray(args.variantsProp) && args.variantsProp.length > 0
      ? args.variantsProp.some((v) => {
        const def = variantDefFor(v);
        return def?.key === 'fusion';
      })
      : true);
  const cells = buildRibbonCells({ moves, specMode, hasFusionVariant, gearPolicy, phase });
  const activeIndex = phaseToCellIndex(cells, phase);
  // Beat comes from the real phase string: job-level phases keep their own card
  // (Queued / Starting workers / Error / Infeasible / Done); worker and hidden phases
  // use the resolved visible cell's beat so hidden moves never animate.
  const beat: BeatKind = beatKindForPhase(phase, cells);

  const sourceParty = resolvePartyFromBuild(build, args.dataIdx);
  const knownPool = isDemo
    ? { eligible: 27, statted: 1362 }
    : { eligible: args.cachedPool.eligible, statted: args.cachedPool.statted };
  const pool = buildDerivedPool(request, detail, args.poolLabelProp, knownPool, false, sourceParty);
  const lanes = deriveLanes({ variants: variantsProp, detail, pct, phase, isDone });
  const variantsReadout = variantReadout(lanes);

  const rank = BEAT_ORDER[beat] ?? 0;
  const workingParty: PartySlotView[] = sourceParty.map((src, i) => {
    const w = cloneSlotView(src);
    const burning = pool.isBurning;
    // Primary replacement probe
    if (rank >= BEAT_ORDER.roster && moves.roster && !hasLock(locks, ['creature'], i)) {
      const cand = burning ? (CREATURE_CATALOG.get('creature:volcanic-efreet') ?? null) : (pool.candidates.length > 0 ? pool.candidates[(i + 1) % pool.candidates.length] : null);
      if (cand && cand.id !== w.primary?.id) {
        w.primary = { ...cand };
        w.probe.primary = true;
      }
    }
    // Fusion partner probe
    if (rank >= BEAT_ORDER.pairing && moves.fusions && !hasLock(locks, ['fusion'], i)) {
      const partner = burning
        ? (CREATURE_CATALOG.get(FIXTURE_FUSION_IDS[i]) ?? null)
        : (pool.candidates.length > 0 ? pool.candidates[(i + 1) % pool.candidates.length] : null);
      if (partner && partner.id !== w.primary?.id) {
        w.fusion = { ...partner };
        w.probe.fusion = true;
      }
    }
    const fixture = fixtureProbeSlot(i, args.dataIdx);
    if (rank >= BEAT_ORDER.traits && moves.traits) {
      if (gearPolicy === 'free' && !hasLock(locks, ['traits', 'gear'], i)) {
        w.artifactTrait = fixture.artifactTrait;
        if (fixture.nether.length) {
          w.nether = [...fixture.nether];
          w.probe.nether = true;
        }
        w.probe.artifactTrait = true;
      } else if (gearPolicy === 'upgrade' && w.artifactTrait && fixture.artifactTrait && w.artifactTrait !== fixture.artifactTrait) {
        // upgrade keeps identities only
      }
    }
    if (rank >= BEAT_ORDER.gems && moves.gems) {
      if (gearPolicy === 'free' && !hasLock(locks, ['gems', 'gear'], i)) {
        w.gems = fixture.gems.map((g) => ({ ...g }));
        w.probe.gems = true;
      } else if (gearPolicy === 'upgrade' && w.gems.length > 0) {
        w.gems = w.gems.map((g) => ({ ...g, tier: Math.max(15, g.tier) }));
      }
    }
    if (rank >= BEAT_ORDER.artifacts && moves.artifacts) {
      if (gearPolicy === 'free' && !hasLock(locks, ['artifact', 'gear'], i) && fixture.artifact) {
        w.artifact = { ...fixture.artifact };
        w.probe.artifact = true;
      } else if (gearPolicy === 'upgrade' && w.artifact) {
        w.artifact = { ...w.artifact, tier: Math.max(50, w.artifact.tier), extraUpgrade: true };
      }
    }
    if (rank >= BEAT_ORDER.relics && moves.relics) {
      if (gearPolicy === 'free' && !hasLock(locks, ['relic', 'gear'], i) && fixture.relic) {
        w.relic = { ...fixture.relic };
        w.probe.relic = true;
      } else if (gearPolicy === 'upgrade' && w.relic) {
        w.relic = { ...w.relic, rank: Math.max(100, w.relic.rank) };
      }
    }
    return w;
  });

  const accepted = isDone && result ? deriveAccepted(result, args.dataIdx) : null;
  const acceptedParty = accepted?.party ?? null;
  const displayParty = acceptedParty ? acceptedParty.map((s) => cloneSlotView(s)) : workingParty;

  // Focus slot
  const desired = isDemo && frame ? frame.focusSlot : liveFocusDesired(beat, pct, detail, phase);
  const focus = pickFocusSlot(desired, lockKeysForBeat(beat), locks);
  let focusSlot = focus.slot;
  let focusLocked = focus.locked;
  if (beat === 'refine-gear') {
    focusLocked = !focus.locked && hasLock(locks, ['gear'], focusSlot);
  }
  let candidateIndex = isDemo && frame ? frame.candidateIndex : hashInt(`${phase}|${detail}|${pctDisplay}`) % 8;
  // Candidate index for specific demo beats cycles as scripted; live only influences probe cycling.
  if (beat === 'perks' && !isDemo) candidateIndex = hashInt(`${detail}|${pctDisplay}`) % 5;
  if (beat === 'cards' && !isDemo) candidateIndex = hashInt(`${detail}|${pctDisplay}`) % 4;
  if ((beat === 'spec-check' || beat === 'spec-revisit') && !isDemo) candidateIndex = hashInt(`${detail}|${pctDisplay}`) % SPEC_SAMPLE_NAMES.length;

  const evaluated = parseEvaluated(detail);
  const traitPool = parseTraitPool(detail);
  const finalistCount = parseFinalistCount(detail) ?? accepted?.finalists ?? null;
  const specNames = args.dataIdx.specs.length > 0
    ? args.dataIdx.specs.map((s: any) => String(s.name ?? '')).filter(Boolean)
    : [];
  const baseSpecNames = specNames.length > 0 ? specNames : SPEC_SAMPLE_NAMES;

  const benchCtx: BenchContext = {
    beat, phase, detail, pct, moves, gearPolicy, specMode, locks, pool, sourceParty, workingParty,
    focusSlot, focusLocked, candidateIndex, evaluated, finalistCount, accepted, isDone,
    specNames: baseSpecNames,
    requestScope: String(request?.partnerPoolScope ?? 'same'),
  };
  const bench = buildBenchModel(benchCtx);

  // Corner readouts
  let blText: string;
  if (isDone && accepted?.judged != null) {
    blText = `${fmtInt(accepted.judged)} BUILDS${accepted.finalists != null ? ` · ${fmtInt(accepted.finalists)} FINALISTS` : ''}`;
  } else if (evaluated != null) {
    blText = `EVALUATED ${fmtInt(evaluated)}${beat === 'traits' && traitPool != null ? ` · POOL ${fmtInt(traitPool)} TRAITS` : ''}`;
  } else if (isDone && accepted?.judged != null) {
    blText = `EVALUATED ${fmtInt(accepted.judged)}`;
  } else {
    blText = 'EVALUATED 0';
  }

  let brText: string;
  if (isDone && accepted?.outcome) {
    brText = accepted.outcome;
  } else {
    let focusObj = slotFocusReadout(beat, focusSlot, workingParty, sourceParty, focusLocked, moves, pool, candidateIndex, gearPolicy);
    if (beat === 'refine-gear' && bench.candidate.title) {
      // Keep the BR object identical to the refinement object actually staged on the bench.
      focusObj = `SLOT ${focusSlot + 1} · ${bench.candidate.title.toUpperCase()}`;
    }
    const phaseUpper = phase.toUpperCase();
    brText = focusObj ? `${phaseUpper} · ${focusObj}` : phaseUpper;
  }

  return {
    isDemo,
    phase,
    detail,
    pct,
    pctDisplay,
    isDone,
    beat,
    cells,
    activeIndex,
    pool,
    lanes,
    variantsReadout,
    evaluated,
    traitPool,
    finalistCount,
    focusSlot,
    focusLocked,
    candidateIndex,
    sourceParty,
    workingParty,
    displayParty,
    accepted,
    bench,
    hubCaption: HUB_CAPTIONS[beat] ?? 'SEARCHING',
    blText,
    brText,
    moves,
    gearPolicy,
    specMode,
    locks,
    request,
    variantMode: isDemo ? 'demo' : 'live',
  };
}

function liveFocusDesired(beat: BeatKind, pct: number, detail: string, phase: string): number {
  if (beat === 'roster') {
    const frac = clampNum((pct - 12) / 4, 0, 0.999);
    return Math.floor(frac * 6);
  }
  if (beat === 'pairing' || beat === 'refine-fusion') {
    return hashInt(`${detail}|${Math.round(pct)}`) % 3;
  }
  if (beat === 'gems' || beat === 'relics' || beat === 'artifacts' || beat === 'traits') {
    return hashInt(`${phase}|${detail}|${Math.round(pct)}`) % 6;
  }
  if (beat === 'order' || beat === 'refine-roster' || beat === 'refine-gear') {
    return hashInt(`${detail}|${Math.round(pct)}`) % 6;
  }
  return 0;
}

/* --------------------------------------------------------------------------
   Visual sub-components
   -------------------------------------------------------------------------- */

function Sprite({ creature, className = '', fallbackClass = '' }: { creature: CreatureInfo | null | undefined; className?: string; fallbackClass?: string }) {
  if (!creature) return <span className={`ols-sprite-missing ${fallbackClass}`} aria-hidden="true">—</span>;
  if (creature.sprite) {
    return (
      <img
        className={('ols-sprite-img ' + className).trim()}
        src={assetUrl(creature.sprite)}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span
      className={('ols-monogram ' + fallbackClass).trim()}
      style={{ '--ols-class': classTint(creature.klass) } as CSSProperties}
    >
      {creatureInitials(creature.name)}
    </span>
  );
}

function PlateWell({ plate }: { plate: BenchPlate }) {
  if (plate.kind === 'creature' && plate.creature) {
    return (
      <span className="ols-pan-well" data-plate="creature" data-creature={plate.creature.name}>
        <Sprite creature={plate.creature} />
      </span>
    );
  }
  if (plate.kind === 'relic' && plate.relic) {
    return (
      <span className="ols-pan-well is-relic" data-plate="relic" data-relic={plate.relic.name}>
        {plate.relic.icon
          ? <img className="ols-relic-img is-lg" src={assetUrl(plate.relic.icon)} alt="" draggable={false} loading="lazy" />
          : <span className="ols-glyph is-relic" aria-hidden="true">R</span>}
      </span>
    );
  }
  if (plate.kind === 'glyph') {
    return (
      <span className="ols-pan-well is-glyph" data-plate="glyph" data-tone={plate.glyphTone ?? 'neutral'}>
        <span className={`ols-glyph is-${plate.glyphTone ?? 'neutral'}`} aria-hidden="true">{plate.glyph ?? '·'}</span>
      </span>
    );
  }
  if (plate.kind === 'empty') {
    return (
      <span className="ols-pan-well is-empty" data-plate="empty">
        <span className="ols-glyph is-empty" aria-hidden="true">{plate.glyph ?? '+'}</span>
      </span>
    );
  }
  return <span className="ols-pan-well is-none" data-plate="none" aria-hidden="true" />;
}

function MiniStrip({
  party, focusIndex, beat, numbered = false, accepted = false,
}: {
  party: PartySlotView[];
  focusIndex: number;
  beat: BeatKind;
  numbered?: boolean;
  accepted?: boolean;
}) {
  return (
    <span className={`ols-mini${numbered ? ' is-numbered' : ''}${accepted ? ' is-accepted' : ''}`} data-beat={beat}>
      {Array.from({ length: 6 }, (_, i) => {
        const slot = party[i];
        const active = i === focusIndex && !accepted;
        return (
          <span key={i} className={`ols-mini-slot${active ? ' is-focus' : ''}${slot?.fusion ? ' has-partner' : ''}`} data-slot={i + 1}>
            {slot?.primary ? <Sprite creature={slot.primary} /> : <span className="ols-sprite-missing">—</span>}
            {numbered ? <i className="ols-mini-n">{i + 1}</i> : null}
            {slot?.fusion ? <i className="ols-mini-p" /> : null}
          </span>
        );
      })}
    </span>
  );
}

function BenchView({
  bench, party, focusSlot, beat, tilesState,
}: {
  bench: BenchModel;
  party: PartySlotView[];
  focusSlot: number;
  beat: BeatKind;
  tilesState: { isDone: boolean; accepted: boolean };
}) {
  const { kind, verdict, status } = bench;
  const verdictClass = `is-${verdict.toLowerCase()}`;

  if (kind === 'status') {
    return (
      <div className={`ols-bench ols-bench-status is-${kind}`} data-bench={kind} data-verdict={verdict}>
        <div className="ols-bench-body is-status">
          <div className="ols-status-card">
            <PlateWell plate={bench.candidate} />
            <span className="ols-pan-text">
              <b>{bench.candidate.title}</b>
              <em>{bench.candidate.sub}</em>
            </span>
          </div>
        </div>
        <div className="ols-bench-foot">
          <span className="ols-bench-cap">{bench.caption}</span>
        </div>
        <MiniStrip party={party} focusIndex={focusSlot} beat={beat} accepted={tilesState.accepted} />
      </div>
    );
  }

  if (kind === 'merge') {
    return (
      <div className={`ols-bench ols-bench-merge is-${kind}`} data-bench={kind} data-verdict={verdict}>
        <div className="ols-bench-top">
          <span className="ols-bench-label is-cur">{bench.curLabel}</span>
          <span className={`ols-verdict ${verdictClass}`}>
            {status ? <i className="ols-status">{status}</i> : null}{verdict}
          </span>
          <span className="ols-bench-label is-cand">{bench.candLabel}</span>
        </div>
        <div className="ols-bench-body is-merge">
          <span className="ols-merge-chips" aria-hidden="true">
            {VARIANT_DEFS.map((d, i) => <i key={d.key} className="ols-merge-chip" style={{ '--ols-i': i } as CSSProperties}>{d.initial}</i>)}
          </span>
          <span className="ols-merge-arrow" aria-hidden="true">→</span>
          <span className="ols-merge-out" aria-hidden="true">✓</span>
        </div>
        <div className="ols-bench-foot">
          <span className="ols-bench-cap">{bench.caption}</span>
        </div>
        <MiniStrip party={party} focusIndex={focusSlot} beat={beat} accepted={tilesState.accepted} />
      </div>
    );
  }

  const counted = tilesState.accepted && bench.kind === 'result';
  return (
    <div
      className={`ols-bench ols-bench-${kind} is-${kind}${counted ? ' is-accepted' : ''}`}
      data-bench={kind}
      data-verdict={verdict}
      data-status={status}
    >
      <div className="ols-bench-top">
        <span className="ols-bench-label is-cur">{bench.curLabel}</span>
        <span className={`ols-verdict ${verdictClass}`}>
          {status ? <i className="ols-status">{status}</i> : null}{verdict}
        </span>
        <span className="ols-bench-label is-cand">{bench.candLabel}</span>
      </div>
      <div
        className={`ols-bench-body is-${kind}${kind === 'press' ? ' is-press' : ''}`}
        key={`${beat}-${focusSlot}-${verdict}-${bench.current.title}-${bench.candidate.title}`}
      >
        {kind === 'press' ? <span className="ols-press-seam" aria-hidden="true" /> : null}
        <div className={`ols-pan ols-pan-cur is-${kind}`} data-side="current">
          <PlateWell plate={bench.current} />
          <span className="ols-pan-text">
            <b>{bench.current.title}</b>
            <em>{bench.current.sub}</em>
          </span>
        </div>
        <span className={`ols-causal is-${kind}`} aria-hidden="true">
          {kind === 'press' ? (
            <svg viewBox="0 0 12 16" width="10" height="14" focusable="false">
              <path d="M2 3 L9 3 L6 8 L9 13 L2 13" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          ) : kind === 'kept' || kind === 'order' ? (
            <svg viewBox="0 0 14 14" width="11" height="11" focusable="false">
              <path d="M2 7.5 L5.5 11 L12 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : kind === 'result' ? (
            <svg viewBox="0 0 14 14" width="11" height="11" focusable="false">
              <path d="M2 7.5 L5.5 11 L12 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 14 12" width="12" height="10" focusable="false">
              <path d="M1 6 H12 M8.5 2.5 L12 6 L8.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              {kind === 'swap' || kind === 'scan' ? <path d="M3.5 2.5 L0.5 6 L3.5 9.5 M3.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.65" /> : null}
            </svg>
          )}
        </span>
        <div className={`ols-pan ols-pan-cand is-${kind}`} data-side="candidate">
          <PlateWell plate={bench.candidate} />
          <span className="ols-pan-text">
            <b>{bench.candidate.title}</b>
            <em>{bench.candidate.sub}</em>
          </span>
        </div>
      </div>
      <div className="ols-bench-foot">
        <span className="ols-bench-cap">{bench.caption}</span>
      </div>
      <MiniStrip party={party} focusIndex={focusSlot} beat={beat} numbered={kind === 'order'} accepted={tilesState.accepted} />
    </div>
  );
}

/* --------------------------------------------------------------------------
   Phase ribbon (measured active bar, exact alignment)
   -------------------------------------------------------------------------- */

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface RibbonGeom {
  left: number;
  width: number;
  offset: number;
}

function PhaseRibbon({
  cells, activeIndex, phase, reduced,
}: {
  cells: RibbonCell[];
  activeIndex: number;
  phase: string;
  reduced: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const activeCellRef = useRef<HTMLSpanElement>(null);
  const [geom, setGeom] = useState<RibbonGeom | null>(null);

  const measure = useCallback(() => {
    const cell = activeCellRef.current;
    const track = trackRef.current;
    const viewport = viewportRef.current;
    if (!cell || !track) {
      setGeom((prev) => (prev == null ? prev : null));
      return;
    }
    const left = cell.offsetLeft;
    const width = cell.offsetWidth;
    let offset = 0;
    if (viewport) {
      const vw = viewport.clientWidth;
      const tw = track.scrollWidth;
      if (tw > vw + 0.5) {
        const center = left + width / 2;
        offset = Math.max(vw - tw, Math.min(0, vw / 2 - center));
      }
    }
    setGeom((prev) => (
      prev && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.offset - offset) < 0.5
        ? prev
        : { left, width, offset }
    ));
  }, []);

  const cellsKey = cells.map((c) => c.key).join('|');

  useIsoLayoutEffect(() => {
    measure();
  }, [measure, activeIndex, cellsKey, phase]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      if (trackRef.current) ro.observe(trackRef.current);
      if (viewportRef.current) ro.observe(viewportRef.current);
      if (activeCellRef.current) ro.observe(activeCellRef.current);
    }
    // Fonts loading can change label widths once.
    const fonts = (document as any).fonts;
    if (fonts?.ready?.then) {
      fonts.ready.then(() => measure()).catch(() => undefined);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [measure, activeIndex, cellsKey, phase]);

  const measured = geom != null && activeIndex >= 0;
  const trackStyle: CSSProperties = geom ? { transform: `translate3d(${geom.offset}px, 0, 0)` } : {};
  const markerStyle: CSSProperties | undefined = measured && geom
    ? { transform: `translate3d(${geom.left}px, 0, 0)`, width: `${geom.width}px` }
    : undefined;

  return (
    <div
      className={`ols-ribbon${measured ? ' is-measured' : ''}${activeIndex < 0 ? ' is-idle' : ''}${reduced ? ' is-reduced' : ''}`}
      data-active-index={activeIndex}
      data-active-phase={activeIndex >= 0 ? cells[activeIndex]?.phase : ''}
    >
      <div className="ols-ribbon-viewport" ref={viewportRef}>
        <div className="ols-ribbon-track" ref={trackRef} style={trackStyle}>
          {cells.map((cell, i) => {
            const state = activeIndex < 0 ? 'upcoming' : i < activeIndex ? 'passed' : i === activeIndex ? 'active' : 'upcoming';
            const isActive = i === activeIndex;
            return (
              <span
                key={cell.key}
                ref={isActive ? activeCellRef : null}
                className={`ols-rb-cell is-${state}${cell.gated ? ' is-gated' : ''}${cell.policy ? ` is-policy-${cell.policy}` : ''}`}
                data-phase={cell.phase}
                data-cell-index={i}
                data-state={state}
                data-gated={cell.gated ? 'true' : undefined}
                data-policy={cell.policy}
              >
                {state === 'passed' ? <i className="ols-rb-tick" aria-hidden="true">✓</i> : null}
                <span className="ols-rb-label">{isActive ? cell.phase : cell.short}</span>
              </span>
            );
          })}
          {activeIndex >= 0 ? (
            <span
              className={`ols-ribbon-marker${measured ? ' is-measured' : ''}`}
              data-ribbon-bar="true"
              data-target-index={activeIndex}
              data-target-phase={cells[activeIndex]?.phase}
              style={markerStyle}
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Party tile grid (Formation Bay / Battle Line Live 3x2)
   -------------------------------------------------------------------------- */

function PartyGrid({
  party, sourceParty, focusSlot, beat, moves, locks, phaseKey, reduced, accepted, focusLocked,
}: {
  party: PartySlotView[];
  sourceParty: PartySlotView[];
  focusSlot: number;
  beat: BeatKind;
  moves: Record<MoveId, boolean>;
  locks: any;
  phaseKey: string;
  reduced: boolean;
  accepted: boolean;
  focusLocked: boolean;
}) {
  const isRosterBeat = beat === 'roster' && moves.roster;
  const seatClassFor = (i: number): string => {
    if (accepted) return '';
    if (beat === 'pairing' && moves.fusions && !hasLock(locks, ['fusion'], i)) return 'is-seating-partner';
    if (beat === 'traits' && moves.traits) return 'is-seating-trait';
    if (beat === 'gems' && moves.gems) return 'is-seating-gems';
    if (beat === 'artifacts' && moves.artifacts) return 'is-seating-artifact';
    if (beat === 'relics' && moves.relics) return 'is-seating-relic';
    return '';
  };
  const tileLocked = (i: number): boolean => hasLock(locks, lockKeysForBeat(beat), i);
  const refineBeat = beat === 'refine-roster' || beat === 'refine-gear' || beat === 'refine-fusion';

  return (
    <div
      className={[
        'ols-party',
        reduced ? 'is-reduced' : '',
        isRosterBeat ? 'is-swapping-party' : '',
        refineBeat ? 'is-refining' : '',
        beat === 'order' && moves.order && !accepted ? 'is-order-scan' : '',
        accepted ? 'is-accepted' : '',
      ].filter(Boolean).join(' ')}
      data-beat={beat}
    >
      {Array.from({ length: 6 }, (_, i) => {
        const slot = party[i] ?? makeSlotView();
        const src = sourceParty[i] ?? makeSlotView();
        const isFocus = i === focusSlot && !accepted;
        const locked = tileLocked(i);
        const classFor = seatClassFor(i);
        const showRosterOverlay = isRosterBeat && !accepted && !locked && moves.roster && slot.primary && src.primary && slot.primary.id !== src.primary.id;
        const basePrimary = showRosterOverlay ? src.primary : slot.primary;
        const outgoing = showRosterOverlay;
        const sameConfirm = isRosterBeat && !accepted && !locked && moves.roster && slot.primary && src.primary && slot.primary.id === src.primary.id;
        const delay = `${(i % 3) * 45 + Math.floor(i / 3) * 90}ms`;
        const tileClasses = [
          'ols-tile',
          isFocus ? 'is-focus' : '',
          locked ? 'is-locked' : '',
          classFor,
          outgoing ? 'is-swapping' : '',
          sameConfirm ? 'is-confirm' : '',
          accepted ? 'is-accepted' : '',
        ].filter(Boolean).join(' ');
        return (
          <div
            key={i}
            className={tileClasses}
            data-slot={i + 1}
            data-rank={i < 3 ? '1' : '2'}
            data-has-partner={slot.fusion ? 'true' : undefined}
            data-has-artifact={slot.artifact ? 'true' : undefined}
            data-gem-count={slot.gems.length}
            data-has-relic={slot.relic ? 'true' : undefined}
            data-has-trait={slot.artifactTrait ? 'true' : undefined}
            data-probe={Object.keys(slot.probe).length > 0 ? 'true' : undefined}
            data-locked={locked ? 'true' : undefined}
            style={{ '--ols-i': i, '--ols-delay': delay } as CSSProperties}
          >
            <span className="ols-tile-num">{i + 1}</span>
            <span className={`ols-tile-sprite${outgoing ? ' is-outgoing' : ''}${sameConfirm ? ' is-confirm-in' : ''}`}>
              <Sprite creature={basePrimary} />
            </span>
            {outgoing && slot.primary ? (
              <span className="ols-tile-incoming" data-incoming="true">
                <Sprite creature={slot.primary} />
              </span>
            ) : null}
            {slot.fusion ? (
              <span className="ols-tile-partner" data-partner={slot.fusion.name}>
                <Sprite creature={slot.fusion} />
                <b className="ols-plus" aria-hidden="true">+</b>
              </span>
            ) : null}
            {slot.relic ? (
              <span className="ols-tile-relic" data-relic={slot.relic.name}>
                {slot.relic.icon ? (
                  <img className="ols-relic-img" src={assetUrl(slot.relic.icon)} alt="" draggable={false} loading="lazy" />
                ) : (
                  <i className="ols-relic-letter">R</i>
                )}
              </span>
            ) : null}
            <span className="ols-tile-strip">
              <i className={`ols-cell ols-cell-a${slot.artifact ? ' is-on' : ''}`} data-cell="artifact">
                {slot.artifact ? artifactAbbr(slot.artifact.typeName) : 'A'}
              </i>
              {[0, 1, 2].map((g) => (
                <i
                  key={g}
                  className={`ols-cell ols-cell-g${g < slot.gems.length ? ' is-on' : ''}`}
                  data-cell="gem"
                  data-gem={g + 1}
                  style={{ '--ols-g': g } as CSSProperties}
                />
              ))}
              <i className={`ols-cell ols-cell-t${slot.artifactTrait ? ' is-on' : ''}`} data-cell="trait">T</i>
              <i className={`ols-cell ols-cell-n${slot.nether.length > 0 ? ' is-on' : ''}`} data-cell="nether">N</i>
            </span>
          </div>
        );
      })}
      {refineBeat && !reduced ? <span className="ols-scan" key={`scan-${phaseKey}`} aria-hidden="true" /> : null}
      {focusLocked && !accepted ? <span className="ols-lock-tag" aria-hidden="true">LOCKED</span> : null}
    </div>
  );
}

/* --------------------------------------------------------------------------
   Causal artwork (rings, socket matrix, constellation link lines)
   -------------------------------------------------------------------------- */

function Hub({
  pct, pctDisplay, caption,
}: {
  pct: number;
  pctDisplay: number;
  caption: string;
}) {
  const segments = segmentsForPct(pct);
  const litTicks = Math.floor((clampNum(pct, 0, 100) / 100) * 12);
  return (
    <div className="ols-hub" data-pct={pctDisplay}>
      <svg className="ols-hub-ring" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle className="ols-ring-bg" cx="32" cy="32" r="29" />
        <circle
          className="ols-ring-arc"
          cx="32"
          cy="32"
          r="29"
          pathLength={100}
          strokeDasharray={`${clampNum(pct, 0, 100)} 100`}
          transform="rotate(-90 32 32)"
        />
        <circle className="ols-ring-inner" cx="32" cy="32" r="23.5" />
        <g className="ols-ring-ticks">
          {Array.from({ length: 12 }, (_, i) => (
            <line
              key={i}
              className={`ols-ring-tick${i < litTicks ? ' is-lit' : ''}`}
              x1="32"
              y1="4.5"
              x2="32"
              y2="7"
              transform={`rotate(${i * 30} 32 32)`}
            />
          ))}
        </g>
      </svg>
      <span className="ols-hub-pct">{pctDisplay}<small>%</small></span>
      <span className="ols-segs" data-segments="8" aria-hidden="true">
        {segments.map((fill, i) => (
          <i
            key={i}
            className={`ols-seg${fill >= 1 ? ' is-full' : fill > 0 ? ' is-part' : ''}`}
            data-seg={i + 1}
            data-fill={Math.round(fill * 100)}
          >
            <b style={{ width: `${Math.round(fill * 1000) / 10}%` }} />
          </i>
        ))}
      </span>
      <span className="ols-hub-cap">{caption}</span>
    </div>
  );
}

function CausalArt({
  activeIndex, party, focusSlot, beat, phaseKey, reduced, cells,
}: {
  activeIndex: number;
  party: PartySlotView[];
  focusSlot: number;
  beat: BeatKind;
  phaseKey: string;
  reduced: boolean;
  cells: RibbonCell[];
}) {
  // Socket matrix: 6 slots x 4 socket types [artifact, gem, trait, relic], lit from the real party state.
  const rows: ('artifact' | 'gem' | 'trait' | 'relic')[] = ['artifact', 'gem', 'trait', 'relic'];
  const focusCol = focusSlot;
  const linked = beat !== 'queued' && beat !== 'done' && beat !== 'merging';
  const tileX = [19, 59, 99];
  const tileY = [18, 57];
  const fx = tileX[focusSlot % 3];
  const fy = tileY[focusSlot < 3 ? 0 : 1];
  // Bay viewBox is 414 x 77; party 0..118, hub 122..182 (center 152), bench 186..414 (center 300)
  const hubX = 152;
  const hubY = 38.5;
  const benchX = 300;
  // Budget: at most two concurrent FX families per beat. Link lines stay static;
  // insert beats pair the socket seat wave with the socket matrix wave, press beats
  // pair the clamp jaws with partner docks, and refine beats sweep one scanline.
  return (
    <>
      <div className={`ols-matrix${beat === 'gems' || beat === 'artifacts' || beat === 'relics' || beat === 'traits' ? ' is-seating' : ''}`} aria-hidden="true">
        {rows.map((row, r) => (
          <span className="ols-matrix-row" key={row} data-row={row}>
            {Array.from({ length: 6 }, (_, i) => {
              const slot = party[i];
              const on = row === 'artifact' ? !!slot?.artifact
                : row === 'gem' ? (slot?.gems.length ?? 0) > 0
                  : row === 'trait' ? !!(slot?.artifactTrait || (slot?.nether.length ?? 0) > 0)
                    : !!slot?.relic;
              return (
                <i
                  key={i}
                  className={`ols-matrix-cell${on ? ' is-on' : ''}${i === focusCol && on ? ' is-focus' : ''}`}
                  data-on={on ? 'true' : undefined}
                  data-row-index={r}
                  style={{ '--ols-i': i } as CSSProperties}
                />
              );
            })}
          </span>
        ))}
      </div>
      <svg
        className={`ols-links${linked ? '' : ' is-idle'}`}
        viewBox="0 0 414 77"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
        key={`links-${phaseKey}`}
      >
        {linked ? (
          <>
            <path className="ols-link-base" d={`M ${fx} ${fy} L ${hubX - 12} ${hubY} L ${hubX + 12} ${hubY} L ${benchX - 8} ${hubY}`} />
            <path className="ols-link-dash" d={`M ${fx} ${fy} L ${hubX - 12} ${hubY} L ${hubX + 12} ${hubY} L ${benchX - 8} ${hubY}`} />
            <circle className="ols-link-node" cx={fx} cy={fy} r="2.4" />
            <circle className="ols-link-node is-hub" cx={hubX} cy={hubY} r="2.2" />
            <circle className="ols-link-node is-bench" cx={benchX - 8} cy={hubY} r="2.2" />
          </>
        ) : null}
        {(beat === 'ranking' || beat === 'enriching' || beat === 'merging') && !reduced ? (
          <g className="ols-constellation">
            {tileX.flatMap((x, cx) => tileY.map((y, ry) => {
              const idx = ry * 3 + cx;
              return (
                <g key={`c-${cx}-${ry}`}>
                  <path className="ols-link-base" d={`M ${x} ${y} L ${hubX} ${hubY}`} />
                  <circle className="ols-link-node" cx={x} cy={y} r="1.8" style={{ animationDelay: `${idx * 60}ms` } as CSSProperties} />
                </g>
              );
            }))}
          </g>
        ) : null}
        <title>{`Active phase ${cells[activeIndex]?.phase ?? 'idle'} linked to slot ${focusSlot + 1} and operation bench`}</title>
      </svg>
    </>
  );
}

/* --------------------------------------------------------------------------
   Hooks (reduced motion, pause offscreen/hidden, demo clock)
   -------------------------------------------------------------------------- */

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(!!mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(apply);
      return () => mq.removeListener(apply);
    }
    return undefined;
  }, []);
  return reduced;
}

function useStagePaused(ref: RefObject<HTMLDivElement | null>): boolean {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const el = ref.current;
    let hidden = document.hidden;
    let inView = true;
    const apply = () => setPaused(hidden || !inView);
    const onVisibility = () => {
      hidden = document.hidden;
      apply();
    };
    document.addEventListener('visibilitychange', onVisibility);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && el) {
      io = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (entry) {
          inView = entry.isIntersecting;
          apply();
        }
      }, { threshold: 0.01 });
      io.observe(el);
    }
    apply();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
    };
  }, [ref]);
  return paused;
}

function useDemoClock(
  active: boolean,
  stop: boolean,
  fixedMs: number | undefined,
): { ms: number; replay: () => void } {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!active || stop || fixedMs != null) return undefined;
    const step = 130;
    const id = window.setInterval(() => {
      setMs((prev) => (prev + step) % DEMO_LOOP_MS);
    }, step);
    return () => window.clearInterval(id);
  }, [active, stop, fixedMs]);
  const replay = useCallback(() => setMs(0), []);
  if (fixedMs != null) {
    const safe = Number.isFinite(fixedMs) ? fixedMs : 0;
    return { ms: ((safe % DEMO_LOOP_MS) + DEMO_LOOP_MS) % DEMO_LOOP_MS, replay };
  }
  return { ms, replay };
}

/* --------------------------------------------------------------------------
   Main component
   -------------------------------------------------------------------------- */

export function OptimizeLiveStage(props: OptimizeLiveStageProps) {
  const {
    pct, phase, detail, build, request, result, variants, running, data, poolLabel,
    demo, demoAtMs, reducedMotion, className = '',
  } = props;

  // Accept either the bare request/result or a job-like wrapper ({ request, result }).
  const requestInput = request?.request && !request.moves && !request.build ? request.request : request;
  const resultInput = result?.best ? result : (result?.result ?? result);

  const rootRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const reduced = reducedMotion ?? prefersReduced;
  const offscreenPaused = useStagePaused(rootRef);

  // Playback controls: Pause holds the displayed frame; Prev/Next step the phase
  // pipeline (never landing on Done unless the run is actually Done); Replay restarts
  // the showcase loop or returns a live stage to following real optimizer progress.
  const [heldByUser, setHeldByUser] = useState(false);
  const [manualIndex, setManualIndex] = useState<number | null>(null);
  const [frozen, setFrozen] = useState<{ phase: string; pct: number | undefined; detail: string | undefined } | null>(null);

  const realPhase = String(phase ?? '').trim();
  const isDemoBase = demo === true || !realPhase;
  const manualActive = manualIndex != null;
  const held = heldByUser || manualActive;
  const animPaused = offscreenPaused || held;
  const demoClock = useDemoClock(isDemoBase, offscreenPaused || reduced || held, demoAtMs);
  const isDemoDone = isDemoBase && reduced && demoAtMs == null && !manualActive;
  const demoFrame = isDemoBase ? demoFrameAt(isDemoDone ? DEMO_DONE_AT : demoClock.ms) : null;

  // Cache pool counts parsed from earlier progress details (details drop them later).
  const poolCacheRef = useRef<{ eligible: number | null; statted: number | null }>({ eligible: null, statted: null });
  const dataIdx = useMemoDataIndex(data);
  const baseArgs = {
    isDemo: isDemoBase,
    demoFrame,
    pctProp: pct,
    phaseProp: phase,
    detailProp: detail,
    buildProp: build,
    requestProp: requestInput,
    resultProp: resultInput,
    variantsProp: variants,
    runningProp: running,
    dataIdx,
    poolLabelProp: poolLabel,
    cachedPool: poolCacheRef.current,
  };
  const baseModel = deriveStageModel(baseArgs);
  const cells = baseModel.cells;
  const realDone = baseModel.isDone;
  const doneCellIndex = cells.findIndex((c) => c.phase === 'Done');
  // Done gating: stepping never lands on Done unless the real run is actually Done.
  const maxStepIndex = realDone
    ? Math.max(0, cells.length - 1)
    : (doneCellIndex >= 0 ? Math.max(0, doneCellIndex - 1) : Math.max(0, cells.length - 1));
  const stepIndex = manualActive ? clampInt(manualIndex as number, 0, maxStepIndex) : null;
  const frozenActive = !isDemoBase && !manualActive && heldByUser && frozen != null;

  let model = baseModel;
  if (stepIndex != null) {
    const cell = cells[stepIndex] ?? cells[0];
    const stepPct = maxStepIndex > 0 ? Math.round((stepIndex / maxStepIndex) * (realDone ? 100 : 96)) : 0;
    const stepIsDone = cell?.phase === 'Done';
    model = deriveStageModel({
      ...baseArgs,
      isDemo: false,
      demoFrame: null,
      pctProp: stepPct,
      phaseProp: cell?.phase ?? baseModel.phase,
      detailProp: '',
      variantsProp: variants,
      resultProp: stepIsDone ? (isDemoBase ? DEMO_RESULT : (realDone ? resultInput : undefined)) : undefined,
      runningProp: false,
      cachedPool: poolCacheRef.current,
    });
  } else if (frozenActive && frozen) {
    model = deriveStageModel({
      ...baseArgs,
      isDemo: false,
      demoFrame: null,
      pctProp: frozen.pct,
      phaseProp: frozen.phase,
      detailProp: frozen.detail,
      runningProp: running,
      cachedPool: poolCacheRef.current,
    });
  }
  if (model.pool.detailEligible != null) poolCacheRef.current.eligible = model.pool.detailEligible;
  if (model.pool.detailStatted != null) poolCacheRef.current.statted = model.pool.detailStatted;

  // Step from the frame currently on screen (frozen / manual), not the advancing live props.
  const stepBaseIndex = stepIndex ?? (model.activeIndex >= 0 ? clampInt(model.activeIndex, 0, maxStepIndex) : 0);
  const paused = animPaused;
  const togglePause = () => {
    if (held) {
      setHeldByUser(false);
      setManualIndex(null);
      setFrozen(null);
      return;
    }
    if (!isDemoBase) {
      setFrozen({
        phase: realPhase,
        pct: typeof pct === 'number' && Number.isFinite(pct) ? pct : undefined,
        detail,
      });
    }
    setHeldByUser(true);
  };
  const stepPhase = (delta: number) => {
    const next = clampInt(stepBaseIndex + delta, 0, maxStepIndex);
    setManualIndex(next);
    setHeldByUser(false);
    setFrozen(null);
  };
  const replayStage = () => {
    setManualIndex(null);
    setHeldByUser(false);
    setFrozen(null);
    if (isDemoBase) demoClock.replay();
  };

  const activeCell = model.activeIndex >= 0 ? model.cells[model.activeIndex] : null;
  const phaseKey = `${model.activeIndex}:${model.phase}`;
  const phaseLabel = (activeCell?.phase ?? model.phase).toUpperCase();
  const hasAcceptedParty = !!(model.isDone && model.accepted?.party);
  const tileParty = model.displayParty;
  const tileSourceParty = model.sourceParty;
  const showResultOutcome = !!(model.isDone && model.accepted?.outcome);

  const rootStyle = {
    '--ols-pct': `${model.pct}%`,
  } as CSSProperties;

  const classes = [
    'ols',
    `ols-beat-${model.beat}`,
    model.isDone ? 'is-done' : '',
    model.isDone && model.accepted ? 'is-accepted' : '',
    isDemoBase ? 'is-demo' : 'is-live',
    model.bench.kind === 'press' ? 'is-fusing' : '',
    reduced ? 'is-reduced' : '',
    paused ? 'is-paused' : '',
    held ? 'is-held' : '',
    !model.isDone && model.bench.status ? 'is-probing' : '',
    className,
  ].filter(Boolean).join(' ');

  const pool = model.pool;
  const poolText = [
    pool.label.toUpperCase(),
    pool.eligible != null ? `${fmtInt(pool.eligible)} ELIGIBLE` : '',
    pool.statted != null ? `${fmtInt(pool.statted)} STATTED` : '',
  ].filter(Boolean).join(' · ');

  const controlState = stepIndex != null
    ? `Step ${stepIndex + 1}/${maxStepIndex + 1} · ${cells[stepIndex]?.phase ?? model.phase}`
    : held
      ? `Paused · ${model.phase}`
      : reduced
        ? 'Reduced motion · static'
        : model.isDone
          ? (model.accepted ? 'Done · accepted result' : 'Done')
          : isDemoBase
            ? 'Showcase replay'
            : 'Following live';

  return (
    <div className="ols-shell">
      <div
        ref={rootRef}
        className={classes}
        style={rootStyle}
        aria-hidden="true"
        data-ols="live-stage"
        data-phase={model.phase}
        data-beat={model.beat}
        data-active-index={model.activeIndex}
        data-pct={model.pctDisplay}
        data-mode={model.variantMode}
        data-pool-burning={pool.isBurning ? 'true' : 'false'}
        data-pool-label={pool.label}
        data-verdict={model.bench.verdict}
        data-bench={model.bench.kind}
        data-focus-slot={model.focusSlot + 1}
        data-evaluated={model.evaluated ?? ''}
        data-reduced={reduced ? 'true' : undefined}
        data-paused={paused ? 'true' : undefined}
        data-held={held ? 'true' : undefined}
        data-accepted={model.isDone && model.accepted ? 'true' : undefined}
        data-running={model.isDone || model.phase === 'Queued' ? 'false' : (running === false ? 'false' : 'true')}
      >
        {/* Top rail: pool (left) · variants (right) — data readouts only */}
        <div className="ols-rail ols-rail-top">
          <span className={`ols-pool${pool.isBurning ? ' is-burning' : ''}`} data-pool={pool.isBurning ? 'burning' : 'other'}>
            {pool.isBurning ? (
              <img
                className="ols-pool-icon"
                src={assetUrl(BURNING_STATUS_ICON)}
                alt=""
                draggable={false}
                data-icon="burning"
              />
            ) : null}
            <span className="ols-pool-text">{poolText}</span>
          </span>
          <span className="ols-variants" data-variants-readout={model.variantsReadout}>
            <span className="ols-variants-text">{model.variantsReadout}</span>
            <span className="ols-vpins">
              {model.lanes.map((lane) => (
                <i
                  key={lane.key}
                  className={`ols-vpin is-${lane.state}${lane.lead ? ' is-lead' : ''}`}
                  data-variant={lane.key}
                  data-state={lane.state}
                  data-lead={lane.lead ? 'true' : undefined}
                >
                  {lane.initial}
                </i>
              ))}
            </span>
          </span>
        </div>

        {/* Phase Pipeline ribbon (verbatim phases; active cell + measured bar) */}
        <PhaseRibbon cells={model.cells} activeIndex={model.activeIndex} phase={model.phase} reduced={reduced} />

        {/* Four real variant lanes (B/F/R/G) */}
        <div className="ols-lanes" data-lanes="4">
          {model.lanes.map((lane) => (
            <span
              key={lane.key}
              className={`ols-lane is-${lane.state}${lane.lead ? ' is-lead' : ''}`}
              data-variant={lane.key}
              data-state={lane.state}
              data-phase={lane.phase}
              data-pct={Math.round(lane.pct)}
              data-done={lane.done ? 'true' : undefined}
            >
              <i className="ols-lane-key">{lane.initial}</i>
              <span className="ols-lane-track">
                <span className="ols-lane-fill" style={{ width: `${clampNum(lane.pct, 0, 100)}%` }} />
                <span className="ols-lane-pin" style={{ left: `${clampNum(lane.pct, 0, 100)}%` }} />
              </span>
              <span className="ols-lane-label">{shortLabelForPhase(lane.phase) || (lane.state === 'pending' ? 'queued' : '')}</span>
            </span>
          ))}
        </div>

        {/* Operation bay */}
        <div className="ols-bay" data-beat={model.beat}>
          <CausalArt
            activeIndex={model.activeIndex}
            party={model.isDone && model.accepted?.party ? model.accepted.party : model.workingParty}
            focusSlot={model.focusSlot}
            beat={model.beat}
            phaseKey={phaseKey}
            reduced={reduced}
            cells={model.cells}
          />

          <PartyGrid
            party={tileParty}
            sourceParty={tileSourceParty}
            focusSlot={model.focusSlot}
            beat={model.beat}
            moves={model.moves}
            locks={model.locks}
            phaseKey={phaseKey}
            reduced={reduced}
            accepted={hasAcceptedParty}
            focusLocked={model.focusLocked}
          />

          <Hub pct={model.pct} pctDisplay={model.pctDisplay} caption={model.hubCaption} />

          <BenchView
            bench={model.bench}
            party={model.isDone && model.accepted?.party ? model.accepted.party : model.workingParty}
            focusSlot={model.focusSlot}
            beat={model.beat}
            tilesState={{ isDone: model.isDone, accepted: hasAcceptedParty }}
          />
        </div>

        {/* Bottom rail: evaluated (left) · active phase + object / real outcome on Done (right) */}
        <div className="ols-rail ols-rail-bottom">
          <span className="ols-evaluated" data-evaluated-text={model.blText}>{model.blText}</span>
          <span className={`ols-focus${showResultOutcome ? ' is-outcome' : ''}`} data-outcome={showResultOutcome ? 'true' : undefined}>
            {model.brText}
          </span>
        </div>

        {/* Screen-reader-only live summary: the visible parent already provides accessible copy,
            this keeps the hidden stage's current state inspectable for tests/devtools. */}
        <span className="ols-sr" data-phase-label={phaseLabel} data-state={model.variantMode} />
      </div>

      {/* Accessible playback controls live OUTSIDE the aria-hidden decorative stage. */}
      <div className="ols-controls" role="group" aria-label="Live stage playback controls">
        <span className="ols-controls-state">{controlState}</span>
        <div className="ols-controls-btns">
          <button
            type="button"
            className={`ols-ctrl-btn${held ? ' is-on' : ''}`}
            aria-label={held ? 'Resume stage animation' : 'Pause stage animation'}
            aria-pressed={held}
            onClick={togglePause}
          >
            {held ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
            <span>{held ? 'Resume' : 'Pause'}</span>
          </button>
          <button
            type="button"
            className="ols-ctrl-btn"
            aria-label="Previous phase"
            onClick={() => stepPhase(-1)}
            disabled={maxStepIndex <= 0}
          >
            <SkipBack size={13} aria-hidden="true" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            className="ols-ctrl-btn"
            aria-label="Next phase"
            onClick={() => stepPhase(1)}
            disabled={maxStepIndex <= 0}
          >
            <SkipForward size={13} aria-hidden="true" />
            <span>Next</span>
          </button>
          <button
            type="button"
            className="ols-ctrl-btn"
            aria-label={isDemoBase ? 'Replay stage animation' : 'Replay stage — follow live progress'}
            onClick={replayStage}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Replay</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function useMemoDataIndex(data: any): DataIdx {
  const ref = useRef<{ data: any; idx: DataIdx } | null>(null);
  if (!ref.current || ref.current.data !== data) {
    ref.current = { data, idx: indexAppData(data) };
  }
  return ref.current.idx;
}

export default OptimizeLiveStage;
