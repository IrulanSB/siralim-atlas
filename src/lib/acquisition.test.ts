// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from './types';
import { buildIndexes } from './data';
import { createEmptyBuild, specPerks } from './build';
import {
  ACQUISITION_DONE_MAX, ACQUISITION_DONE_ID_MAX, acquisitionBoxProgress, acquisitionDoneShapeErrors,
  acquisitionScopeKey, acquisitionTaskId, buildAcquisitionTasks, clearAcquisitionDone, normalizeAcquisitionKey,
  pruneAcquisitionDone, sanitizeAcquisitionDone, sanitizeBuildAcquisitionDone, setAcquisitionDone,
  summarizeAcquisitionScopes, summarizeAcquisitionTasks, toggleAcquisitionDone,
  type AcquisitionCategory, type AcquisitionTask,
} from './acquisition';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import { decodeBuild, encodeBuild } from './codec';
import { applyBackup, exportBackup, validateBackup, type BackupStorage } from './backup';
import {
  buildFingerprint, buildSubmissionHash, buildSubmissionPacket, canonicalizeBuildForSubmission,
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

function demoHkBuild(): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Demo Hell Knight');
  build.id = 'demo_hk_end_test';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].fusionId = 'creature:asura-heartripper';
  build.party[0].artifact = {
    typeId: 'sword',
    tier: 50,
    extraUpgrade: true,
    statSlots: ['artmod:attack', 'artmod:attack', 'artmod:attack'],
    trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'],
    spellSlotId: 'spell:flame-lash',
  };
  build.party[0].artifactTraitId = 'trait:sword-dance';
  build.party[0].nether = {
    enabled: true,
    rarity: 375,
    traitIds: ['trait:frenzy', 'trait:twin-souls', null],
    spellIds: ['spell:flame-lash', null, null],
    extraGemSlots: 1,
    note: '',
  };
  build.party[0].gems = [
    { spellId: 'spell:flame-lash', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:kindle', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:bladestorm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:firestorm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
  ];
  build.party[1].creatureId = 'creature:asura-gutslasher';
  build.party[1].fusionId = 'creature:asura-blooddrinker';
  build.party[1].artifact = {
    typeId: 'sword',
    tier: 50,
    extraUpgrade: true,
    statSlots: ['artmod:attack', 'artmod:attack', 'artmod:attack'],
    trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'],
    spellSlotId: 'spell:devastation',
  };
  build.party[1].artifactTraitId = 'trait:eradication';
  build.party[1].gems = [
    { spellId: 'spell:flame-lash', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:devastation', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:napalm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
  ];
  const perks = specPerks(build, data).filter((p) => !p.ascension).slice(0, 2);
  build.perkRanks = Object.fromEntries(perks.map((p, i) => [p.id, i + 1]));
  build.perkOrder = perks.map((p) => p.id);
  build.anointments = ['perk:gladiator:frenzy'];
  build.relics = [{ id: 'relic-slot-1', relicId: 'relic:vitreous', bearer: 0, rank: 100 }];
  build.cardTargets = { 'cardset:asura': 3 };
  build.guildTargets = { chaos: 50 };
  return build;
}

function taskById(tasks: AcquisitionTask[], id: string): AcquisitionTask {
  const task = tasks.find((t) => t.id === id);
  expect(task, `missing task ${id}`).toBeTruthy();
  return task!;
}

describe('unified acquisition task derivation', () => {
  it('builds one deterministic task list spanning every required category with stable ids', () => {
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, data, index);
    expect(tasks.length).toBeGreaterThan(25);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
    const categories = new Set(tasks.map((t) => t.category));
    for (const category of ['creature', 'trait', 'artifact', 'spell', 'nether', 'relic', 'card', 'guild', 'perk'] as AcquisitionCategory[]) {
      expect(categories.has(category), category).toBe(true);
    }

    // Stable ids use type + normalized key; same content (even renamed/re-id'd) gives identical tasks.
    const clone: Build = { ...JSON.parse(JSON.stringify(build)), id: 'other-id', name: 'Renamed', updatedAt: '2030-01-01T00:00:00.000Z' };
    expect(buildAcquisitionTasks(clone, data, index)).toEqual(tasks);
    for (const task of tasks) {
      expect(task.id).toMatch(/^[a-z][a-z-]*:[a-z0-9][a-z0-9_.:-]*$/);
      expect(task.title.length).toBeGreaterThan(0);
      expect(task.qty.length).toBeGreaterThan(0);
    }
    expect(acquisitionTaskId('creature', 'creature:Asura Bonebreaker')).toBe('creature:asura-bonebreaker');
    expect(acquisitionTaskId('spell', 'spell:flame-lash')).toBe('spell:flame-lash');
    expect(acquisitionTaskId('card', 'cardset:asura')).toBe('card:asura');
    expect(acquisitionTaskId('perk', 'perk:gladiator:frenzy')).toBe('perk:gladiator-frenzy');
    expect(normalizeAcquisitionKey('artifact-type:')).toBe('unknown');

    // Party creatures + fusion partners are present.
    expect(taskById(tasks, 'creature:asura-bonebreaker').uses).toEqual(['Party · Slot 1']);
    expect(taskById(tasks, 'creature:asura-heartripper').uses).toEqual(['Fusion partner for Asura Bonebreaker · Slot 1']);
    expect(taskById(tasks, 'creature:asura-gutslasher').uses).toEqual(['Party · Slot 2']);

    // Traits cover innate, fused, artifact and nether roles.
    const swordDance = taskById(tasks, 'trait:sword-dance');
    expect(swordDance.category).toBe('trait');
    expect(swordDance.uses.some((u) => u.startsWith('Artifact Trait Slot'))).toBe(true);
    expect(swordDance.notes).toContain('Artifact material: Ramun Silk');
    expect(swordDance.steps.join(' ')).toMatch(/Ramun Silk/);
    expect(swordDance.claims.some((c) => c.kind === 'mission')).toBe(true);
    const innateTrait = taskById(tasks, 'trait:sword-dance');
    expect(innateTrait.sourceSummary.length).toBeGreaterThan(0);
    const netherTrait = taskById(tasks, 'trait:frenzy');
    expect(netherTrait.uses.some((u) => u.startsWith('Nether Stone target'))).toBe(true);
    expect(netherTrait.claims.some((c) => c.kind === 'nether')).toBe(true);
    const fusedTrait = taskById(tasks, 'trait:pummel');
    expect(fusedTrait.category).toBe('trait');
    expect(fusedTrait.uses.some((u) => u.startsWith('Fused trait'))).toBe(true);
    expect(fusedTrait.gate).toBe('Fusion Lab');

    // Artifact type: merged count/cost across two slots, rules-derived with honest empty claims.
    const sword = taskById(tasks, 'artifact-type:sword');
    expect(sword.count).toBe(2);
    expect(sword.qty).toBe('×2');
    expect(sword.uses).toHaveLength(2);
    expect(sword.where).toBe('Blacksmith');
    expect(sword.cost).toMatch(/Brimstone/);
    expect(sword.gate).toMatch(/Tier 50/);
    expect(sword.claims).toEqual([]);
    expect(sword.claimViews).toEqual([]);
    expect(sword.sourceSummary).toEqual([]);
    expect(sword.steps.join(' ')).toMatch(/Craft at the Blacksmith/);
    expect(sword.steps.join(' ')).toMatch(/Nether Slot/);

    // Materials dedupe across slots with quantities.
    const attack = taskById(tasks, 'mod:attack');
    expect(attack.count).toBe(6);
    expect(attack.qty).toBe('30 Amber');
    expect(attack.uses).toHaveLength(6);
    expect(attack.where).toMatch(/Stat material/);
    expect(attack.claims.length).toBeGreaterThan(0);
    const trick = taskById(tasks, 'mod:attackdamage');
    expect(trick.count).toBe(2);
    expect(trick.qty).toBe('×2');
    expect(trick.where).toMatch(/Trick material/);

    // Spells dedupe across Artifact Spell Slot, Spell Gems and Nether target roles.
    const flameLash = taskById(tasks, 'spell:flame-lash');
    expect(flameLash.count).toBeGreaterThanOrEqual(4);
    expect(flameLash.uses.some((u) => u.startsWith('Artifact Spell Slot'))).toBe(true);
    expect(flameLash.uses.some((u) => u.startsWith('Spell Gem'))).toBe(true);
    expect(flameLash.uses.some((u) => u.startsWith('Nether Stone target'))).toBe(true);
    expect(flameLash.steps.join(' ')).toMatch(/Rhea the Enchanter/);
    expect(flameLash.scopes).toEqual(expect.arrayContaining([
      { box: 'artifact', slotIndex: 0 },
      { box: 'gems', slotIndex: 0 },
      { box: 'nether', slotIndex: 0 },
    ]));

    // Gem properties track gadgets/jewels per use.
    const increased = taskById(tasks, 'gem-prop:increaseddamage');
    expect(increased.count).toBe(7);
    expect(increased.where).toMatch(/God Shop/);
    expect(increased.claims.some((c) => c.kind === 'gemMaterial')).toBe(true);
    expect(increased.steps.join(' ')).toMatch(/Rhea the Enchanter/);

    // Nether stone blueprint task with rarity, extra slots and target lists.
    const nether = taskById(tasks, 'nether:slot-1');
    expect(nether.subtitle).toMatch(/Rarity target 375/);
    expect(nether.subtitle).toMatch(/\+1 extra gem slot/);
    expect(nether.where).toBe('Nether Slot — random rolls');
    expect(nether.prerequisites.join(' ')).toMatch(/Tier-50 Artifact/);
    expect(nether.notes.join(' ')).toMatch(/Target traits:/);
    expect(nether.notes.join(' ')).toMatch(/Target spells:/);

    // Relics, cards, guilds, spec, perks, anointments.
    const relic = taskById(tasks, 'relic:vitreous');
    expect(relic.qty).toBe('rank 100');
    expect(relic.cost).toMatch(/Piety/);
    expect(relic.where).toBe('Reliquary (RD 65+)');
    expect(relic.uses.join(' ')).toMatch(/Attune to Slot 1/);
    const card = taskById(tasks, 'card:asura');
    expect(card.qty).toMatch(/cards/);
    expect(card.gate).toBe('Card Tier III');
    expect(card.claims.some((c) => c.kind === 'card')).toBe(true);
    const guild = taskById(tasks, 'guild:chaos');
    expect(guild.qty).toBe('rank 50');
    expect(guild.where).toMatch(/RD 415/);
    expect(guild.cost).toBe('Brimstone');
    expect(guild.claims[0]?.kind).toBe('guild');
    const spec = taskById(tasks, 'spec:hell-knight');
    expect(spec.category).toBe('perk');
    expect(spec.where).toMatch(/Everett|New Game/);
    const anoint = taskById(tasks, 'anointment:gladiator-frenzy');
    expect(anoint.where).toMatch(/False God bounty/);
    expect(anoint.gate).toMatch(/RD 415/);
    expect(anoint.uses.length).toBeGreaterThan(0);
    const perks = tasks.filter((t) => t.type === 'perk');
    expect(perks).toHaveLength(2);
    expect(perks.every((p) => p.category === 'perk' && /pts/.test(p.qty))).toBe(true);

    // Source labels stay in the locked vocabulary and links are https only.
    for (const task of tasks) {
      for (const chip of task.sourceSummary) {
        expect(['Game', 'Wiki', 'Game + Wiki', 'Unknown']).toContain(chip.label);
        expect(chip.count).toBeGreaterThan(0);
      }
      for (const view of task.claimViews) {
        if (view.url) expect(view.url).toMatch(/^https:\/\//);
      }
      // Full expandable how-to data is populated for every task.
      expect(task.where.length).toBeGreaterThan(0);
    }
  });

  it('merges the same needed item across slots and keeps stable ids when the build changes', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Dedupe');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:asura-bonebreaker';
    build.party[0].artifact = {
      typeId: 'sword', tier: 15, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
    };
    build.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    build.party[1].creatureId = 'creature:asura-gutslasher';
    build.party[1].fusionId = 'creature:asura-bonebreaker';
    build.party[1].artifact = {
      typeId: 'sword', tier: 15, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
    };
    build.party[1].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    const tasks = buildAcquisitionTasks(build, data, index);
    const bonebreaker = taskById(tasks, 'creature:asura-bonebreaker');
    expect(bonebreaker.count).toBe(2);
    expect(bonebreaker.qty).toBe('×2');
    expect(bonebreaker.uses).toEqual(['Party · Slot 1', 'Fusion partner for Asura Gutslasher · Slot 2']);
    const sword = taskById(tasks, 'artifact-type:sword');
    expect(sword.count).toBe(2);
    const flame = taskById(tasks, 'spell:flame-lash');
    expect(flame.count).toBe(4);
    expect(flame.uses).toHaveLength(4);
    expect(taskById(tasks, 'gem-prop:increaseddamage').count).toBe(2);

    // Removing slot 1 keeps surviving task ids stable and drops removed-only tasks.
    const edited: Build = JSON.parse(JSON.stringify(build));
    edited.party[1] = createEmptyBuild(data.meta.snapshot, 'x').party[1]!;
    const after = buildAcquisitionTasks(edited, data, index);
    expect(after.some((t) => t.id === 'spell:flame-lash')).toBe(true);
    expect(taskById(after, 'spell:flame-lash').count).toBe(2);
    expect(taskById(after, 'creature:asura-bonebreaker').count).toBe(1);
  });

  it('returns an honest empty list for an empty build and an Unknown source note for unknown claims', () => {
    const empty = createEmptyBuild(data.meta.snapshot, 'Empty');
    expect(buildAcquisitionTasks(empty, data, index)).toEqual([]);

    // Artifact types are rules-derived and explicitly carry no source claim.
    const build = createEmptyBuild(data.meta.snapshot, 'Rules only');
    build.party[0].creatureId = 'creature:asura-bonebreaker';
    build.party[0].artifact.typeId = 'sword';
    const tasks = buildAcquisitionTasks(build, data, index);
    const sword = taskById(tasks, 'artifact-type:sword');
    expect(sword.claims).toEqual([]);
    expect(sword.sourceSummary).toEqual([]);
    expect(sword.claimViews).toEqual([]);
    expect(sword.steps.length).toBeGreaterThan(0);

    // Unknown-source trait remains explicit in sourceSummary.
    const unknownTrait = data.traits.find((t) => t.acquisition.some((c) => c.kind === 'unknown'));
    expect(unknownTrait).toBeTruthy();
    if (unknownTrait) {
      build.party[0].artifactTraitId = unknownTrait.id;
      const withUnknown = buildAcquisitionTasks(build, data, index);
      const traitTask = withUnknown.find((t) => t.type === 'trait' && t.title === unknownTrait.name)!;
      expect(traitTask.sourceSummary.some((s) => s.label === 'Unknown')).toBe(true);
      expect(traitTask.steps.length).toBeGreaterThan(0);
    }
  });

  it('summarizes progress, phases and per-box scopes while ignoring stale tick ids', () => {
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, data, index);
    const first = tasks[0]!;
    const spell = taskById(tasks, 'spell:flame-lash');
    const done = [first.id, first.id, spell.id, 'creature:removed-creature', 'bogus'];
    const progress = summarizeAcquisitionTasks(tasks, done);
    expect(progress.total).toBe(tasks.length);
    expect(progress.done).toBe(2);
    expect(progress.pct).toBe(Math.round((2 / tasks.length) * 100));
    expect(progress.categories.reduce((s, c) => s + c.total, 0)).toBe(tasks.length);
    expect(progress.categories.reduce((s, c) => s + c.done, 0)).toBe(2);
    expect(progress.phases.reduce((s, p) => s + p.total, 0)).toBe(tasks.length);
    expect(progress.phases.reduce((s, p) => s + p.done, 0)).toBe(2);
    expect(summarizeAcquisitionTasks(tasks, []).pct).toBe(0);
    expect(summarizeAcquisitionTasks([], done)).toMatchObject({ done: 0, total: 0, pct: 0, categories: [], phases: [] });

    const scopes = summarizeAcquisitionScopes(tasks, [spell.id]);
    const artifact0 = scopes[acquisitionScopeKey('artifact', 0)]!;
    const expectedArtifact0 = tasks.filter((t) => t.scopes.some((s) => s.box === 'artifact' && s.slotIndex === 0));
    expect(artifact0.total).toBe(expectedArtifact0.length);
    expect(artifact0.done).toBe(1);
    const gems0 = scopes[acquisitionScopeKey('gems', 0)]!;
    expect(gems0.total).toBeGreaterThan(0);
    expect(gems0.done).toBe(1);
    expect(acquisitionBoxProgress(tasks, [spell.id], 'nether', 0)?.done).toBe(1);
    expect(acquisitionBoxProgress(tasks, [], 'spec')).not.toBeNull();
    expect(acquisitionBoxProgress(tasks, [], 'macros' as never)).toBeNull();
  });
});

describe('acquisitionDone sanitization, validation and helpers', () => {
  it('sanitizes sorted unique valid ids, omits empty, and validates strict shape', () => {
    expect(sanitizeAcquisitionDone(['spell:flame-lash', 'creature:4080', 'spell:flame-lash', 'bad id', 4, '', 'BAD'])).toEqual([
      'creature:4080', 'spell:flame-lash',
    ]);
    expect(sanitizeAcquisitionDone([])).toBeUndefined();
    expect(sanitizeAcquisitionDone('nope')).toBeUndefined();
    expect(sanitizeAcquisitionDone(null)).toBeUndefined();
    const many = Array.from({ length: ACQUISITION_DONE_MAX + 10 }, (_, i) => `mod:m${i}`);
    expect(sanitizeAcquisitionDone(many)).toHaveLength(ACQUISITION_DONE_MAX);
    expect(ACQUISITION_DONE_ID_MAX).toBe(120);
    expect(acquisitionTaskId('trait', 'x'.repeat(300)).length).toBeLessThanOrEqual(ACQUISITION_DONE_ID_MAX);

    expect(acquisitionDoneShapeErrors(undefined)).toEqual(['acquisitionDone must be a list of task ids.']);
    expect(acquisitionDoneShapeErrors('nope').length).toBeGreaterThan(0);
    expect(acquisitionDoneShapeErrors(['good:id', 'another:id'])).toEqual([]);
    expect(acquisitionDoneShapeErrors(['good:id', 'good:id']).join(' ')).toMatch(/duplicate/i);
    expect(acquisitionDoneShapeErrors(['Bad Id']).join(' ')).toMatch(/lowercase task id/);
    expect(acquisitionDoneShapeErrors([4]).join(' ')).toMatch(/task id string/);
    expect(acquisitionDoneShapeErrors([`a:${'x'.repeat(130)}`]).join(' ')).toMatch(/at most 120/);
    expect(acquisitionDoneShapeErrors(Array.from({ length: ACQUISITION_DONE_MAX + 1 }, (_, i) => `a:id${i}`)).join(' ')).toMatch(/too many/);
  });

  it('set/toggle/prune/clear keep Build immutable and remove the empty field', () => {
    const plain = createEmptyBuild(data.meta.snapshot, 'Plain');
    expect('acquisitionDone' in sanitizeBuildAcquisitionDone(plain)).toBe(false);
    expect(sanitizeBuildAcquisitionDone(plain)).toBe(plain);
    const done = setAcquisitionDone(plain, ['spell:b', 'creature:a', 'creature:a']);
    expect(done.acquisitionDone).toEqual(['creature:a', 'spell:b']);
    expect('acquisitionDone' in plain).toBe(false);
    expect(setAcquisitionDone(done, done.acquisitionDone!)).toBe(done);
    expect(toggleAcquisitionDone(done, 'creature:a').acquisitionDone).toEqual(['spell:b']);
    expect(toggleAcquisitionDone(done, 'trait:c').acquisitionDone).toEqual(['creature:a', 'spell:b', 'trait:c']);
    expect(toggleAcquisitionDone(done, 'bad id')).toBe(done);
    expect(pruneAcquisitionDone(done, ['spell:b', 'mod:z']).acquisitionDone).toEqual(['spell:b']);
    expect(pruneAcquisitionDone(done, ['creature:a', 'spell:b'])).toBe(done);
    const cleared = clearAcquisitionDone(done);
    expect('acquisitionDone' in cleared).toBe(false);
    const dirty = { ...plain, acquisitionDone: ['bad id', 'spell:b', 'spell:b'] };
    expect(sanitizeBuildAcquisitionDone(dirty).acquisitionDone).toEqual(['spell:b']);
  });
});

describe('acquisitionDone share codec, migration, backup and submissions parity', () => {
  it('round-trips through share codes, raw JSON and stored migration; old builds stay field-free', () => {
    const old = createEmptyBuild(data.meta.snapshot, 'Old Build');
    expect(decodeBuild(encodeBuild(old), data, index).build).not.toHaveProperty('acquisitionDone');
    const original = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'creature:asura-bonebreaker']);
    expect(decodeBuild(encodeBuild(original), data, index).build!.acquisitionDone).toEqual(original.acquisitionDone);
    expect(decodeBuild(encodeBuild(original)).build!.acquisitionDone).toEqual(original.acquisitionDone);

    const raw = { ...old, acquisitionDone: ['spell:flame-lash', 'bad id', 'spell:flame-lash', 7] };
    expect(decodeBuild(JSON.stringify(raw), data, index).build!.acquisitionDone).toEqual(['spell:flame-lash']);
    for (const bad of ['nope', 42, { a: 1 }, [], [null, {}, { a: 1 }]]) {
      expect(decodeBuild(JSON.stringify({ ...old, acquisitionDone: bad }), data, index).build).not.toHaveProperty('acquisitionDone');
    }
    expect(migrateLegacyBuild({ ...old, acquisitionDone: ['spell:b', 'spell:b'] })!.acquisitionDone).toEqual(['spell:b']);
    expect(migrateStoredBuilds([{ ...old, id: 'stored', acquisitionDone: [] }])[0]).not.toHaveProperty('acquisitionDone');
    expect(migrateStoredBuilds([{ ...old, id: 'stored2', acquisitionDone: ['spell:b'] }])[0]!.acquisitionDone).toEqual(['spell:b']);
  });

  it('backup export -> validate -> apply preserves ticks and rejects malformed values', () => {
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
    const build = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const exported = exportBackup(memoryStorage(), [build], { now: new Date('2026-12-28T00:00:00Z') });
    expect(exported.builds?.[0]?.acquisitionDone).toEqual(build.acquisitionDone);
    const validated = validateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    expect(validated.backup?.builds?.[0]?.acquisitionDone).toEqual(build.acquisitionDone);
    const target = memoryStorage();
    applyBackup(target, validated.backup!);
    const stored = JSON.parse(target.getItem('siralim-atlas.builds.v1')!) as Build[];
    expect(stored[0]!.acquisitionDone).toEqual(build.acquisitionDone);

    const legacy = createEmptyBuild('2026-12-19', 'Legacy');
    const legacyValidated = validateBackup(JSON.stringify(exportBackup(memoryStorage(), [legacy])));
    expect(legacyValidated.ok).toBe(true);
    expect(legacyValidated.backup?.builds?.[0]).not.toHaveProperty('acquisitionDone');

    for (const bad of [
      'nope',
      [4],
      ['bad id'],
      ['UPPER:id'],
      ['spell:a', 'spell:a'],
      [`a:${'x'.repeat(130)}`],
      Array.from({ length: ACQUISITION_DONE_MAX + 1 }, (_, i) => `a:id${i}`),
    ]) {
      const raw = JSON.parse(JSON.stringify(exported)) as { builds: Record<string, unknown>[] };
      raw.builds[0]!.acquisitionDone = bad;
      const res = validateBackup(JSON.stringify(raw));
      expect(res.ok, JSON.stringify(bad).slice(0, 80)).toBe(false);
      expect(res.error).toMatch(/acquisition progress/i);
    }
  });

  it('carries ticks through submission canonicalization, packet, fingerprint and live sanitization', () => {
    function minimalBuild(): Build {
      const b = createEmptyBuild(data.meta.snapshot, 'Acquisition Submission');
      b.specializationId = 'spec:hell-knight';
      b.party[0].creatureId = 'creature:asura-bonebreaker';
      b.party[1].creatureId = 'creature:asura-gutslasher';
      return b;
    }
    function draft(overrides: Partial<SubmissionDraft> = {}): SubmissionDraft {
      return {
        ...emptySubmissionDraft(),
        build: setAcquisitionDone(minimalBuild(), ['spell:flame-lash', 'creature:asura-bonebreaker']),
        title: 'Acquisition Build',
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
    const plain = createEmptyBuild(data.meta.snapshot, 'No Ticks');
    expect(canonicalizeBuildForSubmission(plain)).not.toHaveProperty('acquisitionDone');
    const clean = canonicalizeBuildForSubmission(draft().build!);
    expect(clean.acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);
    const dirty = draft().build!;
    dirty.acquisitionDone = ['spell:flame-lash', 'bad id', 'spell:flame-lash', 7 as unknown as string];
    expect(canonicalizeBuildForSubmission(dirty).acquisitionDone).toEqual(['spell:flame-lash']);
    const onlyBad = draft().build!;
    onlyBad.acquisitionDone = ['bad id'];
    expect(canonicalizeBuildForSubmission(onlyBad)).not.toHaveProperty('acquisitionDone');
    const invalid = draft().build!;
    (invalid as unknown as { acquisitionDone: unknown }).acquisitionDone = 'nope';
    expect(canonicalizeBuildForSubmission(invalid)).not.toHaveProperty('acquisitionDone');

    const base = setAcquisitionDone(minimalBuild(), ['spell:flame-lash']);
    const other = setAcquisitionDone(minimalBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const plainBuild = minimalBuild();
    expect(buildFingerprint(other)).not.toBe(buildFingerprint(base));
    expect(buildSubmissionHash(other)).not.toBe(buildSubmissionHash(base));
    expect(buildFingerprint(other)).not.toBe(buildFingerprint(plainBuild));

    const ok = validateSubmissionDraft(draft(), data, index);
    expect(ok.ok).toBe(true);
    expect(ok.canonicalBuild?.acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);
    const packet = buildSubmissionPacket(draft(), data, index, { now: new Date('2026-12-28T00:00:00Z') });
    expect(packet.ok).toBe(true);
    expect(packet.packet!.content.build.acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);

    for (const [bad, re] of [
      ['nope', /acquisitionDone|task ids/i],
      [['bad id'], /task id/i],
      [['spell:a', 'spell:a'], /duplicate/i],
      [[4], /task id string/i],
    ] as [unknown, RegExp][]) {
      const b = minimalBuild();
      (b as unknown as { acquisitionDone: unknown }).acquisitionDone = bad;
      const res = validateSubmissionDraft(draft({ build: b }), data, index);
      expect(res.ok, JSON.stringify(bad)).toBe(false);
      expect(res.blockers.some((bl) => /acquisition/i.test(bl.message) && re.test(bl.message)), res.blockers.map((x) => x.message).join(' | ')).toBe(true);
    }

    const liveMeta = { title: 'Live', credit: 'Tester', era: 'story', summary: '', strategy: '' };
    const live = sanitizeLiveBuild(
      { ...demoHkBuild(), acquisitionDone: ['spell:flame-lash', 'bad id', 'spell:flame-lash'] } as unknown as Build,
      { id: 'sub_live_acq', createdAt: '2026-12-28T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z', meta: liveMeta },
      'live-acq', 'Hell Knight — Live', '2026-12-28T00:00:00Z',
    );
    expect(live.acquisitionDone).toEqual(['spell:flame-lash']);
    const legacyLive = sanitizeLiveBuild(
      createEmptyBuild('2026-12-19', 'Legacy Live') as unknown as Build,
      { id: 'sub_live_legacy', createdAt: '2026-12-28T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z', meta: liveMeta },
      'legacy-live', 'Legacy', '2026-12-28T00:00:00Z',
    );
    expect(legacyLive).not.toHaveProperty('acquisitionDone');
  });

  it('passes ticks through cloud sync build conversion and hashes them', () => {
    const build = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const item = {
      id: build.id,
      title: build.name,
      build: JSON.parse(JSON.stringify(build)) as Record<string, unknown>,
      meta: {},
      version: 1,
      createdAt: '2026-12-28T00:00:00Z',
      updatedAt: '2026-12-28T00:00:00Z',
      deletedAt: null,
    } as CloudBuildItem;
    const converted = cloudItemToBuild(item)!;
    expect(converted.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);
    expect(hashBuild(converted)).toBe(hashBuild(build));
    const plain = demoHkBuild();
    expect(hashBuild(plain)).not.toBe(hashBuild(build));
  });
});
