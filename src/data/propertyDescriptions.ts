/**
 * Curated property effect descriptions (Workstream F / N27).
 *
 * Source of truth: `data/curated/propertyDescriptions.json`, captured verbatim from the
 * installed 2.0 game snapshot (`data/snapshots/2026-12-19/game/codex.json`, keys
 * `L_SPMOD_<KEY>`). The public gemProps shard only carries the short rolled line
 * (e.g. "Magnetic", "Generous", "1% Chance to Attack"), which repeats the keyword instead
 * of explaining it. Atlas resolves the full game description here at display time so the
 * shard stays untouched and every surface (Codex, picker, Data explorer, guide) agrees.
 *
 * In-game strings embed inline icon placeholders ({STAT_charge}) and a [temporary] style
 * tag; `humanizePropertyGameText` renders those as plain words without changing the
 * surrounding game wording. Unknown properties fall back to an explicit Unknown label.
 */
import raw from '../../data/curated/propertyDescriptions.json';
import type { ArtifactMod, GemProp } from '../lib/types';
import type { SourceLabel } from '../lib/sourceLabels';

export interface CuratedPropertyEntry {
  key: string;
  name: string;
  /** Raw in-game string, verbatim (placeholders included). */
  text: string;
  sourceTag: string;
}

interface CuratedPropertyFile {
  schemaVersion: number;
  source: {
    snapshot: string;
    gameTable: string;
    note: string;
  };
  gemProperties: Record<string, CuratedPropertyEntry>;
  unknowns: Array<{ key: string; name: string; reason: string }>;
}

const FILE = raw as unknown as CuratedPropertyFile;

export const PROPERTY_DESCRIPTIONS_SOURCE = FILE.source;

export const GEM_PROPERTY_DESCRIPTIONS: Readonly<Record<string, CuratedPropertyEntry>> = FILE.gemProperties;

export const GEM_PROPERTY_UNKNOWNS = FILE.unknowns;

/** In-game inline icon/action/class placeholders mapped to their plain English words. */
export const PROPERTY_PLACEHOLDER_WORDS: Readonly<Record<string, string>> = {
  STAT_health: 'Health',
  STAT_attack: 'Attack',
  STAT_intelligence: 'Intelligence',
  STAT_defense: 'Defense',
  STAT_speed: 'Speed',
  STAT_charge: 'Charge',
  STAT_charges: 'Charges',
  ACTION_attack: 'attack',
  ACTION_attacks: 'attacks',
  ACTION_defend: 'defend',
  ACTION_defends: 'defends',
  ACTION_provoke: 'provoke',
  ACTION_provokes: 'provokes',
  CLASS_Chaos: 'Chaos',
  CLASS_Death: 'Death',
  CLASS_Life: 'Life',
  CLASS_Nature: 'Nature',
  CLASS_Sorcery: 'Sorcery',
};

export const PROPERTY_UNKNOWN_DESCRIPTION = 'Effect description is not documented in the captured game text. Source: Unknown.';

/** Render a verbatim game property string with its inline icon placeholders as words. */
export function humanizePropertyGameText(text: string): string {
  return String(text ?? '')
    /* [temporary] is the game's inline style tag before "Ethereal"; drop the markup, keep the word. */
    .replace(/\[temporary\]\s*/g, '')
    .replace(/\{([A-Za-z0-9_]+)\}/g, (match, token: string) => {
      if (Object.prototype.hasOwnProperty.call(PROPERTY_PLACEHOLDER_WORDS, token)) {
        return PROPERTY_PLACEHOLDER_WORDS[token];
      }
      const [prefix, ...rest] = token.split('_');
      if (prefix === 'STAT' && rest.length > 0) {
        const word = rest.join('_');
        return word.charAt(0).toUpperCase() + word.slice(1);
      }
      if (prefix === 'CLASS' && rest.length > 0) return rest.join('_');
      if (prefix === 'ACTION' && rest.length > 0) return rest.join('_').toLowerCase();
      return match;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface ResolvedPropertyDescription {
  /** Display text, game wording verbatim apart from inline placeholder words. */
  text: string;
  /** Raw in-game string when a curated game string exists. */
  rawText: string | null;
  /** Honesty source label for the description text. */
  source: SourceLabel;
  known: boolean;
  sourceTag: string | null;
}

/** True when `text` only repeats the property's name (or its parenthesised short name). */
export function isBarePropertyName(name: string, text: string | null | undefined): boolean {
  const cleanName = String(name ?? '').trim().toLowerCase();
  const cleanText = String(text ?? '').trim().toLowerCase();
  if (!cleanName || !cleanText) return false;
  if (cleanText === cleanName) return true;
  const base = cleanName.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return base.length > 0 && cleanText === base;
}

/**
 * Resolve the real effect description for a Spell Gem property.
 * Known properties come from the verbatim game strings; anything else keeps a genuine
 * non-bare shard text or falls back to an explicit Unknown description.
 */
export function gemPropertyDescription(prop: Pick<GemProp, 'key' | 'name' | 'text'>): ResolvedPropertyDescription {
  const key = String(prop.key ?? '').trim().toUpperCase();
  const curated = key ? GEM_PROPERTY_DESCRIPTIONS[key] : undefined;
  if (curated && curated.text.trim() && !isBarePropertyName(prop.name, curated.text)) {
    return {
      text: humanizePropertyGameText(curated.text),
      rawText: curated.text,
      source: 'Game',
      known: true,
      sourceTag: curated.sourceTag,
    };
  }
  const fallback = String(prop.text ?? '').trim();
  if (fallback && !isBarePropertyName(prop.name, fallback)) {
    return {
      text: humanizePropertyGameText(fallback),
      rawText: fallback,
      source: 'Game',
      known: true,
      sourceTag: null,
    };
  }
  return {
    text: PROPERTY_UNKNOWN_DESCRIPTION,
    rawText: null,
    source: 'Unknown',
    known: false,
    sourceTag: null,
  };
}

export function gemPropertyEffectText(prop: Pick<GemProp, 'key' | 'name' | 'text'>): string {
  return gemPropertyDescription(prop).text;
}

/** Artifact mods already carry effect text in the shard; keep an honest Unknown fallback. */
export function artifactPropertyDescription(mod: Pick<ArtifactMod, 'name' | 'text'>): ResolvedPropertyDescription {
  const text = String(mod.text ?? '').trim();
  if (text && !isBarePropertyName(mod.name, text)) {
    return { text, rawText: text, source: 'Game', known: true, sourceTag: null };
  }
  return { text: PROPERTY_UNKNOWN_DESCRIPTION, rawText: null, source: 'Unknown', known: false, sourceTag: null };
}
