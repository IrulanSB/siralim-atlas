// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import { defaultPlaybookConfig } from '../../lib/playbookStore';
import { buildToMarkdown } from '../plan/export';
import { CompactTeamSummary, TeamMacrosPanel } from './PlaybookSheets';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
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
const HEALING = data.spells.find((s) => s.name === 'Healing') ?? data.spells[0]!;
const TRAIT = data.traits[0]!;

function macroBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Macro Playbook');
  b.specializationId = 'spec:cleric';
  data.creatures.slice(0, 6).forEach((c, i) => { b.party[i].creatureId = c.id; });
  b.macros = [
    {
      id: 'macro_triage',
      name: 'Healing Triage',
      lines: [
        { testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'cast-on', actionParam: HEALING.id, actionTargetParam: 'that-creature' },
        { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      ],
    },
    {
      id: 'macro_watch',
      name: 'Trait Watch',
      lines: [
        { testGroupId: 'any-enemy', conditionId: 'has-trait', conditionParam: TRAIT.id, actionId: 'defend' },
        { testGroupId: 'ally', conditionId: 'has-buff', actionId: 'cast-on' },
      ],
    },
    { id: 'macro_empty', name: 'Empty Slot', lines: [] },
  ];
  return b;
}

describe('Playbook + Markdown include per-build macros', () => {
  it('renders the Macros panel with planning notice, names, counts and verbatim line wording', () => {
    const html = renderToStaticMarkup(createElement(TeamMacrosPanel, { build: macroBuild(), data, index }));
    expect(html).toContain('data-plan-macros');
    expect(html).toContain('3 macros');
    expect(html).toContain('Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros.');
    expect(html).toContain('Healing Triage');
    expect(html).toContain('2 / 20 lines');
    expect(html).toContain(`If any ally has &lt; 20% Health, cast ${HEALING.name} on that creature`);
    expect(html).toContain('If this creature has &gt; 20% Health, attack a random enemy');
    expect(html).toContain(`If any enemy trait: ${TRAIT.name}, defend`);
    // Incomplete line keeps verbatim placeholders and is flagged.
    expect(html).toContain('If ally ({1}) has {1}, cast {1} on {2}');
    expect(html).toContain('is-incomplete');
    // Empty macro shows the captured in-game empty message.
    expect(html).toContain('Empty Slot');
    expect(html).toContain('This macro doesn&#x27;t have any lines, so it won&#x27;t do anything.');
    expect(html).not.toMatch(/\stitle="/);
  });

  it('shows the empty state and lists macro names in the compact team summary', () => {
    const plain = createEmptyBuild(data.meta.snapshot, 'No Macros');
    const emptyHtml = renderToStaticMarkup(createElement(TeamMacrosPanel, { build: plain, data, index }));
    expect(emptyHtml).toContain('No macros planned for this build.');
    const summary = renderToStaticMarkup(createElement(CompactTeamSummary, { build: macroBuild(), data, index }));
    expect(summary).toContain('Macros');
    expect(summary).toContain('Healing Triage (2 / 20 lines)');
    expect(summary).toContain('Empty Slot (0 / 20 lines)');
  });

  it('includes a Macros section in full and compact Markdown only when macros exist', () => {
    const base = defaultPlaybookConfig();
    const full = buildToMarkdown(macroBuild(), data, index, [], {
      config: { ...base, preset: 'full', sections: ['team'], detail: { ...base.detail, slots: 'full' } },
    });
    expect(full).toContain('### Macros');
    expect(full).toContain('#### Healing Triage (2 / 20 lines)');
    expect(full).toContain(`1. If any ally has < 20% Health, cast ${HEALING.name} on that creature`);
    expect(full).toContain('2. If this creature has > 20% Health, attack a random enemy');
    expect(full).toContain(`1. If any enemy trait: ${TRAIT.name}, defend`);
    expect(full).toContain('If ally ({1}) has {1}, cast {1} on {2} _(needs {1}, {2})_');
    expect(full).toContain(`- This macro doesn't have any lines, so it won't do anything.`);

    const compact = buildToMarkdown(macroBuild(), data, index, [], {
      config: { ...base, preset: 'compact', sections: ['team'], detail: { ...base.detail, slots: 'compact' } },
    });
    expect(compact).toContain('### Macros');
    expect(compact).toContain('If this creature has > 20% Health, attack a random enemy');

    const plain = createEmptyBuild(data.meta.snapshot, 'No Macros');
    const noMacros = buildToMarkdown(plain, data, index, [], {
      config: { ...base, preset: 'full', sections: ['team'], detail: { ...base.detail, slots: 'full' } },
    });
    expect(noMacros).not.toContain('### Macros');
  });
});
