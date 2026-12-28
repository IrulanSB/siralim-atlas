// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { ALL_FORMULAS, FORMULA_GROUPS } from '../../data/formulas';
import { formulaCodexHref } from '../../lib/formulaCodex';
import { parseCodexUrl } from './codexUrl';
import { codexEntryRoute, resolveCodexEntrySummary } from './codexEntries';
import { buildCodexDocs } from './codexDocs';
import { CodexFormulas, formulaHonestyChipClass, formulaHonestyTone } from './CodexFormulas';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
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

describe('Codex Formulas integration', () => {
  it('resolves formula:<id> entries, routes and Codex docs', () => {
    const summary = resolveCodexEntrySummary({ tab: 'formulas', id: 'formula:spell-gem-capacity' }, data, index);
    expect(summary).toMatchObject({ tab: 'formulas', id: 'formula:spell-gem-capacity', title: 'Spell Gem slots' });
    expect(summary?.subtitle).toContain('Spell Gem capacity');
    expect(resolveCodexEntrySummary({ tab: 'formulas', id: 'formula:missing' }, data, index)).toBeNull();

    const route = codexEntryRoute({ tab: 'formulas', id: 'formula:attack-damage' });
    const parsed = parseCodexUrl(new URLSearchParams(route.split('?')[1]));
    expect(parsed.tab).toBe('formulas');
    expect(parsed.entry).toEqual({ tab: 'formulas', id: 'formula:attack-damage' });

    const href = formulaCodexHref('attack-damage');
    const parsedHref = parseCodexUrl(new URLSearchParams(href.slice(href.indexOf('?') + 1)));
    expect(parsedHref.tab).toBe('formulas');
    expect(parsedHref.entry).toEqual({ tab: 'formulas', id: 'formula:attack-damage' });

    const docs = buildCodexDocs(data, index);
    expect(docs.formulas.size).toBe(ALL_FORMULAS.length);
    expect(docs.formulas.has('formula:spell-gem-capacity')).toBe(true);
    expect(docs.formulas.get('formula:spell-gem-capacity')?.titleNorm).toBe('spell gem slots');
    for (const entry of ALL_FORMULAS) {
      expect(docs.formulas.has(`formula:${entry.id}`)).toBe(true);
    }
  });

  it('renders every formula group as worked-example cards with exact honesty label chips', () => {
    const html = renderToStaticMarkup(createElement(CodexFormulas, {
      entries: ALL_FORMULAS,
      tokens: [],
      favorites: new Set<string>(),
      onOpen: () => {},
      selectedId: null,
    }));
    expect(html).toContain('data-codex-formulas');
    const unescaped = html.replace(/&amp;/g, '&');
    for (const group of FORMULA_GROUPS) {
      expect(unescaped).toContain(`data-formula-group="${group.id}"`);
      expect(unescaped).toContain(group.title);
    }
    for (const entry of ALL_FORMULAS) {
      expect(html).toContain(`data-formula-id="${entry.id}"`);
      expect(html).toContain(entry.title);
      expect(html).toContain(entry.label);
    }
    expect(html).toContain('Health 100 × 42 × 0.40 = 1,680');
    expect(formulaHonestyChipClass('Game+Wiki')).toBe('codex-honesty-chip is-both');
    expect(formulaHonestyTone('Modeled')).toBe('modeled');
    expect(formulaHonestyTone('Simulated')).toBe('simulated');
    expect(formulaHonestyTone('Proxy')).toBe('proxy');
  });
});
