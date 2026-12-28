/**
 * Per-build Macro planning model (Workstream J).
 *
 * Builds carry an optional `macros` list of up to 24 macros, each up to 20 lines (the
 * captured in-game limit). Every line stores ids/values into the curated macro reference
 * (`src/data/macroReference.ts`), and preview/copy text renders the verbatim game wording.
 * Planning reference only — the app never executes macros.
 */
import type { AppData, Build, DataIndexes, MacroDef, MacroLineDef } from './types';
import {
  MACRO_ACTIONS, MACRO_CLASS_NAMES, MACRO_CONDITIONS, MACRO_LABELS, MACRO_MAX_LINES,
  MACRO_PARAM_KINDS, MACRO_TEST_GROUPS, fillMacroTemplate, macroAction, macroCondition,
  macroDefaultName, macroTargetGroup, macroTestGroup, type MacroParamKindId,
} from '../data/macroReference';

export { MACRO_MAX_LINES } from '../data/macroReference';

/** Atlas defensive cap per build; the in-game slot count is not captured in the snapshot. */
export const MACRO_MAX_COUNT = 24;
export const MACRO_NAME_MAX = 60;
export const MACRO_ID_MAX = 80;
export const MACRO_PARAM_MAX = 120;
export const MACRO_NUMERIC_MAX = 999;

const MACRO_ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const MACRO_KEYS = new Set(['id', 'name', 'lines']);
const LINE_KEYS = new Set([
  'testGroupId', 'testGroupParam', 'conditionId', 'conditionParam',
  'actionId', 'actionParam', 'actionTargetParam',
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uid(): string {
  return `macro_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
}

export function newMacroId(): string {
  return uid();
}

function sanitizeMacroId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MACRO_ID_MAX || !MACRO_ID_RE.test(trimmed)) return undefined;
  return trimmed;
}

/** Single-line macro name cleaned for storage (control chars removed, capped at 60). */
export function normalizeMacroName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
  return cleaned.slice(0, MACRO_NAME_MAX);
}

/** Next unused default name from the captured `Macro {1}` template. */
export function nextDefaultMacroName(macros: readonly Pick<MacroDef, 'name'>[]): string {
  const used = new Set(macros.map((m) => normalizeMacroName(m.name).toLowerCase()));
  for (let n = 1; n <= 9999; n += 1) {
    const name = macroDefaultName(n);
    if (!used.has(name.toLowerCase())) return name;
  }
  return macroDefaultName(macros.length + 1);
}

function normalizeMacroClass(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 40) return undefined;
  return MACRO_CLASS_NAMES.find((c) => c.toLowerCase() === trimmed.toLowerCase());
}

/**
 * Validate/normalize one parameter value for a reference param kind. Returns the canonical
 * string value or undefined (invalid/missing). Whole numbers become canonical digit strings.
 */
export function normalizeMacroParam(kind: MacroParamKindId, raw: unknown): string | undefined {
  const def = MACRO_PARAM_KINDS[kind];
  if (!def) return undefined;
  if (def.input === 'number' || def.input === 'select') {
    let n: number;
    if (typeof raw === 'number') n = raw;
    else if (typeof raw === 'string' && /^\s*\d{1,4}\s*$/.test(raw)) n = Number(raw.trim());
    else return undefined;
    if (!Number.isFinite(n) || !Number.isInteger(n)) return undefined;
    const min = def.min ?? 0;
    const max = def.max ?? MACRO_NUMERIC_MAX;
    if (n < min || n > max) return undefined;
    return String(n);
  }
  if (kind === 'class') return normalizeMacroClass(raw);
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MACRO_PARAM_MAX || CONTROL_RE.test(trimmed)) return undefined;
  if (kind === 'target') return macroTargetGroup(trimmed) ? trimmed : undefined;
  return trimmed;
}

/** Default first line for a newly added line (mirrors the guide example shape). */
export function makeDefaultMacroLine(): MacroLineDef {
  return {
    testGroupId: 'this-creature',
    conditionId: 'health-gt',
    actionId: 'attack',
    actionParam: 'random-enemy',
  };
}

/** Sanitize one raw line: drop it when any of the three core ids is not a captured id. */
export function sanitizeMacroLine(raw: unknown): MacroLineDef | null {
  if (!isRecord(raw)) return null;
  const group = typeof raw.testGroupId === 'string' ? macroTestGroup(raw.testGroupId.trim()) : null;
  const condition = typeof raw.conditionId === 'string' ? macroCondition(raw.conditionId.trim()) : null;
  const action = typeof raw.actionId === 'string' ? macroAction(raw.actionId.trim()) : null;
  if (!group || !condition || !action) return null;
  const line: MacroLineDef = {
    testGroupId: group.id,
    conditionId: condition.id,
    actionId: action.id,
  };
  if (group.param) {
    const value = normalizeMacroParam(group.param, raw.testGroupParam);
    if (value !== undefined) line.testGroupParam = value;
  }
  if (condition.param) {
    const value = normalizeMacroParam(condition.param, raw.conditionParam);
    if (value !== undefined) line.conditionParam = value;
  }
  for (const param of action.params) {
    const value = normalizeMacroParam(param.kind, raw[param.field]);
    if (value !== undefined) line[param.field] = value;
  }
  return line;
}

/**
 * Sanitized copy of a raw `macros` value. Returns undefined when the result is empty or the
 * input is not a list. Invalid lines are dropped (per-line strictness); at most 20 lines per
 * macro and 24 macros are kept; duplicate/missing ids are made unique.
 */
export function sanitizeMacros(raw: unknown): MacroDef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: MacroDef[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (out.length >= MACRO_MAX_COUNT) break;
    if (!isRecord(item)) continue;
    // Objects with none of the macro keys are junk, not an empty macro.
    if (!('id' in item) && !('name' in item) && !('lines' in item)) continue;
    const baseId = sanitizeMacroId(item.id) ?? `macro_${out.length + 1}`;
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${baseId}_${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);
    const name = normalizeMacroName(item.name) || macroDefaultName(out.length + 1);
    const rawLines = Array.isArray(item.lines) ? item.lines : [];
    const lines: MacroLineDef[] = [];
    for (const rawLine of rawLines) {
      if (lines.length >= MACRO_MAX_LINES) break;
      const line = sanitizeMacroLine(rawLine);
      if (line) lines.push(line);
    }
    out.push({ id, name, lines });
  }
  return out.length > 0 ? out : undefined;
}

function sameMacros(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Sanitize stored `build.macros`; drops empty/invalid lists and returns the same object when unchanged. */
export function sanitizeBuildMacros(build: Build): Build {
  if (!isRecord(build)) return build;
  const clean = sanitizeMacros((build as { macros?: unknown }).macros);
  const hasKey = 'macros' in build && build.macros !== undefined;
  if (clean === undefined) {
    if (!hasKey) return build;
    const { macros: _drop, ...rest } = build;
    return rest as Build;
  }
  if (hasKey && sameMacros(build.macros, clean)) return build;
  return { ...build, macros: clean };
}

/** Alias used when loading persisted builds/backups (mirrors normalizeBuildItemNotes). */
export function normalizeBuildMacros(build: Build): Build {
  return sanitizeBuildMacros(build);
}

/**
 * Strict structural validation for preflight / backups. Mirrors the Python shared-field
 * validator (`validate_macros`): allowed/required keys, captured ids, parameter shapes.
 * Incomplete lines (missing optional params) remain valid planning state.
 */
export function macroShapeErrors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['macros must be a list of macro objects.'];
  const errors: string[] = [];
  if (raw.length > MACRO_MAX_COUNT) errors.push(`has too many macros (max ${MACRO_MAX_COUNT}).`);
  raw.slice(0, MACRO_MAX_COUNT).forEach((macro, mi) => {
    const label = `macros[${mi + 1}]`;
    if (!isRecord(macro)) {
      errors.push(`${label} must be an object.`);
      return;
    }
    const unknown = Object.keys(macro).filter((k) => !MACRO_KEYS.has(k));
    if (unknown.length > 0) errors.push(`${label} has unknown keys: ${unknown.join(', ')}.`);
    if (typeof macro.id !== 'string' || !sanitizeMacroId(macro.id)) {
      errors.push(`${label}.id must be a non-empty safe id (letters, digits, _ . : -, max ${MACRO_ID_MAX}).`);
    }
    if (typeof macro.name !== 'string' || !macro.name.trim()) {
      errors.push(`${label}.name must be a non-empty name.`);
    } else {
      if (macro.name.trim().length > MACRO_NAME_MAX) errors.push(`${label}.name must be at most ${MACRO_NAME_MAX} characters.`);
      if (/[\r\n]/.test(macro.name) || CONTROL_RE.test(macro.name)) errors.push(`${label}.name must be a single line of safe text.`);
    }
    if (!Array.isArray(macro.lines)) {
      errors.push(`${label}.lines must be a list.`);
      return;
    }
    if (macro.lines.length > MACRO_MAX_LINES) {
      errors.push(`${label} has too many lines (max ${MACRO_MAX_LINES}).`);
    }
    macro.lines.slice(0, MACRO_MAX_LINES).forEach((line, li) => {
      const ll = `${label}.lines[${li + 1}]`;
      if (!isRecord(line)) {
        errors.push(`${ll} must be an object.`);
        return;
      }
      const extra = Object.keys(line).filter((k) => !LINE_KEYS.has(k));
      if (extra.length > 0) errors.push(`${ll} has unknown keys: ${extra.join(', ')}.`);
      const group = typeof line.testGroupId === 'string' ? macroTestGroup(line.testGroupId) : null;
      const condition = typeof line.conditionId === 'string' ? macroCondition(line.conditionId) : null;
      const action = typeof line.actionId === 'string' ? macroAction(line.actionId) : null;
      if (!group) errors.push(`${ll}.testGroupId must be a captured test group id.`);
      if (!condition) errors.push(`${ll}.conditionId must be a captured condition id.`);
      if (!action) errors.push(`${ll}.actionId must be a captured action id.`);
      // Incomplete lines (missing optional params) remain valid planning state; only check
      // params tied to resolved selections so invalid ids do not cascade.
      const checkParam = (field: 'testGroupParam' | 'conditionParam' | 'actionParam' | 'actionTargetParam', kind: MacroParamKindId | null | undefined) => {
        const value = line[field];
        if (value === undefined) return;
        if (!kind) {
          errors.push(`${ll}.${field} is not supported by this selection.`);
          return;
        }
        if (typeof value !== 'string' || normalizeMacroParam(kind, value) !== value.trim()) {
          errors.push(`${ll}.${field} is not a valid ${kind} value.`);
        }
      };
      if (group) checkParam('testGroupParam', group.param);
      if (condition) checkParam('conditionParam', condition.param);
      if (action) {
        for (const field of ['actionParam', 'actionTargetParam'] as const) {
          const def = action.params.find((p) => p.field === field);
          checkParam(field, def?.kind ?? null);
        }
      }
    });
  });
  return errors;
}

// ---------------------------------------------------------------------------
// Pure Build mutation helpers (return new Build; omit empty macros)
// ---------------------------------------------------------------------------

export function addMacro(build: Build, options: { id?: string; name?: string } = {}): { build: Build; macro: MacroDef | null } {
  const existing = build.macros ?? [];
  if (existing.length >= MACRO_MAX_COUNT) return { build, macro: null };
  let id = sanitizeMacroId(options.id) ?? newMacroId();
  while (existing.some((m) => m.id === id)) id = newMacroId();
  const name = normalizeMacroName(options.name) || nextDefaultMacroName(existing);
  const macro: MacroDef = { id, name, lines: [] };
  return { build: { ...build, macros: [...existing, macro] }, macro };
}

export function updateMacro(build: Build, macroId: string, updater: (macro: MacroDef) => MacroDef): Build {
  const macros = build.macros;
  const index = macros?.findIndex((m) => m.id === macroId) ?? -1;
  if (!macros || index < 0) return build;
  const current = macros[index]!;
  const next = updater(current);
  if (next === current) return build;
  const list = macros.slice();
  list[index] = next;
  return { ...build, macros: list };
}

/** Rename while typing: keeps raw text (spaces) up to the 60-char cap; trim happens on sanitize. */
export function renameMacro(build: Build, macroId: string, name: string): Build {
  const next = name.replace(/[\r\n\t]+/g, ' ').slice(0, MACRO_NAME_MAX);
  return updateMacro(build, macroId, (m) => (m.name === next ? m : { ...m, name: next }));
}

export function removeMacro(build: Build, macroId: string): Build {
  if (!build.macros?.some((m) => m.id === macroId)) return build;
  const next = build.macros.filter((m) => m.id !== macroId);
  if (next.length === 0) {
    const { macros: _drop, ...rest } = build;
    return rest;
  }
  return { ...build, macros: next };
}

export function addMacroLine(build: Build, macroId: string, line?: MacroLineDef): Build {
  return updateMacro(build, macroId, (m) => (
    m.lines.length >= MACRO_MAX_LINES ? m : { ...m, lines: [...m.lines, line ? { ...line } : makeDefaultMacroLine()] }
  ));
}

export function removeMacroLine(build: Build, macroId: string, lineIndex: number): Build {
  return updateMacro(build, macroId, (m) => {
    if (lineIndex < 0 || lineIndex >= m.lines.length) return m;
    return { ...m, lines: m.lines.filter((_, i) => i !== lineIndex) };
  });
}

/** Move a line up (delta -1) or down (delta +1); returns the same build when out of range. */
export function moveMacroLine(build: Build, macroId: string, lineIndex: number, delta: -1 | 1): Build {
  return updateMacro(build, macroId, (m) => {
    const target = lineIndex + delta;
    if (lineIndex < 0 || lineIndex >= m.lines.length || target < 0 || target >= m.lines.length) return m;
    const lines = m.lines.slice();
    [lines[lineIndex], lines[target]] = [lines[target], lines[lineIndex]];
    return { ...m, lines };
  });
}

/**
 * Replace one line using a patch, dropping parameter fields that no longer apply to the
 * selected test group / condition / action. Pass `undefined` in the patch to clear a param.
 */
export function patchMacroLine(line: MacroLineDef, patch: Partial<MacroLineDef>): MacroLineDef {
  const merged: MacroLineDef = { ...line, ...patch };
  const group = macroTestGroup(merged.testGroupId);
  const condition = macroCondition(merged.conditionId);
  const action = macroAction(merged.actionId);
  const out: MacroLineDef = {
    testGroupId: merged.testGroupId,
    conditionId: merged.conditionId,
    actionId: merged.actionId,
  };
  if (group?.param && merged.testGroupParam !== undefined) out.testGroupParam = merged.testGroupParam;
  if (condition?.param && merged.conditionParam !== undefined) out.conditionParam = merged.conditionParam;
  for (const param of action?.params ?? []) {
    const value = merged[param.field];
    if (value !== undefined) out[param.field] = value;
  }
  return out;
}

export function replaceMacroLine(build: Build, macroId: string, lineIndex: number, next: MacroLineDef): Build {
  return updateMacro(build, macroId, (m) => {
    if (lineIndex < 0 || lineIndex >= m.lines.length) return m;
    return { ...m, lines: m.lines.map((line, i) => (i === lineIndex ? next : line)) };
  });
}

// ---------------------------------------------------------------------------
// Rendering (verbatim game wording via the curated reference)
// ---------------------------------------------------------------------------

export interface MacroRenderContext {
  data?: Pick<AppData, 'spells' | 'traits' | 'reference'> | null;
  index?: Pick<DataIndexes, 'spellById' | 'traitById'> | null;
}

export interface MacroLineRender {
  /** "If this creature has > 20% Health, attack a random enemy" (unfilled `{n}` placeholders stay verbatim). */
  text: string;
  complete: boolean;
  /** Unfilled placeholder tokens such as `{1}`. */
  missing: string[];
}

function lookupTraitName(id: string, ctx?: MacroRenderContext | null): string {
  const fromIndex = ctx?.index?.traitById.get(id)?.name;
  if (typeof fromIndex === 'string' && fromIndex) return fromIndex;
  const fromData = ctx?.data?.traits?.find((t) => t.id === id)?.name;
  return fromData || id;
}

function lookupSpellName(id: string, ctx?: MacroRenderContext | null): string {
  const fromIndex = ctx?.index?.spellById.get(id)?.name;
  if (typeof fromIndex === 'string' && fromIndex) return fromIndex;
  const fromData = ctx?.data?.spells?.find((s) => s.id === id)?.name;
  return fromData || id;
}

function lookupStatusName(id: string, ctx?: MacroRenderContext | null): string {
  const statuses = ctx?.data?.reference?.statuses ?? [];
  const hit = statuses.find((s) => s.id === id) ?? statuses.find((s) => s.name === id);
  return hit?.name || id;
}

function lookupMinionName(id: string, ctx?: MacroRenderContext | null): string {
  const minions = ctx?.data?.reference?.minions ?? [];
  const hit = minions.find((m) => m.id === id) ?? minions.find((m) => m.name === id);
  return hit?.name || id;
}

/** Display value for one parameter (ids resolve to game names through the loaded data). */
export function macroParamDisplay(kind: MacroParamKindId, value: string, ctx?: MacroRenderContext | null): string {
  switch (kind) {
    case 'trait': return lookupTraitName(value, ctx);
    case 'spell': return lookupSpellName(value, ctx);
    case 'buff':
    case 'debuff': return lookupStatusName(value, ctx);
    case 'minion': return lookupMinionName(value, ctx);
    case 'target': return macroTargetGroup(value)?.template ?? value;
    default: return value;
  }
}

/** Render one macro line using the exact game wording templates. */
export function renderMacroLine(line: MacroLineDef, ctx?: MacroRenderContext | null): MacroLineRender {
  const group = macroTestGroup(line.testGroupId);
  const condition = macroCondition(line.conditionId);
  const action = macroAction(line.actionId);
  if (!group || !condition || !action) {
    return { text: 'Incomplete line', complete: false, missing: ['{1}'] };
  }
  const missing: string[] = [];
  const groupValues = group.param
    ? [line.testGroupParam ? macroParamDisplay(group.param, line.testGroupParam, ctx) : undefined]
    : [];
  if (group.param && !line.testGroupParam) missing.push('{1}');
  const conditionValues = condition.param
    ? [line.conditionParam ? macroParamDisplay(condition.param, line.conditionParam, ctx) : undefined]
    : [];
  if (condition.param && !line.conditionParam) missing.push('{1}');
  const actionValues = action.params.map((param, idx) => {
    const raw = line[param.field];
    if (!raw) {
      missing.push(param.placeholder || `{${idx + 1}}`);
      return undefined;
    }
    return macroParamDisplay(param.kind, raw, ctx);
  });
  const groupText = fillMacroTemplate(group.template, groupValues);
  const conditionText = fillMacroTemplate(condition.template, conditionValues);
  const actionText = fillMacroTemplate(action.template, actionValues);
  return {
    text: `${MACRO_LABELS.if.text} ${groupText} ${conditionText}, ${actionText}`,
    complete: missing.length === 0,
    missing: Array.from(new Set(missing)),
  };
}

/** Plain-text copy of one macro: name plus every complete line. */
export function macroToText(macro: Pick<MacroDef, 'name' | 'lines'>, ctx?: MacroRenderContext | null): string {
  const heading = normalizeMacroName(macro.name) || MACRO_LABELS.title.text;
  const lines = macro.lines
    .map((line) => renderMacroLine(line, ctx))
    .filter((rendered) => rendered.complete)
    .map((rendered) => rendered.text);
  return [heading, ...lines].join('\n');
}

/** Public user-entered macro text (names) for submission/preflight policy checks. */
export function collectMacroTexts(build: Pick<Build, 'macros'>): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  (build.macros ?? []).forEach((macro, i) => {
    if (typeof macro?.name === 'string' && macro.name) out.push({ label: `Macro ${i + 1} name`, text: macro.name });
  });
  return out;
}

/** Count of macros with at least one complete line (used by summaries). */
export function macroCompleteLineCount(macro: Pick<MacroDef, 'lines'>, ctx?: MacroRenderContext | null): number {
  return macro.lines.reduce((n, line) => n + (renderMacroLine(line, ctx).complete ? 1 : 0), 0);
}

/** Exported for tests/tools: every captured condition/test-group/action id. */
export function macroReferenceCounts(): { testGroups: number; conditions: number; actions: number } {
  return { testGroups: MACRO_TEST_GROUPS.length, conditions: MACRO_CONDITIONS.length, actions: MACRO_ACTIONS.length };
}
