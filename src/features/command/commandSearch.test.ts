import { describe, expect, it } from 'vitest';
import {
  PALETTE_RECENTS_KEY, PALETTE_RECENTS_LIMIT, loadRecentIds, parseRecentIds, pushRecentId, rememberRecentId,
  saveRecentIds, type PaletteHistoryStorage,
} from './paletteHistory';
import { checkForUpdates, type ServiceWorkerContainerLike, type ServiceWorkerRegistrationLike } from './updateCheck';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { SETTINGS_SECTIONS, settingsSectionPath } from '../settings/settingsSections';
import {
  PALETTE_SCOPES, PREVIEW_PER_GROUP, TYPE_LABELS, acronymScore, buildCommandIndex, buildToolRoute, cycleScope,
  cycleTypeTab, codexEntryUrl, codexReferenceSearchUrl, detectModKey, formatShortcut, fuzzyScoreInText,
  getGlossaryTerms, glossaryTermFromRecord, glossaryTermsFromModules, searchCommandIndex, snippetAroundMatch,
  type PaletteItem, type TypeTab,
} from './commandSearch';

function makeBuild(id: string, name: string, patch: Partial<Build> = {}): Build {
  return {
    id, name, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', dataVersion: '2026-12-19',
    notes: '', specializationId: null, party: [], perkRanks: {}, anointments: [], ascensionAllSpecs: false,
    relics: [], cardTargets: {}, guildTargets: {}, ...patch,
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
  const builds: Build[] = [
    makeBuild('build_hell', 'Hell Knight Bruiser', {
      specializationId: 'spec:hell-knight', updatedAt: '2026-12-20T00:00:00.000Z',
      party: [slot('s1', 'creature:hell-knight', 'creature:fire-imp'), slot('s2', null)], notes: 'Uses Burning synergy.',
    }),
    makeBuild('build_old', 'Old Fire Team', { updatedAt: '2026-12-10T00:00:00.000Z' }),
    makeBuild('build_shared', 'Shared Copy', { updatedAt: '2026-12-12T00:00:00.000Z', originSharedId: 'shared:abc' }),
    makeBuild('build_3', 'Third Build', { updatedAt: '2026-12-15T00:00:00.000Z' }),
    makeBuild('build_4', 'Fourth Build', { updatedAt: '2026-12-14T00:00:00.000Z' }),
    makeBuild('build_5', 'Fifth Build', { updatedAt: '2026-12-13T00:00:00.000Z' }),
  ];
  const specs = [{ id: 'spec:hell-knight', name: 'Hell Knight' }, { id: 'spec:animator', name: 'Animator' }];
  const data = {
    creatures, traits, spells, relics, perks, specs, reference: { statuses },
    sharedBuilds: { meta: {}, builds: [{ id: 'shared:abc', name: 'Shared Hell Knight' }] },
  } as unknown as AppData;
  const index = {
    creatureById: new Map(creatures.map((c) => [c.id, c])),
    traitById: new Map(traits.map((t) => [t.id, t])),
    specById: new Map(specs.map((s) => [s.id, s])),
    sharedBuildById: new Map([['shared:abc', { id: 'shared:abc', name: 'Shared Hell Knight' }]]),
  } as unknown as DataIndexes;
  return { data, index, builds };
}

function labels(items: readonly PaletteItem[]): string[] {
  return items.map((item) => item.label);
}

function extendedFixture() {
  const base = makeFixture();
  const specs = [
    { id: 'spec:hell-knight', name: 'Hell Knight', abbreviation: 'HK', description: 'A fiery bruiser specialization.', unlockText: 'Unlock after the Chaos Guild.' },
    { id: 'spec:animator', name: 'Animator', abbreviation: 'AN', description: 'Builds an Animatus companion.', unlockText: 'Starter specialization.' },
  ];
  const cards = [{
    id: 'cardset:abomination', family: 'Abomination',
    tiers: [
      { tier: 1, required: 2, text: 'Enemies with Vulnerable take 15% more damage.' },
      { tier: 2, required: 5, text: 'Vulnerable enemies dodge less.' },
    ],
    acquisition: [],
  }];
  const scenarios = [
    {
      id: 'scenario:gate:4080:d1', name: 'Gate of the Gods — 4080 D1', category: 'gate', realm: 'Gate of the Gods', realmDepth: 240,
      description: 'A Gate proxy encounter led by 4080.', confidence: 'template', statsPolicy: 'proxy', objective: 'clear', waves: [], proxy: true, tags: ['gate', 'proxy'],
    },
    {
      id: 'realm:family:luckmantria', name: 'Luckmantria Family Six-Stack', category: 'realm', realm: "Gambler's Hive", realmDepth: 75,
      description: 'Derived six-creature realm encounter.', confidence: 'derived', statsPolicy: 'data-backed', objective: 'clear', waves: [],
    },
  ];
  const data = { ...base.data, specs, cards, scenarios: { meta: {}, scenarios } } as unknown as AppData;
  const index = { ...base.index, specById: new Map(specs.map((s) => [s.id, s])) } as unknown as DataIndexes;
  return { ...base, data, index };
}

describe('command palette index + search', () => {
  it('empty Go query inventories places, tools, actions, settings and data tools with exact typed tabs', () => {
    expect(PALETTE_SCOPES.map((s) => s.label)).toEqual(['Go', 'Builds', 'Codex', 'Actions']);
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, '   ');
    expect(result).toMatchObject({ scope: 'go', hasQuery: false, type: 'all' });
    expect(result.groups.map((g) => g.id)).toEqual(['places', 'tools', 'actions', 'settings', 'data-tools']);
    expect(result.groups.every((g) => g.preview === false)).toBe(true);

    const [places, tools, actions, settingsGroup, dataTools] = result.groups;
    expect(places.label).toBe('Places');
    expect(labels(places.items)).toEqual(['Builds', 'Compare', 'Codex', 'Data', 'Settings']);
    expect(places.items.find((item) => item.label === 'Data')?.sublabel).toBe('Search records, sources and scenarios');
    expect(JSON.stringify(places.items.find((item) => item.label === 'Data'))).not.toMatch(/Coverage|trust/i);
    expect(places.items.map((i) => i.action)).toEqual([
      { type: 'navigate', to: '/builds' }, { type: 'navigate', to: '/builds?tab=compare' },
      { type: 'navigate', to: '/codex' }, { type: 'navigate', to: '/codex?tab=data' },
      { type: 'navigate', to: '/settings' },
    ]);
    expect(tools.label).toBe('Build tools');
    expect(labels(tools.items)).toEqual(['Numbers', 'Optimize', 'Upgrade', 'Playbook', 'Compare', 'Share', 'Submit']);
    expect(tools.items.every((i) => i.action.type === 'build-tool' && i.action.buildId === null && i.hint === 'Pick a build')).toBe(true);
    expect(actions.label).toBe('Actions');
    expect(labels(actions.items)).toEqual(['New build', 'Import build', 'Riddle solver', 'Submit build', 'Export backup', 'Open settings', 'Check updates']);
    const byLabel = (label: string) => actions.items.find((i) => i.label === label);
    expect(byLabel('New build')?.action).toEqual({ type: 'new-build' });
    expect(byLabel('Import build')?.action).toEqual({ type: 'navigate', to: '/builds?import=1' });
    expect(byLabel('Riddle solver')?.action).toEqual({ type: 'open-riddle' });
    expect(byLabel('Riddle solver')?.shortcut).toEqual(['Alt', 'R']);
    expect(byLabel('Submit build')?.action).toEqual({ type: 'build-tool', tool: 'submit', buildId: null });
    expect(byLabel('Export backup')?.action).toEqual({ type: 'export-backup' });
    expect(byLabel('Open settings')?.action).toEqual({ type: 'navigate', to: '/settings' });
    expect(byLabel('Open settings')?.shortcut).toEqual(['Mod', ',']);
    expect(byLabel('Check updates')?.action).toEqual({ type: 'check-updates' });

    expect(settingsGroup.label).toBe('Settings');
    expect(labels(settingsGroup.items)).toEqual(SETTINGS_SECTIONS.map((section) => section.label));
    for (const section of SETTINGS_SECTIONS) {
      expect(settingsGroup.items.find((i) => i.id === `setting:${section.id}`)?.action).toEqual({ type: 'navigate', to: `/settings?section=${section.id}` });
      expect(settingsSectionPath(section.id)).toBe(`/settings?section=${section.id}`);
    }
    expect(dataTools.label).toBe('Data tools');
    expect(labels(dataTools.items)).toEqual([
      'Codex favorites & recents', 'Picker recents', 'Optimizer presets, config & results',
      'Playbook progress, defaults & overrides', 'Advisor dismissals & prefs', 'Compare saved picks & sets',
      'Submission drafts & receipts', 'Cached sprite images', 'Storage breakdown',
    ]);
    expect(dataTools.items.every((i) => i.action.type === 'navigate' && i.action.to === settingsSectionPath('storage'))).toBe(true);

    const total = places.total + tools.total + actions.total + settingsGroup.total + dataTools.total;
    expect(result.totalMatches).toBe(total);
    expect(result.typeTabs).toEqual([
      { id: 'all', label: 'All', count: total },
      { id: 'places', label: 'Places', count: 5 },
      { id: 'tools', label: 'Tools', count: 7 },
      { id: 'actions', label: 'Actions', count: 7 },
      { id: 'settings', label: 'Settings', count: SETTINGS_SECTIONS.length },
      { id: 'data-tools', label: 'Data tools', count: 9 },
    ]);
    expect(result.flat).toHaveLength(total);
    expect(result.shownMatches).toBe(total);
    expect(JSON.stringify(result)).not.toContain('+');
  });

  it('filters the Go inventory by typed tab and falls back to All for absent types', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const full = searchCommandIndex(idx, '');
    const settingsOnly = searchCommandIndex(idx, '', { scope: 'go', type: 'settings' });
    expect(settingsOnly.type).toBe('settings');
    expect(settingsOnly.groups.map((g) => g.id)).toEqual(['settings']);
    expect(settingsOnly.groups[0].items).toHaveLength(SETTINGS_SECTIONS.length);
    expect(settingsOnly.totalMatches).toBe(full.totalMatches);
    expect(settingsOnly.typeTabs[0].count).toBe(full.totalMatches);
    const fallback = searchCommandIndex(idx, '', { scope: 'go', type: 'creatures' });
    expect(fallback.type).toBe('all');
    expect(fallback.groups.map((g) => g.id)).toEqual(['places', 'tools', 'actions', 'settings', 'data-tools']);
  });

  it('resolves recents, targets the open build, maps routes and describes build origins/searches', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds, {
      recentIds: ['build:build_hell', 'tool:optimize', 'deleted:item', 'place:codex', 'tool:optimize'],
    });
    expect(idx.recentIds).toEqual(['build:build_hell', 'tool:optimize', 'place:codex']);
    expect(labels(idx.recentItems)).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);
    const withRecents = searchCommandIndex(idx, '');
    expect(withRecents.groups.map((g) => g.id)).toEqual(['recents', 'places', 'tools', 'actions', 'settings', 'data-tools']);
    const recents = withRecents.groups.find((g) => g.id === 'recents');
    expect(recents).toMatchObject({ label: 'Recents', total: 3 });
    expect(labels(recents?.items ?? [])).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);
    expect(withRecents.typeTabs[withRecents.typeTabs.length - 1]).toEqual({ id: 'recents', label: 'Recents', count: 3 });
    const onlyRecents = searchCommandIndex(idx, '', { scope: 'go', type: 'recents' });
    expect(onlyRecents.type).toBe('recents');
    expect(onlyRecents.groups.map((g) => g.id)).toEqual(['recents']);
    expect(onlyRecents.flat.map((i) => i.label)).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);

    const inBuild = buildCommandIndex(data, index, builds, { currentBuildId: 'build_hell', currentBuildName: 'Hell Knight Bruiser' });
    expect(inBuild.currentBuildId).toBe('build_hell');
    for (const entry of inBuild.entries.tools) {
      expect(entry.item.hint).toBe('This build');
      expect(entry.item.action.type).toBe('build-tool');
      if (entry.item.action.type === 'build-tool') expect(entry.item.action.buildId).toBe('build_hell');
    }
    const submitAction = inBuild.entries.actions.find((e) => e.item.id === 'action:submit-build')?.item;
    expect(submitAction?.action).toEqual({ type: 'build-tool', tool: 'submit', buildId: 'build_hell' });
    expect(submitAction?.hint).toBe('This build');
    const other = buildCommandIndex(data, index, builds, { currentBuildId: 'build_3', currentBuildName: 'Third Build' });
    expect(other.entries.tools.find((e) => e.item.id === 'tool:optimize')?.item.action).toEqual({ type: 'build-tool', tool: 'optimize', buildId: 'build_3' });
    const inBuildOptimize = searchCommandIndex(inBuild, 'optimize');
    expect(inBuildOptimize.groups[0]).toMatchObject({ id: 'tools' });
    expect(inBuildOptimize.groups[0].items[0]).toMatchObject({ label: 'Optimize', hint: 'This build' });
    expect(inBuildOptimize.flat[0].action).toEqual({ type: 'build-tool', tool: 'optimize', buildId: 'build_hell' });
    const noBuildOptimize = searchCommandIndex(buildCommandIndex(data, index, builds), 'optimize');
    expect(noBuildOptimize.groups.some((g) => g.id === 'tools' && g.items.some((i) => i.label === 'Optimize'))).toBe(true);

    expect(buildToolRoute('numbers', 'build_hell')).toBe('/build/build_hell/numbers');
    expect(buildToolRoute('optimize', 'build_hell')).toBe('/build/build_hell/numbers?tab=optimize');
    expect(buildToolRoute('upgrade', 'build_hell')).toBe('/build/build_hell/numbers?tab=upgrade');
    expect(buildToolRoute('playbook', 'build_hell')).toBe('/build/build_hell/playbook');
    expect(buildToolRoute('compare', 'build_hell')).toBe('/build/build_hell/compare');
    expect(buildToolRoute('submit', 'build_hell')).toBe('/build/build_hell/submit');
    expect(buildToolRoute('share', 'build_hell')).toBeNull();
    expect(buildToolRoute('numbers', 'a b')).toBe('/build/a%20b/numbers');

    const plain = buildCommandIndex(data, index, builds);
    expect(plain.entries.builds.find((e) => e.item.id === 'build:build_old')?.item.sublabel).toBe('No specialization · 0/6 slots · Local build');
    expect(plain.entries.builds.find((e) => e.item.id === 'build:build_shared')?.item.sublabel).toBe('No specialization · 0/6 slots · Shared: Shared Hell Knight');
    const byNotes = searchCommandIndex(plain, 'synergy', { scope: 'builds' }).groups.find((g) => g.id === 'builds');
    expect(byNotes?.items[0].label).toBe('Hell Knight Bruiser');
    expect(byNotes?.items[0].sublabel).toContain('synergy');
    expect(searchCommandIndex(plain, 'fire imp', { scope: 'builds' }).groups.find((g) => g.id === 'builds')?.items[0].label).toBe('Hell Knight Bruiser');
    const perksGroup = searchCommandIndex(plain, 'hellbent').groups.find((g) => g.id === 'perks');
    expect(perksGroup?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=perks&entryTab=perks&entry=perk%3Ahell-knight%3Ahellbent' });
    expect(perksGroup?.items[0].icon).toEqual({ type: 'game', kind: 'spec', id: 'spec:hell-knight' });
    const relicGroup = searchCommandIndex(plain, 'impenetrable').groups.find((g) => g.id === 'relics');
    expect(relicGroup?.items[0].label).toBe('5740-NG');
    expect(relicGroup?.items[0].icon).toEqual({ type: 'game', kind: 'relic', id: 'relic:5740-ng' });
  });

  it('"hell knight" ranks saved build in Go and narrows in Builds and Codex scopes', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'hell knight');
    const buildsGroup = result.groups.find((g) => g.id === 'builds');
    expect(buildsGroup?.label).toBe('Builds');
    expect(buildsGroup?.items[0]).toMatchObject({
      label: 'Hell Knight Bruiser', action: { type: 'navigate', to: '/build/build_hell' }, hint: 'Edit',
      sublabel: 'Hell Knight · 1/6 slots · Local build', icon: { type: 'game', kind: 'spec', id: 'spec:hell-knight' },
    });
    expect(result.groups.some((g) => (g.id as string) === 'guides')).toBe(false);
    expect(result.flat.some((i) => i.action.type === 'navigate' && i.action.to.startsWith('/guides'))).toBe(false);
    expect(result.groups.find((g) => g.id === 'creatures')?.items[0].label).toBe('Hell Knight');
    expect(result.groups.find((g) => g.id === 'perks')?.items[0].label).toBe('Hellbent');
    expect(result.typeTabs.map((t) => t.id)).toEqual(['all', 'builds', 'creatures', 'perks', 'specs']);
    expect(buildsGroup?.items.map((i) => i.label)).not.toContain('Old Fire Team');

    const buildsScope = searchCommandIndex(idx, 'hell knight', { scope: 'builds' });
    expect(buildsScope.groups.map((g) => g.id)).toEqual(['builds']);
    expect(labels(buildsScope.groups[0].items)).toEqual(['Hell Knight Bruiser', 'Shared Copy']);
    expect(buildsScope.typeTabs).toEqual([{ id: 'all', label: 'All', count: 2 }, { id: 'builds', label: 'Builds', count: 2 }]);
    const codexScope = searchCommandIndex(idx, 'hell knight', { scope: 'codex' });
    expect(codexScope.groups.map((g) => g.id).sort()).toEqual(['creatures', 'perks', 'specs']);
    expect(codexScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 3 }, { id: 'creatures', label: 'Creatures', count: 1 },
      { id: 'perks', label: 'Perks', count: 1 }, { id: 'specs', label: 'Specs', count: 1 },
    ]);
  });

  it('"burning" returns Codex typed tabs, exact counts/deep links and build-note snippets', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const codex = searchCommandIndex(idx, 'burning', { scope: 'codex' });
    const byId = (id: string) => codex.groups.find((g) => g.id === id);
    expect(codex.typeTabs.map((tab) => tab.id)).toEqual(['all', 'creatures', 'traits', 'spells', 'relics', 'perks', 'terms']);
    const counts = Object.fromEntries(codex.typeTabs.map((tab) => [tab.id, tab.count]));
    expect(counts).toMatchObject({ creatures: 1, traits: 2, spells: 1, relics: 1, perks: 1 });
    expect(counts.terms).toBeGreaterThanOrEqual(1);
    expect(counts.all).toBe((counts.creatures ?? 0) + (counts.traits ?? 0) + (counts.spells ?? 0) + (counts.relics ?? 0) + (counts.perks ?? 0) + (counts.terms ?? 0));

    const terms = byId('terms');
    expect(terms?.items[0]).toMatchObject({
      label: 'Burning', action: { type: 'navigate', to: '/codex?tab=reference&q=Burning' },
      icon: { type: 'game', kind: 'status', id: 'debuff:burning' }, sublabel: 'Debuff · Codex term',
    });
    const creatures = byId('creatures');
    expect(creatures?.items[0].label).toBe('Hell Knight');
    expect(creatures?.items[0].sublabel).toContain('Burning');
    expect(creatures?.items[0].sublabel).not.toContain('Infernal Armor');
    expect(creatures?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=creatures&entryTab=creatures&entry=creature%3Ahell-knight' });
    expect(creatures?.items[0].icon).toEqual({ type: 'sprite', name: 'Hell Knight', sprite: 'sprites/hk.png', klass: 'Chaos' });
    const traits = byId('traits');
    expect(traits?.items.map((i) => i.label)).toEqual(['Burning Fury', 'Ash Ward']);
    expect(traits?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=traits&entryTab=traits&entry=trait%3Aburning-fury' });
    expect(traits?.items[1].sublabel).toContain('Burning');
    expect(traits?.items[0].icon).toEqual({ type: 'game', kind: 'class', id: 'Chaos' });
    expect(byId('spells')?.items[0].label).toBe('Fireball');
    expect(byId('spells')?.items[0].sublabel).toContain('Burning');
    expect(byId('spells')?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=spells&entryTab=spells&entry=spell%3Afireball' });
    expect(byId('relics')?.items[0]).toMatchObject({
      label: 'Burning Crown', action: { type: 'navigate', to: '/codex?tab=relics&entryTab=relics&entry=relic%3Aburning-crown' },
    });
    expect(byId('perks')?.items[0].label).toBe('Hellbent');
    const go = searchCommandIndex(idx, 'burning');
    expect(go.groups.find((g) => g.id === 'builds')?.items[0].sublabel).toContain('Burning');
    expect(go.typeTabs.map((t) => t.id)).toEqual(['all', 'builds', 'creatures', 'traits', 'spells', 'relics', 'perks', 'terms']);
    expect(go.totalMatches).toBe(go.groups.reduce((sum, group) => sum + group.total, 0));
    expect(go.totalMatches).toBeGreaterThanOrEqual(8);
  });

  it('caps All previews with a real Show all row, narrows typed tabs and handles no-match/fallback queries', () => {
    const { data, index, builds } = makeFixture();
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `trait:fire-${i}`, name: `Fire Trait ${i + 1}`, text: 'Fire damage.', class: 'Chaos', family: 'Demon', materialName: 'Ember',
    }));
    const dataMany = { ...data, traits: [...data.traits, ...many] } as unknown as AppData;
    const idx = buildCommandIndex(dataMany, index, builds);
    const all = searchCommandIndex(idx, 'fire trait');
    expect(all.totalMatches).toBe(all.groups.reduce((sum, group) => sum + group.total, 0));
    const traits = all.groups.find((g) => g.id === 'traits');
    expect(traits?.total).toBe(9);
    expect(traits?.preview).toBe(true);
    expect(traits?.items).toHaveLength(PREVIEW_PER_GROUP + 1);
    expect(traits?.items.filter((i) => !i.isMore)).toHaveLength(PREVIEW_PER_GROUP);
    expect(traits?.items[traits.items.length - 1]).toMatchObject({
      isMore: true, label: 'Show all 9 traits', action: { type: 'show-type', resultType: 'traits' }, hint: 'Tab',
    });
    expect(all.flat.some((i) => /^\+\d+ more/.test(i.label))).toBe(false);
    expect(all.typeTabs[0]).toEqual({ id: 'all', label: 'All', count: all.totalMatches });
    expect(all.typeTabs.find((tab) => tab.id === 'traits')).toEqual({ id: 'traits', label: 'Traits', count: 9 });
    const typed = searchCommandIndex(idx, 'fire trait', { type: 'traits' });
    expect(typed.type).toBe('traits');
    expect(typed.groups).toHaveLength(1);
    expect(typed.groups[0]).toMatchObject({ id: 'traits', preview: false });
    expect(typed.groups[0].items).toHaveLength(9);
    expect(typed.groups[0].items.some((i) => i.isMore)).toBe(false);
    expect(typed.flat).toHaveLength(9);
    expect(typed.totalMatches).toBe(all.totalMatches);
    expect(typed.shownMatches).toBe(9);
    expect(typed.typeTabs).toEqual(all.typeTabs);
    const fallback = searchCommandIndex(idx, 'fire trait', { type: 'creatures' });
    expect(fallback.type).toBe('all');
    expect(fallback.groups.find((g) => g.id === 'traits')?.preview).toBe(true);
    expect(fallback.groups.every((g) => g.id !== 'creatures')).toBe(true);

    const normal = buildCommandIndex(data, index, builds);
    const empty = searchCommandIndex(normal, 'zzzznomatch');
    expect(empty).toMatchObject({ hasQuery: true, groups: [], flat: [], typeTabs: [], totalMatches: 0, shownMatches: 0 });
    const noType = searchCommandIndex(normal, 'hell knight', { type: 'spells' });
    expect(noType.type).toBe('all');
    expect(noType.groups.length).toBeGreaterThan(0);
    expect(noType.groups.every((g) => g.id !== 'spells')).toBe(true);
  });

  it('Builds and Actions scopes return curated inventories and keyword search finds settings/data tools/actions', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const buildsScope = searchCommandIndex(idx, '', { scope: 'builds' });
    expect(buildsScope.groups.map((g) => g.id)).toEqual(['builds', 'tools']);
    expect(labels(buildsScope.groups[0].items)).toEqual(['Hell Knight Bruiser', 'Third Build', 'Fourth Build', 'Fifth Build', 'Shared Copy', 'Old Fire Team']);
    expect(buildsScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 13 }, { id: 'builds', label: 'Builds', count: 6 }, { id: 'tools', label: 'Tools', count: 7 },
    ]);
    const actionsScope = searchCommandIndex(idx, '', { scope: 'actions' });
    expect(actionsScope.groups.map((g) => g.id)).toEqual(['actions', 'tools']);
    expect(actionsScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 14 }, { id: 'actions', label: 'Actions', count: 7 }, { id: 'tools', label: 'Tools', count: 7 },
    ]);
    expect(searchCommandIndex(idx, 'numbers', { scope: 'actions' }).groups.map((g) => g.id)).toEqual(['tools']);
    expect(searchCommandIndex(idx, 'update', { scope: 'actions' }).groups[0].items[0].label).toBe('Check updates');

    const storage = searchCommandIndex(idx, 'storage backup');
    const dataTools = storage.groups.find((g) => g.id === 'data-tools');
    expect(dataTools?.items.map((i) => i.label)).toContain('Storage breakdown');
    expect(dataTools?.items.find((i) => i.label === 'Storage breakdown')?.action).toEqual({ type: 'navigate', to: settingsSectionPath('storage') });
    expect(storage.groups.find((g) => g.id === 'settings')?.items[0].id).toBe('setting:storage');
    expect(searchCommandIndex(idx, 'sprite cache').groups.find((g) => g.id === 'data-tools')?.items[0].label).toBe('Cached sprite images');
    const sim = searchCommandIndex(idx, 'sim replay');
    expect(sim.groups.find((g) => g.id === 'settings')?.items[0]).toMatchObject({ label: 'Sim & replay', action: { type: 'navigate', to: settingsSectionPath('sim') } });
    const openSettings = searchCommandIndex(idx, 'open settings');
    expect(openSettings.groups.find((g) => g.id === 'actions')?.items[0]).toMatchObject({ label: 'Open settings', action: { type: 'navigate', to: '/settings' } });
    const updates = searchCommandIndex(idx, 'check updates', { scope: 'actions' });
    expect(updates.groups[0].items[0]).toMatchObject({ label: 'Check updates', action: { type: 'check-updates' } });
    const submit = searchCommandIndex(idx, 'submit build', { scope: 'actions' });
    expect(submit.groups.find((g) => g.id === 'actions')?.items[0]).toMatchObject({
      label: 'Submit build', action: { type: 'build-tool', tool: 'submit', buildId: null },
    });
  });

  it('strict typed search keeps empty type; Codex stays empty until a real query is typed', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const strict = searchCommandIndex(idx, 'numbers', { scope: 'builds', type: 'builds', strict: true });
    expect(strict).toMatchObject({ type: 'builds', groups: [], flat: [] });
    const emptyIndex = buildCommandIndex(data, index, []);
    const strictEmpty = searchCommandIndex(emptyIndex, '', { scope: 'builds', type: 'builds', strict: true });
    expect(strictEmpty).toMatchObject({ type: 'builds', groups: [], flat: [] });
    const normalEmpty = searchCommandIndex(emptyIndex, '', { scope: 'builds' });
    expect(normalEmpty.groups.map((g) => g.id)).toEqual(['tools']);

    for (const query of ['', '!!!']) {
      const empty = searchCommandIndex(idx, query, { scope: 'codex' });
      expect(empty.hasQuery, query).toBe(false);
      expect(empty.groups, query).toEqual([]);
      expect(empty.flat, query).toEqual([]);
      expect(empty.typeTabs, query).toEqual([]);
      expect(empty.totalMatches, query).toBe(0);
    }
  });

  it('indexes cards, specs, scenarios and terms in Codex scope and reuses cached entry arrays', () => {
    const { data, index, builds } = extendedFixture();
    const idx = buildCommandIndex(data, index, builds);
    const cards = searchCommandIndex(idx, 'abomination').groups.find((g) => g.id === 'cards');
    expect(cards?.label).toBe('Cards');
    expect(cards?.items[0]).toMatchObject({
      label: 'Abomination', sublabel: 'Card set · 2 tiers',
      action: { type: 'navigate', to: '/codex?tab=cards&entryTab=cards&entry=cardset%3Aabomination' },
      icon: { type: 'lucide', name: 'layers' },
    });
    const specsGroup = searchCommandIndex(idx, 'animator', { scope: 'codex' }).groups.find((g) => g.id === 'specs');
    expect(specsGroup?.items[0]).toMatchObject({
      label: 'Animator', sublabel: 'AN · Specialization',
      action: { type: 'navigate', to: '/codex?tab=specs&entryTab=specs&entry=spec%3Aanimator' },
      icon: { type: 'game', kind: 'spec', id: 'spec:animator' },
    });
    const scenarios = searchCommandIndex(idx, 'gate 4080', { scope: 'codex' }).groups.find((g) => g.id === 'scenarios');
    expect(scenarios?.items[0]).toMatchObject({
      label: 'Gate of the Gods — 4080 D1', sublabel: 'Gate of the Gods · RD 240 · Proxy', hint: 'Gate',
      action: { type: 'navigate', to: '/codex?tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1' },
    });
    expect(searchCommandIndex(idx, 'vulnerable').groups.find((g) => g.id === 'cards')?.items[0].label).toBe('Abomination');
    const terms = searchCommandIndex(idx, 'barrier').groups.find((g) => g.id === 'terms');
    expect(terms?.label).toBe('Codex terms');
    expect(terms?.items[0]).toMatchObject({
      label: 'Barrier', sublabel: 'Buff · Codex term', action: { type: 'navigate', to: '/codex?tab=reference&q=Barrier' },
    });
    const codex = searchCommandIndex(idx, 'gate of the gods', { scope: 'codex' });
    expect(codex.groups.map((g) => g.id)).toContain('scenarios');
    expect(codex.groups.every((g) => ['creatures', 'traits', 'spells', 'relics', 'cards', 'perks', 'specs', 'scenarios', 'terms'].includes(String(g.id)))).toBe(true);
    expect(codex.typeTabs[0].id).toBe('all');
    expect(codex.typeTabs.some((tab) => tab.id === 'scenarios')).toBe(true);

    const first = buildCommandIndex(data, index, builds);
    const second = buildCommandIndex(data, index, builds, { recentIds: ['tool:optimize'] });
    expect(second.entries.creatures).toBe(first.entries.creatures);
    expect(second.entries.traits).toBe(first.entries.traits);
    expect(second.entries.spells).toBe(first.entries.spells);
    expect(second.entries.terms).toBe(first.entries.terms);
    expect(second.entries.builds).not.toBe(first.entries.builds);
    expect(second.recentItems.map((item) => item.label)).toEqual(['Optimize']);
  });

  it('uses fuzzy/acronym fallback and extracts/loads glossary terms defensively', () => {
    expect(fuzzyScoreInText('hell knight bruiser', 'hkn')).toBeGreaterThan(0);
    expect(fuzzyScoreInText('hell knight bruiser', 'zzz')).toBe(0);
    expect(fuzzyScoreInText('hell knight', 'h')).toBe(0);
    expect(acronymScore('hkb', 'hkb')).toBe(520);
    expect(acronymScore('hkb', 'hk')).toBeGreaterThan(400);
    expect(acronymScore('hkb', 'x')).toBe(0);
    const { data, index, builds } = extendedFixture();
    const idx = buildCommandIndex(data, index, builds);
    expect(searchCommandIndex(idx, 'hellkngt').groups.find((g) => g.id === 'builds')?.items.some((item) => item.label === 'Hell Knight Bruiser')).toBe(true);
    expect(searchCommandIndex(idx, 'hkb').groups.find((g) => g.id === 'builds')?.items[0].label).toBe('Hell Knight Bruiser');
    const direct = searchCommandIndex(idx, 'animator');
    expect(direct.groups.find((g) => g.id === 'specs')?.items[0].label).toBe('Animator');
    expect(direct.typeTabs.map((tab) => tab.id)).toContain('specs');

    const terms = glossaryTermsFromModules({
      'glossary.ts': {
        default: [
          { term: 'Anointment', definition: 'A permanent build modifier.', aliases: ['anoint'], category: 'systems' },
          { name: 'Fusion', text: 'Combines two creatures.' },
          { term: '', definition: 'missing term' },
        ],
        GLOSSARY_TERMS: [{ term: 'Realm Depth', definition: 'Depth metadata only.', to: '/codex?tab=reference' }],
        extra: { 'Card Drops': 'Cards drop from battles.', version: '1' },
        nested: { categories: [{ label: 'Combat', terms: [{ term: 'Barrier', description: 'Prevents the next hit.' }] }] },
      },
      'other.ts': 'ignored',
    });
    const names = terms.map((t) => t.term);
    for (const expected of ['Anointment', 'Fusion', 'Realm Depth', 'Card Drops', 'Barrier']) expect(names).toContain(expected);
    expect(names).not.toContain('version');
    expect(new Set(names).size).toBe(names.length);
    expect(terms.find((t) => t.term === 'Anointment')).toMatchObject({ id: 'term:anointment', aliases: ['anoint'], category: 'systems' });
    expect(terms.find((t) => t.term === 'Realm Depth')?.to).toBe('/codex?tab=reference');
    expect(terms.find((t) => t.term === 'Card Drops')?.definition).toBe('Cards drop from battles.');
    expect(glossaryTermFromRecord({ term: 'Empty' })).toBeNull();
    expect(glossaryTermFromRecord({}, 'X')).toBeNull();
    expect(glossaryTermsFromModules({})).toEqual([]);

    const realTerms = getGlossaryTerms();
    expect(Array.isArray(realTerms)).toBe(true);
    if (!fs.existsSync(new URL('../../data/glossary/index.ts', import.meta.url))) return;
    expect(realTerms.length).toBeGreaterThan(5);
    const health = realTerms.find((term) => term.term === 'Health');
    expect(health).toBeTruthy();
    expect(health?.id).toBe('term:health');
    expect(health?.definition).toContain('Health');
    expect(realTerms.some((term) => term.term === 'Dodge')).toBe(true);
    expect(realTerms.some((term) => term.term === 'Status effects')).toBe(false);
    const fixture = makeFixture();
    const group = searchCommandIndex(buildCommandIndex(fixture.data, fixture.index, fixture.builds), 'health').groups.find((g) => g.id === 'terms');
    const item = group?.items.find((i) => i.label === 'Health');
    expect(item?.action).toEqual({ type: 'navigate', to: '/codex?tab=terms&entryTab=terms&entry=term%3Ahealth' });
    expect(item?.sublabel).toBe('Stat · Codex term');
  });
});

describe('keyboard, URL and snippet helpers', () => {
  it('cycles tabs/scopes, detects platform modifier and labels shortcut/type names', () => {
    const tabs: TypeTab[] = [
      { id: 'all', label: 'All', count: 12 }, { id: 'builds', label: 'Builds', count: 2 }, { id: 'creatures', label: 'Creatures', count: 10 },
    ];
    expect(cycleTypeTab(tabs, 'all', 1)).toBe('builds');
    expect(cycleTypeTab(tabs, 'builds', 1)).toBe('creatures');
    expect(cycleTypeTab(tabs, 'creatures', 1)).toBe('all');
    expect(cycleTypeTab(tabs, 'all', -1)).toBe('creatures');
    expect(cycleTypeTab(tabs, 'creatures', -1)).toBe('builds');
    expect(cycleTypeTab(tabs, 'traits', 1)).toBe('all');
    expect(cycleTypeTab(tabs, 'traits', -1)).toBe('creatures');
    expect(cycleTypeTab([], 'all', 1)).toBe('all');
    expect(cycleScope('go', 1)).toBe('builds');
    expect(cycleScope('builds', 1)).toBe('codex');
    expect(cycleScope('codex', 1)).toBe('actions');
    expect(cycleScope('actions', 1)).toBe('go');
    expect(cycleScope('go', -1)).toBe('actions');
    expect(detectModKey('MacIntel', 'Mozilla/5.0')).toBe('⌘');
    expect(detectModKey('', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('⌘');
    expect(detectModKey('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Ctrl');
    expect(detectModKey('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('Ctrl');
    expect(formatShortcut(['Mod', ','], '⌘')).toEqual(['⌘', ',']);
    expect(formatShortcut(['Mod', ','], 'Ctrl')).toEqual(['Ctrl', ',']);
    expect(formatShortcut(['Tab'], 'Ctrl')).toEqual(['Tab']);
    expect(TYPE_LABELS).toMatchObject({
      builds: 'Builds', creatures: 'Creatures', cards: 'Cards', specs: 'Specs', scenarios: 'Scenarios',
      terms: 'Codex terms', 'data-tools': 'Data tools', recents: 'Recents',
    });
  });

  it('builds codex URLs and snippets around the earliest match', () => {
    expect(codexEntryUrl('creatures', 'creature:4080')).toBe('/codex?tab=creatures&entryTab=creatures&entry=creature%3A4080');
    expect(codexEntryUrl('traits', 'trait:flesh-rot')).toBe('/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');
    expect(codexEntryUrl('cards', 'cardset:abomination')).toBe('/codex?tab=cards&entryTab=cards&entry=cardset%3Aabomination');
    expect(codexEntryUrl('specs', 'spec:animator')).toBe('/codex?tab=specs&entryTab=specs&entry=spec%3Aanimator');
    expect(codexEntryUrl('scenarios', 'scenario:gate:4080:d1')).toBe('/codex?tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1');
    expect(codexReferenceSearchUrl('Burning')).toBe('/codex?tab=reference&q=Burning');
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

describe('palette history + update probe', () => {
  function makeStorage(seed: Record<string, string> = {}): PaletteHistoryStorage & { data: Record<string, string> } {
    const data: Record<string, string> = { ...seed };
    return {
      data,
      getItem: (key) => (key in data ? data[key] : null),
      setItem: (key, value) => { data[key] = String(value); },
    };
  }

  it('parses/pushes recent ids cleanly, capped and de-duplicated', () => {
    expect(parseRecentIds(null)).toEqual([]);
    expect(parseRecentIds('')).toEqual([]);
    expect(parseRecentIds('not json')).toEqual([]);
    expect(parseRecentIds('{"id":"x"}')).toEqual([]);
    expect(parseRecentIds(JSON.stringify(['build:a', 7, '  ', 'tool:optimize', 'build:a', null, 'place:codex']))).toEqual(['build:a', 'tool:optimize', 'place:codex']);
    const many = Array.from({ length: 20 }, (_, i) => `id:${i}`);
    expect(parseRecentIds(JSON.stringify(many))).toHaveLength(PALETTE_RECENTS_LIMIT);
    expect(parseRecentIds(JSON.stringify(many))[0]).toBe('id:0');
    expect(pushRecentId([], 'a')).toEqual(['a']);
    expect(pushRecentId(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecentId(['a', 'b'], 'c')).toEqual(['c', 'a', 'b']);
    expect(pushRecentId(['a'], '   ')).toEqual(['a']);
    expect(pushRecentId(['a', 'b', 'c'], 'd', 2)).toEqual(['d', 'a']);
    expect(pushRecentId(['a', 'b', 'c'], 'b', 0)).toEqual(['b']);
  });

  it('loads/saves/remembers ids and stays usable when storage is missing/corrupt/throwing', () => {
    const storage = makeStorage();
    expect(loadRecentIds(storage)).toEqual([]);
    expect(loadRecentIds(null)).toEqual([]);
    saveRecentIds(['tool:numbers', 'place:codex'], storage);
    expect(storage.data[PALETTE_RECENTS_KEY]).toBe(JSON.stringify(['tool:numbers', 'place:codex']));
    expect(loadRecentIds(storage)).toEqual(['tool:numbers', 'place:codex']);
    const next = rememberRecentId('setting:sim', storage);
    expect(next).toEqual(['setting:sim', 'tool:numbers', 'place:codex']);
    expect(loadRecentIds(storage)).toEqual(next);
    expect(rememberRecentId('place:codex', storage)).toEqual(['place:codex', 'setting:sim', 'tool:numbers']);
    expect(rememberRecentId('build:x', storage, 2)).toEqual(['build:x', 'place:codex']);

    const corrupt = makeStorage({ [PALETTE_RECENTS_KEY]: '{{{' });
    expect(loadRecentIds(corrupt)).toEqual([]);
    expect(rememberRecentId('place:data', corrupt)).toEqual(['place:data']);
    expect(loadRecentIds(corrupt)).toEqual(['place:data']);
    const throwing: PaletteHistoryStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(loadRecentIds(throwing)).toEqual([]);
    expect(() => saveRecentIds(['a'], throwing)).not.toThrow();
    expect(rememberRecentId('a', throwing)).toEqual(['a']);
  });

  it('checkForUpdates reports availability, registration state and soft failures', async () => {
    const container = (registration: ServiceWorkerRegistrationLike | undefined): ServiceWorkerContainerLike => ({ getRegistration: async () => registration });
    await expect(checkForUpdates({ serviceWorker: null })).resolves.toEqual({ status: 'unavailable', message: 'Updates are not available in this browser.' });
    await expect(checkForUpdates({ serviceWorker: container(undefined) })).resolves.toEqual({ status: 'no-registration', message: 'Offline cache is not active in this session.' });
    let updated = 0;
    await expect(checkForUpdates({ serviceWorker: container({ update: async () => { updated += 1; } }) })).resolves.toEqual({ status: 'up-to-date', message: 'Up to date.' });
    expect(updated).toBe(1);
    for (const registration of [
      { update: async () => {}, waiting: { state: 'installed' } },
      { update: async () => {}, installing: { state: 'installing' } },
    ] as ServiceWorkerRegistrationLike[]) {
      await expect(checkForUpdates({ serviceWorker: container(registration) })).resolves.toEqual({
        status: 'update-found', message: 'Update found. It installs in the background.',
      });
    }
    const broken: ServiceWorkerContainerLike = { getRegistration: async () => { throw new Error('nope'); } };
    await expect(checkForUpdates({ serviceWorker: broken })).resolves.toEqual({ status: 'error', message: 'Could not check for updates right now.' });
    const failingUpdate = container({ update: async () => { throw new Error('offline'); } });
    await expect(checkForUpdates({ serviceWorker: failingUpdate })).resolves.toEqual({ status: 'error', message: 'Could not check for updates right now.' });
  });
});
