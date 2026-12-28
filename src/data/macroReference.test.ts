// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MACRO_ACTIONS, MACRO_CONDITIONS, MACRO_CONDITION_GROUPS, MACRO_GUIDE, MACRO_LABELS, MACRO_MAX_LINES,
  MACRO_PARAM_KINDS, MACRO_REFERENCE, MACRO_SOURCE, MACRO_TARGET_GROUPS, MACRO_TEST_GROUPS,
  MACRO_UNKNOWNS, fillMacroTemplate, macroAction, macroCondition, macroGuideParagraphs,
  macroTargetGroup, macroTemplateComplete, macroTestGroup, type MacroParamKindId,
} from './macroReference';

/**
 * Parity guard: every displayed macro string must exist verbatim in the captured game
 * snapshot tables. Data-driven — walks whatever entries the curated reference contains.
 */
function readSnapshotTable(relPath: string): Record<string, { english?: string; notes?: string }> {
  return JSON.parse(fs.readFileSync(new URL(`../../${relPath}`, import.meta.url), 'utf8')) as Record<string, { english?: string; notes?: string }>;
}

const snapshot = MACRO_SOURCE.snapshot;
const uiTable = readSnapshotTable(`data/snapshots/${snapshot}/game/ui.json`);
const codexTable = readSnapshotTable(`data/snapshots/${snapshot}/game/codex.json`);

function snapshotEnglish(tag: string): string | undefined {
  const entry = uiTable[tag] ?? codexTable[tag];
  return typeof entry?.english === 'string' ? entry.english : undefined;
}

interface TaggedString { sourceTag: string; text?: string; template?: string }

function collectTaggedStrings(node: unknown, path = 'reference'): { path: string; tag: string; value: string }[] {
  const out: { path: string; tag: string; value: string }[] = [];
  if (Array.isArray(node)) {
    node.forEach((item, i) => out.push(...collectTaggedStrings(item, `${path}[${i}]`)));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const obj = node as Record<string, unknown>;
  if (typeof obj.sourceTag === 'string') {
    const value = typeof obj.text === 'string' ? obj.text : typeof obj.template === 'string' ? obj.template : null;
    if (value !== null) out.push({ path, tag: obj.sourceTag, value });
  }
  if (typeof obj.titleSourceTag === 'string' && typeof obj.title === 'string') {
    out.push({ path: `${path}.title`, tag: obj.titleSourceTag, value: obj.title });
  }
  if (typeof obj.bodySourceTag === 'string' && typeof obj.body === 'string') {
    out.push({ path: `${path}.body`, tag: obj.bodySourceTag, value: obj.body });
  }
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'labels') {
      if (value && typeof value === 'object') {
        for (const [labelKey, label] of Object.entries(value as Record<string, unknown>)) {
          out.push(...collectTaggedStrings(label, `${path}.labels.${labelKey}`));
        }
      }
      continue;
    }
    if (key === 'source' || key === 'paramKinds' || key === 'unknowns' || key === 'conditionGroups') continue;
    if (typeof value === 'string' || typeof value === 'number') continue;
    out.push(...collectTaggedStrings(value, `${path}.${key}`));
  }
  return out;
}

describe('macro reference parity with the captured 2.0 snapshot', () => {
  const tagged = collectTaggedStrings(MACRO_REFERENCE);

  it('every displayed label, template and guide page exists verbatim in ui.json / codex.json', () => {
    expect(tagged.length).toBeGreaterThan(90);
    for (const item of tagged) {
      const actual = snapshotEnglish(item.tag);
      expect(actual, `${item.path}: source tag ${item.tag} missing in snapshot`).toBeTypeOf('string');
      expect(item.value, `${item.path}: ${item.tag} text must be verbatim`).toBe(actual);
    }
  });

  it('the max line count (20) and every guide page are captured verbatim from the Codex', () => {
    expect(MACRO_MAX_LINES).toBe(20);
    const partsOfMacro = codexTable[MACRO_REFERENCE.maxLinesSourceTag]?.english ?? '';
    expect(partsOfMacro).toContain('up to 20 lines');
    expect(MACRO_GUIDE).toHaveLength(5);
    expect(MACRO_GUIDE.map((p) => p.title)).toEqual([
      'Introduction', 'Parts of a Macro', 'Creating a Macro', 'Parts of a Line', 'Using a Macro',
    ]);
    for (const page of MACRO_GUIDE) {
      expect(page.body, page.id).toBe(codexTable[page.bodySourceTag]?.english);
      expect(page.body.length, page.id).toBeGreaterThan(100);
      // The captured body stores paragraph breaks as literal `\n`; display paragraphs stay verbatim.
      const paragraphs = macroGuideParagraphs(page);
      expect(paragraphs.length, page.id).toBeGreaterThanOrEqual(2);
      expect(page.body).toContain('\\n');
    }
  });

  it('covers the captured macro vocabulary: 10 test groups, 67 conditions, 10 actions', () => {
    expect(MACRO_TEST_GROUPS).toHaveLength(10);
    expect(MACRO_CONDITIONS).toHaveLength(67);
    expect(MACRO_ACTIONS).toHaveLength(10);
    expect(new Set(MACRO_TEST_GROUPS.map((g) => g.id)).size).toBe(10);
    expect(new Set(MACRO_CONDITIONS.map((c) => c.id)).size).toBe(67);
    expect(new Set(MACRO_ACTIONS.map((a) => a.id)).size).toBe(10);
    // Every condition + action template carries the expected {n} placeholder shape.
    for (const cond of MACRO_CONDITIONS) {
      expect(cond.template.includes('{1}'), `condition ${cond.id}`).toBe(cond.param !== null);
    }
    for (const action of MACRO_ACTIONS) {
      action.params.forEach((param, idx) => {
        expect(action.template, `action ${action.id}`).toContain(`{${idx + 1}}`);
      });
      expect(action.template.includes(`{${action.params.length + 1}}`), `action ${action.id}`).toBe(false);
    }
  });

  it('references only known param kinds, test groups, condition groups and actions', () => {
    const kinds = new Set(Object.keys(MACRO_PARAM_KINDS));
    const groups = new Set(MACRO_CONDITION_GROUPS.map((g) => g.id));
    for (const g of MACRO_TEST_GROUPS) {
      if (g.param) expect(kinds.has(g.param), g.id).toBe(true);
    }
    for (const c of MACRO_CONDITIONS) {
      expect(groups.has(c.group), c.id).toBe(true);
      if (c.param) expect(kinds.has(c.param), c.id).toBe(true);
      expect(macroCondition(c.id)?.id).toBe(c.id);
    }
    for (const a of MACRO_ACTIONS) {
      for (const p of a.params) expect(kinds.has(p.kind), a.id).toBe(true);
      expect(macroAction(a.id)?.id).toBe(a.id);
    }
    expect(MACRO_LABELS.title.text).toBe('Macros');
    expect(MACRO_LABELS.defaultName.text).toBe('Macro {1}');
    expect(MACRO_UNKNOWNS.length).toBeGreaterThanOrEqual(5);
  });

  it('target groups exclude numbered ally/enemy slots and every target option is a captured test group', () => {
    expect(MACRO_TARGET_GROUPS.length).toBeGreaterThan(0);
    expect(MACRO_TARGET_GROUPS.every((g) => g.param === null)).toBe(true);
    expect(macroTargetGroup('ally')).toBeNull();
    expect(macroTargetGroup('enemy')).toBeNull();
    expect(macroTargetGroup('random-enemy')?.template).toBe('a random enemy');
    expect(macroTargetGroup('that-creature')?.template).toBe('that creature');
    expect(macroTestGroup('ally')?.param).toBe('slot');
  });

  it('renders the guide examples with verbatim game wording', () => {
    const group = macroTestGroup('this-creature')!;
    const cond = macroCondition('health-gt')!;
    const action = macroAction('attack')!;
    const line = `${MACRO_LABELS.if.text} ${fillMacroTemplate(group.template, [])} ${fillMacroTemplate(cond.template, ['20'])}, ${fillMacroTemplate(action.template, [macroTargetGroup('random-enemy')!.template])}`;
    expect(line).toBe('If this creature has > 20% Health, attack a random enemy');
    expect(codexTable.L_CODD_MACROS_PARTS_OF_A_MACRO.english).toContain(line);

    const ally = fillMacroTemplate(macroTestGroup('any-ally')!.template, []);
    const low = fillMacroTemplate(macroCondition('health-lt')!.template, ['20']);
    expect(`If ${ally} ${low}`).toBe('If any ally has < 20% Health');
    expect(codexTable.L_CODD_MACROS_PARTS_OF_A_LINE.english).toContain('If any ally has < 20% Health');
    const heal = fillMacroTemplate(macroAction('cast-on')!.template, ['Healing', macroTargetGroup('that-creature')!.template]);
    expect(heal).toBe('cast Healing on that creature');
    expect(codexTable.L_CODD_MACROS_PARTS_OF_A_LINE.english).toContain(heal);
  });

  it('fillMacroTemplate leaves missing placeholders untouched and reports completeness', () => {
    const cond = macroCondition('health-gt')!;
    expect(fillMacroTemplate(cond.template, [undefined])).toBe('has > {1}% Health');
    expect(macroTemplateComplete(cond.template, ['20'])).toBe(true);
    expect(macroTemplateComplete(cond.template, [undefined])).toBe(false);
    expect(macroTemplateComplete(cond.template, [''])).toBe(false);
    expect(fillMacroTemplate('cast {1} on {2}', ['Healing', 'that creature'])).toBe('cast Healing on that creature');
    expect(Object.keys(MACRO_PARAM_KINDS).sort()).toEqual([
      'buff', 'class', 'count', 'debuff', 'minion', 'percent', 'rank', 'slot', 'spell', 'target', 'trait', 'turn',
    ] satisfies MacroParamKindId[]);
  });
});
