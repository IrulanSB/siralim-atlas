/**
 * Pure Riddle Dwarf solver: parses the four installed Siralim Ultimate 2.0 riddle
 * templates and answers keyword lookups from committed creatures, spells and
 * reference.godsAndRealms. No network or state; every answer comes from data.
 */
import { sourceLabel, type SourceLabel } from './sourceLabels';

export type RiddleKind = 'creature-class' | 'spell-class' | 'god-realm' | 'realm-god';
export type RiddleSubjectKind = 'creature' | 'spell' | 'god' | 'realm';

export interface RiddleTemplate {
  id: string;
  kind: RiddleKind;
  subject: RiddleSubjectKind;
  text: string;
  source: string;
}

/** Curated fallback mirrors rules.riddleTemplates (installed 2.0 dialog strings). */
export const DEFAULT_RIDDLE_TEMPLATES: readonly RiddleTemplate[] = [
  { id: 'L_D_RIDDLE1', kind: 'creature-class', subject: 'creature', text: 'What class does the {1} belong to?', source: 'game-files' },
  { id: 'L_D_RIDDLE2', kind: 'god-realm', subject: 'god', text: '{1} rules over which Realm?', source: 'game-files' },
  { id: 'L_D_RIDDLE3', kind: 'realm-god', subject: 'realm', text: 'Which god rules over {1}?', source: 'game-files' },
  { id: 'L_D_RIDDLE4', kind: 'spell-class', subject: 'spell', text: 'What class does the {1} spell belong to?', source: 'game-files' },
];

export interface RiddleData {
  creatures: ReadonlyArray<{ id: string; name: string; klass?: string | null }>;
  spells: ReadonlyArray<{ id: string; name: string; klass?: string | null }>;
  reference: { godsAndRealms: ReadonlyArray<{ god: string; realm: string }> };
  rules?: unknown;
}

export interface ParsedRiddle {
  kind: RiddleKind;
  templateId: string;
  template: string;
  templateSource: string;
  subject: string;
  subjectKind: RiddleSubjectKind;
}

export type RiddleParseResult =
  | { status: 'empty' }
  | { status: 'parsed'; parsed: ParsedRiddle }
  | { status: 'unknown'; text: string };

export interface RiddleAnswerRow {
  id: string;
  fact: RiddleKind;
  entityKind: RiddleSubjectKind;
  entityLabel: string;
  entityId?: string;
  entityName: string;
  question: string;
  factLabel: string;
  answer: string;
  answerLabel: string;
  source: SourceLabel;
  sourceToken: 'both';
  href: string;
  normalizedName: string;
}

export interface RiddleIndex {
  templates: RiddleTemplate[];
  rows: RiddleAnswerRow[];
  creatureByName: Map<string, RiddleAnswerRow>;
  spellByName: Map<string, RiddleAnswerRow>;
  godByName: Map<string, RiddleAnswerRow>;
  realmByName: Map<string, RiddleAnswerRow>;
  counts: { creatures: number; spells: number; gods: number; realms: number };
}

export interface RiddleKeywordResult {
  query: string;
  rows: RiddleAnswerRow[];
  total: number;
  exact: boolean;
}

export interface RiddleSolveResult {
  raw: string;
  cleaned: string;
  parseStatus: 'empty' | 'parsed' | 'unknown';
  parsed: ParsedRiddle | null;
  answer: RiddleAnswerRow | null;
  subjectIssue: string | null;
  unknownRiddle: boolean;
  keyword: RiddleKeywordResult | null;
  related: RiddleKeywordResult | null;
}

const KINDS: readonly RiddleKind[] = ['creature-class', 'spell-class', 'god-realm', 'realm-god'];
const SUBJECT_KINDS: readonly RiddleSubjectKind[] = ['creature', 'spell', 'god', 'realm'];
const PARSE_PRIORITY: readonly RiddleKind[] = ['spell-class', 'creature-class', 'realm-god', 'god-realm'];
const FACT_ORDER: Record<RiddleKind, number> = { 'creature-class': 0, 'spell-class': 1, 'god-realm': 2, 'realm-god': 3 };

const FACT_LABELS: Record<RiddleKind, string> = {
  'creature-class': 'Class',
  'spell-class': 'Class',
  'god-realm': 'Realm',
  'realm-god': 'God',
};

const ENTITY_LABELS: Record<RiddleSubjectKind, string> = {
  creature: 'Creature',
  spell: 'Spell',
  god: 'God',
  realm: 'Realm',
};

const SUBJECT_PLURAL: Record<RiddleSubjectKind, string> = {
  creature: 'creatures',
  spell: 'spells',
  god: 'gods',
  realm: 'realms',
};

const STOP_WORDS = new Set([
  'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how', 'does', 'do', 'did', 'is', 'are',
  'was', 'were', 'the', 'this', 'that', 'these', 'those', 'belong', 'belongs', 'spell', 'spells', 'class',
  'classes', 'rules', 'rule', 'over', 'realm', 'realms', 'god', 'gods', 'creature', 'creatures', 'riddle',
  'riddles', 'dwarf', 'please', 'tell', 'about', 'and', 'for', 'with', 'from', 'into', 'have', 'has', 'can',
  'could', 'would', 'should', 'you', 'your', 'know', 'answer', 'correct', 'stoyakoff', 'hello', 'stoyakoff:',
]);

/** Normalize curly quotes, exotic spaces and whitespace; lowercase for matching. */
export function normalizeRiddleText(value: string): string {
  return String(value ?? '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC\uFF07]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g, '"')
    .replace(/[\u00A0\u2007\u202F\u3000]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Display-cleaned input: curly quotes normalized, optional Stoyakoff: prefix and outer quotes stripped. */
export function cleanRiddleInput(raw: string): string {
  let text = String(raw ?? '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC\uFF07]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g, '"')
    .replace(/[\u00A0\u2007\u202F\u3000]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (let i = 0; i < 2; i += 1) {
    const next = text.replace(/^stoyakoff\s*:\s*/i, '').trim();
    if (next === text) break;
    text = next;
  }
  if (text.length > 1) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      text = text.slice(1, -1).trim();
    }
  }
  return text;
}

function isRiddleKind(value: unknown): value is RiddleKind {
  return typeof value === 'string' && (KINDS as readonly string[]).includes(value);
}

function isSubjectKind(value: unknown): value is RiddleSubjectKind {
  return typeof value === 'string' && (SUBJECT_KINDS as readonly string[]).includes(value);
}

export function resolveRiddleTemplates(rules: unknown): RiddleTemplate[] {
  const raw = rules && typeof rules === 'object' ? (rules as { riddleTemplates?: unknown }).riddleTemplates : null;
  if (!Array.isArray(raw)) return [...DEFAULT_RIDDLE_TEMPLATES];
  const out: RiddleTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id === 'string' && entry.id.trim()
      && typeof entry.text === 'string' && entry.text.includes('{1}')
      && isRiddleKind(entry.kind) && isSubjectKind(entry.subject)
      && typeof entry.source === 'string' && entry.source.trim()
    ) {
      out.push({
        id: entry.id,
        kind: entry.kind,
        subject: entry.subject,
        text: entry.text,
        source: entry.source,
      });
    }
  }
  return out.length === 4 && new Set(out.map((t) => t.kind)).size === 4
    ? out
    : [...DEFAULT_RIDDLE_TEMPLATES];
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function templateRegex(template: string): RegExp {
  const parts = template.split('{1}');
  const pattern = parts.map((part, index) => {
    let escaped = escapeRegex(part);
    if (index === parts.length - 1) escaped = escaped.replace(/\\\?\s*$/, '[?.!]?');
    return escaped.replace(/ /g, '\\s+');
  }).join('(.+?)');
  return new RegExp(`^${pattern}$`, 'i');
}

function cleanSubject(value: string): string {
  let text = value.replace(/\s+/g, ' ').trim();
  text = text.replace(/[?.!]+$/g, '').trim();
  if (text.length > 1) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) text = text.slice(1, -1).trim();
  }
  return text;
}

/** Parse pasted riddle text against the four templates (spell template checked before creature). */
export function parseRiddleInput(raw: string, templates: readonly RiddleTemplate[] = DEFAULT_RIDDLE_TEMPLATES): RiddleParseResult {
  const cleaned = cleanRiddleInput(raw);
  if (!cleaned) return { status: 'empty' };
  const byKind = new Map<RiddleKind, RiddleTemplate>();
  for (const template of templates) {
    if (!byKind.has(template.kind)) byKind.set(template.kind, template);
  }
  for (const kind of PARSE_PRIORITY) {
    const template = byKind.get(kind);
    if (!template) continue;
    const match = templateRegex(template.text).exec(cleaned);
    if (!match) continue;
    const subject = cleanSubject(match[1] ?? '');
    if (!subject) continue;
    return {
      status: 'parsed',
      parsed: {
        kind: template.kind,
        templateId: template.id,
        template: template.text,
        templateSource: template.source,
        subject,
        subjectKind: template.subject,
      },
    };
  }
  return { status: 'unknown', text: cleaned };
}

export function formatRiddleQuestion(templateText: string, subject: string): string {
  return templateText.replace('{1}', subject);
}

function codexCreatureHref(id: string): string {
  const params = new URLSearchParams();
  params.set('tab', 'creatures');
  params.set('entryTab', 'creatures');
  params.set('entry', id);
  return `/codex?${params.toString()}`;
}

function codexSpellHref(id: string): string {
  const params = new URLSearchParams();
  params.set('tab', 'spells');
  params.set('entryTab', 'spells');
  params.set('entry', id);
  return `/codex?${params.toString()}`;
}

function codexReferenceHref(query: string): string {
  const params = new URLSearchParams();
  params.set('tab', 'reference');
  params.set('q', query);
  return `/codex?${params.toString()}`;
}

/** Build the four-fact lookup index from committed data. */
export function buildRiddleIndex(data: RiddleData): RiddleIndex {
  const templates = resolveRiddleTemplates(data.rules);
  const byKind = new Map<RiddleKind, RiddleTemplate>();
  for (const template of templates) {
    if (!byKind.has(template.kind)) byKind.set(template.kind, template);
  }
  const templateText = (kind: RiddleKind): string => byKind.get(kind)?.text ?? DEFAULT_RIDDLE_TEMPLATES.find((t) => t.kind === kind)!.text;
  const rows: RiddleAnswerRow[] = [];
  const creatureByName = new Map<string, RiddleAnswerRow>();
  const spellByName = new Map<string, RiddleAnswerRow>();
  const godByName = new Map<string, RiddleAnswerRow>();
  const realmByName = new Map<string, RiddleAnswerRow>();

  const add = (row: RiddleAnswerRow, map: Map<string, RiddleAnswerRow>) => {
    rows.push(row);
    if (!map.has(row.normalizedName)) map.set(row.normalizedName, row);
  };

  for (const creature of data.creatures) {
    const name = String(creature.name ?? '').trim();
    const klass = String(creature.klass ?? '').trim();
    if (!name || !klass) continue;
    const fact: RiddleKind = 'creature-class';
    add({
      id: `${fact}:${creature.id}`,
      fact,
      entityKind: 'creature',
      entityLabel: ENTITY_LABELS.creature,
      entityId: creature.id,
      entityName: name,
      question: formatRiddleQuestion(templateText(fact), name),
      factLabel: FACT_LABELS[fact],
      answer: klass,
      answerLabel: `${FACT_LABELS[fact]}: ${klass}`,
      source: sourceLabel('game-files+wiki'),
      sourceToken: 'both',
      href: codexCreatureHref(creature.id),
      normalizedName: normalizeRiddleText(name),
    }, creatureByName);
  }

  for (const spell of data.spells) {
    const name = String(spell.name ?? '').trim();
    const klass = String(spell.klass ?? '').trim();
    if (!name || !klass) continue;
    const fact: RiddleKind = 'spell-class';
    add({
      id: `${fact}:${spell.id}`,
      fact,
      entityKind: 'spell',
      entityLabel: ENTITY_LABELS.spell,
      entityId: spell.id,
      entityName: name,
      question: formatRiddleQuestion(templateText(fact), name),
      factLabel: FACT_LABELS[fact],
      answer: klass,
      answerLabel: `${FACT_LABELS[fact]}: ${klass}`,
      source: sourceLabel('game-files+wiki'),
      sourceToken: 'both',
      href: codexSpellHref(spell.id),
      normalizedName: normalizeRiddleText(name),
    }, spellByName);
  }

  for (const pair of data.reference?.godsAndRealms ?? []) {
    const god = String(pair.god ?? '').trim();
    const realm = String(pair.realm ?? '').trim();
    if (!god || !realm) continue;
    const godFact: RiddleKind = 'god-realm';
    add({
      id: `${godFact}:${normalizeRiddleText(god)}`,
      fact: godFact,
      entityKind: 'god',
      entityLabel: ENTITY_LABELS.god,
      entityName: god,
      question: formatRiddleQuestion(templateText(godFact), god),
      factLabel: FACT_LABELS[godFact],
      answer: realm,
      answerLabel: `${FACT_LABELS[godFact]}: ${realm}`,
      source: sourceLabel('game-files+wiki'),
      sourceToken: 'both',
      href: codexReferenceHref(god),
      normalizedName: normalizeRiddleText(god),
    }, godByName);

    const realmFact: RiddleKind = 'realm-god';
    add({
      id: `${realmFact}:${normalizeRiddleText(realm)}`,
      fact: realmFact,
      entityKind: 'realm',
      entityLabel: ENTITY_LABELS.realm,
      entityName: realm,
      question: formatRiddleQuestion(templateText(realmFact), realm),
      factLabel: FACT_LABELS[realmFact],
      answer: god,
      answerLabel: `${FACT_LABELS[realmFact]}: ${god}`,
      source: sourceLabel('game-files+wiki'),
      sourceToken: 'both',
      href: codexReferenceHref(realm),
      normalizedName: normalizeRiddleText(realm),
    }, realmByName);
  }

  return {
    templates,
    rows,
    creatureByName,
    spellByName,
    godByName,
    realmByName,
    counts: {
      creatures: creatureByName.size,
      spells: spellByName.size,
      gods: godByName.size,
      realms: realmByName.size,
    },
  };
}

export function answerParsedRiddle(index: RiddleIndex, parsed: ParsedRiddle): RiddleAnswerRow | null {
  const key = normalizeRiddleText(parsed.subject);
  if (!key) return null;
  switch (parsed.kind) {
    case 'creature-class': return index.creatureByName.get(key) ?? null;
    case 'spell-class': return index.spellByName.get(key) ?? null;
    case 'god-realm': return index.godByName.get(key) ?? null;
    case 'realm-god': return index.realmByName.get(key) ?? null;
  }
}

function compactText(value: string): string {
  return value.replace(/[^a-z0-9]/g, '');
}

interface ScoredRow {
  row: RiddleAnswerRow;
  score: number;
  exact: boolean;
}

function scoreRow(row: RiddleAnswerRow, queryNorm: string): ScoredRow | null {
  if (!queryNorm) return null;
  const name = row.normalizedName;
  if (!name) return null;
  if (name === queryNorm) return { row, score: 1000, exact: true };
  const qCompact = compactText(queryNorm);
  const nCompact = compactText(name);
  if (qCompact && qCompact === nCompact) return { row, score: 960, exact: false };
  const lengthPenalty = Math.min(90, Math.abs(name.length - queryNorm.length));
  if (name.startsWith(queryNorm)) return { row, score: 860 - lengthPenalty, exact: false };
  const wordStart = new RegExp(`(^|\\s|[^a-z0-9])${queryNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name);
  if (wordStart) return { row, score: 800 - lengthPenalty, exact: false };
  if (qCompact.length >= 2 && nCompact.startsWith(qCompact)) return { row, score: 760 - Math.min(80, nCompact.length - qCompact.length), exact: false };
  const queryTokens = queryNorm.split(/[^a-z0-9']+/).filter(Boolean);
  const nameTokens = name.split(/[^a-z0-9']+/).filter(Boolean);
  if (queryTokens.length > 1 && queryTokens.every((token) => nameTokens.some((word) => word.startsWith(token)))) {
    return { row, score: 720 - lengthPenalty, exact: false };
  }
  const at = name.indexOf(queryNorm);
  if (at >= 0) return { row, score: 640 - Math.min(80, at * 2) - lengthPenalty, exact: false };
  if (qCompact.length >= 3 && nCompact.includes(qCompact)) {
    return { row, score: 560 - Math.min(80, nCompact.indexOf(qCompact) * 2), exact: false };
  }
  if (queryTokens.length === 1 && queryTokens[0].length >= 3) {
    const token = queryTokens[0];
    if (nameTokens.some((word) => word.startsWith(token))) return { row, score: 500 - lengthPenalty, exact: false };
  }
  return null;
}

function compareScored(a: ScoredRow, b: ScoredRow): number {
  return b.score - a.score
    || FACT_ORDER[a.row.fact] - FACT_ORDER[b.row.fact]
    || a.row.entityName.length - b.row.entityName.length
    || a.row.entityName.localeCompare(b.row.entityName)
    || a.row.id.localeCompare(b.row.id);
}

function finishKeywordResult(query: string, scored: ScoredRow[], limit: number): RiddleKeywordResult {
  scored.sort(compareScored);
  const exactMatches = scored.filter((item) => item.exact);
  const chosen = exactMatches.length > 0 ? exactMatches : scored;
  const rows = chosen.slice(0, limit).map((item) => item.row);
  return { query, rows, total: chosen.length, exact: exactMatches.length > 0 };
}

/** Keyword/name search across all four facts (creature/spell class, god/realm pair). */
export function searchRiddleKeywords(index: RiddleIndex, rawQuery: string, limit = 12): RiddleKeywordResult {
  const queryNorm = normalizeRiddleText(rawQuery);
  if (!queryNorm) return { query: rawQuery, rows: [], total: 0, exact: false };
  const scored: ScoredRow[] = [];
  for (const row of index.rows) {
    const hit = scoreRow(row, queryNorm);
    if (hit) scored.push(hit);
  }
  return finishKeywordResult(rawQuery, scored, limit);
}

export function extractRiddleKeywords(text: string): string[] {
  const words = normalizeRiddleText(text)
    .replace(/[^a-z0-9'\s-]+/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return [...new Set(words)];
}

/** Token fallback for unrecognized riddle sentences: matches rows by each meaningful word. */
export function searchRiddleTokens(index: RiddleIndex, text: string, limit = 12): RiddleKeywordResult {
  const tokens = extractRiddleKeywords(text);
  const best = new Map<string, ScoredRow>();
  for (const token of tokens) {
    const scored: ScoredRow[] = [];
    for (const row of index.rows) {
      const hit = scoreRow(row, token);
      if (hit) scored.push(hit);
    }
    for (const hit of scored) {
      const prev = best.get(hit.row.id);
      if (!prev || hit.score > prev.score) best.set(hit.row.id, hit);
    }
  }
  return finishKeywordResult(text, [...best.values()], limit);
}

function looksLikeRiddleSentence(text: string): boolean {
  if (!text) return false;
  if (/[?]$/.test(text)) return true;
  if (/^(what|which|who|whom|whose|where|when|why|how|does|do|is|are|can|could|would|should)\b/i.test(text)) return true;
  if (/\briddle\b/i.test(text)) return true;
  const words = text.split(/\s+/).filter(Boolean);
  return words.length >= 5 && /\b(belong|rules?\s+over|realm|class|spell)\b/i.test(text);
}

export function solveRiddleInput(dataOrIndex: RiddleData | RiddleIndex, raw: string, limit = 12): RiddleSolveResult {
  const index = 'rows' in dataOrIndex && 'creatureByName' in dataOrIndex
    ? dataOrIndex as RiddleIndex
    : buildRiddleIndex(dataOrIndex as RiddleData);
  const cleaned = cleanRiddleInput(raw);
  if (!cleaned) {
    return {
      raw, cleaned, parseStatus: 'empty', parsed: null, answer: null, subjectIssue: null,
      unknownRiddle: false, keyword: null, related: null,
    };
  }
  const parsedResult = parseRiddleInput(cleaned, index.templates);
  if (parsedResult.status === 'parsed') {
    const parsed = parsedResult.parsed;
    const answer = answerParsedRiddle(index, parsed);
    if (answer) {
      return {
        raw, cleaned, parseStatus: 'parsed', parsed, answer, subjectIssue: null,
        unknownRiddle: false, keyword: null, related: null,
      };
    }
    const subject = parsed.subject;
    const issue = `No ${parsed.subjectKind} named “${subject}” in committed ${SUBJECT_PLURAL[parsed.subjectKind]} data.`;
    let related = searchRiddleKeywords(index, subject, limit);
    if (related.rows.length === 0) {
      const tokenFallback = searchRiddleTokens(index, subject, limit);
      if (tokenFallback.rows.length > 0) related = tokenFallback;
    }
    return {
      raw, cleaned, parseStatus: 'parsed', parsed, answer: null, subjectIssue: issue,
      unknownRiddle: false, keyword: null, related: related.rows.length > 0 ? related : null,
    };
  }
  const unknownRiddle = looksLikeRiddleSentence(cleaned);
  let keyword = unknownRiddle
    ? searchRiddleTokens(index, cleaned, limit)
    : searchRiddleKeywords(index, cleaned, limit);
  if (!unknownRiddle && keyword.rows.length === 0) {
    const tokenFallback = searchRiddleTokens(index, cleaned, limit);
    if (tokenFallback.rows.length > 0) keyword = tokenFallback;
  }
  return {
    raw, cleaned, parseStatus: 'unknown', parsed: null, answer: null, subjectIssue: null,
    unknownRiddle, keyword: keyword.rows.length > 0 ? keyword : null, related: null,
  };
}
