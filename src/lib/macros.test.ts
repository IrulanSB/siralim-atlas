import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import type { CloudBuildItem } from './accountApi';
import { applyBackup, exportBackup, validateBackup } from './backup';
import { createEmptyBuild, makeEmptyGem } from './build';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import { cloudItemToBuild, hashBuild } from './cloudSync';
import { decodeBuild, encodeBuild } from './codec';
import { sanitizeLiveBuild } from './iruApi';
import {
  appendMacrosToBuild, downloadTextFile, isMacroShareText, macroExportText, macroImportFilename,
  macroImportHash, parseMacroImport, parseMacroImportHash, previewMacrosWithNames,
} from './macroImport';
import {
  MACRO_MAX_COUNT, MACRO_MAX_LINES, MACRO_NAME_MAX, addMacro, addMacroLine, collectMacroTexts, macroShapeErrors,
  macroToText, makeDefaultMacroLine, moveMacroLine, nextDefaultMacroName, normalizeMacroParam, patchMacroLine,
  removeMacro, removeMacroLine, renameMacro, renderMacroLine, replaceMacroLine, sanitizeBuildMacros,
  sanitizeMacros, updateMacro,
} from './macros';
import type { MacroRenderContext } from './macros';
import { MACRO_SHARE_PREFIX, buildMacroShareUrl, decodeMacroShare, encodeMacroShare, macroShareHash } from './macroShare';
import { formatMacroText, parseMacroLineText, parseMacroText } from './macroText';
import {
  SUBMISSION_LIMITS, buildFingerprint, buildSubmissionHash, buildSubmissionPacket,
  canonicalizeBuildForSubmission, emptySubmissionDraft, validateSubmissionDraft,
} from './submissions';
import type { SubmissionDraft } from './submissions';
import type { Build, MacroDef, MacroLineDef } from './types';
import { memoryStorage, testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();
const ctx: MacroRenderContext = { data, index };
const HEALING = data.spells.find((s) => s.name === 'Healing') ?? data.spells[0]!;
const TRAIT = data.traits[0]!;
const AGILE = data.reference.statuses.find((s) => s.kind === 'buff' && s.name === 'Agile') ?? data.reference.statuses[0]!;
const MINION = data.reference.minions[0]!;
const TRIAGE_LINE: MacroLineDef = {
  testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy',
};
const HEAL_LINE: MacroLineDef = {
  testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'cast-on',
  actionParam: HEALING.id, actionTargetParam: 'that-creature',
};
function sampleMacros(): MacroDef[] {
  return [
    { id: 'macro_triage', name: 'Healing Triage', lines: [HEAL_LINE, TRIAGE_LINE] },
    {
      id: 'macro_status', name: 'Status Watch',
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

describe('macro line rendering and sanitization', () => {
  it('renders verbatim game wording, fills parameters, flags missing placeholders and exports complete lines', () => {
    const attack = renderMacroLine(TRIAGE_LINE, ctx);
    expect(attack).toEqual({ complete: true, missing: [], text: 'If this creature has > 20% Health, attack a random enemy' });
    expect(renderMacroLine(HEAL_LINE, ctx)).toEqual({
      complete: true, missing: [], text: `If any ally has < 20% Health, cast ${HEALING.name} on that creature`,
    });
    const statusLines = sampleMacros()[1]!.lines;
    expect(renderMacroLine(statusLines[0], ctx)).toMatchObject({ text: 'If ally (2) is Life class, defend', complete: true });
    expect(renderMacroLine(statusLines[1], ctx)).toMatchObject({ text: `If enemy (1) has ${AGILE.name}, cast ${HEALING.name}`, complete: true });
    expect(renderMacroLine(statusLines[2], ctx)).toMatchObject({ text: `If any enemy trait: ${TRAIT.name}, skip turn`, complete: true });
    expect(renderMacroLine(statusLines[3], ctx)).toMatchObject({ text: `If enemy (all) has ${MINION.name}, provoke`, complete: true });
    expect(renderMacroLine(statusLines[4], ctx)).toMatchObject({ text: 'If this creature is dead, test next line', complete: true });
    expect(renderMacroLine(statusLines[5], ctx)).toMatchObject({ text: 'If a random ally has > 2 buffs, cast random ethereal spell', complete: true });
    expect(renderMacroLine(HEAL_LINE).text).toBe(`If any ally has < 20% Health, cast ${HEALING.id} on that creature`);

    const missingCondition = renderMacroLine({ testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'attack', actionParam: 'random-enemy' }, ctx);
    expect(missingCondition).toMatchObject({ complete: false, missing: ['{1}'], text: 'If this creature has > {1}% Health, attack a random enemy' });
    const missingAll = renderMacroLine({ testGroupId: 'ally', conditionId: 'health-gt', actionId: 'cast-on' }, ctx);
    expect(missingAll).toMatchObject({ complete: false, missing: ['{1}', '{2}'], text: 'If ally ({1}) has > {1}% Health, cast {1} on {2}' });
    expect(renderMacroLine({ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }, ctx).complete).toBe(false);

    const macro: MacroDef = {
      id: 'm1', name: '  Triage  ',
      lines: [HEAL_LINE, TRIAGE_LINE, { testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'attack' }],
    };
    expect(macroToText(macro, ctx)).toBe([
      'Triage', `If any ally has < 20% Health, cast ${HEALING.name} on that creature`,
      'If this creature has > 20% Health, attack a random enemy',
    ].join('\n'));
    expect(macroToText({ name: '', lines: [] }, ctx)).toBe('Macros');
    expect(collectMacroTexts({ macros: sampleMacros() })).toEqual([
      { label: 'Macro 1 name', text: 'Healing Triage' }, { label: 'Macro 2 name', text: 'Status Watch' },
    ]);
  });

  it('normalizes parameters and sanitizes macro plans within limits', () => {
    expect(normalizeMacroParam('percent', ' 020 ')).toBe('20');
    expect(normalizeMacroParam('percent', 20)).toBe('20');
    for (const bad of ['101', '-1', '2.5', 'abc']) expect(normalizeMacroParam('percent', bad)).toBeUndefined();
    expect(normalizeMacroParam('slot', '0')).toBeUndefined();
    expect(normalizeMacroParam('slot', '6')).toBe('6');
    expect(normalizeMacroParam('slot', '7')).toBeUndefined();
    expect(normalizeMacroParam('turn', '0')).toBeUndefined();
    expect(normalizeMacroParam('turn', '3')).toBe('3');
    expect(normalizeMacroParam('class', 'life')).toBe('Life');
    expect(normalizeMacroParam('class', 'Bard')).toBeUndefined();
    expect(normalizeMacroParam('target', 'random-enemy')).toBe('random-enemy');
    expect(normalizeMacroParam('target', 'ally')).toBeUndefined();
    expect(normalizeMacroParam('spell', '  spell:healing  ')).toBe('spell:healing');
    expect(normalizeMacroParam('spell', '   ')).toBeUndefined();

    for (const bad of [undefined, 'nope', [], [null, 'x', {}]]) expect(sanitizeMacros(bad)).toBeUndefined();
    const cleaned = sanitizeMacros([
      null,
      {
        id: 'bad id!', name: `  ${'Long'.repeat(20)}  `, extra: 'ignored',
        lines: [
          { ...TRIAGE_LINE, conditionParam: 20, extra: true },
          { testGroupId: 'ally', testGroupParam: '3', conditionId: 'is-class', conditionParam: 'life', actionId: 'defend', unused: 'x' },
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
    expect(cleaned[0]!.name).toHaveLength(MACRO_NAME_MAX);
    expect(cleaned[0]!.lines).toEqual([
      TRIAGE_LINE,
      { testGroupId: 'ally', testGroupParam: '3', conditionId: 'is-class', conditionParam: 'Life', actionId: 'defend' },
      { testGroupId: 'this-creature', conditionId: 'health-gt', actionId: 'cast-on', actionParam: HEALING.id },
      { testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'defend' },
    ]);
    expect(cleaned[1]).toEqual({ id: 'dup', name: 'Macro 2', lines: [] });
    expect(cleaned[2]).toEqual({ id: 'dup_2', name: 'Second', lines: [] });
    expect(sanitizeMacros([{ id: 'm', name: 'Many', lines: Array.from({ length: 25 }, () => TRIAGE_LINE) }])![0]!.lines).toHaveLength(MACRO_MAX_LINES);
    expect(MACRO_MAX_LINES).toBe(20);
    expect(sanitizeMacros(Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, lines: [] })))!).toHaveLength(MACRO_MAX_COUNT);
    expect(MACRO_MAX_COUNT).toBe(24);

    const plain = createEmptyBuild('2026-12-19');
    expect(sanitizeBuildMacros(plain)).toBe(plain);
    expect('macros' in sanitizeBuildMacros({ ...plain, macros: [] })).toBe(false);
    const withInvalid = { ...plain, macros: [{ id: 'm1', name: '  Kept  ', lines: [TRIAGE_LINE, { testGroupId: 'nope' }] }] } as unknown as Build;
    const clean = sanitizeBuildMacros(withInvalid);
    expect(clean.macros).toEqual([{ id: 'm1', name: 'Kept', lines: [TRIAGE_LINE] }]);
    expect(sanitizeBuildMacros(clean)).toBe(clean);
  });

  it('validates macro shapes and parameter ranges', () => {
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
});

describe('build macro mutation helpers', () => {
  it('adds macros with default names/unique ids and manages lines with reorder/replace/patch', () => {
    let b = createEmptyBuild('2026-12-19');
    const first = addMacro(b);
    expect(first.macro).toMatchObject({ name: 'Macro 1', lines: [] });
    b = first.build;
    const second = addMacro(b, { id: 'chosen', name: '  Triage  ' });
    expect(second.macro).toMatchObject({ id: 'chosen', name: 'Triage', lines: [] });
    b = second.build;
    expect(nextDefaultMacroName(b.macros!)).toBe('Macro 2');
    let last = b;
    for (let i = 0; i < 30; i += 1) last = addMacro(last).build;
    expect(last.macros).toHaveLength(MACRO_MAX_COUNT);
    expect(addMacro(last).macro).toBeNull();
    expect(addMacro(last).build).toBe(last);

    let lines = addMacro(createEmptyBuild('2026-12-19')).build;
    const id = lines.macros![0]!.id;
    for (let i = 0; i < 25; i += 1) lines = addMacroLine(lines, id);
    expect(lines.macros![0]!.lines).toHaveLength(20);
    expect(lines.macros![0]!.lines[0]).toEqual(makeDefaultMacroLine());

    let moved = addMacro(createEmptyBuild('2026-12-19'), { id: 'm' }).build;
    moved = addMacroLine(moved, 'm', HEAL_LINE);
    moved = addMacroLine(moved, 'm', TRIAGE_LINE);
    expect(moved.macros![0]!.lines.map((l) => l.conditionId)).toEqual(['health-lt', 'health-gt']);
    moved = moveMacroLine(moved, 'm', 1, -1);
    expect(moved.macros![0]!.lines.map((l) => l.conditionId)).toEqual(['health-gt', 'health-lt']);
    expect(moveMacroLine(moved, 'm', 0, -1)).toBe(moved);
    expect(moveMacroLine(moved, 'm', 1, 1)).toBe(moved);
    const replaced = replaceMacroLine(moved, 'm', 0, { ...TRIAGE_LINE, conditionParam: '35' });
    expect(replaced.macros![0]!.lines[0]!.conditionParam).toBe('35');
    const removed = removeMacroLine(replaced, 'm', 1);
    expect(removed.macros![0]!.lines).toHaveLength(1);
    expect(removeMacroLine(removed, 'm', 9)).toBe(removed);
    const renamed = renameMacro(removed, 'm', '  New name ');
    expect(renamed.macros![0]!.name).toBe('  New name ');
    expect(renameMacro(renamed, 'm', 'x'.repeat(99)).macros![0]!.name).toHaveLength(MACRO_NAME_MAX);
    expect(updateMacro(removed, 'missing', (m) => m)).toBe(removed);
    expect('macros' in removeMacro(renamed, 'm')).toBe(false);

    expect(patchMacroLine(TRIAGE_LINE, { conditionId: 'is-dead', conditionParam: undefined }))
      .toEqual({ testGroupId: 'this-creature', conditionId: 'is-dead', actionId: 'attack', actionParam: 'random-enemy' });
    expect(patchMacroLine(HEAL_LINE, { actionId: 'defend', actionParam: undefined, actionTargetParam: undefined }))
      .toEqual({ testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'defend' });
    const changedGroup = patchMacroLine(TRIAGE_LINE, { testGroupId: 'ally', testGroupParam: '2' });
    expect(changedGroup.testGroupParam).toBe('2');
    expect('testGroupParam' in patchMacroLine(changedGroup, { testGroupId: 'this-creature', testGroupParam: undefined })).toBe(false);
    expect(patchMacroLine(TRIAGE_LINE, { conditionId: 'buffs-gt' }).conditionParam).toBe('20');
  });
});

describe('macro persistence parity: codec, backup, submissions, live and cloud', () => {
  it('round-trips macros through share codes and migrates/sanitizes raw and stored builds', () => {
    const old = createEmptyBuild(data.meta.snapshot, 'Old Build');
    old.party[0].creatureId = data.creatures[0]!.id;
    expect(decodeBuild(encodeBuild(old), data, index).build).not.toHaveProperty('macros');
    const original = buildWithMacros();
    expect(decodeBuild(encodeBuild(original), data, index).build!.macros).toEqual(original.macros);
    expect(decodeBuild(encodeBuild(original)).build!.macros).toEqual(original.macros);

    const base = createEmptyBuild(data.meta.snapshot, 'Raw');
    const raw = {
      ...base,
      macros: [
        { id: 'm1', name: '  Kept  ', lines: [TRIAGE_LINE, { testGroupId: 'bad', conditionId: 'is-dead', actionId: 'defend' }] },
        { id: 'm2', name: 'Bad lines only', lines: [{ testGroupId: 'bad' }] },
      ],
    };
    expect(decodeBuild(JSON.stringify(raw), data, index).build!.macros).toEqual([
      { id: 'm1', name: 'Kept', lines: [TRIAGE_LINE] }, { id: 'm2', name: 'Bad lines only', lines: [] },
    ]);
    for (const bad of ['nope', 42, { a: 1 }, [], [null, {}, { a: 1 }]]) {
      expect(decodeBuild(JSON.stringify({ ...base, macros: bad }), data, index).build).not.toHaveProperty('macros');
    }
    expect(decodeBuild(JSON.stringify({ ...base, macros: [{ name: 'no id' }] }), data, index).build!.macros)
      .toEqual([{ id: 'macro_1', name: 'no id', lines: [] }]);
    expect(migrateLegacyBuild({ ...base, macros: [{ id: 'm1', name: '  Trim  ', lines: [TRIAGE_LINE, { junk: true }] }] })!.macros)
      .toEqual([{ id: 'm1', name: 'Trim', lines: [TRIAGE_LINE] }]);
    expect(migrateStoredBuilds([{ ...base, id: 'stored', macros: [] }])[0]).not.toHaveProperty('macros');
    expect(migrateStoredBuilds([{ ...base, id: 'stored2', macros: sanitizeMacros(sampleMacros()) }])[0]!.macros).toEqual(sampleMacros());
  });

  it('covers submission canonicalization/fingerprint/preflight plus live and cloud pass-through', () => {
    const plain = createEmptyBuild(data.meta.snapshot, 'No Macros');
    expect(canonicalizeBuildForSubmission(plain)).not.toHaveProperty('macros');
    expect(canonicalizeBuildForSubmission(buildWithMacros()).macros).toEqual(sampleMacros());
    const dirty = buildWithMacros();
    dirty.macros = [{ id: 'm1', name: '  Trim  ', lines: [TRIAGE_LINE, { testGroupId: 'bad', conditionId: 'is-dead', actionId: 'defend' }] }] as MacroDef[];
    expect(canonicalizeBuildForSubmission(dirty).macros).toEqual([{ id: 'm1', name: 'Trim', lines: [TRIAGE_LINE] }]);
    const invalid = buildWithMacros();
    invalid.macros = 'nope' as unknown as MacroDef[];
    expect(canonicalizeBuildForSubmission(invalid)).not.toHaveProperty('macros');

    const base = buildWithMacros();
    const noMacros = buildWithMacros();
    delete noMacros.macros;
    expect(buildFingerprint(base)).not.toBe(buildFingerprint(noMacros));
    expect(buildSubmissionHash(base)).not.toBe(buildSubmissionHash(noMacros));
    const renamedId = buildWithMacros();
    renamedId.macros = renamedId.macros!.map((m, i) => ({ ...m, id: `other_${i}` }));
    expect(buildFingerprint(renamedId)).toBe(buildFingerprint(base));
    const edited = buildWithMacros();
    edited.macros![0] = { ...edited.macros![0]!, lines: [TRIAGE_LINE, HEAL_LINE] };
    expect(buildFingerprint(edited)).not.toBe(buildFingerprint(base));
    const retitled = buildWithMacros();
    retitled.macros![1] = { ...retitled.macros![1]!, name: 'Status Triage' };
    expect(buildFingerprint(retitled)).not.toBe(buildFingerprint(base));

    const draft = (overrides: Partial<SubmissionDraft> = {}): SubmissionDraft => ({
      ...emptySubmissionDraft(), build: buildWithMacros(), title: 'Macro Build', credit: 'Test Player', stage: 'story', rd: '60',
      tags: ['beginner-friendly', 'tanky'],
      summary: 'A sturdy Life party that keeps the team alive through story realms.',
      strategy: 'Open with the healing macro, keep defensive lines above offensive lines, and refresh buffs before boss waves.',
      plannerUrl: '', sourceUrl: '', experimental: false, ...overrides,
    });
    const ok = validateSubmissionDraft(draft(), data, index);
    expect(ok.canonicalBuild?.macros).toEqual(sampleMacros());
    const packet = buildSubmissionPacket(draft(), data, index, { now: new Date('2026-12-27T00:00:00Z') });
    expect(packet.packet!.content.build.macros).toEqual(sampleMacros());
    for (const [bad, re] of [
      ['nope', /macros/i], [[{ id: 'm1', name: 'Test', lines: [], extra: 1 }], /unknown keys/i],
      [[{ id: 'm1', name: 'Test', lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] }], /testGroupId/i],
      [[{ id: 'm1', name: 'Test', lines: Array.from({ length: 21 }, () => TRIAGE_LINE) }], /too many lines/i],
    ] as [unknown, RegExp][]) {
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
      expect(res.blockers.some((bl) => /Macro 1 name|macros\[1\]\.name/.test(bl.message))).toBe(true);
    }
    expect(SUBMISSION_LIMITS.slotNotesMax).toBeGreaterThan(0);

    const raw = {
      ...buildWithMacros('Live Macros'),
      macros: [...sampleMacros(), { id: 'bad', name: 'Bad', lines: [{ testGroupId: 'nope', conditionId: 'is-dead', actionId: 'defend' }] }],
    };
    const liveMeta = { title: 'Live', credit: 'Tester', era: 'story', summary: '', strategy: '' };
    const live = sanitizeLiveBuild(
      raw as unknown as Build,
      { id: 'sub_live000001', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: liveMeta },
      'live-macros', 'Cleric — Live Macros', '2026-12-27T00:00:00Z',
    );
    expect(live.macros).toEqual([...sampleMacros(), { id: 'bad', name: 'Bad', lines: [] }]);
    const legacyLive = sanitizeLiveBuild(
      { ...createEmptyBuild('2026-12-19', 'Legacy Live') } as unknown as Build,
      { id: 'sub_live000002', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: liveMeta },
      'legacy-live', 'Legacy', '2026-12-27T00:00:00Z',
    );
    expect(legacyLive).not.toHaveProperty('macros');

    const cloudBuild = buildWithMacros('Cloud Macros');
    const item = {
      id: cloudBuild.id, title: cloudBuild.name, build: JSON.parse(JSON.stringify(cloudBuild)), meta: {}, version: 1,
      createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', deletedAt: null,
    } as CloudBuildItem;
    const converted = cloudItemToBuild(item)!;
    expect(converted.macros).toEqual(sampleMacros());
    expect(hashBuild(converted)).toBe(hashBuild(cloudBuild));
    const cloudPlain = buildWithMacros('Cloud Macros');
    delete cloudPlain.macros;
    expect(hashBuild(cloudPlain)).not.toBe(hashBuild(cloudBuild));
  });
});

const textCtx: MacroRenderContext = { data };
const textMacroA: MacroDef = {
  id: 'macro_a', name: 'Opening Turn',
  lines: [
    { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
    { testGroupId: 'ally', testGroupParam: '2', conditionId: 'has-buff', conditionParam: 'buff:agile', actionId: 'cast-on', actionParam: 'spell:fireball', actionTargetParam: 'enemy-all' },
    { testGroupId: 'enemy-all', conditionId: 'has-minion', conditionParam: 'minion:amalgamation', actionId: 'cast-random-ethereal' },
  ],
};
const textMacroB: MacroDef = {
  id: 'macro_b', name: 'Emergency Defend',
  lines: [{ testGroupId: 'this-creature', conditionId: 'health-lt', conditionParam: '50', actionId: 'defend' }],
};

describe('macro text parser', () => {
  it('round-trips formatted Copy-Macro text and parses documented example lines', () => {
    const text = formatMacroText([textMacroA, textMacroB], textCtx);
    expect(text).toContain('Opening Turn\nIf this creature has > 20% Health, attack a random enemy');
    expect(text).toContain('\n\nEmergency Defend\n');
    const parsed = parseMacroText(text, textCtx);
    expect(parsed).toMatchObject({ errors: [], unresolved: [], counts: { macros: 2, lines: 4, ok: 4, unresolved: 0 } });
    expect(parsed.macros[0]).toMatchObject({ name: 'Opening Turn', lines: textMacroA.lines });
    expect(parsed.macros[1]!.lines).toEqual(textMacroB.lines);
    expect(text).toBe([macroToText(textMacroA, textCtx), macroToText(textMacroB, textCtx)].join('\n\n'));
    const result = parseMacroLineText('If this creature has > 20% Health, attack a random enemy', textCtx);
    expect(result).toMatchObject({
      line: { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      text: 'If this creature has > 20% Health, attack a random enemy',
    });
    if ('line' in result) expect(renderMacroLine(result.line, textCtx)).toMatchObject({ complete: true, text: result.text });
  });

  it('ignores comments, reports unresolved lines/params and skips all-unresolved blocks', () => {
    const text = [
      '# opening comment', '  # indented comment', '', 'Mixed Macro', '# ignored inside the block',
      'If this creature has < 50% Health, defend', 'If this creature has > 20% Health, attack a random enemy',
      'If this creature has > 20% Health, attack the moon', '', '', 'Second',
      'If this creature has > 20% Health, attack a random enemy',
    ].join('\n');
    const parsed = parseMacroText(text, textCtx);
    expect(parsed.blocks.map((b) => b.name)).toEqual(['Mixed Macro', 'Second']);
    expect(parsed.blocks[0]!.lines.map((l) => l.status)).toEqual(['ok', 'ok', 'unresolved']);
    expect(parsed.blocks[0]!.lines[2]!.error).toContain('Unknown target');
    expect(parsed.counts).toEqual({ macros: 2, lines: 4, ok: 3, unresolved: 1 });
    expect(parsed.macros[0]!.lines.map((l) => l.actionId)).toEqual(['defend', 'attack']);

    const pct = parseMacroLineText('If this creature has > 150% Health, attack a random enemy', textCtx);
    expect('error' in pct && pct.error).toContain('Invalid percent value "150"');
    const badSpell = parseMacroLineText('If this creature has > 20% Health, cast Not A Real Spell', textCtx);
    expect('error' in badSpell && badSpell.error).toContain('Unknown spell "Not A Real Spell"');
    expect('line' in parseMacroLineText('If this creature has > 20% Health, attack a random enemy')).toBe(true);
    const noBuff = parseMacroLineText('If this creature has Not A Real Buff, defend', textCtx);
    expect('error' in noBuff).toBe(true);
    const debuff = parseMacroLineText('If this creature has Silenced, defend', textCtx);
    expect('line' in debuff && debuff.line).toMatchObject({ conditionId: 'has-debuff', conditionParam: 'debuff:silenced' });
    const buff = parseMacroLineText('If this creature has Agile, defend', textCtx);
    expect('line' in buff && buff.line).toMatchObject({ conditionId: 'has-buff', conditionParam: 'buff:agile' });
    const minion = parseMacroLineText('If this creature has Amalgamation, defend', textCtx);
    expect('line' in minion && minion.line).toMatchObject({ conditionId: 'has-minion', conditionParam: 'minion:amalgamation' });

    const nameOnly = parseMacroText('Empty Macro\n\nBroken Macro\nNot a macro line', textCtx);
    expect(nameOnly.blocks[0]!.macro).toEqual({ id: 'macro_import_1', name: 'Empty Macro', lines: [] });
    expect(nameOnly.macros.map((m) => m.name)).toEqual(['Empty Macro']);
    expect(nameOnly.unresolved[0]!.error).toContain('must start with "If "');
    const blank = parseMacroText('  \n# only comment\n\n', textCtx);
    expect(blank).toMatchObject({ blocks: [], macros: [], counts: { macros: 0, lines: 0, ok: 0, unresolved: 0 } });
  });
});

describe('macro share codes SAM1', () => {
  const macro: MacroDef = {
    id: 'macro_test_1', name: 'Test Macro ✓',
    lines: [
      { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      { testGroupId: 'ally', testGroupParam: '2', conditionId: 'has-buff', conditionParam: 'buff:agile', actionId: 'cast-on', actionParam: 'spell:fireball', actionTargetParam: 'enemy-all' },
    ],
  };
  const second: MacroDef = {
    id: 'macro_test_2', name: 'Defend Low',
    lines: [{ testGroupId: 'this-creature', conditionId: 'health-lt', conditionParam: '50', actionId: 'defend' }],
  };

  it('round-trips single/multiple macros and accepts URL and hash link forms', () => {
    const single = encodeMacroShare(macro);
    expect(single.startsWith(MACRO_SHARE_PREFIX)).toBe(true);
    expect(decodeMacroShare(single)).toMatchObject({ macros: [macro], warnings: [] });
    const multi = encodeMacroShare([macro, second]);
    expect(decodeMacroShare(multi).macros).toEqual([macro, second]);
    const code = encodeMacroShare(macro);
    for (const form of [
      macroShareHash(code), `https://siralim-atlas.example/#/macro/import/${code}`,
      `#/macro/import/${code}?from=home`, `?code=${encodeURIComponent(code)}`,
    ]) {
      expect(decodeMacroShare(form).macros, form).toEqual([macro]);
    }
    const url = buildMacroShareUrl(macro, { origin: 'https://siralim-atlas.example', pathname: '/app/' });
    expect(url.startsWith(`https://siralim-atlas.example/app/#/macro/import/${MACRO_SHARE_PREFIX}`)).toBe(true);
    expect(decodeMacroShare(url).macros).toEqual([macro]);
    const dirty: MacroDef = { id: 'dirty', name: '  Dirty   Name  ', lines: [...macro.lines, { testGroupId: 'bad', conditionId: 'bad', actionId: 'bad' }] };
    const decoded = decodeMacroShare(encodeMacroShare(dirty));
    expect(decoded.macros[0]!.name).toBe('Dirty Name');
    expect(decoded.macros[0]!.lines).toEqual(sanitizeMacros([macro])![0]!.lines);
    expect(() => encodeMacroShare({ id: 'empty', name: 'Empty', lines: [] })).not.toThrow();
    expect(() => encodeMacroShare({} as MacroDef)).toThrow(/no valid macros/);
  });

  it('rejects malformed codes and drops invalid macros/lines with warnings', () => {
    expect(decodeMacroShare('').error).toMatch(/Paste a macro share code/);
    expect(decodeMacroShare('   ').error).toMatch(/Paste a macro share code/);
    expect(decodeMacroShare('SAM1not-a-code').error).toMatch(/could not be decoded/);
    const valid = encodeMacroShare(macro);
    expect(decodeMacroShare(valid.slice(0, Math.floor(valid.length / 2))).error).toMatch(/could not be decoded/);
    const emptyJson = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, macros: [] }));
    expect(decodeMacroShare(emptyJson).error).toMatch(/does not contain any/);
    const buildLike = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({ name: 'Not macros', party: [] }));
    expect(decodeMacroShare(buildLike).error).toMatch(/Siralim Atlas macros/);
    const invalid = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, macros: [{ bogus: true }] }));
    expect(decodeMacroShare(invalid).error).toMatch(/not contain any valid macros/);
    const mixed = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({
      v: 1, macros: [macro, { bogus: true }, { id: 'm3', name: 'Mixed', lines: [...macro.lines, { testGroupId: 'bad', conditionId: 'bad', actionId: 'bad' }] }],
    }));
    const result = decodeMacroShare(mixed);
    expect(result.error).toBeUndefined();
    expect(result.macros.map((m) => m.name)).toEqual(['Test Macro ✓', 'Mixed']);
    expect(result.macros[1]!.lines).toHaveLength(2);
    expect(result.warnings.join(' ')).toMatch(/invalid macro/);
    expect(result.warnings.join(' ')).toMatch(/invalid macro line/);
  });
});

describe('macro import preview, append and routes', () => {
  const macro: MacroDef = {
    id: 'macro_a', name: 'Opening Turn',
    lines: [
      { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      { testGroupId: 'this-creature', conditionId: 'has-debuff', conditionParam: 'debuff:silenced', actionId: 'cast-on', actionParam: 'spell:fireball', actionTargetParam: 'enemy-all' },
    ],
  };

  it('previews Copy-Macro text and SAM1 share links and applies name overrides', () => {
    const text = [
      '# comment', 'Opening Turn', 'If this creature has > 20% Health, attack a random enemy',
      'If this creature has > 20% Health, attack the moon',
    ].join('\n');
    const preview = parseMacroImport(text, textCtx);
    expect(preview).toMatchObject({ kind: 'text', counts: { macros: 1, lines: 2, ok: 1, unresolved: 1 } });
    expect(isMacroShareText(text)).toBe(false);
    expect(preview.blocks[0]!.lines.map((line) => line.status)).toEqual(['ok', 'unresolved']);
    expect(preview.blocks[0]!.lines[1]!.error).toContain('Unknown target');
    expect(preview.macros[0]).toMatchObject({ name: 'Opening Turn', lines: expect.any(Array) });
    expect(preview.macros[0]!.lines).toHaveLength(1);
    expect(preview.unresolved).toHaveLength(1);

    const code = encodeMacroShare(macro);
    expect(isMacroShareText(code)).toBe(true);
    const fromCode = parseMacroImport(code, textCtx);
    expect(fromCode.kind).toBe('share');
    expect(fromCode.error).toBeUndefined();
    expect(fromCode.blocks[0]!.lines.map((line) => line.status)).toEqual(['ok', 'ok']);
    expect(fromCode.macros[0]).toMatchObject({ name: 'Opening Turn', lines: macro.lines });
    const link = `https://atlas.example/#/macro/import/${code}`;
    expect(isMacroShareText(link)).toBe(true);
    expect(parseMacroImport(link, textCtx).macros[0]!.name).toBe('Opening Turn');
    const bad = parseMacroImport('SAM1not-a-real-code', textCtx);
    expect(bad).toMatchObject({ kind: 'share', macros: [] });
    expect(bad.error).toBeTruthy();
    const empty = parseMacroImport('   ', textCtx);
    expect(empty.kind).toBe('empty');
    expect(empty.error).toBeUndefined();

    const formatted = formatMacroText([macro, { id: 'macro_b', name: 'Second', lines: [macro.lines[0]!] }], textCtx);
    const two = parseMacroImport(formatted, textCtx);
    expect(two.macros).toHaveLength(2);
    expect(two.errors).toEqual([]);
    const renamed = previewMacrosWithNames(two, { 1: 'Renamed Second' });
    expect(renamed.map((m) => m.name)).toEqual(['Opening Turn', 'Renamed Second']);
    expect(macroExportText([renamed[0]!], textCtx)).toBe(formatMacroText([macro], textCtx));
  });

  it('appends macros with fresh ids and enforces 24-macro/60-char/20-line caps', () => {
    const build = createEmptyBuild('test');
    const first = appendMacrosToBuild(build, [{ id: 'macro_import_1', name: 'N'.repeat(90), lines: Array.from({ length: 25 }, () => macro.lines[0]!) }]);
    expect(first.error).toBeUndefined();
    expect(first.added[0]).toMatchObject({ name: expect.stringMatching(/^N{60}$/), lines: expect.any(Array) });
    expect(first.added[0]!.id).not.toBe('macro_import_1');
    expect(first.added[0]!.lines).toHaveLength(20);
    expect(first.build.macros).toHaveLength(1);
    const full: Build = { ...build, macros: Array.from({ length: 24 }, (_, i) => ({ id: `m${i}`, name: `Macro ${i + 1}`, lines: [] })) };
    const blocked = appendMacrosToBuild(full, [macro]);
    expect(blocked.added).toEqual([]);
    expect(blocked.error).toContain('24');
    expect(blocked.build).toBe(full);
    expect(appendMacrosToBuild(build, []).error).toBeTruthy();
    const almost: Build = { ...build, macros: Array.from({ length: 23 }, (_, i) => ({ id: `m${i}`, name: `Macro ${i + 1}`, lines: [] })) };
    const partial = appendMacrosToBuild(almost, [macro, { ...macro, name: 'Second' }]);
    expect(partial.added).toHaveLength(1);
    expect(partial.skipped).toBe(1);
    expect(partial.build.macros).toHaveLength(24);
  });

});
