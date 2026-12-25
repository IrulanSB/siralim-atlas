import { describe, expect, it } from 'vitest';
import type { Build } from '../../lib/types';
import { createEmptyBuild } from '../../lib/build';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { buildAcquisitionChecklist, summarizeAcquisitionProgress } from './acquisitionModel';
import {
  ACQUISITION_PROGRESS_VERSION,
  acquisitionFingerprint,
  acquisitionProgressKey,
  loadAcquisitionProgress,
  readAcquisitionProgressRecord,
  resetAcquisitionProgress,
  subscribeAcquisitionProgress,
  toggleAcquisitionKey,
  toggleAcquisitionProgress,
  writeAcquisitionProgress,
  type PlaybookProgressValidity,
  type StorageLike,
} from './acquisitionStore';

function fakeStorage(): StorageLike & { dump: () => Map<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    dump: () => map,
  };
}

function realBuild(): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'Store test build');
  build.id = 'demo_store_hk';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].fusionId = 'creature:asura-heartripper';
  build.party[0].artifact.typeId = 'sword';
  build.party[0].artifact.tier = 50;
  build.party[0].artifact.extraUpgrade = true;
  build.party[0].artifact.statSlots = ['artmod:attack', 'artmod:attack', 'artmod:attack'];
  build.party[0].artifact.trickSlots = ['artmod:attackdamage', 'artmod:criticalchance'];
  build.party[0].artifact.spellSlotId = 'spell:flame-lash';
  build.party[0].artifactTraitId = 'trait:sword-dance';
  build.party[0].gems = [
    { spellId: 'spell:flame-lash', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
  ];
  build.party[1].creatureId = 'creature:asura-gutslasher';
  build.party[1].fusionId = 'creature:asura-blooddrinker';
  build.party[1].artifact.typeId = 'sword';
  build.party[1].artifact.tier = 50;
  build.party[1].artifact.spellSlotId = 'spell:devastation';
  build.relics = [{ id: 'r1', relicId: 'relic:vitreous', bearer: 0, rank: 100 }];
  build.anointments = ['perk:gladiator:frenzy'];
  build.cardTargets = { 'cardset:asura': 3 };
  build.guildTargets = { chaos: 50 };
  return build;
}

function validityOf(checklist: ReturnType<typeof buildAcquisitionChecklist>): PlaybookProgressValidity {
  return { steps: checklist.stepKeys, shop: checklist.shopKeys, legacyStepMap: checklist.legacyStepMap };
}

describe('acquisition checklist persistence', () => {
  it('starts empty, reports zero progress, and writes nothing until a tick is made', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(realBuild(), testData, testIndex);
    const loaded = loadAcquisitionProgress('demo_store_hk', validityOf(checklist), checklist.contentHash, storage);
    expect(loaded.progress).toEqual({ steps: [], shop: [] });
    expect(loaded.changed).toBe(false);
    expect(loaded.contentChanged).toBe(false);
    expect(storage.dump().size).toBe(0);
    expect(summarizeAcquisitionProgress(checklist, loaded.progress)).toMatchObject({ done: 0, pct: 0 });
  });

  it('persists toggled steps and shopping items per build with version, fingerprint and timestamp', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(realBuild(), testData, testIndex);
    const validity = validityOf(checklist);
    const stepKey = checklist.route[0].steps[0].key;
    const shopKey = checklist.shopItems[0].key;

    let progress = toggleAcquisitionProgress('demo_store_hk', 'steps', stepKey, validity, checklist.contentHash, storage);
    expect(progress).toEqual({ steps: [stepKey], shop: [] });
    expect(storage.getItem(acquisitionProgressKey('demo_store_hk'))).toBeTruthy();
    expect(storage.getItem(acquisitionProgressKey('demo_store_hk'))).not.toBe(storage.getItem('atlas.playbook.progress.demo_store_hk.v1'));

    progress = toggleAcquisitionProgress('demo_store_hk', 'shop', shopKey, validity, checklist.contentHash, storage);
    expect(progress).toEqual({ steps: [stepKey], shop: [shopKey] });
    expect(summarizeAcquisitionProgress(checklist, progress)).toMatchObject({ stepsDone: 1, shopDone: 1, done: 2 });

    const record = readAcquisitionProgressRecord('demo_store_hk', storage)!;
    expect(record.version).toBe(ACQUISITION_PROGRESS_VERSION);
    expect(record.contentHash).toBe(checklist.contentHash);
    expect(Number.isNaN(Date.parse(record.updatedAt))).toBe(false);
    expect(record.progress).toEqual({ steps: [stepKey], shop: [shopKey] });

    // A fresh read (e.g. reopening the panel) restores both ticks and the count.
    const reloaded = loadAcquisitionProgress('demo_store_hk', validity, checklist.contentHash, storage);
    expect(reloaded.progress).toEqual({ steps: [stepKey], shop: [shopKey] });
    expect(summarizeAcquisitionProgress(checklist, reloaded.progress)).toMatchObject({ done: 2, total: checklist.grossTotals.total });

    // Toggling the same key again unchecks it.
    const untoggled = toggleAcquisitionProgress('demo_store_hk', 'steps', stepKey, validity, checklist.contentHash, storage);
    expect(untoggled.steps).toEqual([]);
    expect(untoggled.shop).toEqual([shopKey]);

    // Progress is scoped to the build id.
    const otherBuild = loadAcquisitionProgress('another_build', validity, checklist.contentHash, storage);
    expect(otherBuild.progress).toEqual({ steps: [], shop: [] });
  });

  it('resets the checklist and clears stored progress', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(realBuild(), testData, testIndex);
    const validity = validityOf(checklist);
    toggleAcquisitionProgress('demo_store_hk', 'steps', checklist.route[0].steps[0].key, validity, checklist.contentHash, storage);
    toggleAcquisitionProgress('demo_store_hk', 'shop', checklist.shopItems[0].key, validity, checklist.contentHash, storage);
    expect(storage.getItem(acquisitionProgressKey('demo_store_hk'))).toBeTruthy();

    resetAcquisitionProgress('demo_store_hk', storage);
    expect(storage.getItem(acquisitionProgressKey('demo_store_hk'))).toBeNull();
    const reloaded = loadAcquisitionProgress('demo_store_hk', validity, checklist.contentHash, storage);
    expect(reloaded.progress).toEqual({ steps: [], shop: [] });
    expect(summarizeAcquisitionProgress(checklist, reloaded.progress).done).toBe(0);
  });

  it('prunes stale keys, migrates legacy step ids and refreshes the content fingerprint on load', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(realBuild(), testData, testIndex);
    const validity = validityOf(checklist);
    const keepStep = checklist.stepKeys[0];
    const keepShop = checklist.shopKeys[0];
    const legacySource = Object.entries(checklist.legacyStepMap).find(([, target]) => target !== keepStep)!;
    expect(legacySource).toBeTruthy();
    const legacyId = legacySource[0];
    const legacyTarget = legacySource[1];

    // Simulate an older save with legacy ids, stale keys, no fingerprint and a bare payload shape.
    storage.setItem(acquisitionProgressKey('demo_store_hk'), JSON.stringify({
      steps: [legacyId, keepStep, 'step:stale:creature:removed', keepStep],
      shop: [keepShop, 'stale-shop-key'],
    }));
    const loaded = loadAcquisitionProgress('demo_store_hk', validity, checklist.contentHash, storage);
    expect(loaded.progress.steps).toEqual([legacyTarget, keepStep].filter((v, i, a) => a.indexOf(v) === i));
    expect(loaded.progress.shop).toEqual([keepShop]);
    expect(loaded.migrated).toBe(1);
    expect(loaded.removed).toBeGreaterThanOrEqual(2);
    expect(loaded.changed).toBe(true);
    expect(loaded.contentChanged).toBe(true);

    const record = readAcquisitionProgressRecord('demo_store_hk', storage)!;
    expect(record.contentHash).toBe(checklist.contentHash);
    expect(record.version).toBe(ACQUISITION_PROGRESS_VERSION);
    expect(record.progress.steps).toEqual(loaded.progress.steps);
    expect(record.progress.shop).toEqual([keepShop]);

    // A second load is clean and does not rewrite anything.
    const again = loadAcquisitionProgress('demo_store_hk', validity, checklist.contentHash, storage);
    expect(again.changed).toBe(false);
    expect(again.removed).toBe(0);
    expect(again.contentChanged).toBe(false);
    expect(again.progress).toEqual(loaded.progress);
  });

  it('keeps ticks for surviving pieces when the build is edited and drops ticks for removed pieces', () => {
    const storage = fakeStorage();
    const build = realBuild();
    const before = buildAcquisitionChecklist(build, testData, testIndex);
    const beforeValidity = validityOf(before);
    const specStep = before.steps.find((s) => s.kind === 'spec')!.key;
    const removedCreatureStep = before.steps.find((s) => s.kind === 'creature' && s.title.includes('Asura Gutslasher'))!.key;
    toggleAcquisitionProgress(build.id, 'steps', specStep, beforeValidity, before.contentHash, storage);
    toggleAcquisitionProgress(build.id, 'steps', removedCreatureStep, beforeValidity, before.contentHash, storage);
    expect(summarizeAcquisitionProgress(before, loadAcquisitionProgress(build.id, beforeValidity, before.contentHash, storage).progress).stepsDone).toBe(2);

    const edited: Build = { ...JSON.parse(JSON.stringify(build)), party: build.party.map((s) => ({ ...s })) };
    edited.party[1].creatureId = null;
    edited.party[1].fusionId = null;
    const after = buildAcquisitionChecklist(edited, testData, testIndex);
    expect(after.contentHash).not.toBe(before.contentHash);
    expect(after.stepKeys).not.toContain(removedCreatureStep);
    expect(after.stepKeys).toContain(specStep);

    const loaded = loadAcquisitionProgress(build.id, validityOf(after), after.contentHash, storage);
    expect(loaded.progress.steps).toEqual([specStep]);
    expect(loaded.removed).toBe(1);
    expect(loaded.contentChanged).toBe(true);
    expect(summarizeAcquisitionProgress(after, loaded.progress).stepsDone).toBe(1);
    expect(readAcquisitionProgressRecord(build.id, storage)!.contentHash).toBe(after.contentHash);
  });

  it('tolerates malformed storage and unavailable storage without throwing', () => {
    const storage = fakeStorage();
    storage.setItem(acquisitionProgressKey('broken'), '{not valid json');
    const loaded = loadAcquisitionProgress('broken', { steps: ['a'], shop: [] }, 'hash', storage);
    expect(loaded.progress).toEqual({ steps: [], shop: [] });
    expect(toggleAcquisitionProgress('broken', 'steps', 'a', { steps: ['a'], shop: [] }, 'hash', storage).steps).toEqual(['a']);

    expect(() => writeAcquisitionProgress('mem', { steps: ['a'], shop: [] }, 'hash', null)).not.toThrow();
    expect(() => resetAcquisitionProgress('mem', null)).not.toThrow();
    expect(loadAcquisitionProgress('mem', { steps: ['a'], shop: [] }, 'hash', null).progress).toEqual({ steps: [], shop: [] });
    expect(toggleAcquisitionProgress('mem', 'steps', 'a', { steps: ['a'], shop: [] }, 'hash', null).steps).toEqual(['a']);
  });

  it('delta-toggles keys immutably and builds distinct versioned storage keys', () => {
    const start = { steps: ['a'], shop: [] };
    const added = toggleAcquisitionKey(start, 'steps', 'b');
    expect(added).toEqual({ steps: ['a', 'b'], shop: [] });
    expect(start).toEqual({ steps: ['a'], shop: [] });
    expect(toggleAcquisitionKey(added, 'steps', 'a')).toEqual({ steps: ['b'], shop: [] });
    expect(toggleAcquisitionKey(added, 'shop', 'x')).toEqual({ steps: ['a', 'b'], shop: ['x'] });
    expect(toggleAcquisitionKey(added, 'steps', '')).toBe(added);

    expect(acquisitionProgressKey('demo_hk_end')).toBe('atlas.acquisition.progress.demo_hk_end.v1');
    expect(acquisitionProgressKey('build with/slash')).toBe('atlas.acquisition.progress.build%20with%2Fslash.v1');
    expect(acquisitionProgressKey('demo_hk_end')).not.toBe(acquisitionProgressKey('demo_anim_end'));
  });

  it('notifies same-tab subscribers on write, toggle and reset, and stops after unsubscribe', () => {
    const storage = fakeStorage();
    const seen: string[] = [];
    const unsubscribe = subscribeAcquisitionProgress((id) => seen.push(id));
    try {
      writeAcquisitionProgress('build_a', { steps: ['x'], shop: [] }, 'hash', storage);
      toggleAcquisitionProgress('build_b', 'shop', 'y', { steps: [], shop: ['y'] }, 'hash', storage);
      resetAcquisitionProgress('build_a', storage);
      expect(seen).toEqual(['build_a', 'build_b', 'build_a']);
    } finally {
      unsubscribe();
    }
    seen.length = 0;
    writeAcquisitionProgress('build_c', { steps: [], shop: [] }, 'hash', storage);
    expect(seen).toEqual([]);
  });

  it('fingerprints real build content deterministically and changes when content changes', () => {
    const build = realBuild();
    const first = acquisitionFingerprint(build, testData.meta.snapshot);
    const second = acquisitionFingerprint(build, testData.meta.snapshot);
    expect(first).toBe(second);
    expect(first).toMatch(new RegExp(`^v${ACQUISITION_PROGRESS_VERSION}-`));
    const edited = { ...build, party: build.party.map((s) => ({ ...s })) };
    edited.party[0].creatureId = null;
    expect(acquisitionFingerprint(edited, testData.meta.snapshot)).not.toBe(first);
  });
});
