/**
 * Siralim Ultimate in-game export text import (Workstream H).
 *
 * The in-game export is a plain-text copy/paste (often flattened to a single line by chat
 * inputs). It is parsed locally against committed Atlas data; nothing here calls the network.
 * Precedence/UX lives in `importDetect.ts` + Home's Import modal. Core rules:
 *   - Strictly import what is printed. Missing fields stay UNSET: artifact tier and Spell Gem
 *     tiers/properties are not printed, so they are stored as `0` and flagged in the preview,
 *     notes and validation (never invented).
 *   - Unrecognized names stay null and are listed in `unresolved[]` (with a safest-match
 *     suggestion only, never auto-applied). Unrecognized sections/text are kept in
 *     `unknownLines[]` as “Not parsed yet”.
 *   - Multi-word names are matched with tokenized exact maps (case/punctuation/whitespace
 *     tolerant). No fuzzy auto-resolution; a unique close spelling is only suggested.
 *   - Never throws on malformed input: a partial/truncated paste imports everything readable
 *     and flags `truncated`.
 *
 * Sample (flattened by chat, partial):
 *   ========== CHARACTER ========== Iru, Animator Achievement Points: … Game Version: 2.0.38
 *   ========== CREATURES ========== Level 611 Animatus Personality: Clever  Animatus / Death
 *   Health: 7360 … Innate Trait: Brilliant Creation This creature has … Artifact: Staff
 *   59% Intelligence ×4  83% Spell Potency  19% Arcane On Damage  (Empty Trait Slot)
 *   Death Blossom  (Empty Nether Slot)  Spell Gems: Rapture Death Blossom …  Relic: Triumvir (Rank 10)
 */
import type {
  AppData,
  ArtifactMod,
  ArtifactType,
  Build,
  Creature,
  DataIndexes,
  PersonalityRule,
  Relic,
  Spec,
  Spell,
  Trait,
} from './types';
import {
  createEmptyBuild,
  defaultGemSlots,
  makeEmptyArtifact,
  makeEmptyGem,
  makeEmptyNether,
} from './build';
import { creatureGemCapacity, MANUAL_GEM_SLOT_CAP } from './gems';
import { personalityRulesOf } from './personality';

// ---------------------------------------------------------------------------
// Public draft / issue types
// ---------------------------------------------------------------------------

export type SiralimExportIssueKind =
  | 'unknown-spec'
  | 'unknown-creature'
  | 'unknown-personality'
  | 'unknown-trait'
  | 'unknown-artifact-type'
  | 'unknown-artifact-mod'
  | 'unknown-spell'
  | 'unknown-gem'
  | 'unknown-relic'
  | 'malformed'
  | 'truncated'
  | 'extra-slot'
  | 'nether-unparsed';

export interface SiralimExportIssue {
  kind: SiralimExportIssueKind;
  field: string;
  /** 0-based party slot index when the issue belongs to one creature. */
  slot?: number;
  raw?: string;
  message: string;
  /** Safe closest spelling suggestion (never auto-applied). */
  suggestion?: string;
}

export interface SiralimExportGemDraft {
  spellId: string | null;
  spellName: string | null;
  /** Raw printed text when a gem name could not be recognized (placeholder slot). */
  raw: string | null;
}

export interface SiralimExportArtifactEntry {
  modId: string | null;
  modName: string | null;
  rollPct: number | null;
  raw: string;
}

export interface SiralimExportArtifactDraft {
  /** True when an `Artifact:` section with readable content was printed. */
  present: boolean;
  typeId: string | null;
  typeName: string | null;
  rawType: string | null;
  statEntries: SiralimExportArtifactEntry[];
  trickEntries: SiralimExportArtifactEntry[];
  /** Socketed Stat Slots I–III (the artifact's innate stat line is not a socket). */
  statSlots: (string | null)[];
  trickSlots: (string | null)[];
  traitId: string | null;
  traitName: string | null;
  spellSlotId: string | null;
  spellSlotName: string | null;
  netherState: 'absent' | 'empty' | 'unparsed';
  netherRaw: string[];
}

export interface SiralimExportRelicDraft {
  relicId: string | null;
  relicName: string | null;
  rawName: string;
  rank: number | null;
  /** 0-based bearer party slot index. */
  bearer: number;
}

export interface SiralimExportSlotDraft {
  /** 0-based party slot index. */
  index: number;
  level: number | null;
  creatureId: string | null;
  creatureName: string | null;
  rawCreatureName: string | null;
  /** The export does not print fusion partners; always null. */
  fusionId: null;
  personalityId: string | null;
  personalityName: string | null;
  /** Printed "Race / Class" line (e.g., "Animatus / Death"); informational only. */
  raceClassRaw: string | null;
  innateTraitId: string | null;
  innateTraitName: string | null;
  innateTraitRaw: string | null;
  artifact: SiralimExportArtifactDraft;
  gems: SiralimExportGemDraft[];
  relics: SiralimExportRelicDraft[];
  /** True when Health/Attack/Intelligence/Defense/Speed lines were printed and skipped. */
  hasStats: boolean;
  notes: string[];
  unresolved: SiralimExportIssue[];
  unknownLines: string[];
}

export interface SiralimExportDraft {
  characterName: string | null;
  specId: string | null;
  specName: string | null;
  gameVersion: string | null;
  buildName: string;
  slots: SiralimExportSlotDraft[];
  relics: SiralimExportRelicDraft[];
  unresolved: SiralimExportIssue[];
  unknownLines: string[];
  warnings: string[];
  notes: string[];
  missingFields: string[];
  truncated: boolean;
  sections: string[];
}

// ---------------------------------------------------------------------------
// Input detection + build name
// ---------------------------------------------------------------------------

/** True when raw text has recognizable Siralim in-game export markers (never throws). */
export function looksLikeSiralimExportInput(raw: string): boolean {
  const text = String(raw ?? '');
  if (!text.trim()) return false;
  if (/={3,}\s*(?:CHARACTER|CREATURES)\b/i.test(text)) return true;
  if (/\bSpell Gems\s*:/i.test(text) && /\bInnate Trait\s*:/i.test(text)) return true;
  return false;
}

/** Local build name for an export import: `<Name>'s <Spec> build` (graceful fallbacks). */
export function siralimExportBuildName(draft: { characterName?: string | null; specName?: string | null }): string {
  const name = String(draft?.characterName ?? '').trim();
  const spec = String(draft?.specName ?? '').trim();
  if (name && spec) return `${name}'s ${spec} build`;
  if (name) return `${name}'s build`;
  if (spec) return `${spec} build`;
  return 'In-game export build';
}

// ---------------------------------------------------------------------------
// Tokenized name matching
// ---------------------------------------------------------------------------

interface WordToken {
  /** Lowercase word (letters/digits only, punctuation acts as a separator). */
  text: string;
  raw: string;
  start: number;
  end: number;
}

function tokenize(raw: string): WordToken[] {
  const out: WordToken[] = [];
  const text = String(raw ?? '');
  const re = /[A-Za-z0-9\u00C0-\u024F]+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    out.push({ text: match[0].toLowerCase(), raw: match[0], start: match.index, end: match.index + match[0].length });
  }
  return out;
}

function phraseKey(name: string): string {
  return tokenize(name).map((token) => token.text).join(' ');
}

interface PhraseIndex<T> {
  map: Map<string, T>;
  maxLen: number;
}

function buildPhraseIndex<T>(entries: readonly { key: string; value: T }[]): PhraseIndex<T> {
  const map = new Map<string, T>();
  let maxLen = 1;
  for (const entry of entries) {
    if (!entry.key) continue;
    map.set(entry.key, entry.value);
    const len = entry.key.split(' ').length;
    if (len > maxLen) maxLen = len;
  }
  return { map, maxLen };
}

interface PhraseHit<T> {
  value: T;
  length: number;
  key: string;
}

/** Longest exact phrase starting at token index (O(maxPhraseLen)). */
function matchPhraseAt<T>(tokens: readonly WordToken[], index: number, idx: PhraseIndex<T>): PhraseHit<T> | null {
  const remaining = tokens.length - index;
  if (remaining <= 0) return null;
  const max = Math.min(idx.maxLen, remaining);
  let best: PhraseHit<T> | null = null;
  let key = '';
  for (let len = 1; len <= max; len += 1) {
    const token = tokens[index + len - 1]!;
    key = len === 1 ? token.text : `${key} ${token.text}`;
    const value = idx.map.get(key);
    if (value !== undefined) best = { value, length: len, key };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Lookup caches
// ---------------------------------------------------------------------------

interface ExportLookup {
  creatures: PhraseIndex<Creature>;
  traits: PhraseIndex<Trait>;
  spells: PhraseIndex<Spell>;
  artMods: PhraseIndex<ArtifactMod>;
  artifactTypes: PhraseIndex<ArtifactType>;
  artifactTypeById: Map<string, ArtifactType>;
  relics: PhraseIndex<Relic>;
  specs: PhraseIndex<Spec>;
  personalities: PhraseIndex<PersonalityRule>;
}

const lookupCache = new WeakMap<AppData, ExportLookup>();

function exportLookup(data: AppData): ExportLookup {
  const cached = lookupCache.get(data);
  if (cached) return cached;
  const creatures = Array.isArray(data?.creatures) ? data.creatures : [];
  const traits = Array.isArray(data?.traits) ? data.traits : [];
  const spells = Array.isArray(data?.spells) ? data.spells : [];
  const artMods = Array.isArray(data?.artifactMods) ? data.artifactMods : [];
  const artifactTypes = Array.isArray(data?.rules?.artifactTypes) ? data.rules.artifactTypes : [];
  const relics = Array.isArray(data?.relics) ? data.relics : [];
  const specs = Array.isArray(data?.specs) ? data.specs : [];
  const personalities = personalityRulesOf(data);

  const relicEntries: { key: string; value: Relic }[] = [];
  for (const relic of relics) {
    const nameKey = phraseKey(relic.name);
    if (nameKey) relicEntries.push({ key: nameKey, value: relic });
    const titleKey = phraseKey(relic.title);
    if (titleKey && titleKey !== nameKey) relicEntries.push({ key: titleKey, value: relic });
  }

  const lookup: ExportLookup = {
    creatures: buildPhraseIndex(creatures.filter((c) => c && c.id).map((c) => ({ key: phraseKey(c.name), value: c }))),
    traits: buildPhraseIndex(traits.filter((t) => t && t.id).map((t) => ({ key: phraseKey(t.name), value: t }))),
    spells: buildPhraseIndex(spells.filter((s) => s && s.id).map((s) => ({ key: phraseKey(s.name), value: s }))),
    artMods: buildPhraseIndex(artMods.filter((m) => m && m.id).map((m) => ({ key: phraseKey(m.name), value: m }))),
    artifactTypes: buildPhraseIndex(artifactTypes.filter((t) => t && t.id).map((t) => ({ key: phraseKey(t.name), value: t }))),
    artifactTypeById: new Map(artifactTypes.map((type) => [type.id, type] as const)),
    relics: buildPhraseIndex(relicEntries),
    specs: buildPhraseIndex(specs.filter((s) => s && s.id).map((s) => ({ key: phraseKey(s.name), value: s }))),
    personalities: buildPhraseIndex(personalities.filter((p) => p && p.id).map((p) => ({ key: phraseKey(p.name), value: p }))),
  };
  lookupCache.set(data, lookup);
  return lookup;
}

// ---------------------------------------------------------------------------
// Safe fuzzy suggestion (never auto-applied)
// ---------------------------------------------------------------------------

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = new Array<number>(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[n]!;
}

function suggestName(raw: string, items: readonly { name?: string; title?: string }[]): string | null {
  const key = phraseKey(raw);
  if (!key) return null;
  const maxDist = key.length <= 4 ? 1 : key.length <= 12 ? 2 : 3;
  let best: string | null = null;
  let bestDist = maxDist + 1;
  let tie = false;
  for (const item of items) {
    const name = String(item?.name || item?.title || '').trim();
    if (!name) continue;
    const cand = phraseKey(name);
    if (!cand || Math.abs(cand.length - key.length) > maxDist) continue;
    const dist = editDistance(key, cand);
    if (dist < bestDist) {
      bestDist = dist;
      best = name;
      tie = false;
    } else if (dist === bestDist && best !== name) {
      tie = true;
    }
  }
  return bestDist <= maxDist && !tie ? best : null;
}

function withSuggestion(message: string, suggestion: string | null): string {
  return suggestion ? `${message} Closest match: “${suggestion}” (not auto-applied).` : message;
}

function clip(text: string, max = 240): string {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function collapseWhitespace(text: string): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Section splitting + truncation heuristic
// ---------------------------------------------------------------------------

interface RawSection {
  name: string;
  body: string;
}

function splitSections(raw: string): { preamble: string; sections: RawSection[] } {
  const sections: RawSection[] = [];
  const re = /=+\s*([A-Z][A-Z0-9 &/_-]*?)\s*=+/g;
  let match: RegExpExecArray | null;
  let currentName: string | null = null;
  let currentStart = 0;
  let preambleEnd = raw.length;
  while ((match = re.exec(raw)) !== null) {
    if (currentName === null) preambleEnd = match.index;
    else sections.push({ name: currentName, body: raw.slice(currentStart, match.index) });
    currentName = match[1]!.trim().toUpperCase();
    currentStart = match.index + match[0].length;
  }
  if (currentName !== null) sections.push({ name: currentName, body: raw.slice(currentStart) });
  return { preamble: raw.slice(0, preambleEnd), sections };
}

function detectTruncated(raw: string): boolean {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return false;
  if (/(?:-{3,}|={3,})$/.test(trimmed)) return true;
  if (/(?:^|\s)(?:Spell Gems|Relic|Artifact|Innate Trait|Personality)\s*:\s*$/i.test(trimmed)) return true;
  const eqRuns = trimmed.match(/={3,}/g) ?? [];
  if (eqRuns.length % 2 === 1) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Draft factories
// ---------------------------------------------------------------------------

function emptyArtifactDraft(): SiralimExportArtifactDraft {
  return {
    present: false,
    typeId: null,
    typeName: null,
    rawType: null,
    statEntries: [],
    trickEntries: [],
    statSlots: [null, null, null],
    trickSlots: [null, null],
    traitId: null,
    traitName: null,
    spellSlotId: null,
    spellSlotName: null,
    netherState: 'absent',
    netherRaw: [],
  };
}

function emptySlotDraft(index: number): SiralimExportSlotDraft {
  return {
    index,
    level: null,
    creatureId: null,
    creatureName: null,
    rawCreatureName: null,
    fusionId: null,
    personalityId: null,
    personalityName: null,
    raceClassRaw: null,
    innateTraitId: null,
    innateTraitName: null,
    innateTraitRaw: null,
    artifact: emptyArtifactDraft(),
    gems: [],
    relics: [],
    hasStats: false,
    notes: [],
    unresolved: [],
    unknownLines: [],
  };
}

function emptyExportDraft(): SiralimExportDraft {
  return {
    characterName: null,
    specId: null,
    specName: null,
    gameVersion: null,
    buildName: 'In-game export build',
    slots: [],
    relics: [],
    unresolved: [],
    unknownLines: [],
    warnings: [],
    notes: [],
    missingFields: [],
    truncated: false,
    sections: [],
  };
}

function pushIssue(slot: SiralimExportSlotDraft | null, issue: SiralimExportIssue, slotIndex?: number): void {
  const withSlot: SiralimExportIssue = slot && issue.slot === undefined ? { ...issue, slot: slot.index } : issue;
  if (slot) slot.unresolved.push(withSlot);
  else if (slotIndex !== undefined) withSlot.slot = slotIndex;
}

// ---------------------------------------------------------------------------
// Character section
// ---------------------------------------------------------------------------

function parseCharacterSection(
  bodyRaw: string,
  data: AppData,
  lookup: ExportLookup,
  draft: SiralimExportDraft,
  topIssues: SiralimExportIssue[],
): void {
  const flat = collapseWhitespace(bodyRaw);
  if (!flat) return;
  const gv = /\bGame Version\s*:\s*([^\s]+)/i.exec(flat);
  if (gv) draft.gameVersion = gv[1]!.replace(/[.,;]+$/, '');
  const labelRe = /\b(?:Achievement Points|Time Played|Game Version)\s*:/i;
  const labelMatch = labelRe.exec(flat);
  const head = (labelMatch ? flat.slice(0, labelMatch.index) : flat).trim();
  if (!head) return;

  const commitSpec = (specRaw: string) => {
    const key = phraseKey(specRaw);
    const spec = key ? lookup.specs.map.get(key) : undefined;
    if (spec) {
      draft.specId = spec.id;
      draft.specName = spec.name;
      return;
    }
    if (!specRaw) return;
    const suggestion = suggestName(specRaw, data.specs ?? []);
    topIssues.push({
      kind: 'unknown-spec',
      field: 'character',
      raw: specRaw,
      ...(suggestion ? { suggestion } : {}),
      message: withSuggestion(
        `Specialization “${specRaw}” was not recognized; the specialization was left unset.`,
        suggestion,
      ),
    });
  };

  const comma = head.indexOf(',');
  if (comma > 0) {
    draft.characterName = head.slice(0, comma).trim() || null;
    commitSpec(head.slice(comma + 1).trim());
    return;
  }
  // Tolerate a missing comma when the line ends with a known specialization name.
  const tokens = tokenize(head);
  for (let i = 1; i < tokens.length; i += 1) {
    const hit = matchPhraseAt(tokens, i, lookup.specs);
    if (hit && i + hit.length === tokens.length) {
      draft.characterName = head.slice(0, tokens[i]!.start).trim() || null;
      draft.specId = hit.value.id;
      draft.specName = hit.value.name;
      return;
    }
  }
  draft.characterName = head || null;
}

// ---------------------------------------------------------------------------
// Creature chunk parsing
// ---------------------------------------------------------------------------

interface Anchor {
  start: number;
  valueStart: number;
}

function findAnchor(text: string, re: RegExp, from: number): Anchor | null {
  if (from >= text.length) return null;
  const slice = text.slice(from);
  const match = re.exec(slice);
  if (!match) return null;
  const start = from + match.index;
  return { start, valueStart: start + match[0].length };
}

function splitCreatureChunks(sectionRaw: string): string[] {
  const chunks: string[] = [];
  for (const part of String(sectionRaw ?? '').split(/-{4,}/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const re = /\bLevel\s+\d+\s+(?=[A-Z0-9])/g;
    const starts: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(trimmed)) !== null) starts.push(match.index);
    if (starts.length <= 1) {
      chunks.push(trimmed);
      continue;
    }
    if (starts[0]! > 0) chunks.push(trimmed.slice(0, starts[0]!).trim());
    for (let i = 0; i < starts.length; i += 1) {
      const end = i + 1 < starts.length ? starts[i + 1]! : trimmed.length;
      const piece = trimmed.slice(starts[i]!, end).trim();
      if (piece) chunks.push(piece);
    }
  }
  return chunks;
}

function resolveCreatureFromName(
  rawName: string,
  lookup: ExportLookup,
): { creature: Creature; leftover: string | null } | null {
  const tokens = tokenize(rawName);
  if (tokens.length === 0) return null;
  const wholeKey = tokens.map((token) => token.text).join(' ');
  const exact = lookup.creatures.map.get(wholeKey);
  if (exact) return { creature: exact, leftover: null };
  const prefix = matchPhraseAt(tokens, 0, lookup.creatures);
  if (prefix) {
    const end = tokens[prefix.length - 1]!.end;
    const leftover = rawName.slice(end).trim();
    return { creature: prefix.value, leftover: leftover || null };
  }
  return null;
}

function resolveSpecByName(raw: string, lookup: ExportLookup): Spec | null {
  const key = phraseKey(raw);
  return key ? lookup.specs.map.get(key) ?? null : null;
}

function isPercentNumber(tokens: readonly WordToken[], index: number, raw: string): boolean {
  const token = tokens[index];
  if (!token || !/^\d+(?:\.\d+)?$/.test(token.raw)) return false;
  const next = tokens[index + 1];
  const gap = next ? raw.slice(token.end, next.start) : raw.slice(token.end);
  return gap.includes('%');
}

const MARKER_KINDS = ['stat', 'trick', 'trait', 'spell', 'nether'] as const;
type MarkerKind = (typeof MARKER_KINDS)[number] | 'slot';

/** Recognize "(Empty Trait Slot)" / "(Empty Nether Slot)" / "(Empty Slot)" style markers. */
function readMarkerAt(tokens: readonly WordToken[], index: number): { kind: MarkerKind; length: number } | null {
  if (tokens[index]?.text !== 'empty') return null;
  const windowEnd = Math.min(tokens.length, index + 5);
  let kindWord: MarkerKind | null = null;
  for (let j = index + 1; j < windowEnd; j += 1) {
    const word = tokens[j]!.text;
    if (word === 'slot') {
      return { kind: kindWord ?? 'slot', length: j - index + 1 };
    }
    if (!kindWord && (MARKER_KINDS as readonly string[]).includes(word)) kindWord = word as MarkerKind;
  }
  return null;
}

function artifactEntry(modId: string | null, modName: string | null, rollPct: number | null, raw: string): SiralimExportArtifactEntry {
  return { modId, modName, rollPct, raw };
}

function parseArtifactRegion(
  regionRaw: string,
  slot: SiralimExportSlotDraft,
  draft: SiralimExportDraft,
  data: AppData,
  lookup: ExportLookup,
): void {
  const region = collapseWhitespace(regionRaw);
  if (!region) return;
  const tokens = tokenize(region);
  if (tokens.length === 0) return;
  const art = slot.artifact;
  art.present = true;
  let i = 0;

  if (matchPhraseAt(tokens, 0, lookup.artifactTypes) && !isPercentNumber(tokens, 0, region)) {
    const typeHit = matchPhraseAt(tokens, 0, lookup.artifactTypes)!;
    art.typeId = typeHit.value.id;
    art.typeName = typeHit.value.name;
    art.rawType = region.slice(tokens[0]!.start, tokens[typeHit.length - 1]!.end).trim();
    i = typeHit.length;
  } else if (!isPercentNumber(tokens, 0, region) && !readMarkerAt(tokens, 0)) {
    let j = 0;
    while (j < tokens.length && !isPercentNumber(tokens, j, region) && !readMarkerAt(tokens, j)) j += 1;
    const rawType = region.slice(tokens[0]!.start, tokens[Math.max(0, j - 1)]!.end).trim();
    art.rawType = clip(rawType, 60);
    const suggestion = suggestName(rawType, data.rules?.artifactTypes ?? []);
    pushIssue(slot, {
      kind: 'unknown-artifact-type',
      field: 'artifactType',
      raw: art.rawType,
      ...(suggestion ? { suggestion } : {}),
      message: withSuggestion(`Artifact type “${art.rawType}” was not recognized; the type was left empty.`, suggestion),
    });
    i = Math.max(1, j);
  }

  let traitSlotSeen = false;
  let spellSlotSeen = false;
  let netherSlotSeen = false;

  const markEmptySlot = (kind: MarkerKind): void => {
    if (kind === 'trait') {
      traitSlotSeen = true;
    } else if (kind === 'spell') {
      spellSlotSeen = true;
    } else if (kind === 'nether') {
      netherSlotSeen = true;
      if (art.netherState === 'absent') art.netherState = 'empty';
    } else if (kind === 'stat') {
      art.statEntries.push(artifactEntry(null, null, null, '(Empty Stat Slot)'));
    } else if (kind === 'trick') {
      art.trickEntries.push(artifactEntry(null, null, null, '(Empty Trick Slot)'));
    } else if (!traitSlotSeen) {
      traitSlotSeen = true;
    } else if (!spellSlotSeen) {
      spellSlotSeen = true;
    } else if (!netherSlotSeen) {
      netherSlotSeen = true;
      if (art.netherState === 'absent') art.netherState = 'empty';
    }
  };

  while (i < tokens.length) {
    const marker = readMarkerAt(tokens, i);
    if (marker) {
      markEmptySlot(marker.kind);
      i += marker.length;
      continue;
    }

    if (isPercentNumber(tokens, i, region)) {
      const rollToken = tokens[i]!;
      const rollPct = Number(rollToken.raw);
      const modHit = matchPhraseAt(tokens, i + 1, lookup.artMods);
      if (modHit) {
        const mod = modHit.value;
        const endToken = tokens[i + modHit.length]!;
        const raw = region.slice(rollToken.start, endToken.end).trim();
        const entry = artifactEntry(mod.id, mod.name, rollPct, raw);
        if (mod.category === 'stat') art.statEntries.push(entry);
        else if (mod.category === 'trick') art.trickEntries.push(entry);
        else {
          pushIssue(slot, {
            kind: 'malformed',
            field: 'artifact',
            raw,
            message: `Unexpected artifact material “${mod.name}” (${mod.category}) in the Artifact lines; skipped.`,
          });
        }
        i += 1 + modHit.length;
        continue;
      }
      // Unknown material: keep the raw text until the next recognizable socket entry.
      let j = i + 1;
      while (j < tokens.length) {
        if (isPercentNumber(tokens, j, region) || readMarkerAt(tokens, j)) break;
        if (j > i + 1 && (matchPhraseAt(tokens, j, lookup.spells) || matchPhraseAt(tokens, j, lookup.traits))) break;
        j += 1;
      }
      const raw = clip(region.slice(rollToken.start, tokens[Math.max(i, j - 1)]!.end).trim(), 160);
      const modRaw = raw.replace(/^\d+(?:\.\d+)?\s*%\s*/, '').trim();
      const suggestion = suggestName(modRaw, data.artifactMods ?? []);
      pushIssue(slot, {
        kind: 'unknown-artifact-mod',
        field: 'artifact',
        raw,
        ...(suggestion ? { suggestion } : {}),
        message: withSuggestion(`Artifact material “${modRaw || raw}” was not recognized; that socket was left empty.`, suggestion),
      });
      i = Math.max(j, i + 1);
      continue;
    }

    // Trait slot (non-empty) or spell slot (non-empty) — canonical order is trait before spell.
    if (!traitSlotSeen && !art.traitId) {
      const traitHit = matchPhraseAt(tokens, i, lookup.traits);
      if (traitHit) {
        art.traitId = traitHit.value.id;
        art.traitName = traitHit.value.name;
        traitSlotSeen = true;
        i += traitHit.length;
        continue;
      }
    }
    if (!art.spellSlotId && !spellSlotSeen) {
      const spellHit = matchPhraseAt(tokens, i, lookup.spells);
      if (spellHit) {
        art.spellSlotId = spellHit.value.id;
        art.spellSlotName = spellHit.value.name;
        spellSlotSeen = true;
        i += spellHit.length;
        continue;
      }
    }

    const leftover = clip(region.slice(tokens[i]!.start).trim());
    if (traitSlotSeen || art.traitId || art.spellSlotId || spellSlotSeen) {
      art.netherState = 'unparsed';
      art.netherRaw.push(leftover);
      slot.unknownLines.push(leftover);
      pushIssue(slot, {
        kind: 'nether-unparsed',
        field: 'nether',
        raw: clip(leftover, 80),
        message: `Nether Slot content “${clip(leftover, 60)}” is not parsed yet; Nether was left disabled.`,
      });
    } else {
      slot.unknownLines.push(leftover);
      pushIssue(slot, {
        kind: 'malformed',
        field: 'artifact',
        raw: clip(leftover, 80),
        message: `Unrecognized Artifact text “${clip(leftover, 60)}” was skipped.`,
      });
    }
    break;
  }

  // Map stat entries → Stat Slots I–III. In-game prints the artifact's innate stat line
  // first (e.g. Staff → Intelligence), then socketed Stat Slots.
  const typeDef = art.typeId ? lookup.artifactTypeById.get(art.typeId) ?? null : null;
  const innateStat = typeDef?.stat ?? null;
  let sockets: SiralimExportArtifactEntry[] = [];
  if (art.statEntries.length >= 4) {
    sockets = art.statEntries.slice(1, 4);
    const innateEntry = art.statEntries[0]!;
    if (art.statEntries.length > 4) {
      pushIssue(slot, {
        kind: 'extra-slot',
        field: 'artifact',
        raw: String(art.statEntries.length),
        message: `${art.statEntries.length} Artifact stat lines were printed; the first was treated as the innate stat and only 3 socketed Stat Slots were kept.`,
      });
    }
    if (innateEntry.raw) {
      slot.notes.push(
        `First Artifact stat line (${innateEntry.raw}) was treated as the ${art.typeName ?? 'artifact'}'s innate stat; the next ${sockets.length} line${sockets.length === 1 ? '' : 's'} fill Stat Slot${sockets.length === 1 ? '' : 's'} I${sockets.length > 1 ? '–' + ['I', 'II', 'III'][sockets.length - 1] : ''}.`,
      );
    }
  } else if (art.statEntries.length > 0) {
    const first = art.statEntries[0]!;
    const matchesInnate = !!innateStat && !!first.modName
      && phraseKey(first.modName) === phraseKey(innateStat)
      && (first.rollPct != null || first.modId != null);
    if (matchesInnate && first.modId) {
      sockets = art.statEntries.slice(1);
      slot.notes.push(
        `First Artifact stat line (${first.raw}) was treated as the ${art.typeName ?? 'artifact'}'s innate stat; ${sockets.length > 0 ? `${sockets.length} line${sockets.length === 1 ? '' : 's'} fill Stat Slot I${sockets.length > 1 ? '–' + ['I', 'II', 'III'][sockets.length - 1] : ''}` : 'no socketed Stat Slots were printed'}.`,
      );
    } else {
      sockets = art.statEntries.slice(0, 3);
    }
  }
  sockets = sockets.slice(0, 3);
  art.statSlots = [0, 1, 2].map((index) => sockets[index]?.modId ?? null);

  art.trickSlots = [0, 1].map((index) => art.trickEntries[index]?.modId ?? null);
  if (art.trickEntries.length > 2) {
    pushIssue(slot, {
      kind: 'extra-slot',
      field: 'artifact',
      raw: String(art.trickEntries.length),
      message: `${art.trickEntries.length} Artifact Trick Slot lines were printed; only the first 2 Trick Slots were kept.`,
    });
  }
}

function guessTraitNameRaw(region: string): string {
  let end = region.length;
  for (const marker of [/\sthis\s+creature\b/i, /\sthis\s+unit\b/i, /\.\s/, /\s—\s/]) {
    const match = marker.exec(region);
    if (match && match.index > 0) end = Math.min(end, match.index);
  }
  if (end === region.length) {
    const tokens = tokenize(region);
    if (tokens.length > 6) end = tokens[5]!.end;
  }
  return clip(region.slice(0, end).trim(), 80);
}

function parseGemsRegion(
  regionRaw: string,
  slot: SiralimExportSlotDraft,
  draft: SiralimExportDraft,
  data: AppData,
  lookup: ExportLookup,
): void {
  const region = collapseWhitespace(regionRaw);
  const tokens = tokenize(region);
  let i = 0;
  while (i < tokens.length) {
    const hit = matchPhraseAt(tokens, i, lookup.spells);
    if (hit) {
      slot.gems.push({ spellId: hit.value.id, spellName: hit.value.name, raw: null });
      i += hit.length;
      continue;
    }
    const start = i;
    let j = i + 1;
    while (j < tokens.length && !matchPhraseAt(tokens, j, lookup.spells)) j += 1;
    const raw = region.slice(tokens[start]!.start, tokens[j - 1]!.end).trim();
    slot.gems.push({ spellId: null, spellName: null, raw });
    const suggestion = suggestName(raw, data.spells ?? []);
    pushIssue(slot, {
      kind: 'unknown-gem',
      field: 'gems',
      raw,
      ...(suggestion ? { suggestion } : {}),
      message: withSuggestion(`Spell Gem name “${raw}” was not recognized; it was left as an empty gem slot.`, suggestion),
    });
    i = j;
  }
}

function parseRelicRegion(
  regionRaw: string,
  slot: SiralimExportSlotDraft,
  draft: SiralimExportDraft,
  data: AppData,
  lookup: ExportLookup,
): void {
  const region = collapseWhitespace(regionRaw);
  if (!region) return;
  const tokens = tokenize(region);
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i]!.text === 'relic') {
      i += 1;
      continue;
    }
    const relicHit = matchPhraseAt(tokens, i, lookup.relics);
    if (relicHit) {
      const rawName = region.slice(tokens[i]!.start, tokens[i + relicHit.length - 1]!.end).trim();
      let j = i + relicHit.length;
      let rank: number | null = null;
      const rankWord = tokens[j]?.text;
      if ((rankWord === 'rank' || rankWord === 'level') && /^\d+$/.test(tokens[j + 1]?.raw ?? '')) {
        rank = Number(tokens[j + 1]!.raw);
        j += 2;
      }
      if (rank == null) {
        pushIssue(slot, {
          kind: 'malformed',
          field: 'relic',
          raw: rawName,
          message: `Relic “${rawName}” has no printed rank; it was skipped.`,
        });
        i = j;
        continue;
      }
      const entry: SiralimExportRelicDraft = {
        relicId: relicHit.value.id,
        relicName: relicHit.value.name,
        rawName,
        rank,
        bearer: slot.index,
      };
      slot.relics.push(entry);
      draft.relics.push(entry);
      i = j;
      continue;
    }

    // Unknown relic name: consume through the following "(Rank N)" if present.
    let scan = i;
    let rankAt = -1;
    while (scan < tokens.length) {
      const word = tokens[scan]!.text;
      if ((word === 'rank' || word === 'level') && /^\d+$/.test(tokens[scan + 1]?.raw ?? '')) {
        rankAt = scan;
        break;
      }
      scan += 1;
    }
    if (rankAt >= 0) {
      const rawName = region.slice(tokens[i]!.start, tokens[rankAt - 1]!.end).trim();
      const suggestion = suggestName(rawName, data.relics ?? []);
      pushIssue(slot, {
        kind: 'unknown-relic',
        field: 'relic',
        raw: rawName,
        ...(suggestion ? { suggestion } : {}),
        message: withSuggestion(`Relic “${rawName}” was not recognized; it was skipped.`, suggestion),
      });
      i = rankAt + 2;
      continue;
    }

    const leftover = clip(region.slice(tokens[i]!.start).trim());
    slot.unknownLines.push(leftover);
    pushIssue(slot, {
      kind: 'malformed',
      field: 'relic',
      raw: clip(leftover, 80),
      message: `Unrecognized Relic text “${clip(leftover, 60)}” was kept in the not-parsed list.`,
    });
    break;
  }
}

function parseCreatureChunk(
  chunkRaw: string,
  slotIndex: number,
  data: AppData,
  lookup: ExportLookup,
  draft: SiralimExportDraft,
  topIssues: SiralimExportIssue[],
): SiralimExportSlotDraft | null {
  const flat = collapseWhitespace(chunkRaw);
  const levelMatch = /^\s*Level\s+(\d+)\s+/i.exec(flat);
  if (!levelMatch && !/\b(?:Personality|Spell Gems|Innate Trait|Artifact)\s*:/i.test(flat)) {
    draft.unknownLines.push(clip(chunkRaw));
    return null;
  }
  const slot = emptySlotDraft(slotIndex);
  slot.level = levelMatch ? Number(levelMatch[1]) : null;
  let cursor = levelMatch ? levelMatch[0].length : 0;

  const personalityA = findAnchor(flat, /\bPersonality\s*:/i, cursor);
  const searchFrom = personalityA ? personalityA.valueStart : cursor;
  const innateA = findAnchor(flat, /\bInnate Trait\s*:/i, searchFrom);
  const rawStatsA = findAnchor(flat, /\bHealth\s*:/i, searchFrom);
  const statsA = rawStatsA && (!innateA || rawStatsA.start < innateA.start) ? rawStatsA : null;

  const artifactA = findAnchor(flat, /\bArtifact\s*:/i, innateA ? innateA.valueStart : searchFrom);
  const spellsA = findAnchor(flat, /\bSpell Gems\s*:/i, artifactA ? artifactA.valueStart : (innateA ? innateA.valueStart : searchFrom));
  const relicA = findAnchor(flat, /\bRelic\s*:/i, spellsA ? spellsA.valueStart : (artifactA ? artifactA.valueStart : (innateA ? innateA.valueStart : searchFrom)));

  const orderedAnchors = [personalityA, statsA, innateA, artifactA, spellsA, relicA].filter((a): a is Anchor => !!a).sort((a, b) => a.start - b.start);
  const nextAnchorStart = (after: Anchor | null): number => {
    if (!after) return flat.length;
    for (const anchor of orderedAnchors) {
      if (anchor.start >= after.valueStart) return anchor.start;
    }
    return flat.length;
  };

  // Creature name / level region (from after "Level N " up to the first label).
  const nameEnd = orderedAnchors.length > 0 ? orderedAnchors[0]!.start : flat.length;
  const rawName = cursor < nameEnd ? flat.slice(cursor, nameEnd).trim() : '';
  slot.rawCreatureName = rawName ? clip(rawName, 80) : null;
  if (rawName) {
    const resolved = resolveCreatureFromName(rawName, lookup);
    if (resolved) {
      slot.creatureId = resolved.creature.id;
      slot.creatureName = resolved.creature.name;
      if (resolved.leftover) {
        const leftover = clip(resolved.leftover);
        slot.unknownLines.push(leftover);
        topIssues.push({
          kind: 'malformed',
          field: 'creature',
          slot: slotIndex,
          raw: leftover,
          message: `Slot ${slotIndex + 1}: extra text after the creature name “${leftover}” was not parsed.`,
        });
      }
    } else {
      const suggestion = suggestName(rawName, data.creatures ?? []);
      pushIssue(slot, {
        kind: 'unknown-creature',
        field: 'creature',
        raw: clip(rawName, 80),
        ...(suggestion ? { suggestion } : {}),
        message: withSuggestion(`Creature “${clip(rawName, 60)}” was not recognized; the creature was left empty.`, suggestion),
      });
    }
  }
  const creature = slot.creatureId ? lookup.creatures.map.get(phraseKey(slot.creatureName ?? '')) ?? null : null;

  // Personality + "Race / Class" line.
  if (personalityA) {
    const region = flat.slice(personalityA.valueStart, nextAnchorStart(personalityA)).trim();
    const tokens = tokenize(region);
    if (tokens.length > 0) {
      const hit = matchPhraseAt(tokens, 0, lookup.personalities);
      if (hit) {
        slot.personalityId = hit.value.id;
        slot.personalityName = hit.value.name;
        const consumedEnd = tokens[hit.length - 1]!.end;
        const rest = region.slice(consumedEnd).trim();
        slot.raceClassRaw = rest || null;
      } else {
        const rawPersonality = tokens[0]!.raw;
        const rest = region.slice(tokens[0]!.end).trim();
        slot.raceClassRaw = rest || null;
        const suggestion = suggestName(rawPersonality, personalityRulesOf(data));
        pushIssue(slot, {
          kind: 'unknown-personality',
          field: 'personality',
          raw: rawPersonality,
          ...(suggestion ? { suggestion } : {}),
          message: withSuggestion(`Personality “${rawPersonality}” was not recognized; it was left unset.`, suggestion),
        });
      }
    }
  }
  if (slot.raceClassRaw && creature) {
    const [raceRaw, classRaw] = slot.raceClassRaw.split('/').map((part) => collapseWhitespace(part));
    if (raceRaw && classRaw) {
      const raceOk = phraseKey(raceRaw) === phraseKey(creature.race) || phraseKey(raceRaw) === phraseKey(creature.name);
      const classOk = phraseKey(classRaw) === phraseKey(creature.klass);
      if (!raceOk || !classOk) {
        const warning = `Slot ${slotIndex + 1}: printed “${slot.raceClassRaw}” differs from ${creature.name} (${creature.race} / ${creature.klass}); the line was read as race / class and not imported.`;
        if (!draft.warnings.includes(warning)) draft.warnings.push(warning);
        slot.notes.push(`Printed “${slot.raceClassRaw}” read as race / class (data: ${creature.race} / ${creature.klass}).`);
      }
    }
  }

  // Base stats are printed but not modeled in Atlas → skip + note (never guess "(9)").
  if (statsA) {
    slot.hasStats = true;
  } else if (/\b(?:Health|Attack|Intelligence|Defense|Speed)\s*(?:\([^)]*\))?\s*:/i.test(flat)) {
    slot.hasStats = true;
  }

  // Innate trait (name + wrapped description; description is ignored — Atlas data holds it).
  if (innateA) {
    const region = flat.slice(innateA.valueStart, nextAnchorStart(innateA)).trim();
    const tokens = tokenize(region);
    const hit = tokens.length > 0 ? matchPhraseAt(tokens, 0, lookup.traits) : null;
    if (hit) {
      slot.innateTraitId = hit.value.id;
      slot.innateTraitName = hit.value.name;
      slot.innateTraitRaw = region.slice(tokens[0]!.start, tokens[hit.length - 1]!.end).trim();
      if (slot.creatureId && creature && creature.traitId && creature.traitId !== hit.value.id) {
        const dataTrait = lookup.traits.map.get(phraseKey(creature.traitId)) ?? null;
        const printed = `${hit.value.name}`;
        const own = dataTrait?.name ?? creature.traitName ?? creature.traitId;
        const warning = `Slot ${slotIndex + 1}: printed Innate Trait “${printed}” differs from ${creature.name}'s data trait “${own}”; innate traits come from the creature, so the printed trait was noted but not applied.`;
        if (!draft.warnings.includes(warning)) draft.warnings.push(warning);
        slot.notes.push(`Printed innate trait “${printed}” differs from data trait “${own}”.`);
      }
    } else if (region) {
      const rawTrait = guessTraitNameRaw(region);
      slot.innateTraitRaw = rawTrait;
      const suggestion = suggestName(rawTrait, data.traits ?? []);
      pushIssue(slot, {
        kind: 'unknown-trait',
        field: 'innateTrait',
        raw: rawTrait,
        ...(suggestion ? { suggestion } : {}),
        message: withSuggestion(`Innate Trait “${rawTrait}” was not recognized; the creature's data trait stays in effect.`, suggestion),
      });
    }
  }

  // Artifact.
  if (artifactA) {
    parseArtifactRegion(flat.slice(artifactA.valueStart, nextAnchorStart(artifactA)), slot, draft, data, lookup);
  }

  // Spell Gems.
  if (spellsA) {
    const gemRegion = flat.slice(spellsA.valueStart, nextAnchorStart(spellsA)).trim();
    if (!gemRegion) {
      const warning = `Slot ${slotIndex + 1}: “Spell Gems:” had no readable spell names; gems were left empty.`;
      if (!draft.warnings.includes(warning)) draft.warnings.push(warning);
    }
    parseGemsRegion(gemRegion, slot, draft, data, lookup);
  }

  // Relic.
  if (relicA) {
    parseRelicRegion(flat.slice(relicA.valueStart, flat.length), slot, draft, data, lookup);
  }

  return slot;
}

// ---------------------------------------------------------------------------
// Main parser
// ---------------------------------------------------------------------------

/**
 * Parse a Siralim in-game export text into a draft (pure, never throws). Partial/truncated
 * input imports whatever is readable and lists everything else in `unresolved`/`unknownLines`.
 */
export function parseSiralimExport(raw: string, data: AppData): SiralimExportDraft {
  try {
    return parseSiralimExportInner(String(raw ?? ''), data);
  } catch (err) {
    const draft = emptyExportDraft();
    const message = err instanceof Error ? err.message : String(err);
    draft.warnings.push(`The export text could not be fully parsed (${clip(message, 120)}); nothing was imported.`);
    return draft;
  }
}

function parseSiralimExportInner(raw: string, data: AppData): SiralimExportDraft {
  const draft = emptyExportDraft();
  const lookup = exportLookup(data);
  const topIssues: SiralimExportIssue[] = [];

  draft.truncated = detectTruncated(raw);
  if (draft.truncated) {
    draft.warnings.push(
      'Pasted text may be truncated — it ends with a separator or an incomplete field; later creatures or sections may be missing.',
    );
  }

  const { preamble, sections: rawSections } = splitSections(raw);
  const rawSectionList: RawSection[] = [];

  if (rawSections.length === 0) {
    if (/\b(?:Level\s+\d+|Spell Gems\s*:|Innate Trait\s*:)/i.test(raw)) {
      rawSectionList.push({ name: 'CREATURES', body: raw });
    } else {
      for (const line of raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
        draft.unknownLines.push(clip(line));
      }
      draft.warnings.push('No CHARACTER or CREATURES section was found in this text.');
    }
  } else {
    if (preamble.trim()) rawSectionList.push({ name: 'PREAMBLE', body: preamble });
    rawSectionList.push(...rawSections);
  }

  const characterBodies: string[] = [];
  const creatureBodies: string[] = [];
  for (const section of rawSectionList) {
    if (section.name === 'CHARACTER') {
      characterBodies.push(section.body);
      if (!draft.sections.includes('CHARACTER')) draft.sections.push('CHARACTER');
    } else if (section.name === 'CREATURES') {
      creatureBodies.push(section.body);
      if (!draft.sections.includes('CREATURES')) draft.sections.push('CREATURES');
    } else {
      if (!draft.sections.includes(section.name)) draft.sections.push(section.name);
      const lines = section.body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length === 0) {
        const flat = collapseWhitespace(section.body);
        if (flat) lines.push(flat);
      }
      for (const line of lines) {
        draft.unknownLines.push(`[${section.name}] ${clip(line)}`);
      }
      draft.notes.push(
        `Section “${section.name}” is not parsed yet (${lines.length} line${lines.length === 1 ? '' : 's'} kept in the not-parsed list).`,
      );
    }
  }

  if (characterBodies.length > 0) {
    parseCharacterSection(characterBodies[0]!, data, lookup, draft, topIssues);
    for (const extra of characterBodies.slice(1)) {
      for (const line of extra.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
        draft.unknownLines.push(`[CHARACTER] ${clip(line)}`);
      }
    }
  }

  let chunkCount = 0;
  for (const body of creatureBodies) {
    for (const chunk of splitCreatureChunks(body)) {
      chunkCount += 1;
      if (draft.slots.length >= 6) {
        const rawName = collapseWhitespace(chunk);
        topIssues.push({
          kind: 'extra-slot',
          field: 'creatures',
          raw: clip(rawName, 80),
          message: `More than 6 creatures were printed; extra creature “${clip(rawName, 60)}” was skipped.`,
        });
        draft.unknownLines.push(`[extra creature] ${clip(rawName)}`);
        continue;
      }
      const slot = parseCreatureChunk(chunk, draft.slots.length, data, lookup, draft, topIssues);
      if (slot) draft.slots.push(slot);
    }
  }

  if (creatureBodies.length > 0 && draft.slots.length === 0 && chunkCount > 0) {
    draft.warnings.push('No creatures could be read from the CREATURES section.');
  }

  // Global notes + missing fields (only what the user must fill in manually).
  const hasArtifact = draft.slots.some((slot) => slot.artifact.present);
  const hasGems = draft.slots.some((slot) => slot.gems.length > 0) || /\bSpell Gems\s*:/i.test(raw);
  const hasStats = draft.slots.some((slot) => slot.hasStats);
  const hasRaceClass = draft.slots.some((slot) => !!slot.raceClassRaw);
  const hasRolls = draft.slots.some(
    (slot) => slot.artifact.statEntries.some((entry) => entry.rollPct != null) || slot.artifact.trickEntries.some((entry) => entry.rollPct != null),
  );
  const hasUnparsedNether = draft.slots.some((slot) => slot.artifact.netherState === 'unparsed');

  if (!draft.specId) {
    draft.missingFields.push('Specialization — not printed or not recognized in this paste.');
  }
  if (!draft.characterName && characterBodies.length === 0) {
    draft.missingFields.push('Character name — CHARACTER section not found in this paste.');
  }
  if (hasArtifact) {
    draft.missingFields.push('Artifact tier — not printed in this export; set 1–50 manually.');
    if (draft.slots.some((slot) => slot.artifact.present && !slot.artifact.typeId)) {
      draft.missingFields.push('Artifact type — not printed or not recognized.');
    }
  }
  if (hasGems) {
    draft.missingFields.push('Spell Gem tiers — not printed in this export; set 1–15 manually.');
    draft.missingFields.push('Spell Gem properties — not printed in this export; choose after setting tiers.');
  }
  if (hasUnparsedNether) {
    draft.missingFields.push('Nether Stone blueprint — printed Nether content is not parsed yet; Nether was left disabled.');
  }

  if (hasStats) {
    draft.notes.push('Base stats printed in the export (Health, Attack, Intelligence, Defense, Speed) are not stored in Atlas and were skipped; the Intelligence(…) notation was not interpreted.');
  }
  if (hasRaceClass) {
    draft.notes.push('Race / class lines (for example “Animatus / Death”) are read as race / class. The export does not print fusion partners, so creatures import unfused.');
  } else if (draft.slots.length > 0) {
    draft.notes.push('The export text does not print fusion partners; creatures import unfused.');
  }
  if (hasRolls) {
    draft.notes.push('Artifact percentage rolls (for example 59% Intelligence) are not stored in Atlas; the socketed materials were kept and the percentages were dropped.');
  }
  if (hasArtifact) {
    draft.notes.push('Artifact tiers are not printed; the Artifact was imported with tier unset (0) so validation flags it until you set it.');
  }
  if (draft.slots.some((slot) => slot.gems.length > 0)) {
    draft.notes.push('Spell Gem tiers and properties are not printed; gems were imported with tier unset (0) and no properties.');
  }
  if (!hasUnparsedNether && draft.slots.some((slot) => slot.artifact.netherState === 'empty')) {
    draft.notes.push('An empty Nether Slot marker was printed; Nether stays disabled.');
  }
  draft.notes.push('Specialization perks, Anointments, Cards and Guild targets are not printed in this export; they stay at their empty defaults.');

  draft.unresolved = [...topIssues, ...draft.slots.flatMap((slot) => slot.unresolved)];
  const slotUnknown = draft.slots.flatMap((slot) => slot.unknownLines);
  draft.unknownLines = [...draft.unknownLines, ...slotUnknown];
  draft.buildName = siralimExportBuildName(draft).slice(0, 120) || 'In-game export build';
  return draft;
}

// ---------------------------------------------------------------------------
// Draft → Build
// ---------------------------------------------------------------------------

function estimatedGemCapacity(
  build: Build,
  slotIndex: number,
  data: AppData,
  index?: DataIndexes,
): number {
  if (index) return creatureGemCapacity(build, slotIndex, data, index).max;
  const slot = build.party[slotIndex]!;
  let capacity = defaultGemSlots(data) + Math.max(0, Math.min(MANUAL_GEM_SLOT_CAP, slot.gemSlotBonus ?? 0));
  const slotModIds = new Set(
    (data.artifactMods ?? []).filter((mod) => mod.key === 'SPELLGEMSLOTS').map((mod) => mod.id),
  );
  for (const modId of slot.artifact.trickSlots) {
    if (modId && slotModIds.has(modId)) capacity += 1;
  }
  if (slot.nether.enabled) capacity += Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0));
  return capacity;
}

function buildSlotNote(ds: SiralimExportSlotDraft): string {
  const parts: string[] = ['In-game export'];
  const missing: string[] = [];
  if (ds.artifact.present) missing.push('artifact tier');
  if (ds.gems.length > 0) missing.push('gem tiers/properties');
  if (missing.length > 0) parts.push(`not printed: ${missing.join(', ')}`);
  for (const note of ds.notes) parts.push(note);
  const unresolved = ds.unresolved.map((issue) => issue.raw || issue.message).filter(Boolean);
  if (unresolved.length > 0) parts.push(`unresolved: ${unresolved.join(', ')}`);
  if (ds.unknownLines.length > 0) parts.push(`not parsed: ${ds.unknownLines.join(' | ')}`);
  const text = parts.join(' · ');
  return text.length > 500 ? `${text.slice(0, 499)}…` : text;
}

function buildNotes(draft: SiralimExportDraft): string {
  const lines: string[] = [];
  const who = [draft.characterName, draft.specName].filter(Boolean).join(', ');
  lines.push(`Imported from Siralim in-game export${who ? ` (${who})` : ''}.`);
  if (draft.truncated) lines.push('Note: the pasted text may be truncated — later creatures or sections may be missing.');
  if (draft.missingFields.length > 0) {
    lines.push('Not printed — fill in later:');
    for (const field of draft.missingFields) lines.push(`- ${field}`);
  }
  if (draft.notes.length > 0) {
    lines.push('Import notes:');
    for (const note of draft.notes) lines.push(`- ${note}`);
  }
  if (draft.unresolved.length > 0) {
    lines.push('Unresolved (left empty):');
    for (const issue of draft.unresolved) lines.push(`- ${issue.raw ? `“${issue.raw}”: ` : ''}${issue.message}`);
  }
  if (draft.unknownLines.length > 0) {
    lines.push('Not parsed yet (kept for reference):');
    for (const line of draft.unknownLines.slice(0, 12)) lines.push(`- ${line}`);
    if (draft.unknownLines.length > 12) lines.push(`- …and ${draft.unknownLines.length - 12} more line(s).`);
  }
  return lines.join('\n').slice(0, 6000);
}

/**
 * Convert an export draft into an Atlas Build. Printed fields are imported; missing fields
 * stay UNSET: artifact tier = 0, gem tier = 0, propertyIds nulls, nether disabled, fusion
 * null, personality omitted when unset. Printed Spell Gems beyond the modeled capacity keep
 * all gems by recording the difference as manual Spell Gem slots (`gemSlotBonus`) — an
 * explicit, visible adjustment rather than dropping printed gems.
 */
export function draftToBuild(draft: SiralimExportDraft, data: AppData, index?: DataIndexes): Build {
  const build = createEmptyBuild(data?.meta?.snapshot ?? 'unknown', (draft?.buildName || siralimExportBuildName(draft ?? {})).slice(0, 120));
  build.specializationId = draft?.specId ?? null;

  const slotDrafts = new Map<number, SiralimExportSlotDraft>();
  for (const ds of Array.isArray(draft?.slots) ? draft.slots : []) {
    if (ds && Number.isInteger(ds.index) && ds.index >= 0 && ds.index < 6) slotDrafts.set(ds.index, ds);
  }

  for (let i = 0; i < 6; i += 1) {
    const ds = slotDrafts.get(i);
    if (!ds) continue;
    const slot = build.party[i]!;
    slot.creatureId = ds.creatureId ?? null;
    slot.fusionId = null;
    if (ds.personalityId) slot.personality = ds.personalityId;
    else delete slot.personality;

    const art = ds.artifact;
    if (art?.present) {
      slot.artifact = {
        typeId: art.typeId ?? null,
        tier: 0,
        extraUpgrade: false,
        statSlots: [0, 1, 2].map((statIndex) => art.statSlots?.[statIndex] ?? null),
        trickSlots: [0, 1].map((trickIndex) => art.trickSlots?.[trickIndex] ?? null),
        spellSlotId: art.spellSlotId ?? null,
      };
      slot.artifactTraitId = art.traitId ?? null;
    } else {
      slot.artifact = makeEmptyArtifact();
      slot.artifactTraitId = null;
    }
    slot.nether = makeEmptyNether();
    slot.gems = (ds.gems ?? []).map((gem) => ({
      spellId: gem.spellId ?? null,
      tier: 0,
      propertyIds: [null, null, null],
    }));
    slot.notes = buildSlotNote(ds);
  }

  // Size gem arrays against the real data capacity; keep every printed gem by recording
  // any unmodeled extra slots as manual Spell Gem slots (gemSlotBonus).
  for (let i = 0; i < 6; i += 1) {
    const ds = slotDrafts.get(i);
    if (!ds) continue;
    const slot = build.party[i]!;
    const printedCount = ds.gems?.length ?? 0;
    const touched = !!ds.creatureId || !!ds.artifact?.present || printedCount > 0;
    if (!touched) continue;
    const baseCapacity = estimatedGemCapacity(build, i, data, index);
    if (printedCount > baseCapacity) {
      const bonus = Math.min(MANUAL_GEM_SLOT_CAP, printedCount - baseCapacity);
      if (bonus > 0) slot.gemSlotBonus = bonus;
    }
    const capacity = estimatedGemCapacity(build, i, data, index);
    if (slot.gems.length < capacity) {
      const gems = slot.gems.slice();
      while (gems.length < capacity) gems.push(makeEmptyGem());
      slot.gems = gems;
    }
    if (printedCount > capacity) {
      const note = `${printedCount} printed Spell Gems exceed modeled capacity (${capacity}); extra gems beyond the manual slot cap may be trimmed by the build library.`;
      const next = `${slot.notes ? `${slot.notes} · ` : ''}${note}`;
      slot.notes = next.length > 500 ? `${next.slice(0, 499)}…` : next;
    }
  }

  const seenRelicIds = new Set<string>();
  (Array.isArray(draft?.relics) ? draft.relics : []).forEach((entry, idx) => {
    if (!entry || !entry.relicId || entry.rank == null) return;
    if (!Number.isFinite(entry.bearer) || entry.bearer < 0 || entry.bearer > 5) return;
    let id = `export_relic_${idx}_${entry.relicId.replace(/^relic:/, '')}`;
    while (seenRelicIds.has(id)) id = `${id}_x`;
    seenRelicIds.add(id);
    build.relics.push({
      id,
      relicId: entry.relicId,
      bearer: Math.round(entry.bearer),
      rank: Math.max(1, Math.round(entry.rank)),
    });
  });

  build.notes = buildNotes(draft ?? emptyExportDraft());
  return build;
}
