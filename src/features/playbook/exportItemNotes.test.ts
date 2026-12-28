// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import { cardNoteKey, guildNoteKey, relicNoteKey, setItemNote, slotNoteKey } from '../../lib/itemNotes';
import { defaultPlaybookConfig } from '../../lib/playbookStore';
import { buildToMarkdown } from '../plan/export';
import { CompactSlotCard, PartySlotCard, TeamCardsPanel, TeamGuildsPanel, TeamRelicsPanel } from './PlaybookSheets';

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

const AEGIS = data.creatures.find((c) => c.name === 'Aegis Angel')!;
const FIREBALL = data.spells.find((s) => s.name === 'Fireball')!;
const RELIC = data.relics[0]!;
const CARD = data.cards[0]!;
const GUILD = data.reference.guilds[0]!;

function notedBuild(): Build {
  let b = createEmptyBuild(data.meta.snapshot, 'Item Notes Export');
  b.notes = 'Build strategy body';
  b.party[0] = {
    ...b.party[0],
    creatureId: AEGIS.id,
    artifact: { typeId: data.rules.artifactTypes[0]!.id, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    nether: { enabled: true, rarity: 100, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: [
      { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
    ],
  };
  b.relics = [{ id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 20 }];
  b.cardTargets = { [CARD.id]: 2 };
  b.guildTargets = { [GUILD.id]: 5 };
  b = setItemNote(b, slotNoteKey('slot', 0), 'Slot note body');
  b = setItemNote(b, slotNoteKey('artifact', 0), 'Artifact note body');
  b = setItemNote(b, slotNoteKey('nether', 0), 'Nether note body');
  b = setItemNote(b, slotNoteKey('gems', 0), 'Gems note body');
  b = setItemNote(b, relicNoteKey(RELIC.id), 'Relic note body');
  b = setItemNote(b, cardNoteKey(CARD.id), 'Card note body');
  b = setItemNote(b, guildNoteKey(GUILD.id), 'Guild note body');
  return b;
}

describe('Playbook + Markdown include inline item notes', () => {
  it('renders all slot and item notes in full/compact sheets and team panels', () => {
    const build = notedBuild();
    const slot = build.party[0];
    const full = renderToStaticMarkup(createElement(PartySlotCard, { slot, slotIndex: 0, build, data, index }));
    expect(full).toContain('Artifact note:');
    expect(full).toContain('Artifact note body');
    expect(full).toContain('Spell Gems note:');
    expect(full).toContain('Gems note body');
    expect(full).toContain('Slot commentary:');
    expect(full).toContain('Slot note body');
    expect(full).toContain('Nether note body');

    const compact = renderToStaticMarkup(createElement(CompactSlotCard, { slot, slotIndex: 0, build, data, index }));
    expect(compact).toContain('Artifact note body');
    expect(compact).toContain('Gems note body');
    expect(compact).toContain('Slot note body');
    expect(compact).toContain('Nether note body');

    const relics = renderToStaticMarkup(createElement(TeamRelicsPanel, { build, data, index }));
    expect(relics).toContain('Relic note body');
    const cards = renderToStaticMarkup(createElement(TeamCardsPanel, { build, index }));
    expect(cards).toContain('Card note body');
    const guilds = renderToStaticMarkup(createElement(TeamGuildsPanel, { build, data }));
    expect(guilds).toContain('Guild note body');
  });

  it('exports inline item notes in Markdown', () => {
    const build = notedBuild();
    const base = defaultPlaybookConfig();
    const md = buildToMarkdown(build, data, index, [], {
      config: { ...base, preset: 'full', sections: ['slots', 'team', 'notes'], detail: { ...base.detail, slots: 'full' } },
    });
    expect(md).toContain('**Artifact note:** Artifact note body');
    expect(md).toContain('**Spell Gems note:** Gems note body');
    expect(md).toContain('**Slot commentary:** Slot note body');
    expect(md).toContain('**Note:** Nether note body');
    expect(md).toContain('**Relic note:** Relic note body');
    expect(md).toContain('**Card note:** Card note body');
    expect(md).toContain('Guild note body');
    expect(md).toContain('Build strategy body');

    // Compact markdown pulls the same notes too.
    const compact = buildToMarkdown(build, data, index, [], {
      config: { ...base, preset: 'compact', sections: ['slots', 'team'], detail: { ...base.detail, slots: 'compact' } },
    });
    for (const body of ['Slot note body', 'Artifact note body', 'Nether note body', 'Gems note body', 'Relic note body', 'Card note body', 'Guild note body']) {
      expect(compact).toContain(body);
    }
  });
});
