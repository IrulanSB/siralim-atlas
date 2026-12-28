// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import { ALL_FORMULAS, FORMULA_HONESTY_LABELS, formulaById } from '../data/formulas';
import {
  allFormulaDetailIds, formulaByDetailId, formulaCodexHref, formulaEntryId, formulaEntryKey, formulaGroupFor,
  formulaReferenceKindLabel, formulaReferenceLink,
} from './formulaCodex';
import { buildIndexes } from './data';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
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
} as unknown as AppData;
const index = buildIndexes(data);

describe('formula Codex entries and links', () => {
  it('uses formula:<id> detail ids and resolves every curated formula', () => {
    for (const entry of ALL_FORMULAS) {
      const id = formulaEntryId(entry.id);
      expect(id).toBe(`formula:${entry.id}`);
      expect(formulaEntryKey(id)).toBe(entry.id);
      expect(formulaByDetailId(id)?.title).toBe(entry.title);
      expect(formulaByDetailId(entry.id)?.id).toBe(entry.id);
      expect(formulaGroupFor(entry.id)?.entries.some((item) => item.id === entry.id)).toBe(true);
      expect(FORMULA_HONESTY_LABELS).toContain(entry.label);
    }
    expect(formulaByDetailId('formula:missing')).toBeNull();
    expect(formulaEntryId(ALL_FORMULAS[0]!.id)).toBe('formula:stat-level-growth');
    expect(allFormulaDetailIds()).toHaveLength(ALL_FORMULAS.length);
  });

  it('builds shareable Codex hrefs that round-trip through the Codex URL parser', () => {
    const href = formulaCodexHref('spell-gem-capacity');
    expect(href.startsWith('#/codex?')).toBe(true);
    const params = new URLSearchParams(href.slice('#/codex?'.length));
    expect(params.get('tab')).toBe('formulas');
    expect(params.get('entryTab')).toBe('formulas');
    expect(params.get('entry')).toBe('formula:spell-gem-capacity');
    expect(formulaById('spell-gem-capacity')?.title).toBe('Spell Gem slots');
  });

  it('cross-links resolvable formula references to real Codex entries', () => {
    const resolved = ALL_FORMULAS.flatMap((entry) => entry.references.map((ref) => ({
      entry: entry.id,
      ref,
      link: formulaReferenceLink(ref, data, index),
    }))).filter((row) => row.link !== null);
    const targets = new Set(resolved.map((row) => `${row.link!.tab}:${row.link!.id}`));
    expect(targets.has('creatures:creature:abomination-brute')).toBe(true);
    expect(targets.has('traits:trait:adept-wizarding')).toBe(true);
    expect(targets.has('perks:perk:evoker:expanded-mind')).toBe(true);
    expect(targets.has('artifacts:artmod:spellgemslots')).toBe(true);
    expect(targets.has('reference:status:agile')).toBe(true);
    // Non-entity references stay plain text.
    expect(formulaReferenceLink({ kind: 'constant', id: 'personalityBoost' }, data, index)).toBeNull();
    expect(formulaReferenceLink({ kind: 'gameText', id: 'L_CODD_CREATURES_PERSONALITIES' }, data, index)).toBeNull();
    expect(formulaReferenceKindLabel('gameText')).toBe('Game text');
  });
});
