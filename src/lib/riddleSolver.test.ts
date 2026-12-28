import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import {
  DEFAULT_RIDDLE_TEMPLATES,
  answerParsedRiddle,
  buildRiddleIndex,
  cleanRiddleInput,
  extractRiddleKeywords,
  parseRiddleInput,
  resolveRiddleTemplates,
  searchRiddleKeywords,
  solveRiddleInput,
  type RiddleData,
} from './riddleSolver';

function fixtureData(): RiddleData {
  return {
    creatures: [
      { id: 'creature:imp-bishop', name: 'Imp Bishop', klass: 'Life' },
      { id: 'creature:imp-hexer', name: 'Imp Hexer', klass: 'Nature' },
      { id: 'creature:venedon', name: 'Venedon', klass: 'Chaos' },
      { id: 'creature:aeolian', name: 'Aeolian', klass: 'Sorcery' },
    ],
    spells: [
      { id: 'spell:rupture', name: 'Rupture', klass: 'Chaos' },
      { id: 'spell:impale', name: 'Impale', klass: 'Chaos' },
      { id: 'spell:absolute-corruption', name: 'Absolute Corruption', klass: 'Death' },
    ],
    reference: {
      godsAndRealms: [
        { god: 'Venedon', realm: 'Caustic Reactor' },
        { god: 'Aeolian', realm: 'Unsullied Meadows' },
        { god: "T'mere M'rgo", realm: "Titan's Wound" },
      ],
    },
    rules: { riddleTemplates: DEFAULT_RIDDLE_TEMPLATES },
  };
}

describe('riddle parser', () => {
  it('parses all four game templates with verbatim strings', () => {
    const creature = parseRiddleInput('What class does the Imp Bishop belong to?');
    expect(creature).toMatchObject({
      status: 'parsed',
      parsed: { kind: 'creature-class', templateId: 'L_D_RIDDLE1', subject: 'Imp Bishop', subjectKind: 'creature' },
    });
    const godRealm = parseRiddleInput('Venedon rules over which Realm?');
    expect(godRealm).toMatchObject({
      status: 'parsed',
      parsed: { kind: 'god-realm', templateId: 'L_D_RIDDLE2', subject: 'Venedon', subjectKind: 'god' },
    });
    const realmGod = parseRiddleInput('Which god rules over Caustic Reactor?');
    expect(realmGod).toMatchObject({
      status: 'parsed',
      parsed: { kind: 'realm-god', templateId: 'L_D_RIDDLE3', subject: 'Caustic Reactor', subjectKind: 'realm' },
    });
    const spell = parseRiddleInput('What class does the Rupture spell belong to?');
    expect(spell).toMatchObject({
      status: 'parsed',
      parsed: { kind: 'spell-class', templateId: 'L_D_RIDDLE4', subject: 'Rupture', subjectKind: 'spell' },
    });
  });

  it('checks the spell template before the creature template', () => {
    const result = parseRiddleInput('What class does the Imp Bishop spell belong to?');
    expect(result).toMatchObject({
      status: 'parsed',
      parsed: { kind: 'spell-class', templateId: 'L_D_RIDDLE4', subject: 'Imp Bishop' },
    });
  });

  it('tolerates Stoyakoff prefix, curly quotes, extra whitespace and missing question mark', () => {
    const prefixed = parseRiddleInput('  Stoyakoff:   “Venedon rules over which Realm?”  ');
    expect(prefixed).toMatchObject({ status: 'parsed', parsed: { kind: 'god-realm', subject: 'Venedon' } });
    const noQuestion = parseRiddleInput('Stoyakoff: Venedon rules over which Realm');
    expect(noQuestion).toMatchObject({ status: 'parsed', parsed: { kind: 'god-realm', subject: 'Venedon' } });
    const curlyRealm = parseRiddleInput('“Which god rules over Titan’s Wound?”');
    expect(curlyRealm).toMatchObject({ status: 'parsed', parsed: { kind: 'realm-god', subject: "Titan's Wound" } });
    expect(cleanRiddleInput('Stoyakoff: "Hello"')).toBe('Hello');
  });

  it('returns empty for blank input and unknown for non-template sentences', () => {
    expect(parseRiddleInput('   ')).toEqual({ status: 'empty' });
    expect(parseRiddleInput('What race is the Imp Bishop?')).toEqual({
      status: 'unknown',
      text: 'What race is the Imp Bishop?',
    });
  });

  it('resolves templates from data rules or falls back to the curated four', () => {
    const data = fixtureData();
    expect(resolveRiddleTemplates(data.rules)).toHaveLength(4);
    expect(resolveRiddleTemplates({})).toEqual([...DEFAULT_RIDDLE_TEMPLATES]);
    expect(resolveRiddleTemplates({ riddleTemplates: [{ id: 'broken' }] })).toHaveLength(4);
  });
});

describe('riddle matcher and keyword search', () => {
  const index = buildRiddleIndex(fixtureData());

  it('answers creature, spell, god and realm templates from committed data', () => {
    const solve = (text: string) => solveRiddleInput(index, text);

    const creature = solve('What class does the Imp Bishop belong to?');
    expect(creature.answer).toMatchObject({
      entityName: 'Imp Bishop', factLabel: 'Class', answer: 'Life', answerLabel: 'Class: Life', source: 'Game + Wiki',
    });
    expect(creature.answer?.href).toContain('/codex?tab=creatures');
    expect(creature.answer?.question).toBe('What class does the Imp Bishop belong to?');

    const god = solve('Venedon rules over which Realm?');
    expect(god.answer).toMatchObject({ entityName: 'Venedon', answer: 'Caustic Reactor', answerLabel: 'Realm: Caustic Reactor' });

    const realm = solve('Which god rules over Caustic Reactor?');
    expect(realm.answer).toMatchObject({ entityName: 'Caustic Reactor', answer: 'Venedon', answerLabel: 'God: Venedon' });

    const spell = solve('What class does the Rupture spell belong to?');
    expect(spell.answer).toMatchObject({ entityName: 'Rupture', factLabel: 'Class', answer: 'Chaos' });
  });

  it('is case-insensitive and handles curly apostrophes in subjects', () => {
    expect(answerParsedRiddle(index, {
      kind: 'realm-god', templateId: 'L_D_RIDDLE3', template: 'Which god rules over {1}?', templateSource: 'game-files',
      subject: 'titan’s wound', subjectKind: 'realm',
    })).toMatchObject({ answer: "T'mere M'rgo" });
    expect(solveRiddleInput(index, 'what class does the imp bishop belong to?').answer?.answer).toBe('Life');
  });

  it('reports an unknown subject honestly instead of guessing', () => {
    const result = solveRiddleInput(index, 'What class does the Imp Bishop spell belong to?');
    expect(result.parseStatus).toBe('parsed');
    expect(result.answer).toBeNull();
    expect(result.subjectIssue).toContain('No spell named “Imp Bishop”');
    expect(result.related?.rows[0]).toMatchObject({ entityName: 'Imp Bishop', entityKind: 'creature', answer: 'Life' });
  });

  it('returns multiple exact matches across facts as an ambiguity list', () => {
    const venedon = searchRiddleKeywords(index, 'Venedon');
    expect(venedon.exact).toBe(true);
    expect(venedon.rows.map((row) => `${row.fact}:${row.answer}`)).toEqual([
      'creature-class:Chaos',
      'god-realm:Caustic Reactor',
    ]);
    const aeolian = searchRiddleKeywords(index, 'aeolian');
    expect(aeolian.rows.map((row) => row.fact)).toEqual(['creature-class', 'god-realm']);
  });

  it('matches keyword names and partial names as you type', () => {
    const imp = searchRiddleKeywords(index, 'Imp Bishop');
    expect(imp.rows).toHaveLength(1);
    expect(imp.rows[0]).toMatchObject({ entityName: 'Imp Bishop', answerLabel: 'Class: Life' });

    const rupture = searchRiddleKeywords(index, 'Rupture');
    expect(rupture.rows[0]).toMatchObject({ entityName: 'Rupture', answerLabel: 'Class: Chaos' });

    const partial = searchRiddleKeywords(index, 'imp bis');
    expect(partial.exact).toBe(false);
    expect(partial.rows[0]).toMatchObject({ entityName: 'Imp Bishop' });
    expect(partial.rows.some((row) => row.entityName === 'Imp Hexer')).toBe(false);
    expect(partial.rows.some((row) => row.entityName === 'Impale')).toBe(false);

    const impAll = searchRiddleKeywords(index, 'imp');
    expect(impAll.exact).toBe(false);
    expect(impAll.rows.map((row) => row.entityName)).toEqual(expect.arrayContaining(['Imp Bishop', 'Imp Hexer', 'Impale']));
  });

  it('returns no rows for unknown keywords', () => {
    expect(searchRiddleKeywords(index, 'zzzznotathing')).toMatchObject({ rows: [], total: 0, exact: false });
  });

  it('runs word keyword matches on an unrecognized full-sentence riddle', () => {
    const result = solveRiddleInput(index, 'Who is the Riddle Dwarf Venedon?');
    expect(result.parseStatus).toBe('unknown');
    expect(result.unknownRiddle).toBe(true);
    expect(result.keyword?.rows.some((row) => row.entityName === 'Venedon')).toBe(true);
    expect(extractRiddleKeywords('What class does the Imp Bishop spell belong to?')).toEqual(['imp', 'bishop']);
  });

  it('handles empty input without keyword rows', () => {
    expect(solveRiddleInput(index, '   ')).toMatchObject({
      parseStatus: 'empty', parsed: null, answer: null, keyword: null, related: null, unknownRiddle: false,
    });
  });
});

describe('riddle solver on committed public data', () => {
  function load<T>(name: string): T {
    return JSON.parse(fs.readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), 'utf8')) as T;
  }
  const data: RiddleData = {
    creatures: load('creatures'),
    spells: load('spells'),
    reference: load('reference'),
    rules: load('rules'),
  };
  const index = buildRiddleIndex(data);

  it('answers the quoted examples from committed data', () => {
    expect(solveRiddleInput(index, 'What class does the Imp Bishop belong to?').answer).toMatchObject({ answer: 'Life' });
    expect(solveRiddleInput(index, 'Venedon rules over which Realm?').answer).toMatchObject({ answer: 'Caustic Reactor' });
    expect(solveRiddleInput(index, 'What class does the Rupture spell belong to?').answer).toMatchObject({ answer: 'Chaos' });
    expect(searchRiddleKeywords(index, 'Imp Bishop').rows[0]).toMatchObject({ entityName: 'Imp Bishop', answer: 'Life' });
    expect(searchRiddleKeywords(index, 'Rupture').rows[0]).toMatchObject({ entityName: 'Rupture', answer: 'Chaos' });
    expect(index.counts.creatures).toBe(data.creatures.length);
    expect(index.counts.spells).toBe(data.spells.length);
    expect(index.counts.gods).toBe(30);
    expect(index.counts.realms).toBe(30);
    expect(index.godByName.size).toBe(30);
    expect(index.realmByName.size).toBe(30);
  });
});
