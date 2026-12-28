/**
 * Copy-Macro text format (Workstream L).
 *
 * The editable copy format is the same one produced by `macroToText`: a macro name line,
 * then exact-wording command lines (`If <test group> <condition>, <action>`). Blank lines
 * separate multiple macros and lines starting with `#` are comments (ignored). Parsing is
 * pure and returns per-line OK/unresolved results so a preview can highlight editable
 * problems before adding macros to a build; it never guesses unknown wording.
 */
import type { MacroDef, MacroLineDef } from './types';
import {
  MACRO_ACTIONS,
  MACRO_CONDITIONS,
  MACRO_LABELS,
  MACRO_MAX_LINES,
  MACRO_TEST_GROUPS,
  macroDefaultName,
  macroTargetGroup,
  type MacroAction,
  type MacroActionParam,
  type MacroCondition,
  type MacroParamKindId,
  type MacroTestGroup,
} from '../data/macroReference';
import {
  MACRO_MAX_COUNT,
  normalizeMacroName,
  normalizeMacroParam,
  renderMacroLine,
  type MacroRenderContext,
} from './macros';

export { MACRO_MAX_COUNT, MACRO_MAX_LINES } from './macros';

export interface ParsedMacroLine {
  /** 1-based line number in the pasted text. */
  lineNumber: number;
  raw: string;
  status: 'ok' | 'unresolved';
  /** Parsed line when status is ok. */
  line?: MacroLineDef;
  /** Canonical rendered wording when status is ok. */
  text?: string;
  /** Human-readable reason when status is unresolved. */
  error?: string;
}

export interface ParsedMacroBlock {
  /** 0-based block index in the pasted text. */
  index: number;
  name: string;
  nameLineNumber: number;
  lines: ParsedMacroLine[];
  /** Macro assembled from OK lines (null only if the block has no usable name). */
  macro: MacroDef | null;
}

export interface MacroTextParseResult {
  blocks: ParsedMacroBlock[];
  /** Macros ready to add: blocks with at least one OK line, or a name-only empty macro. */
  macros: MacroDef[];
  /** Flattened unresolved line results for the editable preview. */
  unresolved: ParsedMacroLine[];
  counts: {
    macros: number;
    lines: number;
    ok: number;
    unresolved: number;
  };
  /** Structural notes (e.g. macro/line caps exceeded); not line-level parse failures. */
  errors: string[];
}

type ParamField = 'testGroupParam' | 'conditionParam' | 'actionParam' | 'actionTargetParam';

interface CaptureSpec {
  field: ParamField;
  kind: MacroParamKindId;
}

interface CompiledPiece {
  regex: RegExp;
  captures: CaptureSpec[];
  staticLength: number;
}

interface CompiledLeftCandidate extends CompiledPiece {
  group: MacroTestGroup;
  condition: MacroCondition;
}

interface CompiledActionCandidate extends CompiledPiece {
  action: MacroAction;
}

interface ReverseLookup {
  traits: Map<string, string>;
  spells: Map<string, string>;
  statuses: Map<string, { id: string; kind: string }>;
  minions: Map<string, string>;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function placeholderNumber(placeholder: string, fallback: number): number {
  const match = /^\{(\d+)\}$/.exec(placeholder);
  return match ? Number(match[1]) : fallback;
}

function escapeLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePiece(
  template: string,
  placeholderMap: ReadonlyMap<number, CaptureSpec>,
  fallbackCaptures: readonly CaptureSpec[],
): CompiledPiece {
  const parts = template.split(/\{(\d+)\}/g);
  const captures: CaptureSpec[] = [];
  let source = '';
  let staticLength = 0;
  let literalIndex = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    if (i % 2 === 0) {
      source += escapeLiteral(part);
      staticLength += part.length;
    } else {
      const n = Number(part);
      const capture = placeholderMap.get(n) ?? fallbackCaptures[literalIndex];
      literalIndex += 1;
      if (!capture) {
        source += escapeLiteral(`{${part}}`);
        staticLength += part.length + 2;
      } else {
        captures.push(capture);
        source += '(.+?)';
      }
    }
  }
  return {
    regex: new RegExp(`^${source}$`),
    captures,
    staticLength,
  };
}

function actionCaptureMap(action: MacroAction): Map<number, CaptureSpec> {
  const map = new Map<number, CaptureSpec>();
  action.params.forEach((param: MacroActionParam, index: number) => {
    const n = placeholderNumber(param.placeholder, index + 1);
    map.set(n, { field: param.field, kind: param.kind });
  });
  return map;
}

function buildLeftCandidates(): CompiledLeftCandidate[] {
  const out: CompiledLeftCandidate[] = [];
  for (const group of MACRO_TEST_GROUPS) {
    const groupMap = new Map<number, CaptureSpec>();
    if (group.param) groupMap.set(1, { field: 'testGroupParam', kind: group.param });
    const groupPiece = compilePiece(group.template, groupMap, group.param ? [{ field: 'testGroupParam', kind: group.param }] : []);
    for (const condition of MACRO_CONDITIONS) {
      const conditionMap = new Map<number, CaptureSpec>();
      if (condition.param) conditionMap.set(1, { field: 'conditionParam', kind: condition.param });
      const conditionPiece = compilePiece(
        condition.template,
        conditionMap,
        condition.param ? [{ field: 'conditionParam', kind: condition.param }] : [],
      );
      out.push({
        group,
        condition,
        regex: new RegExp(`^${groupPiece.regex.source.slice(1, -1)} ${conditionPiece.regex.source.slice(1, -1)}$`),
        captures: [...groupPiece.captures, ...conditionPiece.captures],
        staticLength: groupPiece.staticLength + 1 + conditionPiece.staticLength,
      });
    }
  }
  return out.sort((a, b) => (
    a.captures.length - b.captures.length
    || b.staticLength - a.staticLength
    || a.group.id.localeCompare(b.group.id)
    || a.condition.id.localeCompare(b.condition.id)
  ));
}

function buildActionCandidates(): CompiledActionCandidate[] {
  const out: CompiledActionCandidate[] = [];
  for (const action of MACRO_ACTIONS) {
    const fallback = action.params.map((param): CaptureSpec => ({ field: param.field, kind: param.kind }));
    const piece = compilePiece(action.template, actionCaptureMap(action), fallback);
    out.push({ action, ...piece });
  }
  return out.sort((a, b) => (
    a.captures.length - b.captures.length
    || b.staticLength - a.staticLength
    || a.action.id.localeCompare(b.action.id)
  ));
}

let leftCandidatesCache: CompiledLeftCandidate[] | null = null;
let actionCandidatesCache: CompiledActionCandidate[] | null = null;

function leftCandidates(): CompiledLeftCandidate[] {
  if (!leftCandidatesCache) leftCandidatesCache = buildLeftCandidates();
  return leftCandidatesCache;
}

function actionCandidates(): CompiledActionCandidate[] {
  if (!actionCandidatesCache) actionCandidatesCache = buildActionCandidates();
  return actionCandidatesCache;
}

function buildReverseLookup(ctx?: MacroRenderContext | null): ReverseLookup {
  const traits = new Map<string, string>();
  const traitList = ctx?.index?.traitById
    ? Array.from(ctx.index.traitById.values())
    : ctx?.data?.traits ?? [];
  for (const trait of traitList) traits.set(normalizeName(trait.name), trait.id);

  const spells = new Map<string, string>();
  const spellList = ctx?.index?.spellById
    ? Array.from(ctx.index.spellById.values())
    : ctx?.data?.spells ?? [];
  for (const spell of spellList) spells.set(normalizeName(spell.name), spell.id);

  const statuses = new Map<string, { id: string; kind: string }>();
  for (const status of ctx?.data?.reference?.statuses ?? []) {
    statuses.set(normalizeName(status.name), { id: status.id, kind: status.kind });
  }

  const minions = new Map<string, string>();
  for (const minion of ctx?.data?.reference?.minions ?? []) {
    minions.set(normalizeName(minion.name), minion.id);
  }
  return { traits, spells, statuses, minions };
}

type ResolveResult = { ok: true; value: string } | { ok: false; error: string };

function resolveParamValue(spec: CaptureSpec, raw: string, lookup: ReverseLookup): ResolveResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'A parameter value is missing.' };
  const { kind } = spec;
  if (kind === 'trait' || kind === 'spell' || kind === 'buff' || kind === 'debuff' || kind === 'minion') {
    if (kind === 'trait') {
      const id = lookup.traits.get(normalizeName(trimmed));
      return id ? { ok: true, value: id } : { ok: false, error: `Unknown trait "${trimmed}".` };
    }
    if (kind === 'spell') {
      const id = lookup.spells.get(normalizeName(trimmed));
      return id ? { ok: true, value: id } : { ok: false, error: `Unknown spell "${trimmed}".` };
    }
    if (kind === 'minion') {
      const id = lookup.minions.get(normalizeName(trimmed));
      return id ? { ok: true, value: id } : { ok: false, error: `Unknown minion "${trimmed}".` };
    }
    const status = lookup.statuses.get(normalizeName(trimmed));
    if (!status) return { ok: false, error: `Unknown ${kind} "${trimmed}".` };
    if (status.kind && status.kind.toLowerCase() !== kind) {
      return { ok: false, error: `"${trimmed}" is not a ${kind}.` };
    }
    return { ok: true, value: status.id };
  }
  if (kind === 'target') {
    if (macroTargetGroup(trimmed)) {
      const normalized = normalizeMacroParam('target', trimmed);
      return normalized ? { ok: true, value: normalized } : { ok: false, error: `Invalid target "${trimmed}".` };
    }
    const wanted = normalizeName(trimmed);
    const group = MACRO_TEST_GROUPS.find((g) => g.param === null && normalizeName(g.template) === wanted);
    if (!group) return { ok: false, error: `Unknown target "${trimmed}".` };
    return { ok: true, value: group.id };
  }
  const normalized = normalizeMacroParam(kind, trimmed);
  if (normalized === undefined) return { ok: false, error: `Invalid ${kind} value "${trimmed}".` };
  return { ok: true, value: normalized };
}

function resolveCaptured(
  captures: readonly CaptureSpec[],
  matches: readonly string[],
  lookup: ReverseLookup,
): { ok: true; values: Record<string, string> } | { ok: false; error: string } {
  const values: Record<string, string> = {};
  for (let i = 0; i < captures.length; i += 1) {
    const spec = captures[i]!;
    const result = resolveParamValue(spec, matches[i] ?? '', lookup);
    if (!result.ok) return result;
    values[spec.field] = result.value;
  }
  return { ok: true, values };
}

function parseCommandLine(
  rawLine: string,
  lookup: ReverseLookup,
  ctx?: MacroRenderContext | null,
): { line: MacroLineDef; text: string } | { error: string } {
  const ifLabel = MACRO_LABELS.if.text;
  const prefix = `${ifLabel} `;
  if (!rawLine.startsWith(prefix)) {
    return { error: `Line must start with "${ifLabel} ".` };
  }
  const body = rawLine.slice(prefix.length);
  const comma = body.indexOf(', ');
  if (comma < 0) return { error: 'Line must contain a condition followed by ", " and an action.' };
  const leftText = body.slice(0, comma);
  const actionText = body.slice(comma + 2);

  let actionMatch: { action: MacroAction; values: Record<string, string> } | null = null;
  let actionError: string | null = null;
  for (const candidate of actionCandidates()) {
    const match = candidate.regex.exec(actionText);
    if (!match) continue;
    const resolved = resolveCaptured(candidate.captures, match.slice(1), lookup);
    if (resolved.ok) {
      actionMatch = { action: candidate.action, values: resolved.values };
      break;
    }
    if (!actionError) actionError = resolved.error;
  }
  if (!actionMatch) {
    return { error: actionError ?? `Action "${actionText}" does not match any captured macro action.` };
  }

  let leftMatch: { group: MacroTestGroup; condition: MacroCondition; values: Record<string, string> } | null = null;
  let leftError: string | null = null;
  for (const candidate of leftCandidates()) {
    const match = candidate.regex.exec(leftText);
    if (!match) continue;
    const resolved = resolveCaptured(candidate.captures, match.slice(1), lookup);
    if (resolved.ok) {
      leftMatch = { group: candidate.group, condition: candidate.condition, values: resolved.values };
      break;
    }
    if (!leftError) leftError = resolved.error;
  }
  if (!leftMatch) {
    return { error: leftError ?? `Condition "${leftText}" does not match any captured test group and condition.` };
  }

  const line: MacroLineDef = {
    testGroupId: leftMatch.group.id,
    conditionId: leftMatch.condition.id,
    actionId: actionMatch.action.id,
  };
  if (leftMatch.values.testGroupParam !== undefined) line.testGroupParam = leftMatch.values.testGroupParam;
  if (leftMatch.values.conditionParam !== undefined) line.conditionParam = leftMatch.values.conditionParam;
  if (actionMatch.values.actionParam !== undefined) line.actionParam = actionMatch.values.actionParam;
  if (actionMatch.values.actionTargetParam !== undefined) line.actionTargetParam = actionMatch.values.actionTargetParam;
  const rendered = renderMacroLine(line, ctx);
  return { line, text: rendered.text };
}

/** Parse one command line in the Copy-Macro format. Exposed for tests/diagnostics. */
export function parseMacroLineText(
  raw: string,
  ctx?: MacroRenderContext | null,
): { line: MacroLineDef; text: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: 'Line is empty.' };
  return parseCommandLine(trimmed, buildReverseLookup(ctx), ctx);
}

/**
 * Parse pasted Copy-Macro text. Blank lines separate macros; `#` lines are ignored.
 * Unresolved lines are reported per line and skipped from the imported macro lines.
 */
export function parseMacroText(text: string, ctx?: MacroRenderContext | null): MacroTextParseResult {
  const source = typeof text === 'string' ? text : '';
  const lines = source.split(/\r?\n/);
  const lookup = buildReverseLookup(ctx);
  const blocks: ParsedMacroBlock[] = [];
  const errors: string[] = [];

  let currentName: string | null = null;
  let currentNameLine = 0;
  let currentLines: ParsedMacroLine[] = [];

  const finalize = () => {
    if (currentName === null) return;
    const index = blocks.length;
    const okLines = currentLines.filter((item) => item.status === 'ok' && item.line).map((item) => item.line!);
    if (okLines.length > MACRO_MAX_LINES) {
      errors.push(`Macro "${currentName}" has more than ${MACRO_MAX_LINES} lines; only the first ${MACRO_MAX_LINES} parsed lines were kept.`);
      okLines.length = MACRO_MAX_LINES;
    }
    const name = normalizeMacroName(currentName) || macroDefaultName(index + 1);
    const macro: MacroDef = {
      id: `macro_import_${index + 1}`,
      name,
      lines: okLines,
    };
    blocks.push({
      index,
      name,
      nameLineNumber: currentNameLine,
      lines: currentLines,
      macro,
    });
    currentName = null;
    currentNameLine = 0;
    currentLines = [];
  };

  lines.forEach((rawLine, i) => {
    const lineNumber = i + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) {
      finalize();
      return;
    }
    if (trimmed.startsWith('#')) return;
    if (currentName === null) {
      currentName = trimmed;
      currentNameLine = lineNumber;
      currentLines = [];
      return;
    }
    const parsed = parseCommandLine(trimmed, lookup, ctx);
    if ('line' in parsed) {
      currentLines.push({
        lineNumber,
        raw: rawLine,
        status: 'ok',
        line: parsed.line,
        text: parsed.text,
      });
    } else {
      currentLines.push({
        lineNumber,
        raw: rawLine,
        status: 'unresolved',
        error: parsed.error,
      });
    }
  });
  finalize();

  if (blocks.length > MACRO_MAX_COUNT) {
    errors.push(`Found ${blocks.length} macros; only the first ${MACRO_MAX_COUNT} can be imported.`);
  }
  const keptBlocks = blocks.slice(0, MACRO_MAX_COUNT);
  const imported = keptBlocks
    .filter((block) => (
      block.macro !== null
      && (block.macro.lines.length > 0 || !blockHasAnyCommand(block))
    ))
    .map((block) => block.macro!);
  const unresolved = blocks.flatMap((block) => block.lines.filter((line) => line.status === 'unresolved'));
  const allLines = blocks.flatMap((block) => block.lines);
  return {
    blocks,
    macros: imported,
    unresolved,
    counts: {
      macros: blocks.length,
      lines: allLines.length,
      ok: allLines.filter((line) => line.status === 'ok').length,
      unresolved: unresolved.length,
    },
    errors,
  };
}

function blockHasAnyCommand(block: ParsedMacroBlock): boolean {
  return block.lines.some((line) => line.raw.trim().length > 0);
}

/** Format one or more macros in the Copy-Macro text format (blocks separated by blank lines). */
export function formatMacroText(
  macros: readonly Pick<MacroDef, 'name' | 'lines'>[],
  ctx?: MacroRenderContext | null,
): string {
  return macros
    .map((macro) => {
      const heading = normalizeMacroName(macro.name) || macroDefaultName(1);
      const lines = macro.lines
        .map((line) => renderMacroLine(line, ctx))
        .filter((rendered) => rendered.complete)
        .map((rendered) => rendered.text);
      return [heading, ...lines].join('\n');
    })
    .join('\n\n');
}
