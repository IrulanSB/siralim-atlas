// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, MacroDef, MacroLineDef } from './types';
import { buildIndexes } from './data';
import { createEmptyBuild } from './build';
import {
  MACRO_MAX_COUNT, MACRO_MAX_LINES, MACRO_NAME_MAX, addMacro, addMacroLine, collectMacroTexts,
  macroShapeErrors, macroToText, makeDefaultMacroLine, moveMacroLine, nextDefaultMacroName,
  normalizeMacroParam, patchMacroLine, removeMacro, removeMacroLine, renameMacro, renderMacroLine,
  replaceMacroLine, sanitizeBuildMacros, sanitizeMacros, updateMacro,
} from './macros';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import { decodeBuild, encodeBuild } from './codec';
import { applyBackup, exportBackup, validateBackup, type BackupStorage } from './backup';
import {
  SUBMISSION_LIMITS, buildFingerprint, buildSubmissionHash, buildSubmissionPacket, canonicalizeBuildForSubmission,
  emptySubmissionDraft, validateSubmissionDraft, type SubmissionDraft,
} from './submissions';
import { sanitizeLiveBuild } from './iruApi';
import { cloudItemToBuild, hashBuild } from './cloudSync';
import type { CloudBuildItem } from './accountApi';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);
const ctx = { data, index };

const HEALING = data.spells.find((s) => s.name === 'Healing') ?? data.spells[0]!;
const TRAIT = data.traits[0]!;
const AGILE = data.reference.statuses.find((s) => s.kind === 'buff' && s.name === 'Agile') ?? data.reference.statuses[0]!;
const MINION = data.reference.minions[0]!;

const TRIAGE_LINE: MacroLineDef = {
  testGroupId: 'this-creature',
  conditionId: 'health-gt',
  conditionParam: '20',
  actionId: 'attack',
  actionParam: 'random-enemy',
};

const HEAL_LINE: MacroLineDef = {
  testGroupId: 'any-ally',
  conditionId: 'health-lt',
  conditionParam: '20',
  actionId: 'cast-on',
  actionParam: HEALING.id,
  actionTargetParam: 'that-creature',
};

function sampleMacros(): MacroDef[] {
  return [
    { id: 'macro_triage', name: 'Healing Triage', lines: [HEAL_LINE, TRIAGE_LINE] },
    {
      id: 'macro_status',
      name: 'Status Watch',
      lines: [
        { testGroupId: 'ally', testGroupParam: '2', conditionId: 'is-class', conditionParam: 'Life', actionId: 'defend' },
        { testGroupId: 'enemy', testGroupParam: '1', conditionId: 'has-buff', conditionParam: AGILE.id, actionId: 'cast', actionParam: HEALING.id },
        { testGroupId: 'any-enemy', conditionId: 'has-trait', conditionParam: TRAIT.id, actionId: 'skip-turn' },
        { testGroupId: 'enemy-all', conditionId: 'has-minion', conditionParam: MINION.id, actionId: 'provoke' },
        { testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'test-next-line' },
        { testGroupId: 'random-ally', conditionId: 'buffs-gt', conditionParam: '2', actionId: 'cast-random-ethereal' },
      ],
    },
  ];
}

function buildWithMacros(name = 'Macro Build'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  data.creatures.slice(0, 6).forEach((c, i) => { b.party[i].creatureId = c.id; });
  b.specializationId = 'spec:cleric';
  b.macros = sampleMacros();
  return b;
}

describe('macro line rendering (verbatim game wording)', () => {
  it('renders the Codex guide examples exactly', () => {
    const attack = renderMacroLine(TRIAGE_LINE, ctx);
    expect(attack.complete).toBe(true);
    expect(attack.missing).toEqual([]);
    expect(attack.text).toBe('If this creature has > 20% Health, attack a random enemy');

    const heal = renderMacroLine(HEAL_LINE, ctx);
    expect(heal.complete).toBe(true);
    expect(heal.text).toBe(`If any ally has < 20% Health, cast ${HEALING.name} on that creature`);
    if (HEALING.name === 'Healing') expect(heal.text).toBe('If any ally has < 20% Health, cast Healing on that creature');
  });

  it('fills numbered test groups, class, buff, trait, minion and spell parameters', () => {
    expect(renderMacroLine(sampleMacros()[1]!.lines[0]!, ctx)).toMatchObject({
      text: 'If ally (2) is Life class, defend', complete: true,
    });
    expect(renderMacroLine(sampleMacros()[1]!.lines[1]!, ctx)).toMatchObject({
      text: `If enemy (1) has ${AGILE.name}, cast ${HEALING.name}`, complete: true,
    });
    expect(renderMacroLine(sampleMacros()[1]!.lines[2]!, ctx)).toMatchObject({
      text: `If any enemy trait: ${TRAIT.name}, skip turn`, complete: true,
    });
    expect(renderMacroLine(sampleMacros()[1]!.lines[3]!, ctx)).toMatchObject({
      text: `If enemy (all) has ${MINION.name}, provoke`, complete: true,
    });
    expect(renderMacroLine(sampleMacros()[1]!.lines[4]!, ctx)).toMatchObject({
      text: 'If this creature is dead, test next line', complete: true,
    });
    expect(renderMacroLine(sampleMacros()[1]!.lines[5]!, ctx)).toMatchObject({
      text: 'If a random ally has > 2 buffs, cast random ethereal spell', complete: true,
    });
    // Without loaded data/index, stored ids are shown as-is (never invented wording).
    expect(renderMacroLine(HEAL_LINE).text).toBe(`If any ally has < 20% Health, cast ${HEALING.id} on that creature`);
  });

  it('keeps verbatim {n} placeholders and flags incomplete lines', () => {
    const missingCondition = renderMacroLine({ testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'attack', actionParam: 'random-enemy' }, ctx);
    expect(missingCondition.complete).toBe(false);
    expect(missingCondition.text).toBe('If this creature has > {1}% Health, attack a random enemy');
    expect(missingCondition.missing).toEqual(['{1}']);

    const missingAll = renderMacroLine({ testGroupId: 'ally', conditionId: 'health-gt', actionId: 'cast-on' }, ctx);
    expect(missingAll.complete).toBe(false);
    expect(missingAll.text).toBe('If ally ({1}) has > {1}% Health, cast {1} on {2}');
    expect(missingAll.missing).toEqual(['{1}', '{2}']);

    const unknown = renderMacroLine({ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }, ctx);
    expect(unknown.complete).toBe(false);
  });

  it('copies plain text with the macro name and complete lines only', () => {
    const macro: MacroDef = {
      id: 'm1', name: '  Triage  ',
      lines: [HEAL_LINE, TRIAGE_LINE, { testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'attack' }],
    };
    expect(macroToText(macro, ctx)).toBe([
      'Triage',
      `If any ally has < 20% Health, cast ${HEALING.name} on that creature`,
      'If this creature has > 20% Health, attack a random enemy',
    ].join('\n'));
    expect(macroToText({ name: '', lines: [] }, ctx)).toBe('Macros');
    expect(collectMacroTexts({ macros: sampleMacros() })).toEqual([
      { label: 'Macro 1 name', text: 'Healing Triage' },
      { label: 'Macro 2 name', text: 'Status Watch' },
    ]);
  });
});

describe('macro sanitization, validation and limits', () => {
  it('normalizes parameters per kind', () => {
    expect(normalizeMacroParam('percent', '20')).toBe('20');
    expect(normalizeMacroParam('percent', ' 020 ')).toBe('20');
    expect(normalizeMacroParam('percent', 20)).toBe('20');
    expect(normalizeMacroParam('percent', '101')).toBeUndefined();
    expect(normalizeMacroParam('percent', '-1')).toBeUndefined();
    expect(normalizeMacroParam('percent', '2.5')).toBeUndefined();
    expect(normalizeMacroParam('percent', 'abc')).toBeUndefined();
    expect(normalizeMacroParam('slot', '0')).toBeUndefined();
    expect(normalizeMacroParam('slot', '6')).toBe('6');
    expect(normalizeMacroParam('slot', '7')).toBeUndefined();
    expect(normalizeMacroParam('turn', '0')).toBeUndefined();
    expect(normalizeMacroParam('turn', '3')).toBe('3');
    expect(normalizeMacroParam('class', 'life')).toBe('Life');
    expect(normalizeMacroParam('class', 'Bard')).toBeUndefined();
    expect(normalizeMacroParam('target', 'random-enemy')).toBe('random-enemy');
    expect(normalizeMacroParam('target', 'ally')).toBeUndefined();
    expect(normalizeMacroParam('target', 'nope')).toBeUndefined();
    expect(normalizeMacroParam('spell', '  spell:healing  ')).toBe('spell:healing');
    expect(normalizeMacroParam('spell', '   ')).toBeUndefined();
  });

  it('sanitizeMacros drops invalid lines, caps limits, fixes names/ids and canonicalizes params', () => {
    expect(sanitizeMacros(undefined)).toBeUndefined();
    expect(sanitizeMacros('nope')).toBeUndefined();
    expect(sanitizeMacros([])).toBeUndefined();
    expect(sanitizeMacros([null, 'x', {}])).toBeUndefined();

    const cleaned = sanitizeMacros([
      null,
      {
        id: 'bad id!',
        name: `  ${'Long'.repeat(20)}  `,
        extra: 'ignored',
        lines: [
          { ...TRIAGE_LINE, conditionParam: 20, extra: true },
          { testGroupId: 'ally', testGroupParam: '3', conditionId: 'is-class', conditionParam: 'life', actionId: 'defend', conditionParamUnused: 'x' },
          { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '999', actionId: 'cast-on', actionParam: HEALING.id },
          { testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' },
          { testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend', actionParam: 'unused' },
        ],
      },
      { id: 'dup', name: '', lines: [] },
      { id: 'dup', name: 'Second', lines: [] },
    ])!;
    expect(cleaned).toHaveLength(3);
    expect(cleaned[0]!.id).toBe('macro_1');
    expect(cleaned[0]!.name.length).toBe(MACRO_NAME_MAX);
    expect(cleaned[0]!.lines).toEqual([
      TRIAGE_LINE,
      { testGroupId: 'ally', testGroupParam: '3', conditionId: 'is-class', conditionParam: 'Life', actionId: 'defend' },
      { testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'cast-on', actionParam: HEALING.id },
      { testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend' },
    ]);
    expect(cleaned[1]).toEqual({ id: 'dup', name: 'Macro 2', lines: [] });
    expect(cleaned[2]).toEqual({ id: 'dup_2', name: 'Second', lines: [] });

    const manyLines = sanitizeMacros([{ id: 'm', name: 'Many', lines: Array.from({ length: 25 }, () => TRIAGE_LINE) }])!;
    expect(manyLines[0]!.lines).toHaveLength(MACRO_MAX_LINES);
    expect(MACRO_MAX_LINES).toBe(20);
    const manyMacros = sanitizeMacros(Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, lines: [] })))!;
    expect(manyMacros).toHaveLength(MACRO_MAX_COUNT);
    expect(MACRO_MAX_COUNT).toBe(24);
  });

  it('macroShapeErrors accepts valid plans and rejects malformed shapes/params', () => {
    expect(macroShapeErrors(sampleMacros())).toEqual([]);
    expect(macroShapeErrors([])).toEqual([]);
    expect(macroShapeErrors([{ id: 'm1', name: 'Draft', lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'attack' }] }])).toEqual([]);
    const base = { id: 'm1', name: 'Test', lines: [] };
    const cases: [unknown, RegExp][] = [
      ['nope', /list/],
      [[{ ...base, extra: 1 }], /unknown keys/],
      [[{ ...base, id: 'bad id!' }], /id/],
      [[{ ...base, name: '' }], /name/],
      [[{ ...base, name: 'x'.repeat(61) }], /60/],
      [[{ ...base, name: 'line\nbreak' }], /single line/],
      [[{ id: 'm1', name: 'Test' }], /lines/],
      [[{ ...base, lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] }], /testGroupId/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'nope', actionId: 'defend' }] }], /conditionId/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'nope' }] }], /actionId/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend', x: 1 }] }], /unknown keys/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '150', actionId: 'defend' }] }], /conditionParam/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: 20, actionId: 'defend' }] }], /conditionParam/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', conditionParam: '20', actionId: 'defend' }] }], /not supported/],
      [[{ ...base, lines: [{ testGroupId: 'ally', testGroupParam: '7', conditionId: 'is-dead', actionId: 'defend' }] }], /testGroupParam/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-class', conditionParam: 'Bard', actionId: 'defend' }] }], /conditionParam/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'attack', actionParam: 'ally' }] }], /actionParam/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'attack', actionTargetParam: 'random-enemy' }] }], /not supported/],
      [[{ ...base, lines: [{ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend', actionParam: 'x' }] }], /not supported/],
    ];
    for (const [raw, re] of cases) {
      const errors = macroShapeErrors(raw);
      expect(errors.length, JSON.stringify(raw)).toBeGreaterThan(0);
      expect(errors.join(' '), JSON.stringify(raw)).toMatch(re);
    }
    expect(macroShapeErrors(Array.from({ length: 25 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, lines: [] }))).join(' ')).toMatch(/too many macros/);
    const line = { testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend' };
    expect(macroShapeErrors([{ id: 'm1', name: 'Long', lines: Array.from({ length: 21 }, () => line) }]).join(' ')).toMatch(/too many lines/);
  });

  it('sanitizeBuildMacros is identity for old builds and strips empty/invalid lists', () => {
    const plain = createEmptyBuild('2026-12-19');
    expect(sanitizeBuildMacros(plain)).toBe(plain);
    expect('macros' in sanitizeBuildMacros(plain)).toBe(false);
    const empty = { ...plain, macros: [] };
    expect('macros' in sanitizeBuildMacros(empty)).toBe(false);
    const withInvalid = { ...plain, macros: [{ id: 'm1', name: '  Kept  ', lines: [TRIAGE_LINE, { testGroupId: 'nope' }] }] } as unknown as Build;
    const clean = sanitizeBuildMacros(withInvalid);
    expect(clean.macros).toEqual([{ id: 'm1', name: 'Kept', lines: [TRIAGE_LINE] }]);
    expect(sanitizeBuildMacros(clean)).toBe(clean);
  });
});

describe('Build macro mutation helpers', () => {
  it('adds macros with Macro {n} default names and unique ids, respecting caps', () => {
    let b = createEmptyBuild('2026-12-19');
    const first = addMacro(b);
    expect(first.macro).not.toBeNull();
    expect(first.macro!.name).toBe('Macro 1');
    expect(first.macro!.lines).toEqual([]);
    b = first.build;
    const second = addMacro(b, { id: 'chosen', name: '  Triage  ' });
    expect(second.macro).toMatchObject({ id: 'chosen', name: 'Triage', lines: [] });
    b = second.build;
    expect(nextDefaultMacroName(b.macros!)).toBe('Macro 2');
    let last = b;
    for (let i = 0; i < 30; i += 1) {
      const res = addMacro(last);
      if (res.macro) last = res.build;
      else last = res.build;
    }
    expect(last.macros).toHaveLength(MACRO_MAX_COUNT);
    expect(addMacro(last).macro).toBeNull();
    expect(addMacro(last).build).toBe(last);
  });

  it('adds, reorders, replaces and removes lines with a hard 20-line cap', () => {
    let b = addMacro(createEmptyBuild('2026-12-19')).build;
    const id = b.macros![0]!.id;
    for (let i = 0; i < 25; i += 1) b = addMacroLine(b, id);
    expect(b.macros![0]!.lines).toHaveLength(20);
    expect(b.macros![0]!.lines[0]).toEqual(makeDefaultMacroLine());

    b = addMacro(createEmptyBuild('2026-12-19'), { id: 'm' }).build;
    b = addMacroLine(b, 'm', HEAL_LINE);
    b = addMacroLine(b, 'm', TRIAGE_LINE);
    expect(b.macros![0]!.lines.map((l) => l.conditionId)).toEqual(['health-lt', 'health-gt']);
    b = moveMacroLine(b, 'm', 1, -1);
    expect(b.macros![0]!.lines.map((l) => l.conditionId)).toEqual(['health-gt', 'health-lt']);
    expect(moveMacroLine(b, 'm', 0, -1)).toBe(b);
    expect(moveMacroLine(b, 'm', 1, 1)).toBe(b);
    const replaced = replaceMacroLine(b, 'm', 0, { ...TRIAGE_LINE, conditionParam: '35' });
    expect(replaced.macros![0]!.lines[0]!.conditionParam).toBe('35');
    const removed = removeMacroLine(replaced, 'm', 1);
    expect(removed.macros![0]!.lines).toHaveLength(1);
    expect(removeMacroLine(removed, 'm', 9)).toBe(removed);

    // Rename keeps raw typing up to the cap, then removeMacro drops the key when empty.
    const renamed = renameMacro(removed, 'm', '  New name ');
    expect(renamed.macros![0]!.name).toBe('  New name ');
    expect(renamed).not.toBe(removed);
    expect(renameMacro(renamed, 'm', 'x'.repeat(99)).macros![0]!.name).toHaveLength(MACRO_NAME_MAX);
    expect(updateMacro(removed, 'missing', (m) => m)).toBe(removed);
    const gone = removeMacro(renamed, 'm');
    expect('macros' in gone).toBe(false);
  });

  it('patchMacroLine clears parameters that do not apply to the new selection', () => {
    const changedCondition = patchMacroLine(TRIAGE_LINE, { conditionId: 'is-dead', conditionParam: undefined });
    expect(changedCondition).toEqual({ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'attack', actionParam: 'random-enemy' });
    const changedAction = patchMacroLine(HEAL_LINE, { actionId: 'defend', actionParam: undefined, actionTargetParam: undefined });
    expect(changedAction).toEqual({ testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'defend' });
    const changedGroup = patchMacroLine(TRIAGE_LINE, { testGroupId: 'ally', testGroupParam: '2' });
    expect(changedGroup.testGroupParam).toBe('2');
    const backToSelf = patchMacroLine(changedGroup, { testGroupId: 'this-creature', testGroupParam: undefined });
    expect('testGroupParam' in backToSelf).toBe(false);
    // Switching condition without clearing the old param keeps it only while the new kind exists.
    const kept = patchMacroLine(TRIAGE_LINE, { conditionId: 'buffs-gt' });
    expect(kept.conditionParam).toBe('20');
  });
});

describe('share codec + migration round-trip', () => {
  it('keeps old builds without macros free of the field and round-trips new macro plans', () => {
    const old = createEmptyBuild(data.meta.snapshot, 'Old Build');
    old.party[0].creatureId = data.creatures[0]!.id;
    const oldDecoded = decodeBuild(encodeBuild(old), data, index).build!;
    expect(oldDecoded).not.toHaveProperty('macros');
    expect(oldDecoded).toEqual(expect.objectContaining({ name: 'Old Build' }));

    const original = buildWithMacros();
    const decoded = decodeBuild(encodeBuild(original), data, index).build!;
    expect(decoded.macros).toEqual(original.macros);
    const withoutData = decodeBuild(encodeBuild(original)).build!;
    expect(withoutData.macros).toEqual(original.macros);
  });

  it('sanitizes raw JSON exports, drops bad entries and omits empty macros', () => {
    const base = createEmptyBuild(data.meta.snapshot, 'Raw');
    const raw = {
      ...base,
      macros: [
        { id: 'm1', name: '  Kept  ', lines: [TRIAGE_LINE, { testGroupId: 'bad', conditionId: 'is-dead', actionId: 'defend' }] },
        { id: 'm2', name: 'Bad lines only', lines: [{ testGroupId: 'bad' }] },
      ],
    };
    const decoded = decodeBuild(JSON.stringify(raw), data, index).build!;
    expect(decoded.macros).toEqual([
      { id: 'm1', name: 'Kept', lines: [TRIAGE_LINE] },
      { id: 'm2', name: 'Bad lines only', lines: [] },
    ]);
    for (const bad of ['nope', 42, { a: 1 }, [], [null, {}, { a: 1 }]]) {
      const res = decodeBuild(JSON.stringify({ ...base, macros: bad }), data, index).build!;
      expect(res).not.toHaveProperty('macros');
    }
    // Objects with a name/lines/id are kept as macros with safe fallbacks.
    const fallback = decodeBuild(JSON.stringify({ ...base, macros: [{ name: 'no id' }] }), data, index).build!;
    expect(fallback.macros).toEqual([{ id: 'macro_1', name: 'no id', lines: [] }]);
    const migrated = migrateLegacyBuild({ ...base, macros: [{ id: 'm1', name: '  Trim  ', lines: [TRIAGE_LINE, { junk: true }] }] })!;
    expect(migrated.macros).toEqual([{ id: 'm1', name: 'Trim', lines: [TRIAGE_LINE] }]);
    expect(migrateStoredBuilds([{ ...base, id: 'stored', macros: [] }])[0]).not.toHaveProperty('macros');
    expect(migrateStoredBuilds([{ ...base, id: 'stored2', macros: sanitizeMacros(sampleMacros()) }])[0]!.macros).toEqual(sampleMacros());
  });
});

describe('backup export / validate / apply', () => {
  function memoryStorage(): BackupStorage {
    const map = new Map<string, string>();
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => { map.set(k, v); },
      removeItem: (k) => { map.delete(k); },
      key: (i) => [...map.keys()][i] ?? null,
      get length() { return map.size; },
    };
  }

  it('preserves macros through export -> validate -> apply and rejects malformed macros', () => {
    const build = buildWithMacros('Backup Macros');
    const exported = exportBackup(memoryStorage(), [build], { now: new Date('2026-12-27T00:00:00Z') });
    expect(exported.builds?.[0]?.macros).toEqual(build.macros);
    const validated = validateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    expect(validated.backup?.builds?.[0]?.macros).toEqual(build.macros);
    const target = memoryStorage();
    applyBackup(target, validated.backup!);
    const stored = JSON.parse(target.getItem('siralim-atlas.builds.v1')!) as Build[];
    expect(stored[0]!.macros).toEqual(build.macros);

    // Legacy backup builds without macros remain valid and stay without the field.
    const legacy = createEmptyBuild('2026-12-19', 'Legacy');
    const legacyValidated = validateBackup(JSON.stringify(exportBackup(memoryStorage(), [legacy])));
    expect(legacyValidated.ok).toBe(true);
    expect(legacyValidated.backup?.builds?.[0]).not.toHaveProperty('macros');

    for (const badMacros of [
      'nope',
      [{ id: 'm1', name: 'Test', lines: [], extra: 1 }],
      [{ id: 'bad id!', name: 'Test', lines: [] }],
      [{ id: 'm1', name: '', lines: [] }],
      [{ id: 'm1', name: 'Test', lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] }],
      [{ id: 'm1', name: 'Test', lines: Array.from({ length: 21 }, () => TRIAGE_LINE) }],
    ]) {
      const raw = JSON.parse(JSON.stringify(exported)) as { builds: Record<string, unknown>[] };
      raw.builds[0]!.macros = badMacros;
      const res = validateBackup(JSON.stringify(raw));
      expect(res.ok, JSON.stringify(badMacros).slice(0, 80)).toBe(false);
      expect(res.error).toMatch(/macros/i);
    }
  });
});

describe('submissions canonical build, fingerprint and preflight', () => {
  function draft(overrides: Partial<SubmissionDraft> = {}): SubmissionDraft {
    return {
      ...emptySubmissionDraft(),
      build: buildWithMacros(),
      title: 'Macro Build',
      credit: 'Test Player',
      stage: 'story',
      rd: '60',
      tags: ['beginner-friendly', 'tanky'],
      summary: 'A sturdy Life party that keeps the team alive through story realms.',
      strategy: 'Open with the healing macro, keep defensive lines above offensive lines, and refresh buffs before boss waves.',
      plannerUrl: '',
      sourceUrl: '',
      experimental: false,
      ...overrides,
    };
  }

  it('canonicalizes macros, omits them when absent, and strips invalid entries', () => {
    const plain = createEmptyBuild(data.meta.snapshot, 'No Macros');
    expect(canonicalizeBuildForSubmission(plain)).not.toHaveProperty('macros');
    const canonical = canonicalizeBuildForSubmission(buildWithMacros());
    expect(canonical.macros).toEqual(sampleMacros());

    const dirty = buildWithMacros();
    dirty.macros = [
      { id: 'm1', name: '  Trim  ', lines: [TRIAGE_LINE, { testGroupId: 'bad', conditionId: 'is-dead', actionId: 'defend' }] },
    ] as MacroDef[];
    const cleaned = canonicalizeBuildForSubmission(dirty);
    expect(cleaned.macros).toEqual([{ id: 'm1', name: 'Trim', lines: [TRIAGE_LINE] }]);
    const onlyBad = buildWithMacros();
    onlyBad.macros = [{ id: 'm1', name: 'Only bad', lines: [{ testGroupId: 'bad', conditionId: 'is-dead', actionId: 'defend' }] } as unknown as MacroDef];
    expect(canonicalizeBuildForSubmission(onlyBad).macros).toEqual([{ id: 'm1', name: 'Only bad', lines: [] }]);
    const invalid = buildWithMacros();
    invalid.macros = 'nope' as unknown as MacroDef[];
    expect(canonicalizeBuildForSubmission(invalid)).not.toHaveProperty('macros');
  });

  it('includes macros in the content fingerprint but ignores macro ids', () => {
    const base = buildWithMacros();
    const plain = buildWithMacros();
    delete plain.macros;
    expect(buildFingerprint(base)).not.toBe(buildFingerprint(plain));
    expect(buildSubmissionHash(base)).not.toBe(buildSubmissionHash(plain));

    const renamedId = buildWithMacros();
    renamedId.macros = renamedId.macros!.map((m, i) => ({ ...m, id: `other_${i}` }));
    expect(buildFingerprint(renamedId)).toBe(buildFingerprint(base));

    const edited = buildWithMacros();
    edited.macros![0] = { ...edited.macros![0]!, lines: [TRIAGE_LINE, HEAL_LINE] };
    expect(buildFingerprint(edited)).not.toBe(buildFingerprint(base));

    const retitled = buildWithMacros();
    retitled.macros![1] = { ...retitled.macros![1]!, name: 'Status Triage' };
    expect(buildFingerprint(retitled)).not.toBe(buildFingerprint(base));
  });

  it('blocks malformed macros and unsafe macro names in the draft preflight, and returns them in the packet', () => {
    const ok = validateSubmissionDraft(draft(), data, index);
    expect(ok.ok).toBe(true);
    expect(ok.canonicalBuild?.macros).toEqual(sampleMacros());
    const packet = buildSubmissionPacket(draft(), data, index, { now: new Date('2026-12-27T00:00:00Z') });
    expect(packet.ok).toBe(true);
    expect(packet.packet!.content.build.macros).toEqual(sampleMacros());

    const badCases: [unknown, RegExp][] = [
      ['nope', /macros/i],
      [[{ id: 'm1', name: 'Test', lines: [], extra: 1 }], /unknown keys/i],
      [[{ id: 'm1', name: 'Test', lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] }], /testGroupId/i],
      [[{ id: 'm1', name: 'Test', lines: Array.from({ length: 21 }, () => TRIAGE_LINE) }], /too many lines/i],
    ];
    for (const [bad, re] of badCases) {
      const b = buildWithMacros();
      b.macros = bad as MacroDef[];
      const res = validateSubmissionDraft(draft({ build: b }), data, index);
      expect(res.ok, JSON.stringify(bad).slice(0, 80)).toBe(false);
      expect(res.blockers.some((bl) => re.test(bl.message)), res.blockers.map((x) => x.message).join(' | ')).toBe(true);
    }
    for (const badName of ['<b>Bold</b>', 'Email me at private@example.com', 'bad\x07control']) {
      const b = buildWithMacros();
      b.macros![0] = { ...b.macros![0]!, name: badName };
      const res = validateSubmissionDraft(draft({ build: b }), data, index);
      expect(res.ok, badName).toBe(false);
      expect(
        res.blockers.some((bl) => /Macro 1 name|macros\[1\]\.name/.test(bl.message)),
        res.blockers.map((x) => x.message).join(' | '),
      ).toBe(true);
    }
    expect(SUBMISSION_LIMITS.slotNotesMax).toBeGreaterThan(0);
  });
});

describe('live shared builds + cloud sync pass-through', () => {
  it('sanitizeLiveBuild keeps valid macro plans and drops invalid lines', () => {
    const raw = {
      ...buildWithMacros('Live Macros'),
      macros: [
        ...sampleMacros(),
        { id: 'bad', name: 'Bad', lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] },
      ],
    };
    const liveMeta = { title: 'Live', credit: 'Tester', era: 'story', summary: '', strategy: '' };
    const build = sanitizeLiveBuild(
      raw as unknown as Build,
      { id: 'sub_live000001', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: liveMeta },
      'live-macros', 'Cleric — Live Macros', '2026-12-27T00:00:00Z',
    );
    expect(build.macros).toEqual([...sampleMacros(), { id: 'bad', name: 'Bad', lines: [] }]);
    const legacy = sanitizeLiveBuild(
      { ...createEmptyBuild('2026-12-19', 'Legacy Live') } as unknown as Build,
      { id: 'sub_live000002', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: liveMeta },
      'legacy-live', 'Legacy', '2026-12-27T00:00:00Z',
    );
    expect(legacy).not.toHaveProperty('macros');
  });

  it('cloud item conversion passes macros through unchanged and hashes them', () => {
    const build = buildWithMacros('Cloud Macros');
    const item = {
      id: build.id,
      title: build.name,
      build: JSON.parse(JSON.stringify(build)) as Record<string, unknown>,
      meta: {},
      version: 1,
      createdAt: '2026-12-27T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
      deletedAt: null,
    } as CloudBuildItem;
    const converted = cloudItemToBuild(item)!;
    expect(converted.macros).toEqual(sampleMacros());
    expect(hashBuild(converted)).toBe(hashBuild(build));
    const plain = buildWithMacros('Cloud Macros');
    delete plain.macros;
    expect(hashBuild(plain)).not.toBe(hashBuild(build));
  });
});
