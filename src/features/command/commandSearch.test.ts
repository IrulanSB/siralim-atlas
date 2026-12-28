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
  PALETTE_SCOPES,
  PREVIEW_PER_GROUP,
  TYPE_LABELS,
  acronymScore,
  buildCommandIndex,
  buildToolRoute,
  cycleScope,
  cycleTypeTab,
  codexEntryUrl,
  codexReferenceSearchUrl,
  detectModKey,
  formatShortcut,
  fuzzyScoreInText,
  getGlossaryTerms,
  glossaryTermFromRecord,
  glossaryTermsFromModules,
  searchCommandIndex,
  snippetAroundMatch,
  type PaletteItem,
  type TypeTab,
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
  const builds: Build[] = [
    makeBuild('build_hell', 'Hell Knight Bruiser', {
      specializationId: 'spec:hell-knight',
      updatedAt: '2026-12-20T00:00:00.000Z',
      party: [slot('s1', 'creature:hell-knight', 'creature:fire-imp'), slot('s2', null)],
      notes: 'Uses Burning synergy.',
    }),
    makeBuild('build_old', 'Old Fire Team', { updatedAt: '2026-12-10T00:00:00.000Z' }),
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

describe('command palette index + search', () => {
  it('exposes the four top-level scopes Go / Builds / Codex / Actions', () => {
    expect(PALETTE_SCOPES.map((s) => s.label)).toEqual(['Go', 'Builds', 'Codex', 'Actions']);
  });

  it('empty Go query returns places, build tools, actions, Settings sections and data tools', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, '   ');

    expect(result.scope).toBe('go');
    expect(result.hasQuery).toBe(false);
    expect(result.type).toBe('all');
    expect(result.groups.map((g) => g.id)).toEqual(['places', 'tools', 'actions', 'settings', 'data-tools']);
    expect(result.groups.every((g) => g.preview === false)).toBe(true);

    const places = result.groups[0];
    expect(places.label).toBe('Places');
    expect(labels(places.items)).toEqual(['Home', 'Builds', 'Compare', 'Codex', 'Data', 'Tutorial', 'Settings']);
    expect(places.items.map((i) => i.action)).toEqual([
      { type: 'navigate', to: '/' },
      { type: 'navigate', to: '/builds' },
      { type: 'navigate', to: '/builds?tab=compare' },
      { type: 'navigate', to: '/codex' },
      { type: 'navigate', to: '/codex?tab=data' },
      { type: 'navigate', to: '/tutorial' },
      { type: 'navigate', to: '/settings' },
    ]);

    const tools = result.groups[1];
    expect(tools.label).toBe('Build tools');
    expect(labels(tools.items)).toEqual(['Numbers', 'Optimize', 'Upgrade', 'Playbook', 'Compare', 'Share', 'Submit']);
    expect(tools.items.every((i) => i.action.type === 'build-tool' && i.action.buildId === null)).toBe(true);
    expect(tools.items.every((i) => i.hint === 'Pick a build')).toBe(true);

    const actions = result.groups[2];
    expect(actions.label).toBe('Actions');
    expect(labels(actions.items)).toEqual(['New build', 'Import build', 'Riddle solver', 'Keyword search', 'Submit build', 'Export backup', 'Open settings', 'Check updates']);
    expect(actions.items.find((i) => i.label === 'New build')?.action).toEqual({ type: 'new-build' });
    expect(actions.items.find((i) => i.label === 'Import build')?.action).toEqual({ type: 'navigate', to: '/?import=1' });
    expect(actions.items.find((i) => i.label === 'Riddle solver')?.action).toEqual({ type: 'open-riddle' });
    expect(actions.items.find((i) => i.label === 'Riddle solver')?.shortcut).toEqual(['Alt', 'R']);
    expect(actions.items.find((i) => i.label === 'Keyword search')?.action).toEqual({ type: 'open-keywords' });
    expect(actions.items.find((i) => i.label === 'Submit build')?.action).toEqual({ type: 'build-tool', tool: 'submit', buildId: null });
    expect(actions.items.find((i) => i.label === 'Export backup')?.action).toEqual({ type: 'export-backup' });
    expect(actions.items.find((i) => i.label === 'Open settings')?.action).toEqual({ type: 'navigate', to: '/settings' });
    expect(actions.items.find((i) => i.label === 'Open settings')?.shortcut).toEqual(['Mod', ',']);
    expect(actions.items.find((i) => i.label === 'Check updates')?.action).toEqual({ type: 'check-updates' });

    // Settings sections come from the canonical Settings hub list and land on ?section=<id>.
    const settingsGroup = result.groups[3];
    expect(settingsGroup.label).toBe('Settings');
    expect(labels(settingsGroup.items)).toEqual(SETTINGS_SECTIONS.map((section) => section.label));
    for (const section of SETTINGS_SECTIONS) {
      const item = settingsGroup.items.find((i) => i.id === `setting:${section.id}`);
      expect(item?.action).toEqual({ type: 'navigate', to: `/settings?section=${section.id}` });
      expect(settingsSectionPath(section.id)).toBe(`/settings?section=${section.id}`);
    }

    // Data tools index the clearable storage groups + caches and land on Storage & backup.
    const dataTools = result.groups[4];
    expect(dataTools.label).toBe('Data tools');
    expect(labels(dataTools.items)).toEqual([
      'Codex favorites & recents',
      'Picker recents',
      'Optimizer presets, config & results',
      'Playbook progress, defaults & overrides',
      'Advisor dismissals & prefs',
      'Compare saved picks & sets',
      'Submission drafts & receipts',
      'Cached sprite images',
      'Storage breakdown',
    ]);
    expect(dataTools.items.every((i) => i.action.type === 'navigate' && i.action.to === settingsSectionPath('storage'))).toBe(true);

    // Typed result tabs carry exact counts and All = total.
    const total = places.total + tools.total + actions.total + settingsGroup.total + dataTools.total;
    expect(result.totalMatches).toBe(total);
    expect(result.typeTabs).toEqual([
      { id: 'all', label: 'All', count: total },
      { id: 'places', label: 'Places', count: 7 },
      { id: 'tools', label: 'Tools', count: 7 },
      { id: 'actions', label: 'Actions', count: 8 },
      { id: 'settings', label: 'Settings', count: SETTINGS_SECTIONS.length },
      { id: 'data-tools', label: 'Data tools', count: 9 },
    ]);
    expect(result.flat).toHaveLength(total);
    expect(result.shownMatches).toBe(total);
    // No dead "+N more" rows at rest.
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
    // Counts stay scope-wide while the active tab narrows the list.
    expect(settingsOnly.totalMatches).toBe(full.totalMatches);
    expect(settingsOnly.typeTabs[0].count).toBe(full.totalMatches);

    const fallback = searchCommandIndex(idx, '', { scope: 'go', type: 'creatures' });
    expect(fallback.type).toBe('all');
    expect(fallback.groups.map((g) => g.id)).toEqual(['places', 'tools', 'actions', 'settings', 'data-tools']);
  });

  it('resolves recent-use history into a Recents group and drops stale ids', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds, {
      recentIds: ['build:build_hell', 'tool:optimize', 'deleted:item', 'place:codex', 'tool:optimize'],
    });
    expect(idx.recentIds).toEqual(['build:build_hell', 'tool:optimize', 'place:codex']);
    expect(labels(idx.recentItems)).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);

    const result = searchCommandIndex(idx, '');
    expect(result.groups.map((g) => g.id)).toEqual(['recents', 'places', 'tools', 'actions', 'settings', 'data-tools']);
    const recents = result.groups.find((g) => g.id === 'recents');
    expect(recents?.label).toBe('Recents');
    expect(recents?.total).toBe(3);
    expect(labels(recents?.items ?? [])).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);
    expect(result.typeTabs[result.typeTabs.length - 1]).toEqual({ id: 'recents', label: 'Recents', count: 3 });

    const onlyRecents = searchCommandIndex(idx, '', { scope: 'go', type: 'recents' });
    expect(onlyRecents.type).toBe('recents');
    expect(onlyRecents.groups.map((g) => g.id)).toEqual(['recents']);
    expect(onlyRecents.flat.map((i) => i.label)).toEqual(['Hell Knight Bruiser', 'Optimize', 'Codex']);
  });

  it('targets the open build for current-build tools and falls back to the picker otherwise', () => {
    const { data, index, builds } = makeFixture();
    const inBuild = buildCommandIndex(data, index, builds, {
      currentBuildId: 'build_hell',
      currentBuildName: 'Hell Knight Bruiser',
    });
    expect(inBuild.currentBuildId).toBe('build_hell');
    const tools = inBuild.entries.tools.map((e) => e.item);
    expect(tools.every((i) => i.hint === 'This build')).toBe(true);
    for (const item of tools) {
      expect(item.action.type).toBe('build-tool');
      if (item.action.type === 'build-tool') expect(item.action.buildId).toBe('build_hell');
    }
    const submitAction = inBuild.entries.actions.find((e) => e.item.id === 'action:submit-build')?.item;
    expect(submitAction?.action).toEqual({ type: 'build-tool', tool: 'submit', buildId: 'build_hell' });
    expect(submitAction?.hint).toBe('This build');
    // Switching context rebuilds tools for the other build / no build.
    const other = buildCommandIndex(data, index, builds, { currentBuildId: 'build_3', currentBuildName: 'Third Build' });
    const optimize = other.entries.tools.find((e) => e.item.id === 'tool:optimize')?.item;
    expect(optimize?.action).toEqual({ type: 'build-tool', tool: 'optimize', buildId: 'build_3' });

    // Inside a build, typing a tool name ranks the open-build tool above Settings/place look-alikes.
    const inBuildOptimize = searchCommandIndex(inBuild, 'optimize');
    expect(inBuildOptimize.groups[0].id).toBe('tools');
    expect(inBuildOptimize.groups[0].items[0].label).toBe('Optimize');
    expect(inBuildOptimize.groups[0].items[0].hint).toBe('This build');
    expect(inBuildOptimize.flat[0].action).toEqual({ type: 'build-tool', tool: 'optimize', buildId: 'build_hell' });
    // Without an open build the same query still finds the tool, just not boosted.
    const noBuildOptimize = searchCommandIndex(buildCommandIndex(data, index, builds), 'optimize');
    expect(noBuildOptimize.groups.some((g) => g.id === 'tools' && g.items.some((i) => i.label === 'Optimize'))).toBe(true);
  });

  it('buildToolRoute maps tools to build routes (Share is modal-only)', () => {
    expect(buildToolRoute('numbers', 'build_hell')).toBe('/build/build_hell/numbers');
    expect(buildToolRoute('optimize', 'build_hell')).toBe('/build/build_hell/optimize');
    expect(buildToolRoute('upgrade', 'build_hell')).toBe('/build/build_hell/upgrade');
    expect(buildToolRoute('playbook', 'build_hell')).toBe('/build/build_hell/playbook');
    expect(buildToolRoute('compare', 'build_hell')).toBe('/build/build_hell/compare');
    expect(buildToolRoute('submit', 'build_hell')).toBe('/build/build_hell/submit');
    expect(buildToolRoute('share', 'build_hell')).toBeNull();
    expect(buildToolRoute('numbers', 'a b')).toBe('/build/a%20b/numbers');
  });

  it('"hell knight" ranks the saved build in Go and narrows cleanly in Builds + Codex scopes', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'hell knight');

    const buildsGroup = result.groups.find((g) => g.id === 'builds');
    expect(buildsGroup?.label).toBe('Builds');
    expect(buildsGroup?.items[0].label).toBe('Hell Knight Bruiser');
    expect(buildsGroup?.items[0].action).toEqual({ type: 'navigate', to: '/build/build_hell' });
    expect(buildsGroup?.items[0].hint).toBe('Edit');
    expect(buildsGroup?.items[0].sublabel).toBe('Hell Knight · 1/6 slots · Local build');
    expect(buildsGroup?.items[0].icon).toEqual({ type: 'game', kind: 'spec', id: 'spec:hell-knight' });

    expect(result.groups.some((g) => (g.id as string) === 'guides')).toBe(false);
    expect(result.flat.some((i) => i.action.type === 'navigate' && i.action.to.startsWith('/guides'))).toBe(false);

    expect(result.groups.find((g) => g.id === 'creatures')?.items[0].label).toBe('Hell Knight');
    expect(result.groups.find((g) => g.id === 'perks')?.items[0].label).toBe('Hellbent');
    expect(result.typeTabs.map((t) => t.id)).toEqual(['all', 'builds', 'creatures', 'perks', 'specs']);
    expect(buildsGroup?.items.map((i) => i.label)).not.toContain('Old Fire Team');

    // Builds scope searches only saved builds + build tools. "Shared Copy" matches through its
    // shared origin name ("Shared Hell Knight").
    const buildsScope = searchCommandIndex(idx, 'hell knight', { scope: 'builds' });
    expect(buildsScope.groups.map((g) => g.id)).toEqual(['builds']);
    expect(labels(buildsScope.groups[0].items)).toEqual(['Hell Knight Bruiser', 'Shared Copy']);
    expect(buildsScope.totalMatches).toBe(2);
    expect(buildsScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 2 },
      { id: 'builds', label: 'Builds', count: 2 },
    ]);

    // Codex scope searches only Codex entities (groups are ordered by best match score).
    const codexScope = searchCommandIndex(idx, 'hell knight', { scope: 'codex' });
    expect(codexScope.groups.map((g) => g.id).slice().sort()).toEqual(['creatures', 'perks', 'specs']);
    expect(codexScope.totalMatches).toBe(3);
    expect(codexScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 3 },
      { id: 'creatures', label: 'Creatures', count: 1 },
      { id: 'perks', label: 'Perks', count: 1 },
      { id: 'specs', label: 'Specs', count: 1 },
    ]);
  });

  it('"burning" returns typed tabs with exact counts and deep links across Codex types', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const codex = searchCommandIndex(idx, 'burning', { scope: 'codex' });
    const byId = (id: string) => codex.groups.find((g) => g.id === id);

    expect(codex.typeTabs.map((tab) => tab.id)).toEqual([
      'all', 'creatures', 'traits', 'spells', 'relics', 'perks', 'terms',
    ]);
    const tabCounts = Object.fromEntries(codex.typeTabs.map((tab) => [tab.id, tab.count]));
    expect(tabCounts.creatures).toBe(1);
    expect(tabCounts.traits).toBe(2);
    expect(tabCounts.spells).toBe(1);
    expect(tabCounts.relics).toBe(1);
    expect(tabCounts.perks).toBe(1);
    expect(tabCounts.terms).toBeGreaterThanOrEqual(1);
    expect(tabCounts.all).toBe(
      (tabCounts.creatures ?? 0) + (tabCounts.traits ?? 0) + (tabCounts.spells ?? 0)
      + (tabCounts.relics ?? 0) + (tabCounts.perks ?? 0) + (tabCounts.terms ?? 0),
    );

    // Codex term: exact name match links to filtered reference.
    const terms = byId('terms');
    expect(terms?.items[0].label).toBe('Burning');
    expect(terms?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=reference&q=Burning' });
    expect(terms?.items[0].icon).toEqual({ type: 'game', kind: 'status', id: 'debuff:burning' });
    expect(terms?.items[0].sublabel).toBe('Debuff · Codex term');

    // Creature matched through trait text: sublabel becomes a highlighted snippet.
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

    // Spell text-only match.
    const spells = byId('spells');
    expect(spells?.items[0].label).toBe('Fireball');
    expect(spells?.items[0].sublabel).toContain('Burning');
    expect(spells?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=spells&entryTab=spells&entry=spell%3Afireball',
    });

    // Relic name match, perk text match.
    expect(byId('relics')?.items[0].label).toBe('Burning Crown');
    expect(byId('relics')?.items[0].action).toEqual({
      type: 'navigate',
      to: '/codex?tab=relics&entryTab=relics&entry=relic%3Aburning-crown',
    });
    expect(byId('perks')?.items[0].label).toBe('Hellbent');

    // Go scope adds the saved build whose notes mention Burning.
    const go = searchCommandIndex(idx, 'burning');
    expect(go.groups.find((g) => g.id === 'builds')?.items[0].sublabel).toContain('Burning');
    expect(go.typeTabs.map((t) => t.id)).toEqual([
      'all', 'builds', 'creatures', 'traits', 'spells', 'relics', 'perks', 'terms',
    ]);
    expect(go.totalMatches).toBe(go.groups.reduce((sum, group) => sum + group.total, 0));
    expect(go.totalMatches).toBeGreaterThanOrEqual(8);
  });

  it('caps All previews with a real "Show all" row and renders every match in the typed tab', () => {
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

    const all = searchCommandIndex(idx, 'fire trait');
    expect(all.totalMatches).toBe(all.groups.reduce((sum, group) => sum + group.total, 0));
    const traits = all.groups.find((g) => g.id === 'traits');
    expect(traits?.total).toBe(9);
    expect(traits?.preview).toBe(true);
    expect(traits?.items).toHaveLength(PREVIEW_PER_GROUP + 1);
    const realItems = traits?.items.filter((i) => !i.isMore) ?? [];
    expect(realItems).toHaveLength(PREVIEW_PER_GROUP);
    const more = traits?.items[traits.items.length - 1];
    expect(more?.isMore).toBe(true);
    expect(more?.label).toBe('Show all 9 traits');
    expect(more?.action).toEqual({ type: 'show-type', resultType: 'traits' });
    expect(more?.hint).toBe('Tab');
    // No dead "+N more" rows.
    expect(all.flat.some((i) => /^\+\d+ more/.test(i.label))).toBe(false);
    expect(all.typeTabs[0]).toEqual({ id: 'all', label: 'All', count: all.totalMatches });
    expect(all.typeTabs.find((tab) => tab.id === 'traits')).toEqual({ id: 'traits', label: 'Traits', count: 9 });

    const typed = searchCommandIndex(idx, 'fire trait', { type: 'traits' });
    expect(typed.type).toBe('traits');
    expect(typed.groups).toHaveLength(1);
    expect(typed.groups[0].id).toBe('traits');
    expect(typed.groups[0].preview).toBe(false);
    expect(typed.groups[0].items).toHaveLength(9);
    expect(typed.groups[0].items.some((i) => i.isMore)).toBe(false);
    expect(typed.flat).toHaveLength(9);
    expect(typed.totalMatches).toBe(all.totalMatches);
    expect(typed.shownMatches).toBe(9);
    // Type tabs keep the scope-wide counts while the active tab narrows the list.
    expect(typed.typeTabs).toEqual(all.typeTabs);

    // An absent requested type falls back to All.
    const fallback = searchCommandIndex(idx, 'fire trait', { type: 'creatures' });
    expect(fallback.type).toBe('all');
    expect(fallback.groups.find((g) => g.id === 'traits')?.preview).toBe(true);
    expect(fallback.groups.every((g) => g.id !== 'creatures')).toBe(true);
  });

  it('Builds and Actions scopes return curated inventories with typed tabs', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);

    const buildsScope = searchCommandIndex(idx, '', { scope: 'builds' });
    expect(buildsScope.groups.map((g) => g.id)).toEqual(['builds', 'tools']);
    expect(labels(buildsScope.groups[0].items)).toEqual([
      'Hell Knight Bruiser', 'Third Build', 'Fourth Build', 'Fifth Build', 'Shared Copy', 'Old Fire Team',
    ]);
    expect(buildsScope.groups[0].label).toBe('Builds');
    expect(buildsScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 13 },
      { id: 'builds', label: 'Builds', count: 6 },
      { id: 'tools', label: 'Tools', count: 7 },
    ]);

    const actionsScope = searchCommandIndex(idx, '', { scope: 'actions' });
    expect(actionsScope.groups.map((g) => g.id)).toEqual(['actions', 'tools']);
    expect(labels(actionsScope.groups[0].items)).toEqual(['New build', 'Import build', 'Riddle solver', 'Keyword search', 'Submit build', 'Export backup', 'Open settings', 'Check updates']);
    expect(actionsScope.typeTabs).toEqual([
      { id: 'all', label: 'All', count: 15 },
      { id: 'actions', label: 'Actions', count: 8 },
      { id: 'tools', label: 'Tools', count: 7 },
    ]);
    expect(searchCommandIndex(idx, 'numbers', { scope: 'actions' }).groups.map((g) => g.id)).toEqual(['tools']);
    expect(searchCommandIndex(idx, 'update', { scope: 'actions' }).groups[0].items[0].label).toBe('Check updates');
  });

  it('Codex tab shows no counts or rows until a query is typed', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const empty = searchCommandIndex(idx, '', { scope: 'codex' });
    expect(empty.hasQuery).toBe(false);
    expect(empty.groups).toEqual([]);
    expect(empty.flat).toEqual([]);
    expect(empty.typeTabs).toEqual([]);
    expect(empty.totalMatches).toBe(0);
    // Punctuation-only queries behave like an empty query instead of matching everything.
    const punctuation = searchCommandIndex(idx, '!!!', { scope: 'codex' });
    expect(punctuation.hasQuery).toBe(false);
    expect(punctuation.groups).toEqual([]);
  });

  it('searches Settings sections, data tools and actions by keyword', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);

    const storage = searchCommandIndex(idx, 'storage backup');
    const dataTools = storage.groups.find((g) => g.id === 'data-tools');
    expect(dataTools?.items.map((i) => i.label)).toContain('Storage breakdown');
    expect(dataTools?.items.find((i) => i.label === 'Storage breakdown')?.action).toEqual({
      type: 'navigate',
      to: settingsSectionPath('storage'),
    });
    expect(storage.groups.find((g) => g.id === 'settings')?.items[0].id).toBe('setting:storage');

    const sprite = searchCommandIndex(idx, 'sprite cache');
    expect(sprite.groups.find((g) => g.id === 'data-tools')?.items[0].label).toBe('Cached sprite images');

    const sim = searchCommandIndex(idx, 'sim replay');
    expect(sim.groups.find((g) => g.id === 'settings')?.items[0].label).toBe('Sim & replay');
    expect(sim.groups.find((g) => g.id === 'settings')?.items[0].action).toEqual({
      type: 'navigate',
      to: `${settingsSectionPath('sim')}`,
    });

    const openSettings = searchCommandIndex(idx, 'open settings');
    expect(openSettings.groups.find((g) => g.id === 'actions')?.items[0].label).toBe('Open settings');
    expect(openSettings.groups.find((g) => g.id === 'actions')?.items[0].action).toEqual({ type: 'navigate', to: '/settings' });

    const updates = searchCommandIndex(idx, 'check updates', { scope: 'actions' });
    expect(updates.groups[0].items[0].label).toBe('Check updates');
    expect(updates.groups[0].items[0].action).toEqual({ type: 'check-updates' });

    const submit = searchCommandIndex(idx, 'submit build', { scope: 'actions' });
    expect(submit.groups.find((g) => g.id === 'actions')?.items[0].label).toBe('Submit build');
    expect(submit.groups.find((g) => g.id === 'actions')?.items[0].action).toEqual({
      type: 'build-tool',
      tool: 'submit',
      buildId: null,
    });
  });

  it('strict typed search keeps an empty type (build picker) instead of falling back to All', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const strict = searchCommandIndex(idx, 'numbers', { scope: 'builds', type: 'builds', strict: true });
    expect(strict.type).toBe('builds');
    expect(strict.groups).toEqual([]);
    expect(strict.flat).toEqual([]);

    const emptyIndex = buildCommandIndex(data, index, []);
    const strictEmpty = searchCommandIndex(emptyIndex, '', { scope: 'builds', type: 'builds', strict: true });
    expect(strictEmpty.type).toBe('builds');
    expect(strictEmpty.groups).toEqual([]);
    expect(strictEmpty.flat).toEqual([]);
    // Without strict, the normal Builds tab still shows the tools inventory.
    const normalEmpty = searchCommandIndex(emptyIndex, '', { scope: 'builds' });
    expect(normalEmpty.type).toBe('all');
    expect(normalEmpty.groups.map((g) => g.id)).toEqual(['tools']);
  });

  it('falls back to All when the requested type has no matches in a normal scope', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const fallback = searchCommandIndex(idx, 'hell knight', { type: 'spells' });
    expect(fallback.type).toBe('all');
    expect(fallback.groups.length).toBeGreaterThan(0);
    expect(fallback.groups.every((g) => g.id !== 'spells')).toBe(true);
  });

  it('returns an empty result for a query with no matches', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const result = searchCommandIndex(idx, 'zzzznomatch');
    expect(result.hasQuery).toBe(true);
    expect(result.groups).toEqual([]);
    expect(result.flat).toEqual([]);
    expect(result.typeTabs).toEqual([]);
    expect(result.totalMatches).toBe(0);
    expect(result.shownMatches).toBe(0);
  });

  it('describes build origins from shared builds and local builds', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const old = idx.entries.builds.find((e) => e.item.id === 'build:build_old');
    expect(old?.item.sublabel).toBe('No specialization · 0/6 slots · Local build');
    const shared = idx.entries.builds.find((e) => e.item.id === 'build:build_shared');
    expect(shared?.item.sublabel).toBe('No specialization · 0/6 slots · Shared: Shared Hell Knight');
  });

  it('matches build notes through the detail snippet and finds builds by party creature/fusion name', () => {
    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const byNotes = searchCommandIndex(idx, 'synergy', { scope: 'builds' });
    const buildGroup = byNotes.groups.find((g) => g.id === 'builds');
    expect(buildGroup?.items[0].label).toBe('Hell Knight Bruiser');
    expect(buildGroup?.items[0].sublabel).toContain('synergy');
    const byFusion = searchCommandIndex(idx, 'fire imp', { scope: 'builds' });
    expect(byFusion.groups.find((g) => g.id === 'builds')?.items[0].label).toBe('Hell Knight Bruiser');
  });

  it('returns perk and relic deep links with encoded Codex params', () => {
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

describe('keyboard + platform helpers', () => {
  it('cycles type tabs both ways and wraps', () => {
    const tabs: TypeTab[] = [
      { id: 'all', label: 'All', count: 12 },
      { id: 'builds', label: 'Builds', count: 2 },
      { id: 'creatures', label: 'Creatures', count: 10 },
    ];
    expect(cycleTypeTab(tabs, 'all', 1)).toBe('builds');
    expect(cycleTypeTab(tabs, 'builds', 1)).toBe('creatures');
    expect(cycleTypeTab(tabs, 'creatures', 1)).toBe('all');
    expect(cycleTypeTab(tabs, 'all', -1)).toBe('creatures');
    expect(cycleTypeTab(tabs, 'creatures', -1)).toBe('builds');
    expect(cycleTypeTab(tabs, 'traits', 1)).toBe('all');
    expect(cycleTypeTab(tabs, 'traits', -1)).toBe('creatures');
    expect(cycleTypeTab([], 'all', 1)).toBe('all');
  });

  it('cycles scopes forward and backward', () => {
    expect(cycleScope('go', 1)).toBe('builds');
    expect(cycleScope('builds', 1)).toBe('codex');
    expect(cycleScope('codex', 1)).toBe('actions');
    expect(cycleScope('actions', 1)).toBe('go');
    expect(cycleScope('go', -1)).toBe('actions');
  });

  it('detects the OS modifier key and formats shortcut hints', () => {
    expect(detectModKey('MacIntel', 'Mozilla/5.0')).toBe('⌘');
    expect(detectModKey('', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('⌘');
    expect(detectModKey('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Ctrl');
    expect(detectModKey('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('Ctrl');
    expect(formatShortcut(['Mod', ','], '⌘')).toEqual(['⌘', ',']);
    expect(formatShortcut(['Mod', ','], 'Ctrl')).toEqual(['Ctrl', ',']);
    expect(formatShortcut(['Tab'], 'Ctrl')).toEqual(['Tab']);
  });

  it('labels every group type', () => {
    expect(TYPE_LABELS.builds).toBe('Builds');
    expect(TYPE_LABELS.creatures).toBe('Creatures');
    expect(TYPE_LABELS.cards).toBe('Cards');
    expect(TYPE_LABELS.specs).toBe('Specs');
    expect(TYPE_LABELS.scenarios).toBe('Scenarios');
    expect(TYPE_LABELS.terms).toBe('Codex terms');
    expect(TYPE_LABELS['data-tools']).toBe('Data tools');
    expect(TYPE_LABELS.recents).toBe('Recents');
  });
});

describe('URL + snippet helpers', () => {
  it('builds codex URLs', () => {
    expect(codexEntryUrl('creatures', 'creature:4080')).toBe('/codex?tab=creatures&entryTab=creatures&entry=creature%3A4080');
    expect(codexEntryUrl('traits', 'trait:flesh-rot')).toBe('/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');
    expect(codexEntryUrl('cards', 'cardset:abomination')).toBe('/codex?tab=cards&entryTab=cards&entry=cardset%3Aabomination');
    expect(codexEntryUrl('specs', 'spec:animator')).toBe('/codex?tab=specs&entryTab=specs&entry=spec%3Aanimator');
    expect(codexEntryUrl('scenarios', 'scenario:gate:4080:d1')).toBe('/codex?tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1');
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

describe('Codex groups, fuzzy fallback, glossary terms and index reuse', () => {
  function extendedFixture() {
    const base = makeFixture();
    const specs = [
      { id: 'spec:hell-knight', name: 'Hell Knight', abbreviation: 'HK', description: 'A fiery bruiser specialization.', unlockText: 'Unlock after the Chaos Guild.' },
      { id: 'spec:animator', name: 'Animator', abbreviation: 'AN', description: 'Builds an Animatus companion.', unlockText: 'Starter specialization.' },
    ];
    const cards = [
      {
        id: 'cardset:abomination',
        family: 'Abomination',
        tiers: [
          { tier: 1, required: 2, text: 'Enemies with Vulnerable take 15% more damage.' },
          { tier: 2, required: 5, text: 'Vulnerable enemies dodge less.' },
        ],
        acquisition: [],
      },
    ];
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
    const data = {
      ...base.data,
      specs,
      cards,
      scenarios: { meta: {}, scenarios },
    } as unknown as AppData;
    const index = { ...base.index, specById: new Map(specs.map((s) => [s.id, s])) } as unknown as DataIndexes;
    return { ...base, data, index };
  }

  it('indexes cards, specs, scenarios and Codex terms with deep links and Codex-scope tabs', () => {
    const { data, index, builds } = extendedFixture();
    const idx = buildCommandIndex(data, index, builds);

    const cards = searchCommandIndex(idx, 'abomination').groups.find((g) => g.id === 'cards');
    expect(cards?.label).toBe('Cards');
    expect(cards?.items[0].label).toBe('Abomination');
    expect(cards?.items[0].sublabel).toBe('Card set · 2 tiers');
    expect(cards?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=cards&entryTab=cards&entry=cardset%3Aabomination' });
    expect(cards?.items[0].icon).toEqual({ type: 'lucide', name: 'layers' });

    const specs = searchCommandIndex(idx, 'animator', { scope: 'codex' }).groups.find((g) => g.id === 'specs');
    expect(specs?.items[0].label).toBe('Animator');
    expect(specs?.items[0].sublabel).toBe('AN · Specialization');
    expect(specs?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=specs&entryTab=specs&entry=spec%3Aanimator' });
    expect(specs?.items[0].icon).toEqual({ type: 'game', kind: 'spec', id: 'spec:animator' });

    const scenarios = searchCommandIndex(idx, 'gate 4080', { scope: 'codex' }).groups.find((g) => g.id === 'scenarios');
    expect(scenarios?.items[0].label).toBe('Gate of the Gods — 4080 D1');
    expect(scenarios?.items[0].sublabel).toBe('Gate of the Gods · RD 240 · Proxy');
    expect(scenarios?.items[0].hint).toBe('Gate');
    expect(scenarios?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=scenarios&entryTab=scenarios&entry=scenario%3Agate%3A4080%3Ad1' });

    expect(searchCommandIndex(idx, 'vulnerable').groups.find((g) => g.id === 'cards')?.items[0].label).toBe('Abomination');
    const terms = searchCommandIndex(idx, 'barrier').groups.find((g) => g.id === 'terms');
    expect(terms?.label).toBe('Codex terms');
    expect(terms?.items[0].label).toBe('Barrier');
    expect(terms?.items[0].sublabel).toBe('Buff · Codex term');
    expect(terms?.items[0].action).toEqual({ type: 'navigate', to: '/codex?tab=reference&q=Barrier' });

    const codex = searchCommandIndex(idx, 'gate of the gods', { scope: 'codex' });
    expect(codex.groups.map((g) => g.id)).toContain('scenarios');
    expect(codex.groups.every((g) => ['creatures', 'traits', 'spells', 'relics', 'cards', 'perks', 'specs', 'scenarios', 'terms'].includes(String(g.id)))).toBe(true);
    expect(codex.typeTabs[0].id).toBe('all');
    expect(codex.typeTabs.some((tab) => tab.id === 'scenarios')).toBe(true);
  });

  it('uses fuzzy subsequence + acronym fallback while keeping direct matches ranked above fuzzy ones', () => {
    expect(fuzzyScoreInText('hell knight bruiser', 'hkn')).toBeGreaterThan(0);
    expect(fuzzyScoreInText('hell knight bruiser', 'zzz')).toBe(0);
    expect(fuzzyScoreInText('hell knight', 'h')).toBe(0);
    expect(acronymScore('hkb', 'hkb')).toBe(520);
    expect(acronymScore('hkb', 'hk')).toBeGreaterThan(400);
    expect(acronymScore('hkb', 'x')).toBe(0);

    const { data, index, builds } = extendedFixture();
    const idx = buildCommandIndex(data, index, builds);
    const fuzzyBuilds = searchCommandIndex(idx, 'hellkngt');
    expect(fuzzyBuilds.groups.find((g) => g.id === 'builds')?.items.some((item) => item.label === 'Hell Knight Bruiser')).toBe(true);
    const acronym = searchCommandIndex(idx, 'hkb');
    expect(acronym.groups.find((g) => g.id === 'builds')?.items[0].label).toBe('Hell Knight Bruiser');
    const direct = searchCommandIndex(idx, 'animator');
    expect(direct.groups.find((g) => g.id === 'specs')?.items[0].label).toBe('Animator');
    expect(direct.typeTabs.map((tab) => tab.id)).toContain('specs');
  });

  it('extracts glossary terms defensively from optional glossary module shapes', () => {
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
    expect(names).toContain('Anointment');
    expect(names).toContain('Fusion');
    expect(names).toContain('Realm Depth');
    expect(names).toContain('Card Drops');
    expect(names).toContain('Barrier');
    expect(names).not.toContain('version');
    expect(new Set(names).size).toBe(names.length);
    expect(terms.find((t) => t.term === 'Anointment')).toMatchObject({ id: 'term:anointment', aliases: ['anoint'], category: 'systems' });
    expect(terms.find((t) => t.term === 'Realm Depth')?.to).toBe('/codex?tab=reference');
    expect(terms.find((t) => t.term === 'Card Drops')?.definition).toBe('Cards drop from battles.');
    expect(glossaryTermFromRecord({ term: 'Empty' })).toBeNull();
    expect(glossaryTermFromRecord({}, 'X')).toBeNull();
    expect(glossaryTermsFromModules({})).toEqual([]);
  });

  it('loads src/data/glossary entries through the optional glob when present', () => {
    const terms = getGlossaryTerms();
    expect(Array.isArray(terms)).toBe(true);
    if (!fs.existsSync(new URL('../../data/glossary/index.ts', import.meta.url))) return;
    expect(terms.length).toBeGreaterThan(5);
    const health = terms.find((term) => term.term === 'Health');
    expect(health).toBeTruthy();
    expect(health?.id).toBe('term:health');
    expect(health?.definition).toContain('Health');
    expect(terms.some((term) => term.term === 'Dodge')).toBe(true);
    expect(terms.some((term) => term.term === 'Status effects')).toBe(false);

    const { data, index, builds } = makeFixture();
    const idx = buildCommandIndex(data, index, builds);
    const group = searchCommandIndex(idx, 'health').groups.find((g) => g.id === 'terms');
    const item = group?.items.find((i) => i.label === 'Health');
    expect(item?.action).toEqual({ type: 'navigate', to: '/codex?tab=terms&entryTab=terms&entry=term%3Ahealth' });
    expect(item?.sublabel).toBe('Stat · Codex term');
  });

  it('reuses cached Codex entry arrays across palette rebuilds for the same data load', () => {
    const { data, index, builds } = makeFixture();
    const first = buildCommandIndex(data, index, builds);
    const second = buildCommandIndex(data, index, builds, { recentIds: ['tool:optimize'] });
    expect(second.entries.creatures).toBe(first.entries.creatures);
    expect(second.entries.traits).toBe(first.entries.traits);
    expect(second.entries.spells).toBe(first.entries.spells);
    expect(second.entries.terms).toBe(first.entries.terms);
    expect(second.entries.builds).not.toBe(first.entries.builds);
    expect(second.recentItems.map((item) => item.label)).toEqual(['Optimize']);
  });
});

{
function makeStorage(seed: Record<string, string> = {}): PaletteHistoryStorage & { data: Record<string, string> } {
  const data: Record<string, string> = { ...seed };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
  };
}

describe('palette recent-use history', () => {
  it('parses clean, de-duplicated, capped id lists', () => {
    expect(parseRecentIds(null)).toEqual([]);
    expect(parseRecentIds('')).toEqual([]);
    expect(parseRecentIds('not json')).toEqual([]);
    expect(parseRecentIds('{"id":"x"}')).toEqual([]);
    expect(parseRecentIds(JSON.stringify(['build:a', 7, '  ', 'tool:optimize', 'build:a', null, 'place:codex']))).toEqual([
      'build:a', 'tool:optimize', 'place:codex',
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `id:${i}`);
    expect(parseRecentIds(JSON.stringify(many))).toHaveLength(PALETTE_RECENTS_LIMIT);
    expect(parseRecentIds(JSON.stringify(many))[0]).toBe('id:0');
  });

  it('pushes to the front, de-duplicates, ignores blanks and caps length', () => {
    expect(pushRecentId([], 'a')).toEqual(['a']);
    expect(pushRecentId(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecentId(['a', 'b'], 'c')).toEqual(['c', 'a', 'b']);
    expect(pushRecentId(['a'], '   ')).toEqual(['a']);
    expect(pushRecentId(['a', 'b', 'c'], 'd', 2)).toEqual(['d', 'a']);
    expect(pushRecentId(['a', 'b', 'c'], 'b', 0)).toEqual(['b']);
  });

  it('loads, saves and remembers ids through a storage object', () => {
    const storage = makeStorage();
    expect(loadRecentIds(storage)).toEqual([]);
    expect(loadRecentIds(null)).toEqual([]);

    saveRecentIds(['tool:numbers', 'place:codex'], storage);
    expect(storage.data[PALETTE_RECENTS_KEY]).toBe(JSON.stringify(['tool:numbers', 'place:codex']));
    expect(loadRecentIds(storage)).toEqual(['tool:numbers', 'place:codex']);

    const next = rememberRecentId('setting:sim', storage);
    expect(next).toEqual(['setting:sim', 'tool:numbers', 'place:codex']);
    expect(loadRecentIds(storage)).toEqual(next);

    // Remembering an existing id moves it to the front without duplicating.
    expect(rememberRecentId('place:codex', storage)).toEqual(['place:codex', 'setting:sim', 'tool:numbers']);

    // Custom limit applies when remembering.
    expect(rememberRecentId('build:x', storage, 2)).toEqual(['build:x', 'place:codex']);
  });

  it('stays usable when storage is missing, corrupt or throws', () => {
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
});
}

{
function container(registration: ServiceWorkerRegistrationLike | undefined): ServiceWorkerContainerLike {
  return { getRegistration: async () => registration };
}

describe('palette "Check updates" probe', () => {
  it('reports when service workers are unavailable or not registered', async () => {
    await expect(checkForUpdates({ serviceWorker: null })).resolves.toEqual({
      status: 'unavailable',
      message: 'Updates are not available in this browser.',
    });
    await expect(checkForUpdates({ serviceWorker: container(undefined) })).resolves.toEqual({
      status: 'no-registration',
      message: 'Offline cache is not active in this session.',
    });
  });

  it('reports up-to-date and update-found from the registration state', async () => {
    let updated = 0;
    const idle: ServiceWorkerRegistrationLike = { update: async () => { updated += 1; } };
    await expect(checkForUpdates({ serviceWorker: container(idle) })).resolves.toEqual({
      status: 'up-to-date',
      message: 'Up to date.',
    });
    expect(updated).toBe(1);

    const waiting: ServiceWorkerRegistrationLike = {
      update: async () => {},
      waiting: { state: 'installed' },
    };
    await expect(checkForUpdates({ serviceWorker: container(waiting) })).resolves.toEqual({
      status: 'update-found',
      message: 'Update found. It installs in the background.',
    });

    const installing: ServiceWorkerRegistrationLike = {
      update: async () => {},
      installing: { state: 'installing' },
    };
    await expect(checkForUpdates({ serviceWorker: container(installing) })).resolves.toEqual({
      status: 'update-found',
      message: 'Update found. It installs in the background.',
    });
  });

  it('reports failures from getRegistration or update as a soft error', async () => {
    const broken: ServiceWorkerContainerLike = {
      getRegistration: async () => { throw new Error('nope'); },
    };
    await expect(checkForUpdates({ serviceWorker: broken })).resolves.toEqual({
      status: 'error',
      message: 'Could not check for updates right now.',
    });

    const failingUpdate = container({ update: async () => { throw new Error('offline'); } });
    await expect(checkForUpdates({ serviceWorker: failingUpdate })).resolves.toEqual({
      status: 'error',
      message: 'Could not check for updates right now.',
    });
  });
});
}
