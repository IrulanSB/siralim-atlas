/**
 * Shared lexical helpers for the effect parser: text normalization that keeps
 * original-span offsets, status/stat/class/target recognition, number/tier
 * extraction and clause splitting.
 */

import { SPELL_TIERS, STAT_KEYS, type SpellTier } from './assumptions';
import type { DamageKind, StatKey } from './types';
import { SIM_CONSTANTS } from './assumptions';
import {
  STATUS_LIST,
  normalizeStatusId,
  getStatusDefinition,
  type StatusId,
} from './statusRegistry';
import type {
  CoverageTier,
  EffectCondition,
  ScalingAmount,
  ScalingBasis,
  TargetSelector,
} from './ir';

// ---------------------------------------------------------------------------
// Text normalization with source index mapping
// ---------------------------------------------------------------------------

export interface NormalizedText {
  /** Collapsed/normalized text used for matching. */
  text: string;
  /** map[i] = index in the original raw string for normalized char i. */
  map: number[];
}

/**
 * Collapse whitespace and insert a space at glued lower->Upper word boundaries
 * (e.g. "castsLightning") while retaining a map back to original indices so
 * clause spans and clause text stay verbatim.
 */
export function normalizeWithMap(raw: string): NormalizedText {
  let text = '';
  const map: number[] = [];
  const isSpace = (ch: string) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\u00a0';
  const isLower = (ch: string) => ch >= 'a' && ch <= 'z';
  const isUpper = (ch: string) => ch >= 'A' && ch <= 'Z';

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (isSpace(ch)) {
      // collapse runs to a single space mapped at the run start
      if (text.length > 0 && text[text.length - 1] !== ' ') {
        text += ' ';
        map.push(i);
      }
      while (i + 1 < raw.length && isSpace(raw[i + 1])) i += 1;
      continue;
    }
    // Insert a space at glued camel-case boundaries such as "castsLightning".
    if (
      isUpper(ch) &&
      text.length > 0 &&
      isLower(text[text.length - 1]) &&
      i + 1 < raw.length &&
      isLower(raw[i + 1])
    ) {
      text += ' ';
      map.push(i);
    }
    text += ch;
    map.push(i);
  }
  // trim normalized leading/trailing spaces (map stays aligned)
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === ' ') start += 1;
  while (end > start && text[end - 1] === ' ') end -= 1;
  return {
    text: text.slice(start, end),
    map: map.slice(start, end),
  };
}

export interface TextSlice {
  text: string;
  start: number;
  end: number;
  /** Character offsets in the normalized string (for further parsing). */
  normStart?: number;
  normEnd?: number;
}

/** Trim a normalized slice to non-space bounds and convert to raw offsets + verbatim text. */
export function rawSpanFor(
  raw: string,
  norm: NormalizedText,
  normStart: number,
  normEnd: number,
): TextSlice {
  let s = normStart;
  let e = normEnd;
  const t = norm.text;
  while (s < e && t[s] === ' ') s += 1;
  while (e > s && t[e - 1] === ' ') e -= 1;
  if (s >= e) return { text: '', start: 0, end: 0, normStart: s, normEnd: e };
  const rawStart = norm.map[s] ?? 0;
  const rawEnd = (norm.map[e - 1] ?? raw.length - 1) + 1;
  return {
    text: raw.slice(rawStart, rawEnd),
    start: rawStart,
    end: rawEnd,
    normStart: s,
    normEnd: e,
  };
}

/** Split normalized text into sentence/semicolon clause slices, preserving raw spans. */
export function splitClauseSlices(raw: string): Array<TextSlice & { normText: string }> {
  const norm = normalizeWithMap(raw);
  const t = norm.text;
  const out: Array<TextSlice & { normText: string }> = [];
  let start = 0;
  const push = (end: number, includeEnd: boolean) => {
    const slice = rawSpanFor(raw, norm, start, includeEnd ? end + 1 : end);
    if (slice.text) {
      out.push({
        ...slice,
        normText: t.slice(slice.normStart!, slice.normEnd!),
      });
    }
  };
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (ch === ';') {
      push(i, true);
      start = i + 1;
      continue;
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      const next = t[i + 1];
      if (next === undefined || next === ' ') {
        // Do not split decimal numbers (e.g. 1.5%).
        const prev = t[i - 1] ?? '';
        const nextNext = t[i + 1] === ' ' ? t[i + 2] : next;
        if (ch === '.' && /\d/.test(prev) && /\d/.test(nextNext ?? '')) continue;
        // Skip common abbreviation dots (e.g., i.e., vs., Mr., St.).
        const before = t.slice(Math.max(0, i - 3), i).toLowerCase();
        if (ch === '.' && (before.endsWith('e.g') || before.endsWith('i.e') || before.endsWith(' vs'))) {
          continue;
        }
        push(i, true);
        start = i + 1;
      }
    }
  }
  if (start < t.length) push(t.length, false);
  return out;
}

// ---------------------------------------------------------------------------
// Status recognition (ALL 38 registry statuses, no filtering)
// ---------------------------------------------------------------------------

const STATUS_SYNONYMS = [
  'Blinded',
  'Bleed',
  'Burn',
  'Burns',
  'Freeze',
  'Fear',
  'Silence',
  'Scorn',
  'Sleep',
  'Snare',
  'Ward',
  'Confuse',
  'Disarm',
  'Protect',
  'Shell',
  'Splash',
  'Taunt',
];

const STATUS_WORD_TOKENS: Array<{ pattern: string; id: StatusId }> = (() => {
  const tokens: Array<{ pattern: string; id: StatusId }> = [];
  const seen = new Set<string>();
  for (const def of STATUS_LIST) {
    const add = (word: string) => {
      const key = word.toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      tokens.push({ pattern: word, id: def.id });
    };
    add(def.id);
    add(def.name);
    add(`${def.id}s`);
  }
  for (const syn of STATUS_SYNONYMS) {
    const id = normalizeStatusId(syn);
    if (id) {
      const key = syn.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        tokens.push({ pattern: syn, id });
      }
    }
  }
  return tokens.sort((a, b) => b.pattern.length - a.pattern.length);
})();

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const STATUS_WORD_RE = new RegExp(
  `\\b(${STATUS_WORD_TOKENS.map((x) => escapeRe(x.pattern)).join('|')})\\b`,
  'gi',
);

/** Regex source (no anchors) matching any status name/alias, longest first. */
export const STATUS_WORD_PATTERN = `(?:${STATUS_WORD_TOKENS.map((x) => escapeRe(x.pattern)).join('|')})`;

/** Match a list of one or more statuses separated by commas/and/or. */
export const STATUS_LIST_PATTERN = `${STATUS_WORD_PATTERN}(?:\\s*(?:,\\s*(?:and\\s+|or\\s+)?|and\\s+|or\\s+)?${STATUS_WORD_PATTERN})*`;

const STATUS_CANON = new Map(STATUS_WORD_TOKENS.map((x) => [x.pattern.toLowerCase(), x.id]));

/** Extract every status mentioned in text, in textual order, deduped. All 38 statuses supported. */
export function extractStatuses(text: string): StatusId[] {
  const out: StatusId[] = [];
  STATUS_WORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = STATUS_WORD_RE.exec(text)) !== null) {
    const id = normalizeStatusId(m[1]) ?? STATUS_CANON.get(m[1].toLowerCase()) ?? null;
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

export function findStatusMention(text: string, word: string): StatusId | null {
  const m = new RegExp(`\\b${escapeRe(word)}\\b`, 'i').exec(text);
  if (!m) return null;
  return normalizeStatusId(m[0]) ?? STATUS_CANON.get(m[0].toLowerCase()) ?? null;
}

// ---------------------------------------------------------------------------
// Stats / classes / races / targets
// ---------------------------------------------------------------------------

export const STAT_WORDS: Record<string, StatKey> = {
  health: 'health',
  'maximum health': 'health',
  'max health': 'health',
  'max hp': 'health',
  hp: 'health',
  attack: 'attack',
  intelligence: 'intelligence',
  defense: 'defense',
  speed: 'speed',
};

const STAT_PATTERN = '(?:maximum\\s+health|max\\s+health|max\\s+hp|health|attack|intelligence|defense|speed)';

/** Extract stat keys mentioned in text (including plural/coordinated lists). */
export function extractStats(text: string): StatKey[] {
  const out: StatKey[] = [];
  const re = new RegExp(`\\b(${STAT_PATTERN})\\b`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const key = m[1].toLowerCase().replace(/\s+/g, ' ');
    const stat = STAT_WORDS[key];
    if (stat && !out.includes(stat)) out.push(stat);
  }
  return out;
}

export const STAT_LIST_PATTERN =
  '(?:health|maximum\\s+health|attack|intelligence|defense|speed)(?:\\s*(?:,\\s*(?:and\\s+)?|and\\s+|\\/)\\s*(?:health|attack|intelligence|defense|speed))*';

export const CLASS_NAMES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;
export type ClassName = (typeof CLASS_NAMES)[number];
const CLASS_RE = /\b(Chaos|Death|Life|Nature|Sorcery)\b/g;

export function extractClass(text: string): ClassName | null {
  const m = CLASS_RE.exec(text);
  CLASS_RE.lastIndex = 0;
  return m ? (m[1] as ClassName) : null;
}

export function extractClasses(text: string): ClassName[] {
  const out: ClassName[] = [];
  CLASS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLASS_RE.exec(text)) !== null) {
    const k = m[1] as ClassName;
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

export function isClassWord(word: string): boolean {
  return (CLASS_NAMES as readonly string[]).includes(word);
}

export function tierFromWord(word: string): SpellTier {
  const key = word.toLowerCase();
  return SPELL_TIERS.find((t) => t.key === key) ?? SPELL_TIERS[0];
}

export const QUALITATIVE_AMOUNT_RE =
  /\b(small|moderate|large|massive|devastating|tiny|huge|significant)\b/i;

/** Normalize "a/an" etc. plus amount words. */
export function numberFromWord(word: string | undefined | null): number | null {
  if (!word) return null;
  const w = word.toLowerCase().trim();
  const digits = /^(\d+(?:\.\d+)?)$/.exec(w);
  if (digits) return Number(digits[1]);
  const words: Record<string, number> = {
    a: 1, an: 1, one: 1, once: 1, two: 2, twice: 2, three: 3, thrice: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  };
  return words[w] ?? null;
}

export function parsePercent(value: string | undefined | null): number | null {
  if (!value) return null;
  const m = /(-?\d+(?:\.\d+)?)\s*%/.exec(value);
  return m ? Number(m[1]) / 100 : null;
}

export function parseNumberToken(text: string): number | null {
  const m = /(-?\d+(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------
// Target inference
// ---------------------------------------------------------------------------

export interface TargetHints {
  text: string;
  /** Curated data targets tags (lowercase). */
  tagTargets?: string[];
  /** True for spell clauses (default target = spellTarget rather than primaryTarget). */
  spell?: boolean;
  /** True when the target is the owner of the effect source. */
  selfSubject?: boolean;
}

function base(kind: TargetSelector['kind'], extra: Partial<TargetSelector> = {}): TargetSelector {
  return { kind, ...extra } as TargetSelector;
}

export function targetFromPhrase(phrase: string, hints: TargetHints = { text: '' }): TargetSelector | null {
  const p = phrase.toLowerCase().trim();
  if (!p) return null;
  const selfWord = /\b(this creature|itself|himself|herself|the bearer|bearer|caster|source creature|the user)\b/;
  if (/\b(your creatures|your party|all allies|allies|your other creatures|other allies|adjacent allies)\b/.test(p)) {
    if (/adjacent allies/.test(p)) return base('adjacentAllies', { of: 'self' });
    if (/other creatures|other allies/.test(p)) return base('allAllies', { excludeSelf: true });
    return base('allAllies');
  }
  if (/\b(random ally|a random ally|one random ally)\b/.test(p)) return base('randomAlly');
  if (/\b(adjacent enemies|enemies adjacent to the target|enemies adjacent to it)\b/.test(p)) {
    return base('adjacentEnemies', { of: /target/.test(p) ? 'target' : 'self' });
  }
  if (/\b(random enemy|a random enemy|one random enemy|random enemies)\b/.test(p)) return base('randomEnemy');
  if (/\b(adjacent creatures|adjacent any)\b/.test(p)) return base('adjacentAny', { of: 'self' });
  if (/\b(enemies|all enemies|each enemy|every enemy|enemy creatures|opponents?)\b/.test(p)) {
    return base('allEnemies');
  }
  if (/\b(an enemy|the enemy|one enemy|enemy)\b/.test(p)) return base('primaryTarget');
  if (selfWord.test(p)) return base('self');
  if (/\b(the attacker|attacking creature|attacker)\b/.test(p)) return base('attacker');
  if (/\b(the target|its target|their target|target|targets|it|them|an enemy creature)\b/.test(p)) {
    return base(hints.spell ? 'spellTarget' : 'primaryTarget');
  }
  if (/\b(dead ally|dead creature)\b/.test(p)) return base('deadAlly');
  if (/\b(all creatures|every creature|each creature)\b/.test(p)) return base('allCreatures');
  if (/\b(ally|an ally|one ally|allied creature)\b/.test(p)) return base('allAllies');
  return null;
}

export function inferTargetFromTags(tagTargets: string[] | undefined): TargetSelector | null {
  if (!tagTargets || tagTargets.length === 0) return null;
  for (const t of tagTargets) {
    switch (t) {
      case 'holder':
      case 'caster':
      case 'owner':
        return base('self');
      case 'allies':
        return base('allAllies');
      case 'ally':
        return base('randomAlly');
      case 'other':
        return base('allAllies', { excludeSelf: true });
      case 'adjacent_allies':
        return base('adjacentAllies', { of: 'self' });
      case 'adjacent_enemies':
        return base('adjacentEnemies', { of: 'self' });
      case 'adjacent_any':
        return base('adjacentAny', { of: 'self' });
      case 'enemies':
        return base('allEnemies');
      case 'enemy':
        return base('primaryTarget');
      case 'random_enemy':
        return base('randomEnemy');
      case 'random_ally':
        return base('randomAlly');
      case 'random_any':
        return base('randomAny');
      case 'target':
        return base('primaryTarget');
      case 'attacker':
        return base('attacker');
      case 'minions':
        return base('minion', { owner: 'self' });
      case 'any':
        return base('allCreatures');
      default:
        break;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Scaling helpers
// ---------------------------------------------------------------------------

export function damageKindFromText(text: string, fallback: DamageKind = 'indirect'): DamageKind {
  if (/\battacks?\b|\bnormal damage\b/i.test(text) && !/\bspells?\b/i.test(text)) return 'attack';
  if (/\bspells?\b/i.test(text) && !/\battacks?\b/i.test(text)) return 'spell';
  if (/\bindirect damage\b/i.test(text)) return 'indirect';
  return fallback;
}

export function scalingForStat(stat: StatKey | 'highestStat' | 'lowestStat' | 'highest' | 'lowest', value: number, from?: ScalingAmount['from']): ScalingAmount {
  if (stat === 'highestStat') return { scaling: 'highestStat', value, from: from ?? 'self' };
  if (stat === 'lowestStat') return { scaling: 'lowestStat', value, from: from ?? 'self' };
  if (stat === 'highest') return { scaling: 'highestStat', value, from: from ?? 'self' };
  if (stat === 'lowest') return { scaling: 'lowestStat', value, from: from ?? 'self' };
  return { scaling: 'stat', stat, value, from: from ?? 'self' };
}

export function defaultTargetForHarmful(hints: TargetHints, harmful: boolean): TargetSelector {
  if (hints.spell) return base(harmful ? 'spellTarget' : 'self');
  const fromTags = inferTargetFromTags(hints.tagTargets);
  if (fromTags) {
    return fromTags;
  }
  return base(harmful ? 'allEnemies' : 'self');
}

// ---------------------------------------------------------------------------
// Qualitative amounts
// ---------------------------------------------------------------------------

export const QUALITATIVE_HEAL_PCT: Record<string, number> = {
  small: 0.15,
  tiny: 0.1,
  moderate: 0.25,
  large: 0.35,
  huge: 0.5,
  massive: 0.5,
  significant: 0.4,
  devastating: 0.75,
};

/**
 * Qualitative spell/amount tier: uses explicit SpellTier data when the word is
 * a spell tier; otherwise returns the default 1.0 tier plus a flag indicating
 * an approximation was made.
 */
export function qualitativeSpellTier(word: string): { tier: SpellTier; approx: boolean } {
  const tier = SPELL_TIERS.find((t) => t.key === word.toLowerCase());
  if (tier) return { tier, approx: false };
  return { tier: SPELL_TIERS[0], approx: true };
}

/** Default constants used by the parser fallback (documented via assumption ids). */
export const PARSER_DEFAULTS = {
  unstatedChance: 0.25,
  unstatedPercent: 0.1,
  unstatedFlat: 1,
  unstatedHealPct: 0.25,
  statusDurationDefaultLink: SIM_CONSTANTS.defaultStatusTurns,
} as const;

/** Create a custom OR-group condition for phrase alternatives the IR lacks a specific node for. */
export function orCondition(description: string, alternatives: EffectCondition[]): EffectCondition {
  return { type: 'custom', description, params: { anyOf: alternatives } };
}

/** Choose the strongest tier among clauses. */
export function combineTiers(tiers: CoverageTier[]): CoverageTier {
  if (tiers.length === 0) return 'unmodeled';
  if (tiers.every((t) => t === 'exact')) return 'exact';
  if (tiers.every((t) => t === 'unmodeled')) return 'unmodeled';
  return 'approx';
}

export function isBeneficialStatusId(id: StatusId): boolean {
  return getStatusDefinition(id)?.kind === 'buff';
}

export function uniquePush<T>(arr: T[], value: T): void {
  if (!arr.includes(value)) arr.push(value);
}
