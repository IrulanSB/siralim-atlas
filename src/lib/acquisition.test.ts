import { describe, expect, it } from 'vitest';
import type { CloudBuildItem } from './accountApi';
import {
  ACQUISITION_CATEGORIES, ACQUISITION_DONE_ID_MAX, ACQUISITION_DONE_MAX, acquisitionBoxProgress,
  acquisitionDoneShapeErrors, acquisitionProgressCount, acquisitionScopeKey, acquisitionTaskId,
  acquisitionTaskSource, acquisitionTaskSourceLines, applyAcquisitionCopyChoice, applyAcquisitionPhaseBulk,
  buildAcquisitionTasks, clearAcquisitionDone, formatAcquisitionRemainingText, isAcquisitionUnknownSourceTask,
  needsAcquisitionCopyPrompt, nextAcquisitionTask, normalizeAcquisitionKey, pruneAcquisitionDone,
  sanitizeAcquisitionDone, sanitizeBuildAcquisitionDone, setAcquisitionDone, summarizeAcquisitionScopes,
  summarizeAcquisitionSourceCounts, summarizeAcquisitionTasks, toggleAcquisitionDone, undoAcquisitionTicks,
} from './acquisition';
import type { AcquisitionCategory, AcquisitionTask } from './acquisition';
import { claimsSourceLabel } from './sourceLabels';
import { BuildStore } from './store';
import { acquisitionProgressForBox, acquisitionScopesForBuild, buildAcquisitionTasksForBuild } from './acquisitionSelectors';
import { FIXTURE, demoHkBuild, gem, memoryStorage, newBuild, testEnv } from './advisor/testFixtures';
import { applyBackup, exportBackup, validateBackup } from './backup';
import { createEmptyBuild, createEmptySlot, makeEmptyNether } from './build';
import { buildAcquisitionGuide, GUIDE_PHASES } from './guide';
import { migrateLegacyBuild, migrateStoredBuilds } from './buildMigration';
import { cloudItemToBuild, hashBuild } from './cloudSync';
import { decodeBuild, encodeBuild } from './codec';
import { sanitizeLiveBuild } from './iruApi';
import {
  canonicalItemNoteKey, canonicalItemNotesForPublish, cardNoteKey, collectBuildNoteFields,
  collectBuildNoteTexts, getItemNote, guildNoteKey, itemNoteCount, normalizeBuildItemNotes,
  parseSlotNoteKey, relicNoteKey, sanitizeBuildItemNotes, sanitizeItemNotes, setItemNote, slotNoteKey,
} from './itemNotes';
import {
  buildFingerprint, buildSubmissionHash, buildSubmissionPacket, canonicalizeBuildForSubmission,
  emptySubmissionDraft, validateSubmissionDraft,
} from './submissions';
import type { SubmissionDraft } from './submissions';
import type { Build, PartySlot } from './types';

function taskById(tasks: AcquisitionTask[], id: string): AcquisitionTask {
  const task = tasks.find((t) => t.id === id);
  expect(task, `missing task ${id}`).toBeTruthy();
  return task!;
}

describe('unified acquisition task derivation', () => {
  it('derives deterministic tasks across every category with stable ids and claims', () => {
    const { data, index } = testEnv();
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, data, index);
    expect(tasks.length).toBeGreaterThan(25);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
    const categories = new Set(tasks.map((t) => t.category));
    for (const category of ['creature', 'trait', 'artifact', 'spell', 'nether', 'relic', 'card', 'guild', 'perk'] as AcquisitionCategory[]) {
      expect(categories.has(category), category).toBe(true);
    }
    const clone: Build = { ...JSON.parse(JSON.stringify(build)), id: 'other-id', name: 'Renamed', updatedAt: '2030-01-01T00:00:00.000Z' };
    expect(buildAcquisitionTasks(clone, data, index)).toEqual(tasks);
    for (const task of tasks) {
      expect(task.id).toMatch(/^[a-z][a-z-]*:[a-z0-9][a-z0-9_.:-]*$/);
      expect(task.title.length).toBeGreaterThan(0);
      expect(task.where.length).toBeGreaterThan(0);
      for (const chip of task.sourceSummary) {
        expect(['Game', 'Wiki', 'Game + Wiki', 'Unknown']).toContain(chip.label);
        expect(chip.count).toBeGreaterThan(0);
      }
      for (const view of task.claimViews) {
        if (view.url) expect(view.url).toMatch(/^https:\/\//);
      }
    }
    expect(acquisitionTaskId('creature', 'creature:Asura Bonebreaker')).toBe('creature:asura-bonebreaker');
    expect(acquisitionTaskId('perk', 'perk:gladiator:frenzy')).toBe('perk:gladiator-frenzy');
    expect(normalizeAcquisitionKey('artifact-type:')).toBe('unknown');

    expect(taskById(tasks, 'creature:asura-bonebreaker').uses).toEqual(['Party · Slot 1']);
    expect(taskById(tasks, 'creature:asura-heartripper').uses).toEqual(['Fusion partner for Asura Bonebreaker · Slot 1']);
    expect(taskById(tasks, 'creature:asura-gutslasher').uses).toEqual(['Party · Slot 2']);

    const swordDance = taskById(tasks, 'trait:sword-dance');
    expect(swordDance.uses.some((u) => u.startsWith('Artifact Trait Slot'))).toBe(true);
    expect(swordDance.notes).toContain('Artifact material: Ramun Silk');
    expect(swordDance.claims.some((c) => c.kind === 'mission')).toBe(true);
    expect(taskById(tasks, 'trait:frenzy').claims.some((c) => c.kind === 'nether')).toBe(true);
    expect(taskById(tasks, 'trait:pummel').gate).toBe('Fusion Lab');

    const sword = taskById(tasks, 'artifact-type:sword');
    expect(sword).toMatchObject({ count: 2, qty: '×2', where: 'Blacksmith', claims: [], claimViews: [], sourceSummary: [] });
    expect(sword.uses).toHaveLength(2);
    expect(sword.cost).toMatch(/Brimstone/);
    expect(sword.gate).toMatch(/Tier 50/);
    expect(sword.steps.join(' ')).toMatch(/Craft at the Blacksmith/);

    const attack = taskById(tasks, 'mod:attack');
    expect(attack).toMatchObject({ count: 6, qty: '30 Amber' });
    expect(attack.uses).toHaveLength(6);
    expect(attack.where).toMatch(/Stat material/);
    expect(taskById(tasks, 'mod:attackdamage')).toMatchObject({ count: 2, qty: '×2' });

    const flameLash = taskById(tasks, 'spell:flame-lash');
    expect(flameLash.count).toBeGreaterThanOrEqual(4);
    for (const prefix of ['Artifact Spell Slot', 'Spell Gem', 'Nether Stone target']) {
      expect(flameLash.uses.some((u) => u.startsWith(prefix)), prefix).toBe(true);
    }
    expect(flameLash.steps.join(' ')).toMatch(/Rhea the Enchanter/);
    expect(flameLash.scopes).toEqual(expect.arrayContaining([
      { box: 'artifact', slotIndex: 0 }, { box: 'gems', slotIndex: 0 }, { box: 'nether', slotIndex: 0 },
    ]));

    const increased = taskById(tasks, 'gem-prop:increaseddamage');
    expect(increased.count).toBe(7);
    expect(increased.where).toMatch(/God Shop/);
    expect(increased.claims.some((c) => c.kind === 'gemMaterial')).toBe(true);

    const nether = taskById(tasks, 'nether:slot-1');
    expect(nether.subtitle).toMatch(/Rarity target 375/);
    expect(nether.subtitle).toMatch(/\+1 extra gem slot/);
    expect(nether.where).toBe('Nether Slot — random rolls');
    expect(nether.notes.join(' ')).toMatch(/Target traits:/);
    expect(nether.notes.join(' ')).toMatch(/Target spells:/);

    expect(taskById(tasks, 'relic:vitreous')).toMatchObject({ qty: 'rank 100', where: 'Reliquary (RD 65+)' });
    expect(taskById(tasks, 'card:asura').gate).toBe('Card Tier III');
    expect(taskById(tasks, 'guild:chaos')).toMatchObject({ qty: 'rank 50', cost: 'Brimstone' });
    expect(taskById(tasks, 'spec:hell-knight').where).toMatch(/Everett|New Game/);
    expect(taskById(tasks, 'anointment:gladiator-frenzy').where).toMatch(/False God bounty/);
    const perks = tasks.filter((t) => t.type === 'perk');
    expect(perks).toHaveLength(2);
    expect(perks.every((p) => p.category === 'perk' && /pts/.test(p.qty))).toBe(true);
  });

  it('ignores zero/negative card target tiers in tasks, guide and acquisition cost', () => {
    const { data, index } = testEnv();
    const cardId = data.cards[0]!.id;
    const build = createEmptyBuild(data.meta.snapshot, 'Card tier zero');
    build.party[0]!.creatureId = 'creature:asura-bonebreaker';
    for (const tier of [0, -1]) {
      build.cardTargets = { [cardId]: tier };
      expect(buildAcquisitionTasks(build, data, index).filter((t) => t.category === 'card')).toHaveLength(0);
      const guide = buildAcquisitionGuide(build, data, index);
      expect(guide.totals.cards).toBe(0);
      expect(guide.shopping.flatMap((g) => g.items).filter((i) => i.id.startsWith('card-'))).toHaveLength(0);
    }
    build.cardTargets = { [cardId]: 1 };
    expect(buildAcquisitionTasks(build, data, index).filter((t) => t.category === 'card')).toHaveLength(1);
    expect(buildAcquisitionGuide(build, data, index).totals.cards).toBe(data.cards[0]!.tiers.find((t) => t.tier === 1)?.required ?? 0);
  });

  it('merges repeated items across slots and handles empty builds and unknown sources honestly', () => {
    const { data, index } = testEnv();
    const build = createEmptyBuild(data.meta.snapshot, 'Dedupe');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:asura-bonebreaker';
    build.party[0].artifact = { typeId: 'sword', tier: 15, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash' };
    build.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    build.party[1].creatureId = 'creature:asura-gutslasher';
    build.party[1].fusionId = 'creature:asura-bonebreaker';
    build.party[1].artifact = { typeId: 'sword', tier: 15, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash' };
    build.party[1].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    const tasks = buildAcquisitionTasks(build, data, index);
    expect(taskById(tasks, 'creature:asura-bonebreaker')).toMatchObject({
      count: 2, qty: '×2', uses: ['Party · Slot 1', 'Fusion partner for Asura Gutslasher · Slot 2'],
    });
    expect(taskById(tasks, 'artifact-type:sword').count).toBe(2);
    expect(taskById(tasks, 'spell:flame-lash')).toMatchObject({ count: 4 });
    expect(taskById(tasks, 'spell:flame-lash').uses).toHaveLength(4);
    expect(taskById(tasks, 'gem-prop:increaseddamage').count).toBe(2);

    const edited: Build = JSON.parse(JSON.stringify(build));
    edited.party[1] = createEmptyBuild(data.meta.snapshot, 'x').party[1]!;
    const after = buildAcquisitionTasks(edited, data, index);
    expect(taskById(after, 'spell:flame-lash').count).toBe(2);
    expect(taskById(after, 'creature:asura-bonebreaker').count).toBe(1);

    expect(buildAcquisitionTasks(createEmptyBuild(data.meta.snapshot, 'Empty'), data, index)).toEqual([]);
    const rulesOnly = createEmptyBuild(data.meta.snapshot, 'Rules only');
    rulesOnly.party[0].creatureId = 'creature:asura-bonebreaker';
    rulesOnly.party[0].artifact.typeId = 'sword';
    const sword = taskById(buildAcquisitionTasks(rulesOnly, data, index), 'artifact-type:sword');
    expect(sword).toMatchObject({ claims: [], sourceSummary: [], claimViews: [] });
    expect(sword.steps.length).toBeGreaterThan(0);

    const unknownTrait = data.traits.find((t) => t.acquisition.some((c) => c.kind === 'unknown'));
    expect(unknownTrait).toBeTruthy();
    rulesOnly.party[0].artifactTraitId = unknownTrait!.id;
    const traitTask = buildAcquisitionTasks(rulesOnly, data, index).find((t) => t.type === 'trait' && t.title === unknownTrait!.name)!;
    expect(traitTask.sourceSummary.some((s) => s.label === 'Unknown')).toBe(true);
    expect(traitTask.steps.length).toBeGreaterThan(0);
  });
});

describe('acquisitionDone sanitization, validation and helpers', () => {
  it('sanitizes sorted unique ids, bounds sizes and validates strict shape', () => {
    expect(sanitizeAcquisitionDone(['spell:flame-lash', 'creature:4080', 'spell:flame-lash', 'bad id', 4, '', 'BAD'])).toEqual([
      'creature:4080', 'spell:flame-lash',
    ]);
    for (const input of [[], 'nope', null]) expect(sanitizeAcquisitionDone(input)).toBeUndefined();
    const many = Array.from({ length: ACQUISITION_DONE_MAX + 10 }, (_, i) => `mod:m${i}`);
    expect(sanitizeAcquisitionDone(many)).toHaveLength(ACQUISITION_DONE_MAX);
    expect(ACQUISITION_DONE_ID_MAX).toBe(120);
    expect(acquisitionTaskId('trait', 'x'.repeat(300)).length).toBeLessThanOrEqual(ACQUISITION_DONE_ID_MAX);

    expect(acquisitionDoneShapeErrors(undefined)).toEqual(['acquisitionDone must be a list of task ids.']);
    expect(acquisitionDoneShapeErrors(['good:id', 'another:id'])).toEqual([]);
    const badShapes: [unknown, RegExp][] = [
      ['nope', /must be a list/],
      [['good:id', 'good:id'], /duplicate/i],
      [['Bad Id'], /lowercase task id/],
      [[4], /task id string/],
      [[`a:${'x'.repeat(130)}`], /at most 120/],
      [Array.from({ length: ACQUISITION_DONE_MAX + 1 }, (_, i) => `a:id${i}`), /too many/],
    ];
    for (const [bad, re] of badShapes) {
      expect(acquisitionDoneShapeErrors(bad).join(' '), JSON.stringify(bad).slice(0, 60)).toMatch(re);
    }
  });

  it('set/toggle/prune/clear keep builds immutable and remove the empty field', () => {
    const { data } = testEnv();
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
    expect(sanitizeBuildAcquisitionDone({ ...plain, acquisitionDone: ['bad id', 'spell:b', 'spell:b'] }).acquisitionDone).toEqual(['spell:b']);
  });
});

describe('acquisitionDone persistence parity', () => {
  it('round-trips through share codes, JSON, migration, backups, submissions and live sanitization', () => {
    const { data, index } = testEnv();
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

    const build = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const exported = exportBackup(memoryStorage(), [build], { now: new Date('2026-12-28T00:00:00Z') });
    expect(exported.builds?.[0]?.acquisitionDone).toEqual(build.acquisitionDone);
    const validated = validateBackup(JSON.stringify(exported));
    expect(validated).toMatchObject({ ok: true, backup: { builds: [{ acquisitionDone: build.acquisitionDone }] } });
    const target = memoryStorage();
    applyBackup(target, validated.backup!);
    expect((JSON.parse(target.getItem('siralim-atlas.builds.v1')!) as Build[])[0]!.acquisitionDone).toEqual(build.acquisitionDone);
    const legacyValidated = validateBackup(JSON.stringify(exportBackup(memoryStorage(), [createEmptyBuild('2026-12-19', 'Legacy')])));
    expect(legacyValidated.ok).toBe(true);
    expect(legacyValidated.backup?.builds?.[0]).not.toHaveProperty('acquisitionDone');
    for (const bad of [
      'nope', [4], ['bad id'], ['UPPER:id'], ['spell:a', 'spell:a'], [`a:${'x'.repeat(130)}`],
      Array.from({ length: ACQUISITION_DONE_MAX + 1 }, (_, i) => `a:id${i}`),
    ]) {
      const corrupt = JSON.parse(JSON.stringify(exported));
      corrupt.builds[0].acquisitionDone = bad;
      const res = validateBackup(JSON.stringify(corrupt));
      expect(res.ok, JSON.stringify(bad).slice(0, 80)).toBe(false);
      if (!res.ok) expect(res.error).toMatch(/acquisition progress/i);
    }

    const minimal = (): Build => {
      const b = createEmptyBuild(data.meta.snapshot, 'Acquisition Submission');
      b.specializationId = 'spec:hell-knight';
      b.party[0].creatureId = 'creature:asura-bonebreaker';
      b.party[1].creatureId = 'creature:asura-gutslasher';
      return b;
    };
    const draft = (overrides: Partial<SubmissionDraft> = {}): SubmissionDraft => ({
      ...emptySubmissionDraft(),
      build: setAcquisitionDone(minimal(), ['spell:flame-lash', 'creature:asura-bonebreaker']),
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
    });
    expect(canonicalizeBuildForSubmission(createEmptyBuild(data.meta.snapshot, 'No Ticks'))).not.toHaveProperty('acquisitionDone');
    expect(canonicalizeBuildForSubmission(draft().build!).acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);
    for (const [bad, present] of [[['bad id'], false], [['spell:flame-lash', 'bad id', 'spell:flame-lash', 7], true], ['nope', false]] as [unknown, boolean][]) {
      const b = draft().build!;
      (b as unknown as { acquisitionDone: unknown }).acquisitionDone = bad;
      const clean = canonicalizeBuildForSubmission(b);
      if (present) expect(clean.acquisitionDone).toEqual(['spell:flame-lash']);
      else expect(clean).not.toHaveProperty('acquisitionDone');
    }
    const base = setAcquisitionDone(minimal(), ['spell:flame-lash']);
    const other = setAcquisitionDone(minimal(), ['spell:flame-lash', 'relic:vitreous']);
    expect(buildFingerprint(other)).not.toBe(buildFingerprint(base));
    expect(buildSubmissionHash(other)).not.toBe(buildSubmissionHash(base));
    expect(buildFingerprint(other)).not.toBe(buildFingerprint(minimal()));

    const ok = validateSubmissionDraft(draft(), data, index);
    expect(ok.canonicalBuild?.acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);
    const packet = buildSubmissionPacket(draft(), data, index, { now: new Date('2026-12-28T00:00:00Z') });
    expect(packet.packet!.content.build.acquisitionDone).toEqual(['creature:asura-bonebreaker', 'spell:flame-lash']);
    for (const [bad, re] of [
      ['nope', /acquisitionDone|task ids/i], [['bad id'], /task id/i], [['spell:a', 'spell:a'], /duplicate/i], [[4], /task id string/i],
    ] as [unknown, RegExp][]) {
      const b = minimal();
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

  it('carries ticks through cloud sync conversion and hashing', () => {
    const build = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const item = {
      id: build.id, title: build.name, build: JSON.parse(JSON.stringify(build)), meta: {}, version: 1,
      createdAt: '2026-12-28T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z', deletedAt: null,
    } as CloudBuildItem;
    const converted = cloudItemToBuild(item)!;
    expect(converted.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);
    expect(hashBuild(converted)).toBe(hashBuild(build));
    expect(hashBuild(demoHkBuild())).not.toBe(hashBuild(build));
  });
});

describe('acquisition selector caching', () => {
  it('reuses the task list across display-only edits and acquisition ticks', () => {
    const { data, index } = testEnv();
    const build = newBuild('Acq Cache');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5 });
    build.party[1].creatureId = FIXTURE.diamondParagon;
    build.specializationId = 'spec:evoker';
    const tasks = buildAcquisitionTasksForBuild(build, data, index);
    expect(tasks).toEqual(buildAcquisitionTasks(build, data, index));
    expect(tasks.length).toBeGreaterThan(0);
    const renamed = { ...build, name: 'Renamed', updatedAt: '2099-01-01T00:00:00.000Z' };
    expect(buildAcquisitionTasksForBuild(renamed, data, index)).toBe(tasks);
    const ticked = { ...build, acquisitionDone: [tasks[0]!.id] };
    expect(buildAcquisitionTasksForBuild(ticked, data, index)).toBe(tasks);
  });

  it('recomputes on content edits and exposes progress and scopes', () => {
    const { data, index } = testEnv();
    const build = newBuild('Acq Cache');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5 });
    build.specializationId = 'spec:evoker';
    const tasks = buildAcquisitionTasksForBuild(build, data, index);
    const ticked = { ...build, acquisitionDone: [tasks[0]!.id] };
    expect(acquisitionScopesForBuild(ticked, data, index)).toEqual(summarizeAcquisitionScopes(tasks, ticked.acquisitionDone));
    expect(acquisitionProgressForBox(ticked, data, index, 'relics')).toEqual(acquisitionScopesForBuild(ticked, data, index)['relics'] ?? null);
    const edited = { ...build, party: build.party.map((slot, i) => (i === 0 ? { ...slot, creatureId: FIXTURE.abominationBrute } : slot)) };
    expect(buildAcquisitionTasksForBuild(edited, data, index)).not.toBe(tasks);

    const demo = demoHkBuild();
    const demoTasks = buildAcquisitionTasks(demo, data, index);
    const first = demoTasks[0]!;
    const spell = taskById(demoTasks, 'spell:flame-lash');
    const done = [first.id, first.id, spell.id, 'creature:removed-creature', 'bogus'];
    const progress = summarizeAcquisitionTasks(demoTasks, done);
    expect(progress).toMatchObject({ total: demoTasks.length, done: 2, pct: Math.round((2 / demoTasks.length) * 100) });
    for (const rows of [progress.categories, progress.phases]) {
      expect(rows.reduce((s, c) => s + c.total, 0)).toBe(demoTasks.length);
      expect(rows.reduce((s, c) => s + c.done, 0)).toBe(2);
    }
    expect(summarizeAcquisitionTasks(demoTasks, []).pct).toBe(0);
    expect(summarizeAcquisitionTasks([], done)).toMatchObject({ done: 0, total: 0, pct: 0, categories: [], phases: [] });
    const scopes = summarizeAcquisitionScopes(demoTasks, [spell.id]);
    const expectedArtifact0 = demoTasks.filter((t) => t.scopes.some((s) => s.box === 'artifact' && s.slotIndex === 0));
    expect(scopes[acquisitionScopeKey('artifact', 0)]).toMatchObject({ total: expectedArtifact0.length, done: 1 });
    expect(scopes[acquisitionScopeKey('gems', 0)]).toMatchObject({ done: 1 });
    expect(scopes[acquisitionScopeKey('gems', 0)]!.total).toBeGreaterThan(0);
    expect(acquisitionBoxProgress(demoTasks, [spell.id], 'nether', 0)?.done).toBe(1);
    expect(acquisitionBoxProgress(demoTasks, [], 'spec')).not.toBeNull();
    expect(acquisitionBoxProgress(demoTasks, [], 'macros' as never)).toBeNull();
  });
});

describe('acquisition farm route helpers', () => {
  it('orders tasks phase-first in route order with category/title tie-breaks', () => {
    const { data, index } = testEnv();
    const tasks = buildAcquisitionTasks(demoHkBuild(), data, index);
    const phaseOrder = new Map(GUIDE_PHASES.map((p, i) => [p.id, i]));
    const catOrder = new Map(ACQUISITION_CATEGORIES.map((c, i) => [c, i]));
    const seenPhases = [...new Set(tasks.map((t) => t.phase))];
    expect(seenPhases).toEqual(GUIDE_PHASES.map((p) => p.id).filter((id) => seenPhases.includes(id)));
    expect(seenPhases[0]).toBe('unlock');
    for (let i = 1; i < tasks.length; i += 1) {
      const prev = tasks[i - 1]!;
      const cur = tasks[i]!;
      const dp = phaseOrder.get(prev.phase)! - phaseOrder.get(cur.phase)!;
      expect(dp).toBeLessThanOrEqual(0);
      if (dp === 0) {
        const dc = catOrder.get(prev.category)! - catOrder.get(cur.category)!;
        expect(dc).toBeLessThanOrEqual(0);
        if (dc === 0) expect(prev.title.localeCompare(cur.title)).toBeLessThanOrEqual(0);
      }
    }
    expect(tasks[0]!.phase).toBe('unlock');
  });

  it('computes aggregate source labels/counts and honest Unknown totals', () => {
    const { data, index } = testEnv();
    const tasks = buildAcquisitionTasks(demoHkBuild(), data, index);
    const counts = summarizeAcquisitionSourceCounts(tasks);
    const expected = { game: 0, wiki: 0, both: 0, unknown: 0 };
    for (const task of tasks) {
      const info = acquisitionTaskSource(task);
      expect(info.label).toBe(claimsSourceLabel(task.claims));
      expect(['Game', 'Wiki', 'Game + Wiki', 'Unknown']).toContain(info.label);
      expect(info.claimCount).toBe(task.claims.length);
      expect(info.hasClaims).toBe(task.claims.length > 0);
      if (info.label === 'Game') expected.game += 1;
      else if (info.label === 'Wiki') expected.wiki += 1;
      else if (info.label === 'Game + Wiki') expected.both += 1;
      else expected.unknown += 1;
    }
    expect(counts).toEqual(expected);
    expect(counts.game + counts.wiki + counts.both + counts.unknown).toBe(tasks.length);
    expect(counts.wiki).toBeGreaterThan(0);
    expect(counts.both).toBeGreaterThan(0);
    expect(counts.game).toBeGreaterThan(0);

    const unknownTasks = tasks.filter((t) => isAcquisitionUnknownSourceTask(t));
    expect(unknownTasks.map((t) => t.id)).toEqual(['artifact-type:sword']);
    const sword = taskById(tasks, 'artifact-type:sword');
    expect(acquisitionTaskSource(sword)).toEqual({
      label: 'Unknown', tone: 'unknown', claimCount: 0, hasClaims: false,
    });
    expect(sword.where).not.toBe('Source not documented');
    const progress = summarizeAcquisitionTasks(tasks, [sword.id]);
    expect(progress).toMatchObject({ done: 1, total: tasks.length });
    expect(progress.phases.reduce((sum, p) => sum + p.total, 0)).toBe(tasks.length);
  });

  it('picks Next up as the first missing task in route order and handles all-done', () => {
    const { data, index } = testEnv();
    const tasks = buildAcquisitionTasks(demoHkBuild(), data, index);
    expect(nextAcquisitionTask(tasks, [])?.id).toBe(tasks[0]!.id);
    const twoDone = tasks.slice(0, 2).map((t) => t.id);
    expect(nextAcquisitionTask(tasks, twoDone)?.id).toBe(tasks[2]!.id);
    expect(nextAcquisitionTask(tasks, tasks.map((t) => t.id))).toBeNull();

    const sourced = tasks.find((t) => t.claims.length > 0)!;
    const lines = acquisitionTaskSourceLines(sourced, 2);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines[0]).toContain(sourced.claimViews[0]!.claim.label.replace(/\s+/g, ' ').trim());
    expect(acquisitionTaskSourceLines(taskById(tasks, 'artifact-type:sword'))).toEqual(['Blacksmith']);
  });

  it('bulk marks/clears a phase and preserves exact previous ticks for one-step Undo', () => {
    const { data, index } = testEnv();
    const tasks = buildAcquisitionTasks(demoHkBuild(), data, index);
    const storyIds = tasks.filter((t) => t.phase === 'story').map((t) => t.id);
    expect(storyIds).toContain('artifact-type:sword');
    const unrelated = tasks.find((t) => t.phase === 'campaign')!.id;
    const initial = sanitizeAcquisitionDone([unrelated])!;

    const marked = applyAcquisitionPhaseBulk(tasks, initial, 'story', true)!;
    expect(marked.done).toEqual(sanitizeAcquisitionDone([...initial, ...storyIds]));
    expect(storyIds.every((id) => marked.done.includes(id))).toBe(true);
    expect(marked.done).toContain(unrelated);
    expect(marked.undo.previous).toEqual(initial);
    expect(marked.undo.label).toBe('Marked Story opening done');
    expect(undoAcquisitionTicks(marked.undo)).toEqual(initial);
    expect(applyAcquisitionPhaseBulk(tasks, marked.done, 'story', true)).toBeNull();

    const cleared = applyAcquisitionPhaseBulk(tasks, marked.done, 'story', false)!;
    expect(cleared.done).toEqual(initial);
    expect(cleared.undo.previous).toEqual(marked.done);
    expect(cleared.undo.label).toBe('Cleared Story opening');
    expect(undoAcquisitionTicks(cleared.undo)).toEqual(marked.done);
    expect(applyAcquisitionPhaseBulk(tasks, cleared.done, 'story', false)).toBeNull();
    expect(undoAcquisitionTicks(null)).toEqual([]);
  });

  it('formats Copy remaining plaintext from the same ticks with phase/qty/source labels', () => {
    const { data, index } = testEnv();
    const tasks = buildAcquisitionTasks(demoHkBuild(), data, index);
    const first = tasks[0]!;
    const last = tasks[tasks.length - 1]!;
    const done = [first.id, last.id];
    const text = formatAcquisitionRemainingText(tasks, done, { buildName: 'Demo HK' });
    const lines = text.split('\n');
    expect(lines[0]).toBe(`Demo HK — Acquisition remaining (${tasks.length - 2}/${tasks.length} left)`);
    for (const task of tasks) {
      const line = `- ${task.title}${task.qty ? ` ${task.qty}` : ''} · ${claimsSourceLabel(task.claims)}`;
      if (done.includes(task.id)) expect(text).not.toContain(line);
      else expect(text).toContain(line);
    }
    const sword = taskById(tasks, 'artifact-type:sword');
    expect(text).toContain(`- ${sword.title} ${sword.qty} · Unknown`);
    const phasePositions = GUIDE_PHASES
      .map((p) => text.indexOf(`${p.band} · ${p.title}`))
      .filter((pos) => pos >= 0);
    expect(phasePositions.length).toBeGreaterThan(0);
    expect(phasePositions).toEqual([...phasePositions].sort((a, b) => a - b));
    expect(text).toContain('Start · Unlock & perks');

    const allDone = formatAcquisitionRemainingText(tasks, tasks.map((t) => t.id), { buildName: 'Demo HK' });
    expect(allDone).toContain(`(0/${tasks.length} left)`);
    expect(allDone).toContain('All caught up');
  });

  it('decides the copy-progress prompt and applies Reset/Keep choices (including store duplicate)', () => {
    const { data, index } = testEnv();
    const build = demoHkBuild();
    expect(acquisitionProgressCount(build)).toBe(0);
    expect(needsAcquisitionCopyPrompt(build)).toBe(false);
    const ticked = setAcquisitionDone(build, ['spell:flame-lash', 'relic:vitreous', 'spell:flame-lash', 'bad id']);
    expect(acquisitionProgressCount(ticked)).toBe(2);
    expect(needsAcquisitionCopyPrompt(ticked)).toBe(true);
    const kept = applyAcquisitionCopyChoice(ticked, 'keep');
    expect(kept).toBe(ticked);
    expect(kept.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);
    const reset = applyAcquisitionCopyChoice(ticked, 'reset');
    expect('acquisitionDone' in reset).toBe(false);
    expect(reset.name).toBe(ticked.name);
    expect(ticked.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);

    const storage = memoryStorage();
    const store = new BuildStore(
      { builds: [ticked], loadedAt: 1, needsInitialSave: false },
      data,
      index,
      storage as never,
    );
    const resetCopy = store.duplicateBuild(ticked.id, { resetAcquisitionProgress: true })!;
    expect(resetCopy.id).not.toBe(ticked.id);
    expect(resetCopy.name).toBe(`${ticked.name} (copy)`);
    expect(resetCopy.acquisitionDone).toBeUndefined();
    const keptCopy = store.duplicateBuild(ticked.id)!;
    expect(keptCopy.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);
    expect(store.getBuild(ticked.id)?.acquisitionDone).toEqual(['relic:vitreous', 'spell:flame-lash']);
  });
});

describe('itemNotes keys and sanitization', () => {
  it('accepts canonical slot/artifact/nether/gems and entity keys only', () => {
    for (const key of ['slot:1', 'artifact:6', 'nether:2', 'gems:3', 'relic:relic:amalgam', 'card:cardset:abomination', 'guild:death']) {
      expect(canonicalItemNoteKey(key)).toBe(key);
    }
    for (const key of ['slot:0', 'slot:7', 'artifact:01', 'unknown:1', 'slot:1 ', 'relic:bad key', '', 42]) {
      expect(canonicalItemNoteKey(key)).toBeNull();
    }
    expect(parseSlotNoteKey('gems:4')).toEqual({ kind: 'gems', slotIndex: 3 });
    expect(parseSlotNoteKey('relic:relic:amalgam')).toBeNull();
  });

  it('trims text, drops blanks/invalid keys, sorts keys and enforces limits', () => {
    const cleaned = sanitizeItemNotes({
      'slot:2': '  second  ', 'artifact:1': 'artifact <note>', 'bad key': 'ignored', 'gems:1': '   ',
      'relic:relic:amalgam': 'relic\tnote', 'card:cardset:angel': 5,
    });
    expect(cleaned).toEqual({ 'artifact:1': 'artifact <note>', 'relic:relic:amalgam': 'relic\tnote', 'slot:2': 'second' });
    expect(Object.keys(cleaned)).toEqual(['artifact:1', 'relic:relic:amalgam', 'slot:2']);
    expect(sanitizeItemNotes({ 'slot:1': 'x'.repeat(600) })['slot:1']).toHaveLength(500);
    expect(sanitizeItemNotes(null)).toEqual({});
    expect(sanitizeItemNotes([])).toEqual({});
  });
});

describe('itemNotes legacy compatibility and migration', () => {
  const slot = (creatureId: string | null = null): PartySlot => ({ ...createEmptySlot(3), creatureId });
  function sampleBuild(): Build {
    const b = createEmptyBuild('2026-12-27', 'Notes Test');
    b.party[0] = slot('creature:aegis-angel');
    b.party[0].notes = 'Legacy slot note';
    b.party[0].nether = { ...makeEmptyNether(), enabled: true, note: 'Legacy nether note' };
    b.relics = [{ id: 'relic_plan_0', relicId: 'relic:amalgam', bearer: 0, rank: 10 }];
    b.cardTargets = { 'cardset:abomination': 2 };
    b.guildTargets = { death: 5 };
    return b;
  }

  it('reads legacy slot/nether notes without materializing and migrates idempotently', () => {
    const legacy = sampleBuild();
    expect(legacy.itemNotes).toBeUndefined();
    expect(getItemNote(legacy, slotNoteKey('slot', 0))).toBe('Legacy slot note');
    expect(getItemNote(legacy, slotNoteKey('nether', 0))).toBe('Legacy nether note');
    const decoded = decodeBuild(encodeBuild(legacy)).build!;
    expect(decoded.itemNotes).toBeUndefined();
    expect(decoded.party[0].notes).toBe('Legacy slot note');
    expect(getItemNote(decoded, slotNoteKey('slot', 0))).toBe('Legacy slot note');
    expect(sanitizeBuildItemNotes(legacy).itemNotes).toBeUndefined();
    const migrated = normalizeBuildItemNotes(legacy);
    expect(migrated.itemNotes).toEqual({ 'nether:1': 'Legacy nether note', 'slot:1': 'Legacy slot note' });
    expect(migrated.party[0].notes).toBe('Legacy slot note');
    expect(migrated.party[0].nether.note).toBe('Legacy nether note');
    expect(normalizeBuildItemNotes(migrated)).toBe(migrated);
  });

  it('writes/mirrors/clears notes, keeps fingerprints stable and survives backups and live sanitization', () => {
    const legacy = sampleBuild();
    const withSlot = setItemNote(legacy, slotNoteKey('slot', 0), 'Updated slot note');
    expect(withSlot.itemNotes?.['slot:1']).toBe('Updated slot note');
    expect(withSlot.party[0].notes).toBe('Updated slot note');
    expect(legacy.party[0].notes).toBe('Legacy slot note');
    const withNether = setItemNote(withSlot, slotNoteKey('nether', 0), 'Updated nether');
    expect(withNether.itemNotes?.['nether:1']).toBe('Updated nether');
    expect(withNether.party[0].nether.note).toBe('Updated nether');
    const withArtifact = setItemNote(withNether, slotNoteKey('artifact', 0), 'Artifact plan');
    expect(withArtifact.itemNotes?.['artifact:1']).toBe('Artifact plan');
    expect(withArtifact.party[0].notes).toBe('Updated slot note');
    const cleared = setItemNote(withArtifact, slotNoteKey('slot', 0), '   ');
    expect(cleared.itemNotes?.['slot:1']).toBeUndefined();
    expect(cleared.party[0].notes).toBe('');
    expect(getItemNote(cleared, slotNoteKey('slot', 0))).toBe('');

    const migrated = normalizeBuildItemNotes(legacy);
    expect(buildFingerprint(migrated)).toBe(buildFingerprint(legacy));
    expect(buildSubmissionHash(migrated)).toBe(buildSubmissionHash(legacy));
    const canonical = canonicalizeBuildForSubmission({
      ...migrated,
      itemNotes: {
        ...migrated.itemNotes,
        'artifact:1': 'Artifact note', 'gems:1': 'Gems note', 'relic:relic:amalgam': 'Relic note',
        'card:cardset:abomination': 'Card note', 'guild:death': 'Guild note',
      },
    });
    expect(canonical.itemNotes).toEqual({
      'artifact:1': 'Artifact note', 'card:cardset:abomination': 'Card note', 'gems:1': 'Gems note',
      'guild:death': 'Guild note', 'relic:relic:amalgam': 'Relic note',
    });
    expect(canonicalizeBuildForSubmission(legacy).itemNotes).toBeUndefined();
    const noted = { ...legacy, itemNotes: { 'artifact:1': 'Changed' } };
    expect(buildFingerprint(noted)).not.toBe(buildFingerprint(legacy));
    expect(buildSubmissionHash(noted)).not.toBe(buildSubmissionHash(legacy));
    expect(buildFingerprint({ ...legacy, itemNotes: { 'gems:1': 'Gem note' } })).not.toBe(buildFingerprint(noted));

    const live = sanitizeLiveBuild(
      { ...legacy, itemNotes: { 'artifact:1': 'Live artifact note', 'slot:1': 'Live slot note' } },
      { id: 'sub_test', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: { title: '', credit: '', era: '', summary: '', strategy: '' } },
      'slug', 'Build', '2026-12-27T00:00:00Z',
    );
    expect(live.itemNotes?.['artifact:1']).toBe('Live artifact note');
    expect(getItemNote(live, slotNoteKey('nether', 0))).toBe('Legacy nether note');
    expect(live.party[0].notes).toBe('Live slot note');

    const [stored] = migrateStoredBuilds([legacy]);
    expect(stored.itemNotes?.['slot:1']).toBe('Legacy slot note');
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const exported = exportBackup(storage, [{ ...sampleBuild(), itemNotes: { 'artifact:1': 'Kept' } }], { now: new Date('2026-12-27T00:00:00Z') });
    const validated = validateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.backup.builds?.[0].itemNotes?.['artifact:1']).toBe('Kept');
      expect(validated.backup.builds?.[0].itemNotes?.['slot:1']).toBe('Legacy slot note');
    }
    const badResult = validateBackup(JSON.stringify({ ...exported, builds: [{ ...sampleBuild(), itemNotes: { 'bad key': 'x' } }] }));
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) expect(badResult.error).toMatch(/invalid item note/i);
  });
});

describe('note collection for Submit / Playbook', () => {
  function notedBuild(): Build {
    const b = createEmptyBuild('2026-12-27', 'Notes Test');
    b.party[0] = { ...createEmptySlot(3), creatureId: 'creature:aegis-angel' };
    b.party[0].notes = 'Legacy slot note';
    b.party[0].nether = { ...makeEmptyNether(), enabled: true, note: 'Legacy nether note' };
    b.party[0].artifact = { typeId: 'shield', tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
    b.party[0].gems[0] = { spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] };
    b.relics = [{ id: 'relic_plan_0', relicId: 'relic:amalgam', bearer: 0, rank: 10 }];
    b.cardTargets = { 'cardset:abomination': 2 };
    b.guildTargets = { death: 5 };
    return setItemNote(setItemNote(b, slotNoteKey('artifact', 0), 'Artifact note'), slotNoteKey('gems', 0), 'Gem note');
  }

  it('preserves notes through share codes and collects active fields with labels', () => {
    const b = setItemNote(notedBuild(), relicNoteKey('relic:amalgam'), 'Relic note');
    const decoded = decodeBuild(encodeBuild(b)).build!;
    expect(decoded.itemNotes?.['artifact:1']).toBe('Artifact note');
    expect(decoded.itemNotes?.['relic:relic:amalgam']).toBe('Relic note');
    expect(decoded.party[0].notes).toBe('Legacy slot note');
    expect(decoded.party[0].nether.note).toBe('Legacy nether note');
    const fields = collectBuildNoteFields(notedBuild());
    const byKey = new Map(fields.map((f) => [f.key, f]));
    expect(byKey.get('slot:1')).toMatchObject({ value: 'Legacy slot note', label: 'Slot 01 note' });
    expect(byKey.get('artifact:1')?.value).toBe('Artifact note');
    expect(byKey.get('nether:1')?.value).toBe('Legacy nether note');
    expect(byKey.get('gems:1')?.value).toBe('Gem note');
    expect(byKey.get('relic:relic:amalgam')?.label).toContain('Relic —');
    expect(byKey.get('card:cardset:abomination')?.label).toContain('Cards —');
    expect(byKey.get('guild:death')?.label).toContain('Guild —');
    expect(byKey.has('slot:2')).toBe(false);
    expect(itemNoteCount(notedBuild())).toBeGreaterThan(0);
  });

  it('collects every note text and canonicalizes publish notes to entity keys', () => {
    const b = notedBuild();
    b.notes = 'Build strategy';
    const next = setItemNote(b, relicNoteKey('relic:amalgam'), 'Relic text');
    const texts = collectBuildNoteTexts(next).map((t) => t.text);
    for (const text of ['Build strategy', 'Legacy slot note', 'Legacy nether note', 'Relic text']) {
      expect(texts).toContain(text);
    }
    const normalized = normalizeBuildItemNotes({ ...b, itemNotes: { 'nether:1': 'Legacy nether note', 'slot:1': 'Legacy slot note' } });
    const withEntity = {
      ...normalized,
      itemNotes: {
        ...normalized.itemNotes,
        [cardNoteKey('cardset:abomination')]: 'Card note',
        [guildNoteKey('death')]: 'Guild note',
        [relicNoteKey('relic:amalgam')]: 'Relic note',
      },
    };
    expect(canonicalItemNotesForPublish(withEntity)).toEqual({
      'card:cardset:abomination': 'Card note', 'guild:death': 'Guild note', 'relic:relic:amalgam': 'Relic note',
    });
  });
});
