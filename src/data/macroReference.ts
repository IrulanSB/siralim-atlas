/**
 * Curated per-build Macro reference (Workstream J).
 *
 * Source of truth: `data/curated/macroReference.json`, generated from the captured
 * 2.0 game snapshot (`data/snapshots/2026-12-19/game/ui.json` and `codex.json`) by
 * `pipeline/build_macro_reference.py`. Every template, label and Codex guide page is
 * verbatim in-game text; Atlas only adds planning structure (ids, groups, input ranges).
 *
 * Planning reference only: the app never executes macros.
 */
import raw from '../../data/curated/macroReference.json';

export type MacroParamKindId =
  | 'percent'
  | 'count'
  | 'turn'
  | 'rank'
  | 'slot'
  | 'class'
  | 'trait'
  | 'buff'
  | 'debuff'
  | 'minion'
  | 'spell'
  | 'target';

export type MacroActionParamField = 'actionParam' | 'actionTargetParam';

export interface MacroTaggedText {
  text: string;
  sourceTag: string;
}

export interface MacroTestGroup {
  id: string;
  template: string;
  sourceTag: string;
  param: 'slot' | null;
  sourceNote?: string;
}

export interface MacroConditionGroup {
  id: string;
  label: string;
}

export interface MacroCondition {
  id: string;
  template: string;
  sourceTag: string;
  group: string;
  param: MacroParamKindId | null;
  sourceNote?: string;
}

export interface MacroActionParam {
  field: MacroActionParamField;
  kind: MacroParamKindId;
  placeholder: string;
}

export interface MacroAction {
  id: string;
  template: string;
  sourceTag: string;
  params: MacroActionParam[];
  optionLabel: MacroTaggedText;
  sourceNote?: string;
}

export interface MacroGuidePage {
  id: string;
  title: string;
  titleSourceTag: string;
  body: string;
  bodySourceTag: string;
}

export interface MacroParamKindDef {
  input: 'number' | 'select' | 'class' | 'trait' | 'status' | 'minion' | 'spell' | 'testGroup';
  min?: number;
  max?: number;
  statusKind?: 'buff' | 'debuff';
  hint?: string;
}

export interface MacroReference {
  schemaVersion: number;
  source: {
    snapshot: string;
    uiTable: string;
    codexTable: string;
    note: string;
  };
  maxLines: number;
  maxLinesSourceTag: string;
  labels: Record<
    'title' | 'if' | 'addLine' | 'removeLine' | 'moveUp' | 'moveDown' | 'copyMacro'
    | 'editMacro' | 'renameMacro' | 'renamePrompt' | 'defaultName'
    | 'maxLinesMessage' | 'noLines' | 'emptyMacro' | 'assignMacro',
    MacroTaggedText
  >;
  paramKinds: Record<MacroParamKindId, MacroParamKindDef>;
  conditionGroups: MacroConditionGroup[];
  testGroups: MacroTestGroup[];
  conditions: MacroCondition[];
  actions: MacroAction[];
  guide: MacroGuidePage[];
  unknowns: string[];
}

export const MACRO_REFERENCE = raw as unknown as MacroReference;
export const MACRO_SOURCE = MACRO_REFERENCE.source;
export const MACRO_MAX_LINES = MACRO_REFERENCE.maxLines;
export const MACRO_LABELS = MACRO_REFERENCE.labels;
export const MACRO_PARAM_KINDS = MACRO_REFERENCE.paramKinds;
export const MACRO_CONDITION_GROUPS = MACRO_REFERENCE.conditionGroups;
export const MACRO_TEST_GROUPS = MACRO_REFERENCE.testGroups;
export const MACRO_CONDITIONS = MACRO_REFERENCE.conditions;
export const MACRO_ACTIONS = MACRO_REFERENCE.actions;
export const MACRO_GUIDE = MACRO_REFERENCE.guide;
export const MACRO_UNKNOWNS = MACRO_REFERENCE.unknowns;

/** Test groups usable as action targets (no extra numbered-slot parameter). */
export const MACRO_TARGET_GROUPS = MACRO_TEST_GROUPS.filter((g) => g.param === null);

const testGroupById = new Map(MACRO_TEST_GROUPS.map((g) => [g.id, g] as const));
const targetGroupById = new Map(MACRO_TARGET_GROUPS.map((g) => [g.id, g] as const));
const conditionById = new Map(MACRO_CONDITIONS.map((c) => [c.id, c] as const));
const actionById = new Map(MACRO_ACTIONS.map((a) => [a.id, a] as const));

export function macroTestGroup(id: string | null | undefined): MacroTestGroup | null {
  return id ? testGroupById.get(id) ?? null : null;
}

export function macroTargetGroup(id: string | null | undefined): MacroTestGroup | null {
  return id ? targetGroupById.get(id) ?? null : null;
}

export function macroCondition(id: string | null | undefined): MacroCondition | null {
  return id ? conditionById.get(id) ?? null : null;
}

export function macroAction(id: string | null | undefined): MacroAction | null {
  return id ? actionById.get(id) ?? null : null;
}

/** Replace `{1}`, `{2}`… placeholders. Missing values leave the verbatim placeholder in place. */
export function fillMacroTemplate(template: string, values: readonly (string | undefined | null)[]): string {
  return template.replace(/\{(\d+)\}/g, (match, digits: string) => {
    const value = values[Number(digits) - 1];
    return value == null || value === '' ? match : value;
  });
}

/** True when every `{n}` placeholder in the template has a value. */
export function macroTemplateComplete(template: string, values: readonly (string | undefined | null)[]): boolean {
  const re = /\{(\d+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    const value = values[Number(match[1]) - 1];
    if (value == null || value === '') return false;
  }
  return true;
}

/** Verbatim Codex body split into paragraphs (the captured snapshot stores newlines as literal `\n`). */
export function macroGuideParagraphs(page: Pick<MacroGuidePage, 'body'>): string[] {
  return page.body
    .split(/\\n+/)
    .map((para) => para.trim())
    .filter((para) => para.length > 0);
}

/** Default macro name from the captured `Macro {1}` template (1-based number). */
export function macroDefaultName(number: number): string {
  return fillMacroTemplate(MACRO_LABELS.defaultName.text, [String(Math.max(1, Math.round(number)))]);
}

/** UI label for an action selector option (verbatim game label). */
export function macroActionOptionLabel(action: Pick<MacroAction, 'optionLabel' | 'template'>): string {
  return action.optionLabel?.text || action.template;
}

export const MACRO_CLASS_NAMES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;
