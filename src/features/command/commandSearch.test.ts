import { describe, expect, it } from 'vitest';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import {
  buildCommandIndex,
  codexEntryUrl,
  codexReferenceSearchUrl,
  searchCommandIndex,
  snippetAroundMatch,
  PALETTE_GROUP_LIMIT,
  RECENT_BUILDS_LIMIT,
} from './commandSearch';

function makeBuild(id: string, name: string, patch: Partial<Build> = {}): Build {
  return {
    id,
    name,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    dataVersion: '2026-12-19',
    notes: '',
    specializationId: null,
    party: [],
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
    ...patch,
  } as Build;
}

function slot(id: string, creatureId: string | null, fusionId: string | null = null) {
  return { id, creatureId, fusionId } as Build['party'][number];
}

function makeFixture() {
  const creatures = [
    { id: 'creature:hell-knight', name: 'Hell Knight', family: 'Demon', race: 'Knight', klass: 'Chaos', traitName: 'Infernal Armor', traitId: 'trait:burning-fury', materialName: 'Brimstone', sprite: 'sprites/hk.png' },
    { id: 'creature:fire-imp', name: 'Fire Imp', family: 'Demon', race: 'Imp', klass: 'Chaos', traitName: 'Kindling', traitId: 'trait:kindling', materialName: '', sprite: null },
  ];
  const traits = [
    { id: 'trait:burning-fury', name: 'Burning Fury', text: "This creature's attacks inflict Burning on the target.", class: 'Chaos', family: 'Demon', materialName: 'Brimstone' },
    { id: 'trait:ash-ward', name: 'Ash Ward', text: 'This creature takes less damage while Burning.', class: 'Death', family: 'Spirit', materialName: 'Ash' },
    { id: 'trait:kindling', name: 'Kindling', text: 'At the start of battle, enemies are weakened.', class: 'Nature', family: 'Imp', materialName: 'Ember' },
  ];
  const spells = [
    { id: 'spell:fireball', name: 'Fireball', text: 'Deals damage and inflicts Burning.', klass: 'Sorcery', charges: 12, tags: { verbs: ['apply_status'] } },
    { id: 'spell:hell-gate', name: 'Hell Gate', text: 'Summons a demon from the pit.', klass: 'Death', charges: 8, tags: {} },
  ];
  const relics = [
    { id: 'relic:5740-ng', name: '5740-NG', title: '5740-NG, Impenetrable Plate of 4080', god: '4080', statBonus: 'Defense', ranks: [{ rank: 10, text: 'At the end of each turn, gain a Barrier.' }] },
    { id: 'relic:burning-crown', name: 'Burning Crown', title: 'Burning Crown of Pyre', god: 'Pyre', statBonus: 'Intelligence', ranks: [] },
  ];
  const perks = [
    { id: 'perk:hell-knight:hellbent', name: 'Hellbent', text: 'Your creatures deal more damage while Burning.', specName: 'Hell Knight', specId: 'spec:hell-knight', ranks: 5, tags: {} },
    { id: 'perk:animator:bone-wall', name: 'Bone Wall', text: 'Animatus gains defense.', specName: 'Animator', specId: 'spec:animator', ranks: 3, tags: {} },
  ];
  const statuses = [
    { id: 'debuff:burning', name: 'Burning', kind: 'debuff', text: 'Creatures with Burning take damage based on the inflictor intelligence each turn.', meta: {} },
    { id: 'buff:barrier', name: 'Barrier', kind: 'buff', text: 'Prevents the next source of damage.', meta: {} },
  ];
  const guides = [
    {
      id: 'atlas:hell-knight-blazing-bruiser', slug: 'hell-knight-blazing-bruiser', name: 'Hell Knight — Blazing Bruiser',
      specializationId: 'spec:hell-knight', specName: 'Hell Knight', tags: ['tanky', 'combo'],
      summary: 'A tanky Hell Knight that spreads Burning across the enemy team.', stages: [],
    },
    {
      id: 'atlas:animator-corpse-bloom', slug: 'animator-corpse-bloom', name: 'Animator — Corpse Bloom',
      specializationId: 'spec:animator', specName: 'Animator', tags: ['thematic'],
      summary: 'Animatus grows stronger each turn.', stages: [],
    },
  ];
  const builds: Build[] = [
    makeBuild('build_hell', 'Hell Knight Bruiser', {
      specializationId: 'spec:hell-knight',
      updatedAt: '2026-12-20T00:00:00.000Z',
      party: [slot('s1', 'creature:hell-knight', 'creature:fire-imp'), slot('s2', null)],
      notes: 'Uses Burning synergy.',
    }),
    makeBuild('build_old', 'Old Fire Team', { updatedAt: '2026-12-10T00:00:00.000Z', originGuideId: 'atlas:hell-knight-blazing-bruiser' }),
    makeBuild('build_shared', 'Shared Copy', { updatedAt: '2026-12-12T00:00:00.000Z', originSharedId: 'shared:abc' }),
    makeBuild('build_3', 'Third Build', { updatedAt: '2026-12-15T00:00:00.000Z' }),
    makeBuild('build_4', 'Fourth Build', { updatedAt: '2026-12-14T00:00:00.000Z' }),
    makeBuild('build_5', 'Fifth Build', { updatedAt: '2026-12-13T00:00:00.000Z' }),
  ];
  const specs = [
    { id: 'spec:hell-knight', name: 'Hell Knight' },
    { id: 'spec:animator', name: 'Animator' },
  ];
  const data = {
    creatures,
    traits,
    spells,
    relics,
    perks,
    specs,
    reference: { statuses },
    atlasGuides: { meta: {}, guides },
    sharedBuilds: { meta: {}, builds: [{ id: 'shared:abc', name: 'Shared Hell Knight' }] },
  } as unknown as AppData;
  const index = {
    creatureById: new Map(creatures.map((c) => [c.id, c])),
    traitById: new Map(traits.map((t) => [t.id, t])),
    specById: new Map(specs.map((s) => [s.id, s])),
    atlasGuideById: new Map(guides.map((g) => [g.id, g])),
    sharedBuildById: new Map([['shared:abc', { id: 'shared:abc', name: 'Shared Hell Knight' }]]),
  } as unknown as DataIndexes;
  return { data, index, builds };
}

describe('command palette index + search', () => {
  it('empty query returns Jump-to pages, all commands and up to four recent builds', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, '   ');
    expect(result.groups.map((g) => g.id)).toEqual(['pages', 'commands', 'builds']);

    const pages = result.groups[0];
    expect(pages.label).toBe('Jump to');
    expect(pages.items.map((i) => i.label)).toEqual([
      'Builds', 'Atlas builds', 'Compare', 'Codex', 'Data', 'Submit', 'Tutorial',
    ]);
    expect(pages.items.find((i) => i.label === 'Atlas builds')?.action).toEqual({ type: 'navigate', to: '/?tab=guides' });

    const commands = result.groups[1];
    expect(commands.items.map((i) => i.label)).toEqual(['New build', 'Import build', 'Open settings', 'Export backup']);
    expect(commands.items.find((i) => i.label === 'New build')?.action).toEqual({ type: 'new-build' });
    expect(commands.items.find((i) => i.label === 'Import build')?.action).toEqual({ type: 'navigate', to: '/?import=1' });
    const settings = commands.items.find((i) => i.label === 'Open settings');
    expect(settings?.action).toEqual({ type: 'open-settings' });
    expect(settings?.shortcut).toEqual(['Ctrl', ',']);
    expect(commands.items.find((i) => i.label === 'Export backup')?.action).toEqual({ type: 'export-backup' });

    const recent = result.groups[2];
    expect(recent.label).toBe('Recent builds');
    expect(recent.items).toHaveLength(RECENT_BUILDS_LIMIT);
    expect(recent.items.map((i) => i.label)).toEqual(['Hell Knight Bruiser', 'Third Build', 'Fourth Build', 'Fifth Build']);
    expect(recent.total).toBe(6);
    expect(recent.more).toBe(2);
    expect(result.flat).toHaveLength(pages.items.length + commands.items.length + recent.items.length);
  });

  it('"hell knight" ranks the saved build + Atlas guide and links to their routes', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'hell knight');

    const buildsGroup = result.groups.find((g) => g.id === 'builds');
    expect(buildsGroup?.label).toBe('Saved builds');
    expect(buildsGroup?.items[0].label).toBe('Hell Knight Bruiser');
    expect(buildsGroup?.items[0].action).toEqual({ type: 'navigate', to: '/build/build_hell' });
    expect(buildsGroup?.items[0].sublabel).toBe('Hell Knight · 1/6 slots · Local build');
    expect(buildsGroup?.items[0].icon).toEqual({ type: 'game', kind: 'spec', id: 'spec:hell-knight' });

    const guidesGroup = result.groups.find((g) => g.id === 'guides');
    expect(guidesGroup?.items[0].label).toBe('Hell Knight — Blazing Bruiser');
    expect(guidesGroup?.items[0].action).toEqual({ type: 'navigate', to: '/guides/hell-knight-blazing-bruiser' });
    expect(guidesGroup?.items[0].sublabel).toContain('Hell Knight');

    // Creature + perk also match by name/spec.
    expect(result.groups.find((g) => g.id === 'creatures')?.items[0].label).toBe('Hell Knight');
    expect(result.groups.find((g) => g.id === 'perks')?.items[0].label).toBe('Hellbent');
    // Other builds without the terms are excluded.
    expect(buildsGroup?.items.map((i) => i.label)).not.toContain('Old Fire Team');
  });

  it('"burning" returns statuses, traits, creatures, spells and guides with the right URLs + icons', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'burning');
    const byId = (id: string) => result.groups.find((g) => g.id === id);

    // Status: exact name match ranks first in its group and links to filtered reference.
    const statuses = byId('statuses');
    expect(statuses?.items[0].label).toBe('Burning');
    expect(statuses?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=reference&q=Burning' });
    expect(statuses?.items[0].icon).toEqual({ type: 'game', kind: 'status', id: 'debuff:burning' });
    expect(statuses?.items[0].sublabel).toBe('Debuff · reference');

    // Creature matched through trait text: sublabel becomes a highlighted snippet from the trait text.
    const creatures = byId('creatures');
    expect(creatures?.items[0].label).toBe('Hell Knight');
    expect(creatures?.items[0].sublabel).toContain('Burning');
    expect(creatures?.items[0].sublabel).not.toContain('Infernal Armor');
    expect(creatures?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=creatures&entryTab=creatures&entry=creature%3Ahell-knight',
    });
    expect(creatures?.items[0].icon).toEqual({ type: 'sprite', name: 'Hell Knight', sprite: 'sprites/hk.png', klass: 'Chaos' });

    // Traits: named "Burning Fury" first, trait text match second with snippet.
    const traits = byId('traits');
    expect(traits?.items.map((i) => i.label)).toEqual(['Burning Fury', 'Ash Ward']);
    expect(traits?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=traits&entryTab=traits&entry=trait%3Aburning-fury',
    });
    expect(traits?.items[1].sublabel).toContain('Burning');
    expect(traits?.items[0].icon).toEqual({ type: 'game', kind: 'class', id: 'Chaos' });

    // Spells: text-only match.
    const spells = byId('spells');
    expect(spells?.items[0].label).toBe('Fireball');
    expect(spells?.items[0].sublabel).toContain('Burning');
    expect(spells?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=spells&entryTab=spells&entry=spell%3Afireball',
    });

    // Guide summary match + relic name match.
    expect(byId('guides')?.items[0].label).toBe('Hell Knight — Blazing Bruiser');
    expect(byId('relics')?.items[0].label).toBe('Burning Crown');
    expect(byId('relics')?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=relics&entryTab=relics&entry=relic%3Aburning-crown',
    });

    // Perks text match too.
    expect(byId('perks')?.items[0].label).toBe('Hellbent');
  });

  it('caps each group at the limit and reports +N more', () => {
    const { data, index, builds } = makeFixture();
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `trait:fire-${i}`,
      name: `Fire Trait ${i + 1}`,
      text: 'Fire damage.',
      class: 'Chaos',
      family: 'Demon',
      materialName: 'Ember',
    }));
    const dataMany = { ...data, traits: [...data.traits, ...many] } as unknown as AppData;
    const idx = buildCommandIndex(dataMany, index, builds);
    const result = searchCommandIndex(idx, 'fire trait');
    const traits = result.groups.find((g) => g.id === 'traits');
    expect(traits?.items).toHaveLength(PALETTE_GROUP_LIMIT);
    expect(traits?.total).toBe(9);
    expect(traits?.more).toBe(4);
    // Flat order matches group/item render order.
    expect(result.flat.filter((i) => i.group === 'traits')).toHaveLength(PALETTE_GROUP_LIMIT);
  });

  it('returns no groups for a query with no matches', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'zzzznomatch');
    expect(result.groups).toEqual([]);
    expect(result.flat).toEqual([]);
    expect(result.totalMatches).toBe(0);
  });

  it('describes build origins from Atlas guides and shared builds', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const old = idx.builds.find((e) => e.item.id === 'build:build_old');
    expect(old?.item.sublabel).toBe('No specialization · 0/6 slots · Hell Knight — Blazing Bruiser');
    const shared = idx.builds.find((e) => e.item.id === 'build:build_shared');
    expect(shared?.item.sublabel).toBe('No specialization · 0/6 slots · Shared: Shared Hell Knight');
  });

  it('matches build notes through the detail snippet and finds builds by party creature/fusion name', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    // "synergy" only appears in the Hell Knight build notes.
    const byNotes = searchCommandIndex(idx, 'synergy');
    const buildGroup = byNotes.groups.find((g) => g.id === 'builds');
    expect(buildGroup?.items[0].label).toBe('Hell Knight Bruiser');
    expect(buildGroup?.items[0].sublabel).toContain('synergy');
    // Fusion creature name "Fire Imp" finds the build that fuses it.
    const byFusion = searchCommandIndex(idx, 'fire imp');
    expect(byFusion.groups.find((g) => g.id === 'builds')?.items[0].label).toBe('Hell Knight Bruiser');
  });

  it('returns the perk and relic deep links with encoded Codex params', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const perks = searchCommandIndex(idx, 'hellbent').groups.find((g) => g.id === 'perks');
    expect(perks?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=perks&entryTab=perks&entry=perk%3Ahell-knight%3Ahellbent',
    });
    expect(perks?.items[0].icon).toEqual({ type: 'game', kind: 'spec', id: 'spec:hell-knight' });
    const relics = searchCommandIndex(idx, 'impenetrable').groups.find((g) => g.id === 'relics');
    expect(relics?.items[0].label).toBe('5740-NG');
    expect(relics?.items[0].icon).toEqual({ type: 'game', kind: 'relic', id: 'relic:5740-ng' });
  });
});

describe('URL + snippet helpers', () => {
  it('builds codex URLs', () => {
    expect(codexEntryUrl('creatures', 'creature:4080')).toBe('/codex?tab=creatures&entryTab=creatures&entry=creature%3A4080');
    expect(codexEntryUrl('traits', 'trait:flesh-rot')).toBe('/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');
    expect(codexReferenceSearchUrl('Burning')).toBe('/codex?tab=reference&q=Burning');
  });

  it('snippets around the earliest match and adds ellipses', () => {
    const text = `${'Prefix words '.repeat(12)}Burning deals damage over time and ${'more trailing text '.repeat(8)}`;
    const snippet = snippetAroundMatch(text, 'burning', 60);
    expect(snippet.length).toBeLessThanOrEqual(62);
    expect(snippet).toContain('Burning');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippetAroundMatch('Short text', 'short')).toBe('Short text');
    expect(snippetAroundMatch('Hello world', 'missing', 8)).toBe('Hello w…');
  });
});
