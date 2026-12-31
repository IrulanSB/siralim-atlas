// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppData, ArtifactMod, GemProp, Perk, Spec } from '../lib/types';
import { SIM_CONSTANTS } from '../lib/sim/assumptions';
import { ASSUMPTION_BY_ID } from '../lib/sim/assumptionRegistry';
import { computeDodge, critBonusFromSpeed, critChanceFromSpeed, speedDodgeContribution } from '../lib/sim/rules';
import { scaleBaseStats } from '../lib/sim/derive';
import { personalityRuleOf } from '../lib/personality';
import { ALL_FORMULAS, FORMULA_GROUPS, FORMULA_HONESTY_LABELS, formulaById, type FormulaReference } from './formulas';
import {
  GEM_PROPERTY_DESCRIPTIONS, PROPERTY_UNKNOWN_DESCRIPTION, artifactPropertyDescription, gemPropertyDescription,
  gemPropertyEffectText, humanizePropertyGameText, isBarePropertyName,
} from './propertyDescriptions';
import {
  MACRO_ACTIONS, MACRO_CONDITIONS, MACRO_CONDITION_GROUPS, MACRO_GUIDE, MACRO_LABELS, MACRO_MAX_LINES,
  MACRO_PARAM_KINDS, MACRO_REFERENCE, MACRO_SOURCE, MACRO_TARGET_GROUPS, MACRO_TEST_GROUPS,
  MACRO_UNKNOWNS, fillMacroTemplate, macroAction, macroCondition, macroGuideParagraphs,
  macroTargetGroup, macroTemplateComplete, macroTestGroup, type MacroParamKindId,
} from './macroReference';
import {
  PLANNER_ANOINTMENTS, PLANNER_MAPPING, PLANNER_MAPPING_SOURCE, PLANNER_SPEC_ABBREVIATIONS,
  PLANNER_TRAIT_UID_ALIASES, PLANNER_UNRESOLVED_ANOINTMENTS,
} from './plannerMapping';
import {
  GLOSSARY_AUTO_LINK_TERM_COUNT, GLOSSARY_BY_ID, GLOSSARY_CATEGORY_ORDER, GLOSSARY_ENTRIES, glossaryCategories,
  codexCategoryHref, codexHref, glossaryCategoryCounts, glossaryQueryCounts, glossaryRelated, glossaryTokens,
  matchGlossaryIds, normalizeGlossaryText, openCodexEntry, resolveGlossaryEntry, searchGlossary,
  segmentGlossaryText, type GlossaryCategory, type GlossarySource,
} from './glossary';
import gemPropsJson from '../../public/data/gemProps.json';
import artifactModsJson from '../../public/data/artifactMods.json';
import codexSnapshot from '../../data/snapshots/2026-12-19/game/codex.json';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const creatureShard = readShard<AppData['creatures']>('creatures');
const traitShard = readShard<AppData['traits']>('traits');
const perkShard = readShard<AppData['perks']>('perks');
const artifactModShard = readShard<AppData['artifactMods']>('artifactMods');
const referenceShard = readShard<AppData['reference']>('reference');
const rulesShard = readShard<AppData['rules']>('rules');
const specs = readShard<Spec[]>('specs');
const data = {
  creatures: creatureShard,
  traits: traitShard,
  perks: perkShard,
  artifactMods: artifactModShard,
  reference: referenceShard,
  rules: rulesShard,
} as unknown as AppData;
const gameCodex = codexSnapshot as Record<string, { english?: string }>;

/* ============================ Curated formulas ============================ */

function resolveRulePath(rulePath: string): unknown {
  let current: unknown = data.rules;
  for (const part of rulePath.split('.')) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function missingReference(ref: FormulaReference): boolean {
  switch (ref.kind) {
    case 'constant': return !Object.prototype.hasOwnProperty.call(SIM_CONSTANTS, ref.id);
    case 'assumption': return !ASSUMPTION_BY_ID[ref.id];
    case 'rule': return resolveRulePath(ref.id) === undefined;
    case 'perk': return !data.perks.some((perk) => perk.id === ref.id);
    case 'trait': return !data.traits.some((trait) => trait.id === ref.id);
    case 'mod': return !data.artifactMods.some((mod) => mod.id === ref.id);
    case 'creature': return !data.creatures.some((creature) => creature.id === ref.id);
    case 'status': return !data.reference.statuses.some((status) => status.id === ref.id);
    case 'gameText': return !(ref.id in gameCodex);
    case 'source': return ref.id.trim().length === 0;
    default: return true;
  }
}

describe('curated formulas data', () => {
  it('groups entries, uses allowed honesty labels and resolves every reference and example', () => {
    expect(FORMULA_GROUPS.map((group) => group.id)).toEqual(['stats-personality', 'gem-capacity', 'damage-crit-dodge']);
    expect(FORMULA_GROUPS.map((group) => group.title)).toEqual(['Stats & personality', 'Spell Gem capacity', 'Damage, critical hits & dodge']);
    expect(ALL_FORMULAS.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ALL_FORMULAS.map((entry) => entry.id)).size).toBe(ALL_FORMULAS.length);
    expect(ALL_FORMULAS.map((entry) => entry.id)).toEqual(expect.arrayContaining([
      'stat-level-growth', 'personality-rates', 'fusion-base-stats', 'spell-gem-capacity',
      'attack-damage', 'crit-chance', 'crit-bonus', 'crit-expected-multiplier', 'dodge-chance',
    ]));
    for (const group of FORMULA_GROUPS) {
      expect(group.title.trim()).toBeTruthy();
      expect(group.description.trim()).toBeTruthy();
      expect(group.entries.length).toBeGreaterThan(0);
      for (const entry of group.entries) {
        expect([...FORMULA_HONESTY_LABELS]).toContain(entry.label);
        expect(['Game', 'Wiki', 'Game+Wiki', 'Unknown', 'Simulated', 'Modeled', 'Proxy']).toContain(entry.label);
        expect(entry.title.trim(), entry.id).toBeTruthy();
        expect(entry.formula.trim(), entry.id).toBeTruthy();
        expect(entry.explanation.trim(), entry.id).toBeTruthy();
        expect(entry.examples.length, entry.id).toBeGreaterThan(0);
        expect(entry.references.length, entry.id).toBeGreaterThan(0);
        for (const example of entry.examples) {
          expect(example.label.trim(), entry.id).toBeTruthy();
          expect(example.calculation.trim(), entry.id).toBeTruthy();
          expect(example.outcome.trim(), entry.id).toBeTruthy();
        }
        for (const reference of entry.references) {
          expect(missingReference(reference), `${entry.id}: ${reference.kind} ${reference.id}`).toBe(false);
        }
      }
    }
    expect(formulaById('crit-bonus')?.label).toBe('Modeled');
    expect(formulaById('attack-damage')?.label).toBe('Wiki');
    expect(formulaById('crit-expected-multiplier')?.label).toBe('Simulated');
    expect(formulaById('stat-level-growth')?.label).toBe('Game');
    expect(formulaById('fusion-base-stats')?.label).toBe('Game');
    expect(formulaById('spell-gem-capacity')?.label).toBe('Game');
    expect(formulaById('missing')).toBeNull();
  });

  it('matches worked examples to game data and simulator formulas (Lv 100 Lazy brute, gem capacity, crit, dodge)', () => {
    const brute = data.creatures.find((creature) => creature.id === 'creature:abomination-brute')!;
    expect(brute.baseStats).toMatchObject({ health: 42, attack: 22, intelligence: 12, defense: 17, speed: 17 });
    const lazy = personalityRuleOf(data, 'personality:lazy')!;
    expect(lazy).toMatchObject({ name: 'Lazy', boostStat: 'health', penaltyStat: 'attack' });
    const scaled = scaleBaseStats(brute.baseStats!, 100, brute.klass, false, lazy);
    expect(scaled.health).toBeCloseTo(100 * 42 * 0.40, 8);
    expect(scaled.health).toBe(1680);
    expect(scaled.attack).toBeCloseTo(100 * 22 * 0.20, 8);
    expect(scaled.attack).toBe(440);
    expect(scaled.intelligence).toBeCloseTo(100 * 12 * 0.30, 8);
    expect(scaled.defense).toBeCloseTo(100 * 17 * 0.30, 8);
    expect(scaled.speed).toBeCloseTo(100 * 17 * 0.30, 8);
    const neutral = scaleBaseStats(brute.baseStats!, 100, brute.klass, false);
    expect(neutral.health).toBeCloseTo(100 * 42 * 0.30, 8);
    expect(neutral.health).toBe(1260);
    expect(SIM_CONSTANTS.personalityNeutral).toBe(0.30);
    expect(SIM_CONSTANTS.personalityBoost).toBe(0.40);
    expect(SIM_CONSTANTS.personalityPenalty).toBe(0.20);
    expect((data.rules.personalities ?? []).length).toBeGreaterThan(0);
    const growth = formulaById('stat-level-growth')!;
    const growthText = `${growth.formula} ${growth.explanation} ${growth.examples.map((e) => `${e.calculation} ${e.outcome} ${e.note ?? ''}`).join(' ')}`;
    expect(growthText).toContain('1,680');
    expect(growthText).toContain('440');
    expect(growthText).toContain('4,200');
    expect(growthText).not.toContain('5,880');
    expect(growthText).toContain('1,260');

    // Fusion base stats: average per stat, rounded down, Total = sum, class from the partner.
    const angel = data.creatures.find((creature) => creature.id === 'creature:aegis-angel')!;
    expect(brute.baseStats).toMatchObject({ health: 42, attack: 22, intelligence: 12, defense: 17, speed: 17 });
    expect(angel.baseStats).toMatchObject({ health: 31, attack: 21, intelligence: 16, defense: 17, speed: 22 });
    const fused = {
      health: Math.floor((brute.baseStats!.health + angel.baseStats!.health) / 2),
      attack: Math.floor((brute.baseStats!.attack + angel.baseStats!.attack) / 2),
      intelligence: Math.floor((brute.baseStats!.intelligence + angel.baseStats!.intelligence) / 2),
      defense: Math.floor((brute.baseStats!.defense + angel.baseStats!.defense) / 2),
      speed: Math.floor((brute.baseStats!.speed + angel.baseStats!.speed) / 2),
    };
    expect(fused).toEqual({ health: 36, attack: 21, intelligence: 14, defense: 17, speed: 19 });
    expect(fused.health + fused.attack + fused.intelligence + fused.defense + fused.speed).toBe(107);
    const fusionEntry = formulaById('fusion-base-stats')!;
    const fusionText = `${fusionEntry.formula} ${fusionEntry.explanation} ${fusionEntry.breakdown?.join(' ') ?? ''} ${fusionEntry.examples.map((e) => `${e.calculation} ${e.outcome} ${e.note ?? ''}`).join(' ')}`;
    for (const text of ['floor', '36', '21', '14', '17', '19', '107', 'Life class']) expect(fusionText).toContain(text);
    expect(fusionEntry.references.some((ref) => ref.kind === 'gameText' && ref.id === 'L_CODD_CREATURES_FUSION')).toBe(true);

    // Spell Gem capacity breakdown.
    const gemEntry = formulaById('spell-gem-capacity')!;
    expect(data.rules.spellGemRules.defaultSlots).toBe(3);
    const trick = data.artifactMods.find((mod) => mod.id === 'artmod:spellgemslots')!;
    expect(trick.key).toBe('SPELLGEMSLOTS');
    expect(trick.text).toBe('Creature has additional Spell Gem slots.');
    const expandedMind = data.perks.find((perk) => perk.id === 'perk:evoker:expanded-mind')!;
    expect(expandedMind.name).toBe('Expanded Mind');
    expect(expandedMind.text).toContain('1 additional Spell Gem per rank');
    expect(data.rules.spellGemRules.defaultSlots + 1 + 1).toBe(5);
    expect(gemEntry.examples[0]!.outcome).toContain('5');
    expect(`${gemEntry.explanation} ${gemEntry.examples.map((e) => e.calculation).join(' ')}`).toContain('3 base + 1');
    expect(gameCodex.L_CODD_SPELLGEMS_INTRODUCTION?.english).toContain('up to 3 Spell Gems');
    expect(gameCodex.L_CODD_SPELLGEMS_INTRODUCTION?.english).toContain('18 Spell Gems');

    // Attack damage.
    expect(SIM_CONSTANTS.attackBasePct).toBe(0.01);
    const attackBase = Math.max(1000 - 400, 0) + SIM_CONSTANTS.attackBasePct * 1000;
    expect(attackBase).toBe(610);
    expect(attackBase * 1.20).toBeCloseTo(732, 8);
    expect(formulaById('attack-damage')!.examples[0]!.outcome).toContain('732');

    // Crit chance/bonus/expected multiplier.
    expect(critChanceFromSpeed(100, 100)).toBeCloseTo(0.05, 8);
    expect(critChanceFromSpeed(200, 100)).toBeCloseTo(0.10, 8);
    expect(critChanceFromSpeed(100, 200)).toBeCloseTo(0.05, 8);
    expect(formulaById('crit-chance')!.examples.map((e) => e.outcome).join(' ')).toContain('5%');
    expect(formulaById('crit-chance')!.examples.map((e) => e.outcome).join(' ')).toContain('10%');
    expect(critBonusFromSpeed(100, 100)).toBeCloseTo(1.25, 8);
    expect(critBonusFromSpeed(200, 100)).toBeCloseTo(0.25 + 1 + Math.log(2), 8);
    expect(critBonusFromSpeed(300, 100)).toBeCloseTo(0.25 + 1 + Math.log(3), 8);
    expect(critBonusFromSpeed(2700, 100)).toBeCloseTo(0.25 + 1 + Math.log(27), 8);
    const bonusText = formulaById('crit-bonus')!.examples.map((e) => `${e.calculation} ${e.outcome}`).join(' ');
    for (const pct of ['125%', '194.31%', '234.86%', '454.59%']) expect(bonusText).toContain(pct);
    expect(1 + critChanceFromSpeed(200, 100) * critBonusFromSpeed(200, 100)).toBeCloseTo(1.1943147, 6);
    expect(formulaById('crit-expected-multiplier')!.examples[0]!.outcome).toContain('19.4%');

    // Dodge.
    expect(SIM_CONSTANTS.dodgeBasePct).toBe(0.05);
    expect(speedDodgeContribution(200, 100)).toBeCloseTo(0.10, 8);
    expect(speedDodgeContribution(100, 200)).toBeCloseTo(0.05, 8);
    const dodge = (attackerSpeed: number, defenderSpeed: number) => computeDodge({
      attackerSpeed, defenderSpeed, attackerLevel: 100, defenderLevel: 100,
      defenderSide: 'ally', defenderIsPlayer: true, mode: 'expected',
    }).chance;
    expect(dodge(100, 200)).toBeCloseTo(0.10, 8);
    expect(dodge(100, 100)).toBeCloseTo(0.05, 8);
    expect(1 - (1 - 0.10) * (1 - 0.20)).toBeCloseTo(0.28, 8);
    const dodgeEntry = formulaById('dodge-chance')!;
    const dodgeText = dodgeEntry.examples.map((e) => `${e.calculation} ${e.outcome}`).join(' ');
    expect(dodgeText).toContain('10%');
    expect(dodgeText).toContain('28%');
    expect(dodgeEntry.label).toBe('Modeled');
  });
});

/* ============================ Macro reference ============================ */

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
function collectTaggedStrings(node: unknown, at = 'reference'): { path: string; tag: string; value: string }[] {
  const out: { path: string; tag: string; value: string }[] = [];
  if (Array.isArray(node)) {
    node.forEach((item, i) => out.push(...collectTaggedStrings(item, `${at}[${i}]`)));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const obj = node as Record<string, unknown>;
  if (typeof obj.sourceTag === 'string') {
    const value = typeof obj.text === 'string' ? obj.text : typeof obj.template === 'string' ? obj.template : null;
    if (value !== null) out.push({ path: at, tag: obj.sourceTag, value });
  }
  if (typeof obj.titleSourceTag === 'string' && typeof obj.title === 'string') out.push({ path: `${at}.title`, tag: obj.titleSourceTag, value: obj.title });
  if (typeof obj.bodySourceTag === 'string' && typeof obj.body === 'string') out.push({ path: `${at}.body`, tag: obj.bodySourceTag, value: obj.body });
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'labels') {
      if (value && typeof value === 'object') {
        for (const [labelKey, label] of Object.entries(value as Record<string, unknown>)) out.push(...collectTaggedStrings(label, `${at}.labels.${labelKey}`));
      }
      continue;
    }
    if (key === 'source' || key === 'paramKinds' || key === 'unknowns' || key === 'conditionGroups') continue;
    if (typeof value === 'string' || typeof value === 'number') continue;
    out.push(...collectTaggedStrings(value, `${at}.${key}`));
  }
  return out;
}

describe('macro reference parity', () => {
  it('keeps every displayed label/template/guide page verbatim in the captured snapshot', () => {
    const tagged = collectTaggedStrings(MACRO_REFERENCE);
    expect(tagged.length).toBeGreaterThan(90);
    for (const item of tagged) {
      const actual = snapshotEnglish(item.tag);
      expect(actual, `${item.path}: source tag ${item.tag} missing in snapshot`).toBeTypeOf('string');
      expect(item.value, `${item.path}: ${item.tag} text must be verbatim`).toBe(actual);
    }
    expect(MACRO_MAX_LINES).toBe(20);
    expect(codexTable[MACRO_REFERENCE.maxLinesSourceTag]?.english ?? '').toContain('up to 20 lines');
    expect(MACRO_GUIDE.map((p) => p.title)).toEqual(['Introduction', 'Parts of a Macro', 'Creating a Macro', 'Parts of a Line', 'Using a Macro']);
    for (const page of MACRO_GUIDE) {
      expect(page.body, page.id).toBe(codexTable[page.bodySourceTag]?.english);
      expect(page.body.length, page.id).toBeGreaterThan(100);
      expect(macroGuideParagraphs(page).length, page.id).toBeGreaterThanOrEqual(2);
      expect(page.body).toContain('\\n');
    }
  });

  it('covers the captured vocabulary and references only known ids/target groups', () => {
    expect(MACRO_TEST_GROUPS.length).toBeGreaterThan(0);
    expect(MACRO_CONDITIONS.length).toBeGreaterThan(0);
    expect(MACRO_ACTIONS.length).toBeGreaterThan(0);
    expect(new Set(MACRO_TEST_GROUPS.map((g) => g.id)).size).toBe(MACRO_TEST_GROUPS.length);
    expect(new Set(MACRO_CONDITIONS.map((c) => c.id)).size).toBe(MACRO_CONDITIONS.length);
    expect(new Set(MACRO_ACTIONS.map((a) => a.id)).size).toBe(MACRO_ACTIONS.length);
    for (const cond of MACRO_CONDITIONS) {
      expect(cond.template.includes('{1}'), `condition ${cond.id}`).toBe(cond.param !== null);
      expect(macroCondition(cond.id)?.id).toBe(cond.id);
    }
    const kinds = new Set(Object.keys(MACRO_PARAM_KINDS));
    const groups = new Set(MACRO_CONDITION_GROUPS.map((g) => g.id));
    for (const g of MACRO_TEST_GROUPS) if (g.param) expect(kinds.has(g.param), g.id).toBe(true);
    for (const c of MACRO_CONDITIONS) {
      expect(groups.has(c.group), c.id).toBe(true);
      if (c.param) expect(kinds.has(c.param), c.id).toBe(true);
    }
    for (const action of MACRO_ACTIONS) {
      action.params.forEach((param, idx) => {
        expect(action.template, `action ${action.id}`).toContain(`{${idx + 1}}`);
        expect(kinds.has(param.kind), action.id).toBe(true);
      });
      expect(action.template.includes(`{${action.params.length + 1}}`), action.id).toBe(false);
      expect(macroAction(action.id)?.id).toBe(action.id);
    }
    expect(MACRO_LABELS.title.text).toBe('Macros');
    expect(MACRO_LABELS.defaultName.text).toBe('Macro {1}');
    expect(MACRO_UNKNOWNS.length).toBeGreaterThanOrEqual(5);

    expect(MACRO_TARGET_GROUPS.length).toBeGreaterThan(0);
    expect(MACRO_TARGET_GROUPS.every((g) => g.param === null)).toBe(true);
    expect(macroTargetGroup('ally')).toBeNull();
    expect(macroTargetGroup('enemy')).toBeNull();
    expect(macroTargetGroup('random-enemy')?.template).toBe('a random enemy');
    expect(macroTargetGroup('that-creature')?.template).toBe('that creature');
    expect(macroTestGroup('ally')?.param).toBe('slot');
  });

  it('matches guide example wording and fills templates/completeness', () => {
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

/* ============================ Planner mapping ============================ */

describe('curated Siralim Planner mapping', () => {
  it('records provenance, attribution and GPL-3.0 license notes', () => {
    expect(PLANNER_MAPPING.schemaVersion).toBe(1);
    expect(PLANNER_MAPPING_SOURCE).toMatchObject({
      name: 'Siralim Planner',
      repo: 'https://github.com/berated-bert/siralim-planner',
      branch: 'version2',
      commit: 'f6fe5ca9537785805a44ef30e3b9fd77fcde1536',
      license: 'GPL-3.0',
    });
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/No Planner source code is copied/i);
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/attribution/i);
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/docs\/PLANNER_IMPORT\.md/);
    const doc = fs.readFileSync(path.resolve(process.cwd(), 'docs/PLANNER_IMPORT.md'), 'utf8');
    expect(doc).toContain('GPL-3.0');
    expect(doc).toContain('berated-bert/siralim-planner');
    expect(doc).toMatch(/no Planner source code/i);
  });

  it('maps all 43 specs and 604 anointment ids (603 mapped + Purge unresolved) and trait aliases', () => {
    expect(Object.keys(PLANNER_SPEC_ABBREVIATIONS)).toHaveLength(specs.length);
    expect(new Set(Object.values(PLANNER_SPEC_ABBREVIATIONS)).size).toBe(specs.length);
    expect(Object.values(PLANNER_SPEC_ABBREVIATIONS).sort()).toEqual(specs.map((spec) => spec.id).sort());
    expect(PLANNER_SPEC_ABBREVIATIONS).toMatchObject({
      AQ: 'spec:antiquarian', MD: 'spec:mermaid', MM: 'spec:mesmerist', GR: 'spec:grovetender', DE: 'spec:defiler',
    });
    expect(Object.keys(PLANNER_ANOINTMENTS).length).toBeGreaterThan(0);
    expect(Object.keys(PLANNER_UNRESOLVED_ANOINTMENTS)).toEqual(['SMK']);
    expect(PLANNER_UNRESOLVED_ANOINTMENTS.SMK).toMatchObject({ name: 'Purge', specName: 'Siegemaster' });
    expect(PLANNER_ANOINTMENTS).toMatchObject({
      HKA: 'perk:hell-knight:blazing-soul', REH: 'perk:reaver:red-eye-fight', PAN: 'perk:paladin:divine-wrath',
      DRN: 'perk:druid:sovereignty', ANO: 'perk:animator:thrive-on-death', BRL: 'perk:brewmaster:on-the-house',
    });
    expect(PLANNER_ANOINTMENTS.SMK).toBeUndefined();
    const perksById = new Map(perkShard.map((perk) => [perk.id, perk]));
    const expectedSpecById = new Map(specs.map((spec) => [spec.id, spec]));
    for (const [uid, perkId] of Object.entries(PLANNER_ANOINTMENTS)) {
      expect(uid, uid).toMatch(/^[A-Z]{3}$/);
      expect(PLANNER_SPEC_ABBREVIATIONS[uid.slice(0, 2)], uid).toBeTruthy();
      const perk = perksById.get(perkId);
      expect(perk, `${uid} → ${perkId}`).toBeTruthy();
      const spec = expectedSpecById.get(PLANNER_SPEC_ABBREVIATIONS[uid.slice(0, 2)]!);
      expect(perk!.specId, `${uid} spec`).toBe(spec?.id);
      expect(perk!.specName).toBe(spec?.name);
    }

    expect(PLANNER_TRAIT_UID_ALIASES.length).toBeGreaterThan(0);
    const byAtlas = new Map(PLANNER_TRAIT_UID_ALIASES.map((alias) => [alias.atlasId, alias]));
    expect(byAtlas.get('trait:don-t-touch-my-garbage')).toMatchObject({ plannerCreature: 'Phenominal Possum', plannerTrait: "Don't Touch My Garbage" });
    expect(byAtlas.get('trait:scoundrel-s-strike')).toMatchObject({ plannerCreature: 'Mireling Dart Frog', plannerTrait: 'Scoundrel Strike' });
    for (const alias of PLANNER_TRAIT_UID_ALIASES) expect(traitShard.some((trait) => trait.id === alias.atlasId), alias.atlasId).toBe(true);
  });
});

/* ========================= Property descriptions ========================= */

const gemProps = gemPropsJson as unknown as GemProp[];
const artifactMods = artifactModsJson as unknown as ArtifactMod[];

describe('curated property descriptions', () => {
  it('stores every gem description verbatim from the codex and resolves all 28 committed properties', () => {
    const entries = Object.values(GEM_PROPERTY_DESCRIPTIONS);
    expect(entries.length).toBe(gemProps.length);
    for (const entry of entries) {
      expect(gameCodex[entry.sourceTag]?.english, entry.sourceTag).toBe(entry.text);
      expect(entry.text.trim().length).toBeGreaterThan(entry.name.trim().length);
    }
    for (const prop of gemProps) {
      const resolved = gemPropertyDescription(prop);
      expect(resolved.known, prop.id).toBe(true);
      expect(resolved.source, prop.id).toBe('Game');
      expect(resolved.text.trim().length, prop.id).toBeGreaterThan(prop.name.trim().length);
      expect(isBarePropertyName(prop.name, resolved.text), `${prop.id}: ${resolved.text}`).toBe(false);
      expect(resolved.text.toLowerCase(), prop.id).not.toBe(prop.text.trim().toLowerCase());
      expect(gemPropertyEffectText(prop)).toBe(resolved.text);
    }
    const bareIds = gemProps.filter((prop) => isBarePropertyName(prop.name, prop.text)).map((prop) => prop.id).sort();
    expect(bareIds).toEqual(expect.arrayContaining(['gemprop:magnetic', 'gemprop:shared', 'gemprop:cascading', 'gemprop:singular']));
    for (const id of bareIds) expect(gemPropertyDescription(gemProps.find((item) => item.id === id)!).known, id).toBe(true);
  });

  it('resolves Magnetic/Generous, humanizes placeholders and falls back to explicit Unknown', () => {
    const magnetic = gemProps.find((prop) => prop.key === 'MAGNETIC')!;
    expect(gemPropertyDescription(magnetic)).toMatchObject({
      known: true, source: 'Game',
      text: "The spell's potency is increased by 15% for each of the same Spell Gem equipped by your party.",
      rawText: "The spell's potency is increased by 15% for each of the same Spell Gem equipped by your party.",
    });
    const generous = gemProps.find((prop) => prop.key === 'SHARED')!;
    const shared = gemPropertyDescription(generous);
    expect(shared.known).toBe(true);
    expect(shared.rawText).toBe('At the start of battle, your other creatures gain an [temporary]Ethereal copy of the Spell Gem, but it has only 1 {STAT_charge}.');
    expect(shared.text).toBe('At the start of battle, your other creatures gain an Ethereal copy of the Spell Gem, but it has only 1 Charge.');
    expect(shared.text.toLowerCase()).not.toContain('generous');

    expect(humanizePropertyGameText("Part of the spell's potency is based on the caster's Current {STAT_health} instead of {STAT_intelligence}."))
      .toBe("Part of the spell's potency is based on the caster's Current Health instead of Intelligence.");
    expect(humanizePropertyGameText("The Spell Gem's class is changed to {CLASS_Chaos}.")).toBe("The Spell Gem's class is changed to Chaos.");
    expect(humanizePropertyGameText('Creature has a chance to {ACTION_defend} after it casts the spell.')).toBe('Creature has a chance to defend after it casts the spell.');
    expect(humanizePropertyGameText("The spell's potency is increased by 5% for each {STAT_charge} the Spell Gem is missing."))
      .toBe("The spell's potency is increased by 5% for each Charge the Spell Gem is missing.");

    const unknown = gemPropertyDescription({ key: 'NOT_A_REAL_KEY', name: 'Mystery Property', text: 'Mystery Property' });
    expect(unknown).toMatchObject({ known: false, source: 'Unknown', text: PROPERTY_UNKNOWN_DESCRIPTION });
    expect(unknown.text).toMatch(/not documented/i);
    expect(gemPropertyDescription({ key: 'UNKNOWN_KEY', name: 'Some Property', text: 'Creature has a 5% chance to act again.' }))
      .toMatchObject({ known: true, source: 'Game', text: 'Creature has a 5% chance to act again.' });
  });

  it('never leaves a bare-name artifact property description', () => {
    for (const mod of artifactMods) {
      const resolved = artifactPropertyDescription(mod);
      expect(resolved.known, mod.id).toBe(true);
      expect(isBarePropertyName(mod.name, resolved.text), mod.id).toBe(false);
    }
    expect(artifactPropertyDescription({ name: 'Bare', text: 'Bare' })).toMatchObject({
      known: false, source: 'Unknown', text: PROPERTY_UNKNOWN_DESCRIPTION,
    });
  });
});

/* ============================ Glossary catalog ============================ */

const VALID_SOURCES: readonly GlossarySource[] = ['Game', 'Wiki', 'Game + Wiki', 'Unknown'];

describe('glossary catalog, search and auto-detection', () => {
  it('has unique ids, valid categories/sources, resolved related ids and unique auto-link terms', () => {
    const ids = new Set<string>();
    const autoTerms = new Map<string, string>();
    for (const entry of GLOSSARY_ENTRIES) {
      expect(entry.id, entry.title).toMatch(/^term:[a-z0-9-]+$/);
      expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false);
      ids.add(entry.id);
      expect(GLOSSARY_CATEGORY_ORDER).toContain(entry.category);
      expect(VALID_SOURCES).toContain(entry.source);
      expect(entry.title.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.kind.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.summary.trim().length, entry.id).toBeGreaterThan(12);
      expect(entry.aliases.length, entry.id).toBeGreaterThan(0);
      expect(entry.definition ?? entry.summary, entry.id).not.toMatch(/TODO|TBD|lorem/i);
      for (const fact of entry.details ?? []) {
        expect(fact.label.trim().length, entry.id).toBeGreaterThan(0);
        expect(fact.value.trim().length, entry.id).toBeGreaterThan(0);
      }
      for (const related of entry.related ?? []) {
        expect(GLOSSARY_BY_ID.has(related), `${entry.id} → missing related ${related}`).toBe(true);
        expect(related, `${entry.id} relates to itself`).not.toBe(entry.id);
      }
      for (const surface of entry.autoLink ?? []) {
        const normalized = normalizeGlossaryText(surface);
        const previous = autoTerms.get(normalized);
        expect(previous && previous !== entry.id ? `${surface}: ${previous} vs ${entry.id}` : '').toBe('');
        autoTerms.set(normalized, entry.id);
      }
    }
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThan(90);
    expect(GLOSSARY_AUTO_LINK_TERM_COUNT).toBe(autoTerms.size);
    for (const category of GLOSSARY_CATEGORY_ORDER) expect(glossaryCategoryCounts()[category], category).toBeGreaterThanOrEqual(5);
    expect(glossaryCategories().map((category) => category.id)).toEqual([...GLOSSARY_CATEGORY_ORDER]);
  });

  it('keeps status entries verbatim against public/data/reference.json', () => {
    const statuses = referenceShard.statuses;
    expect(statuses.length).toBeGreaterThan(0);
    const statusEntries = GLOSSARY_ENTRIES.filter((entry) => entry.category === 'status');
    expect(statusEntries).toHaveLength(statuses.length);
    expect(statusEntries.filter((entry) => entry.kind === 'Buff')).toHaveLength(statuses.filter((row) => row.kind === 'buff').length);
    expect(statusEntries.filter((entry) => entry.kind === 'Debuff')).toHaveLength(statuses.filter((row) => row.kind !== 'buff').length);
    for (const row of statuses) {
      const slug = row.id.split(':')[1];
      const entry = GLOSSARY_BY_ID.get(`term:${slug}`);
      expect(entry, row.id).toBeTruthy();
      if (!entry) continue;
      expect(entry.title, row.id).toBe(row.name);
      expect(entry.category, row.id).toBe('status');
      expect(entry.kind, row.id).toBe(row.kind === 'buff' ? 'Buff' : 'Debuff');
      expect(entry.summary, row.id).toBe(row.text);
      expect(entry.definition, row.id).toBe(row.text);
      expect(entry.source, row.id).toBe('Game');
      const duration = row.meta?.defaultDuration ?? '';
      if (duration) expect(entry.duration, row.id).toBe(duration);
      else expect(entry.duration, row.id).toBeUndefined();
      expect(entry.autoLink, row.id).toContain(row.name);
      expect(resolveGlossaryEntry(slug)?.id).toBe(entry.id);
    }
  });

  it('resolves ids/slugs/aliases and ranks exact search hits with category and definition coverage', () => {
    expect(resolveGlossaryEntry('term:confused')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('confused')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('CONFUSED')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('Confuse')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('Blinded')?.id).toBe('term:blind');
    expect(resolveGlossaryEntry('Taunt')?.id).toBe('term:taunting');
    expect(resolveGlossaryEntry('brimstone')?.id).toBe('term:brimstone');
    expect(resolveGlossaryEntry('Tier')?.id).toBe('term:artifact-tier');
    expect(resolveGlossaryEntry('Stun')).toBeNull();
    expect(resolveGlossaryEntry('Doom')).toBeNull();
    expect(resolveGlossaryEntry('')).toBeNull();
    expect(resolveGlossaryEntry(null)).toBeNull();

    const exact: Array<[string, string]> = [
      ['confused', 'term:confused'], ['confuse', 'term:confused'], ['blinded', 'term:blind'], ['burn', 'term:burning'],
      ['brimstone', 'term:brimstone'], ['power', 'term:power'], ['piety', 'term:piety'], ['stardust', 'term:stardust'],
      ['artifact tier', 'term:artifact-tier'],
    ];
    for (const [query, id] of exact) expect(searchGlossary(query)[0]?.id, query).toBe(id);

    const counts = glossaryCategoryCounts();
    const debuffs = searchGlossary('debuff', 'status');
    expect(debuffs.filter((entry) => entry.kind === 'Debuff')).toHaveLength(referenceShard.statuses.filter((row) => row.kind !== 'buff').length);
    expect(debuffs.some((entry) => entry.kind === 'Buff' && !/debuff/i.test(entry.summary))).toBe(false);
    expect(searchGlossary('buff', 'status').filter((entry) => entry.kind === 'Buff')).toHaveLength(referenceShard.statuses.filter((row) => row.kind === 'buff').length);
    expect(searchGlossary('status', 'status')).toHaveLength(counts.status);
    expect(searchGlossary('currency', 'currency')).toHaveLength(counts.currency);
    expect(searchGlossary('', 'currency')).toHaveLength(counts.currency);
    expect(searchGlossary('', 'mechanic').every((entry) => entry.category === 'mechanic')).toBe(true);
    expect(searchGlossary('stardust', 'currency')[0]?.id).toBe('term:stardust');
    expect(searchGlossary('stardust', 'mechanic').some((entry) => entry.id === 'term:stardust')).toBe(false);
    expect(searchGlossary('nether synthesis').some((entry) => entry.id === 'term:stardust' || entry.id === 'term:nether-stone')).toBe(true);
    expect(searchGlossary('goblet trials').some((entry) => entry.id === 'term:piety')).toBe(true);
    expect(searchGlossary('assassination mission').some((entry) => entry.id === 'term:trait-material')).toBe(true);
    expect(searchGlossary('zzzz-no-such-term')).toEqual([]);
    expect(glossaryTokens('  Nether   Synthesis ')).toEqual(['nether', 'synthesis']);
    expect(glossaryTokens('   ')).toEqual([]);

    const queryCounts = glossaryQueryCounts('confused');
    expect(queryCounts.all).toBe(searchGlossary('confused').length);
    expect(queryCounts.status).toBeGreaterThanOrEqual(1);
    expect(queryCounts.all).toBe((Object.keys(queryCounts) as Array<keyof typeof queryCounts>)
      .filter((key) => key !== 'all').reduce((sum, key) => sum + queryCounts[key], 0));
    const related = glossaryRelated(GLOSSARY_BY_ID.get('term:confused') ?? null);
    expect(related.map((entry) => entry.id)).toEqual(expect.arrayContaining(['term:debuff', 'term:attack']));
    expect(glossaryRelated(null)).toEqual([]);
  });

  it('auto-detects whole words, longest matches, case-insensitive aliases and caps tips with limit', () => {
    const text = 'Enemies are afflicted with Burning and Confused. CONFIRMED? No: <script>alert("Confused")</script>';
    const segments = segmentGlossaryText(text);
    expect(segments.map((segment) => segment.text).join('')).toBe(text);
    expect(segments.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual([
      'term:afflicted', 'term:burning', 'term:confused', 'term:confused',
    ]);
    expect(matchGlossaryIds('Burning burns Burning')).toEqual(['term:burning']);

    const falsePositives = 'Confusedly, an unconfused creature is not Burning; a Guildhall, a Power cell, Powers and Crystal Shield stay plain.';
    const fpSegments = segmentGlossaryText(falsePositives);
    expect(fpSegments.map((segment) => segment.text).join('')).toBe(falsePositives);
    expect(fpSegments.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual(['term:burning']);
    expect(matchGlossaryIds('A powerful attack? The attacker attacks; the attack hits.')).toEqual(['term:attack']);
    expect(matchGlossaryIds('This artifact houses a relic; House of Cards is a realm object.')).toEqual(['term:artifact', 'term:relic']);

    const multi = 'Ethereal Spell Gems are Sealed. Spell Gems fill Spell Slots and Trait Slots hold a Trait.';
    const multiSegments = segmentGlossaryText(multi);
    expect(multiSegments.map((segment) => segment.text).join('')).toBe(multi);
    const matched = multiSegments.filter((segment) => segment.entry);
    expect(matched.map((segment) => segment.text)).toEqual(['Ethereal Spell Gems', 'Sealed', 'Spell Gems', 'Spell Slots', 'Trait Slots', 'Trait']);
    expect(matched.map((segment) => segment.entry?.id)).toEqual([
      'term:ethereal-spell-gem', 'term:sealed', 'term:spell-gem', 'term:spell-slot', 'term:trait-slot', 'term:trait',
    ]);

    const spacing = 'Burning\nand   Confused plus Frozen';
    expect(matchGlossaryIds(spacing, 2)).toEqual(['term:burning', 'term:confused']);
    const capped = segmentGlossaryText(spacing, 2);
    expect(capped.map((segment) => segment.text).join('')).toBe(spacing);
    expect(capped.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual(['term:burning', 'term:confused']);
    expect(segmentGlossaryText('', 5)).toEqual([]);
    expect(segmentGlossaryText('No keywords here.')).toEqual([{ text: 'No keywords here.', entry: null }]);
  });

  it('builds Codex hash deep links and covers playtest-requested mechanics/currencies', () => {
    expect(codexHref('confused')).toBe('#/codex?entry=term%3Aconfused');
    expect(codexHref('term:confused')).toBe('#/codex?entry=term%3Aconfused');
    expect(codexHref('Blinded')).toBe('#/codex?entry=term%3Ablind');
    expect(codexHref('brimstone')).toBe('#/codex?entry=term%3Abrimstone');
    expect(codexHref('creature:4080')).toBe('#/codex?entry=creature%3A4080');
    expect(codexHref('material:brute-stitches')).toBe('#/codex?entry=material%3Abrute-stitches');
    expect(codexHref('not a term')).toBe('#/codex?tab=terms&q=not%20a%20term');
    expect(openCodexEntry('confused')).toBe('#/codex?entry=term%3Aconfused');
    expect(codexCategoryHref('status')).toBe('#/codex?tab=terms&termCat=status');
    expect(codexCategoryHref('currency')).toBe('#/codex?tab=terms&termCat=currency');
    expect(codexCategoryHref('all')).toBe('#/codex?tab=terms');

    const expected: Array<[string, GlossaryCategory]> = [
      ['confused', 'status'], ['burning', 'status'], ['bleeding', 'status'], ['frozen', 'status'],
      ['silenced', 'status'], ['blind', 'status'], ['snared', 'status'], ['provoke', 'combat'],
      ['taunting', 'status'], ['leeching', 'status'], ['mending', 'status'], ['health', 'stat'],
      ['brimstone', 'currency'], ['granite', 'currency'], ['power', 'currency'], ['crystal', 'currency'],
      ['essence', 'currency'], ['stardust', 'currency'], ['piety', 'currency'], ['amber', 'currency'],
      ['emblem', 'currency'], ['glory', 'currency'], ['artifact-tier', 'mechanic'], ['spell-gem', 'mechanic'],
      ['nether-stone', 'mechanic'], ['relic', 'mechanic'], ['anointment', 'mechanic'], ['ascension', 'mechanic'],
      ['realm-instability', 'mechanic'],
    ];
    for (const [key, category] of expected) {
      const entry = resolveGlossaryEntry(key);
      expect(entry, key).toBeTruthy();
      expect(entry?.category, key).toBe(category);
    }
    expect(resolveGlossaryEntry('time-line-missing-guard')).toBeNull();
    for (const fake of ['stunned', 'stun', 'doom', 'regen']) {
      const hit = resolveGlossaryEntry(fake);
      expect(hit?.category === 'status' ? `${fake} should not be a status` : '').toBe('');
    }
  });
});
