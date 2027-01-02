import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Build, SourceClaim } from '../../lib/types';
import { createEmptyBuild, specPerks } from '../../lib/build';
import { buildAcquisitionGuide } from '../../lib/guide';
import { claimsSourceLabel, sourceLabel } from '../../lib/sourceLabels';
import {
  buildAcquisitionTasks, setAcquisitionDone, summarizeAcquisitionSourceCounts,
} from '../../lib/acquisition';
import { AcquisitionButton, AcquisitionPanel, AcquisitionWorkspace } from './index';
import { AcquisitionPanel as PanelForUi } from './AcquisitionButton';
import { AcquisitionCopyDialog, buildForCopy } from './copyPrompt';
import { buildGuideKeyIndex } from '../playbook/playbookModel';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { TeamWorkspace } from '../workbench/TeamWorkspace';
import type { TeamWorkspaceProps } from '../workbench/TeamWorkspace';
import type { SlotTools } from '../workbench/SlotMore';
import {
  ACQUISITION_PROGRESS_VERSION, acquisitionFingerprint, acquisitionProgressKey, loadAcquisitionProgress,
  readAcquisitionProgressRecord, resetAcquisitionProgress, subscribeAcquisitionProgress, toggleAcquisitionKey,
  toggleAcquisitionProgress, writeAcquisitionProgress, type PlaybookProgressValidity, type StorageLike,
} from './acquisitionStore';
import {
  ACQUISITION_UI_VERSION, acquisitionUiKey, defaultAcquisitionUiState, filterAcquisitionTasks,
  normalizeAcquisitionUiState, readAcquisitionUiState, writeAcquisitionUiState,
  type AcquisitionUiState, type AcquisitionUiStorage,
} from './acquisitionUi';
import { acquisitionRouteIdForTask, sortAcquisitionTasks } from '../../lib/acquisitionRoutes';
import {
  buildAcquisitionChecklist, summarizeAcquisitionProgress, summarizeClaimSources, toAcquisitionClaimViews,
} from './acquisitionModel';

function fakeStorage(): StorageLike & { dump: () => Map<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    dump: () => map,
  };
}

/** Rich real-data fixture modeled on the repo's demo_hk_end seed (Hell Knight endgame squad). */
function demoHkBuild(): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'Demo Hell Knight');
  build.id = 'demo_hk_end_test';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].fusionId = 'creature:asura-heartripper';
  build.party[0].artifact = {
    typeId: 'sword', tier: 50, extraUpgrade: true,
    statSlots: ['artmod:attack', 'artmod:attack', 'artmod:attack'],
    trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'],
    spellSlotId: 'spell:flame-lash',
  };
  build.party[0].artifactTraitId = 'trait:sword-dance';
  build.party[0].nether = {
    enabled: true, rarity: 375,
    traitIds: ['trait:frenzy', 'trait:twin-souls', null],
    spellIds: ['spell:flame-lash', null, null],
    extraGemSlots: 1, note: '',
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
    typeId: 'sword', tier: 50, extraUpgrade: true,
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
  const perks = specPerks(build, testData).filter((p) => !p.ascension).slice(0, 2);
  build.perkRanks = Object.fromEntries(perks.map((p, i) => [p.id, i + 1]));
  build.perkOrder = perks.map((p) => p.id);
  build.anointments = ['perk:gladiator:frenzy'];
  build.relics = [{ id: 'relic-slot-1', relicId: 'relic:vitreous', bearer: 0, rank: 100 }];
  build.cardTargets = { 'cardset:asura': 3 };
  build.guildTargets = { chaos: 50 };
  return build;
}

function validityOf(checklist: ReturnType<typeof buildAcquisitionChecklist>): PlaybookProgressValidity {
  return { steps: checklist.stepKeys, shop: checklist.shopKeys, legacyStepMap: checklist.legacyStepMap };
}

function emptyTools(): SlotTools {
  const noop = () => {};
  return {
    clipboard: { slot: false, gear: false }, clipboardLabel: null, copySlot: noop, pasteSlot: noop, duplicateSlot: noop,
    moveSlot: noop, swapSlots: noop, clearSlot: noop, copyGear: noop, pasteGear: noop, copyGearToSlot: noop,
    swapGear: noop, clearGear: noop, applyArtifactToEmpty: noop, resetGems: noop, duplicateGem: noop, resetGem: noop,
    removeGem: noop,
  };
}

function teamProps(build: Build, overrides: Partial<TeamWorkspaceProps> = {}): TeamWorkspaceProps {
  return {
    build, data: testData, index: testIndex, issues: [], onUpdate: () => {}, onOpenPicker: () => {},
    onOpenChecks: () => {}, patchSlot: () => {}, tools: emptyTools(), activeSlot: 0, ...overrides,
  };
}

function smallUiBuild(): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'UI build');
  build.id = 'acq_ui_build';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].artifact = {
    typeId: 'sword', tier: 15, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
  };
  build.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
  build.relics = [{ id: 'r1', relicId: 'relic:vitreous', bearer: 0, rank: 10 }];
  return build;
}

describe('acquisition checklist model', () => {
  it('mirrors the Playbook guide and counts only valid, deduped progress keys', () => {
    const build = demoHkBuild();
    const guide = buildAcquisitionGuide(build, testData, testIndex);
    const keyIndex = buildGuideKeyIndex(guide);
    const checklist = buildAcquisitionChecklist(build, testData, testIndex);

    expect(checklist).toMatchObject({
      empty: false, buildId: 'demo_hk_end_test', snapshot: testData.meta.snapshot, specName: 'Hell Knight',
    });
    expect(checklist.guide).toBeTruthy();
    const guideSteps = guide.phases.flatMap((p) => p.steps);
    expect(checklist.steps).toHaveLength(guideSteps.length);
    expect(checklist.route.map((p) => p.meta.id)).toEqual(guide.phases.map((p) => p.meta.id));
    expect(checklist.steps.map((s) => s.number)).toEqual(guideSteps.map((_, i) => i + 1));
    for (let i = 0; i < guideSteps.length; i += 1) {
      const gs = guideSteps[i];
      const vs = checklist.steps[i];
      expect(vs.key).toBe(keyIndex.steps[i].key);
      expect(vs).toMatchObject({
        phase: gs.phase, kind: gs.kind, title: gs.title, where: gs.where, cost: gs.cost, gate: gs.gate,
        bullets: gs.bullets ?? [], items: gs.items ?? [], claims: gs.claims,
      });
    }
    expect(checklist.stepKeys).toEqual([...keyIndex.validStepKeys]);
    const guideShopItems = guide.shopping.flatMap((g) => g.items);
    expect(checklist.shopItems).toHaveLength(guideShopItems.length);
    expect(checklist.shopping.map((g) => g.category)).toEqual(guide.shopping.map((g) => g.category));
    expect(checklist.shopKeys).toEqual([...keyIndex.validShopKeys]);
    expect(checklist.shopItems.map((i) => i.key)).toEqual([...keyIndex.validShopKeys]);
    for (let i = 0; i < guideShopItems.length; i += 1) {
      const gi = guideShopItems[i];
      const vi = checklist.shopItems[i];
      expect(vi.name).toBe(gi.name);
      expect(vi.qty).toBe(gi.qty);
      expect(vi.where).toBe(gi.where);
      expect(vi.cost).toBe(gi.cost);
      expect(vi.note).toBe(gi.note);
      expect(vi.claims).toEqual(gi.claims);
    }
    expect(checklist.grossTotals).toEqual({
      steps: guideSteps.length, shop: guideShopItems.length, total: guideSteps.length + guideShopItems.length,
    });

    const stepKinds = new Set(checklist.steps.map((s) => s.kind));
    for (const kind of ['spec', 'perk', 'creature', 'fusion', 'artifact-craft', 'artifact-tier', 'gem', 'gem-prop', 'nether', 'relic', 'card', 'guild', 'anointment']) {
      expect(stepKinds.has(kind as never), kind).toBe(true);
    }
    const shopCats = checklist.shopping.map((g) => g.category);
    for (const category of ['Unlock', 'Creatures', 'Traits & materials', 'Artifacts', 'Spell Gems', 'Relics', 'Cards', 'Guild', 'Perks & Anointments']) {
      expect(shopCats, category).toContain(category);
    }
    expect(checklist.steps.find((s) => s.kind === 'creature' && s.title.includes('Asura Bonebreaker'))?.number).toBeGreaterThan(0);
    expect(checklist.steps.find((s) => s.kind === 'fusion')?.title).toContain('Fuse Asura Bonebreaker + Asura Heartripper');
    expect(checklist.shopItems.find((i) => i.name === 'Asura Heartripper')?.qty).toBe('×1');

    let labelled = 0;
    for (const step of checklist.steps) {
      for (const chip of step.sourceSummary) {
        expect(['Game', 'Wiki', 'Game + Wiki', 'Unknown']).toContain(chip.label);
        expect(chip.count).toBeGreaterThan(0);
        labelled += chip.count;
      }
      for (const view of step.claimViews) {
        expect(view.label).toBe(sourceLabel(view.claim.evidence && view.claim.evidence !== 'none' ? view.claim.evidence : view.claim.confidence));
        if (view.url) expect(view.url).toMatch(/^https:\/\//);
      }
    }
    expect(labelled).toBeGreaterThan(0);
    const creatureStep = checklist.steps.find((s) => s.kind === 'creature' && s.title.includes('Asura Bonebreaker'))!;
    expect(creatureStep.claimViews.length).toBeGreaterThan(0);
    expect(creatureStep.sourceSummary.length).toBeGreaterThan(0);

    const firstPhase = checklist.route[0];
    expect(firstPhase.steps.length).toBeGreaterThan(1);
    const stepA = firstPhase.steps[0].key;
    const stepB = firstPhase.steps[1].key;
    const otherPhaseStep = checklist.route.find((p) => p.meta.id !== firstPhase.meta.id)!.steps[0].key;
    const shopA = checklist.shopItems[0].key;
    const summary = summarizeAcquisitionProgress(checklist, {
      steps: [stepA, stepA, stepB, otherPhaseStep, 'stale-step-key'], shop: [shopA, 'stale-shop-key'],
    });
    expect(summary.stepsTotal).toBe(checklist.steps.length);
    expect(summary.shopTotal).toBe(checklist.shopItems.length);
    expect(summary).toMatchObject({ stepsDone: 3, shopDone: 1, done: 4, total: checklist.steps.length + checklist.shopItems.length });
    expect(summary.pct).toBe(Math.round((4 / summary.total) * 100));
    const firstSummary = summary.phases.find((p) => p.phaseId === firstPhase.meta.id)!;
    expect(firstSummary).toMatchObject({ total: firstPhase.steps.length, done: 2, pct: Math.round((2 / firstPhase.steps.length) * 100) });
    expect(firstSummary.keys).toContain(stepA);
    expect(summary.phases.reduce((sum, p) => sum + p.done, 0)).toBe(summary.stepsDone);
  });

  it('yields an honest empty checklist and ignores unknown progress keys', () => {
    const empty = buildAcquisitionChecklist(createEmptyBuild(testData.meta.snapshot, 'Empty'), testData, testIndex);
    expect(empty).toMatchObject({ empty: true, route: [], shopping: [], steps: [], shopItems: [], stepKeys: [], shopKeys: [] });
    expect(empty.grossTotals).toEqual({ steps: 0, shop: 0, total: 0 });
    const summary = summarizeAcquisitionProgress(empty, { steps: ['bogus'], shop: ['bogus'] });
    expect(summary).toMatchObject({ done: 0, total: 0, pct: 0, stepsDone: 0, stepsTotal: 0, shopDone: 0, shopTotal: 0 });
  });

  it('hashes build content deterministically while ignoring ids and timestamps', () => {
    const build = demoHkBuild();
    const base = buildAcquisitionChecklist(build, testData, testIndex);
    const clone: Build = { ...JSON.parse(JSON.stringify(build)), id: 'other-id', updatedAt: '2030-01-01T00:00:00.000Z' };
    expect(buildAcquisitionChecklist(clone, testData, testIndex).contentHash).toBe(base.contentHash);
    const changed: Build = { ...clone, party: clone.party.map((s) => ({ ...s })) };
    changed.party[0].creatureId = null;
    const after = buildAcquisitionChecklist(changed, testData, testIndex);
    expect(after.contentHash).not.toBe(base.contentHash);
    expect(after.steps.length).toBeLessThan(base.steps.length);
    const fp = acquisitionFingerprint(build, testData.meta.snapshot);
    expect(fp).toBe(acquisitionFingerprint(demoHkBuild(), testData.meta.snapshot));
    expect(fp).toMatch(new RegExp(`^v${ACQUISITION_PROGRESS_VERSION}-`));
    expect(acquisitionFingerprint(changed, testData.meta.snapshot)).not.toBe(fp);
  });

  it('summarizes source labels and sanitizes claim evidence links', () => {
    const claims: SourceClaim[] = [
      { kind: 'realm', label: 'Wild encounter', evidence: 'game+wiki', confidence: 'verified' },
      { kind: 'realm', label: 'Wild encounter 2', evidence: 'game+wiki', confidence: 'verified' },
      { kind: 'realm', label: 'Wild encounter 3', evidence: 'wiki', confidence: 'community' },
      { kind: 'realm', label: 'Wild encounter 4', evidence: 'game', confidence: 'verified' },
      { kind: 'realm', label: 'Unknown spot', evidence: 'none', confidence: 'unknown' },
    ];
    expect(summarizeClaimSources(claims)).toEqual([
      { label: 'Game + Wiki', tone: 'both', count: 2 },
      { label: 'Wiki', tone: 'wiki', count: 1 },
      { label: 'Game', tone: 'game', count: 1 },
      { label: 'Unknown', tone: 'unknown', count: 1 },
    ]);
    const views = toAcquisitionClaimViews([
      { kind: 'realm', label: 'A', evidence: 'wiki', confidence: 'community', evidenceUrl: 'https://example.test/a' },
      { kind: 'realm', label: 'B', evidence: 'wiki', confidence: 'community', evidenceUrl: 'javascript:alert(1)' },
      { kind: 'realm', label: 'C', evidence: 'wiki', confidence: 'community' },
    ], [{ label: 'Siralim Wiki — A', url: 'https://example.test/a' }]);
    expect(views[0]).toMatchObject({ url: 'https://example.test/a', linkLabel: 'Siralim Wiki — A' });
    expect(views[1].url).toBeUndefined();
    expect(views[2].url).toBeUndefined();
  });
});

describe('acquisition checklist persistence', () => {
  it('persists toggled steps and shopping per build, isolates builds, notifies subscribers and resets', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(demoHkBuild(), testData, testIndex);
    const validity = validityOf(checklist);
    const stepKey = checklist.route[0].steps[0].key;
    const shopKey = checklist.shopItems[0].key;

    const seen: string[] = [];
    const unsubscribe = subscribeAcquisitionProgress((id) => seen.push(id));
    try {
      const fresh = loadAcquisitionProgress('demo_hk_end_test', validity, checklist.contentHash, storage);
      expect(fresh).toMatchObject({ progress: { steps: [], shop: [] }, changed: false, contentChanged: false });
      expect(storage.dump().size).toBe(0);

      let progress = toggleAcquisitionProgress('demo_hk_end_test', 'steps', stepKey, validity, checklist.contentHash, storage);
      expect(progress).toEqual({ steps: [stepKey], shop: [] });
      expect(storage.getItem(acquisitionProgressKey('demo_hk_end_test'))).toBeTruthy();
      expect(storage.getItem(acquisitionProgressKey('demo_hk_end_test'))).not.toBe(storage.getItem('atlas.playbook.progress.demo_hk_end_test.v1'));

      progress = toggleAcquisitionProgress('demo_hk_end_test', 'shop', shopKey, validity, checklist.contentHash, storage);
      expect(progress).toEqual({ steps: [stepKey], shop: [shopKey] });
      const record = readAcquisitionProgressRecord('demo_hk_end_test', storage)!;
      expect(record).toMatchObject({ version: ACQUISITION_PROGRESS_VERSION, contentHash: checklist.contentHash, progress });
      expect(Number.isNaN(Date.parse(record.updatedAt))).toBe(false);
      const reloaded = loadAcquisitionProgress('demo_hk_end_test', validity, checklist.contentHash, storage);
      expect(reloaded.progress).toEqual({ steps: [stepKey], shop: [shopKey] });
      expect(summarizeAcquisitionProgress(checklist, reloaded.progress)).toMatchObject({ done: 2, total: checklist.grossTotals.total });

      const untoggled = toggleAcquisitionProgress('demo_hk_end_test', 'steps', stepKey, validity, checklist.contentHash, storage);
      expect(untoggled).toEqual({ steps: [], shop: [shopKey] });
      expect(loadAcquisitionProgress('another_build', validity, checklist.contentHash, storage).progress).toEqual({ steps: [], shop: [] });

      resetAcquisitionProgress('demo_hk_end_test', storage);
      expect(storage.getItem(acquisitionProgressKey('demo_hk_end_test'))).toBeNull();
      const afterReset = loadAcquisitionProgress('demo_hk_end_test', validity, checklist.contentHash, storage);
      expect(afterReset.progress).toEqual({ steps: [], shop: [] });
      expect(summarizeAcquisitionProgress(checklist, afterReset.progress).done).toBe(0);
      expect(seen).toEqual(['demo_hk_end_test', 'demo_hk_end_test', 'demo_hk_end_test', 'demo_hk_end_test']);
    } finally {
      unsubscribe();
    }
    seen.length = 0;
    writeAcquisitionProgress('build_c', { steps: [], shop: [] }, 'hash', storage);
    expect(seen).toEqual([]);
  });

  it('prunes stale keys, migrates legacy step ids and refreshes the fingerprint on load', () => {
    const storage = fakeStorage();
    const checklist = buildAcquisitionChecklist(demoHkBuild(), testData, testIndex);
    const validity = validityOf(checklist);
    const keepStep = checklist.stepKeys[0];
    const keepShop = checklist.shopKeys[0];
    const legacySource = Object.entries(checklist.legacyStepMap).find(([, target]) => target !== keepStep)!;
    expect(legacySource).toBeTruthy();
    const [legacyId, legacyTarget] = legacySource;

    storage.setItem(acquisitionProgressKey('demo_hk_end_test'), JSON.stringify({
      steps: [legacyId, keepStep, 'step:stale:creature:removed', keepStep],
      shop: [keepShop, 'stale-shop-key'],
    }));
    const loaded = loadAcquisitionProgress('demo_hk_end_test', validity, checklist.contentHash, storage);
    expect(loaded.progress.steps).toEqual([legacyTarget, keepStep].filter((v, i, a) => a.indexOf(v) === i));
    expect(loaded.progress.shop).toEqual([keepShop]);
    expect(loaded.migrated).toBe(1);
    expect(loaded.removed).toBeGreaterThanOrEqual(2);
    expect(loaded).toMatchObject({ changed: true, contentChanged: true });
    const record = readAcquisitionProgressRecord('demo_hk_end_test', storage)!;
    expect(record.contentHash).toBe(checklist.contentHash);
    expect(record.version).toBe(ACQUISITION_PROGRESS_VERSION);
    expect(record.progress.shop).toEqual([keepShop]);

    const again = loadAcquisitionProgress('demo_hk_end_test', validity, checklist.contentHash, storage);
    expect(again).toMatchObject({ changed: false, removed: 0, contentChanged: false });
    expect(again.progress).toEqual(loaded.progress);
  });

  it('keeps ticks for surviving pieces after a build edit and drops removed ones', () => {
    const storage = fakeStorage();
    const build = demoHkBuild();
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

  it('tolerates malformed or unavailable storage and toggles keys immutably', () => {
    const storage = fakeStorage();
    storage.setItem(acquisitionProgressKey('broken'), '{not valid json');
    const loaded = loadAcquisitionProgress('broken', { steps: ['a'], shop: [] }, 'hash', storage);
    expect(loaded.progress).toEqual({ steps: [], shop: [] });
    expect(toggleAcquisitionProgress('broken', 'steps', 'a', { steps: ['a'], shop: [] }, 'hash', storage).steps).toEqual(['a']);

    expect(() => writeAcquisitionProgress('mem', { steps: ['a'], shop: [] }, 'hash', null)).not.toThrow();
    expect(() => resetAcquisitionProgress('mem', null)).not.toThrow();
    expect(loadAcquisitionProgress('mem', { steps: ['a'], shop: [] }, 'hash', null).progress).toEqual({ steps: [], shop: [] });
    expect(toggleAcquisitionProgress('mem', 'steps', 'a', { steps: ['a'], shop: [] }, 'hash', null).steps).toEqual(['a']);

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
});

describe('acquisition UI preferences and integration', () => {
  const uiStorage = (): AcquisitionUiStorage & { dump: () => Map<string, string> } => {
    const map = new Map<string, string>();
    return {
      getItem: (key) => (map.has(key) ? map.get(key)! : null),
      setItem: (key, value) => { map.set(key, value); },
      removeItem: (key) => { map.delete(key); },
      dump: () => map,
    };
  };

  const renderPanel = (props: Parameters<typeof PanelForUi>[0]) => renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(PanelForUi, props)),
  );
  const uiState = (overrides: Partial<AcquisitionUiState> = {}): AcquisitionUiState => ({
    ...defaultAcquisitionUiState(), ...overrides,
  });
  const viewStorage = (buildId: string, view: AcquisitionUiState['view'] = 'route', overrides: Partial<AcquisitionUiState> = {}) => {
    const storage = uiStorage();
    writeAcquisitionUiState(buildId, uiState({ view, ...overrides }), storage);
    return storage;
  };

  it('persists per-build state/category/source/view/stage/route/sort/collapse prefs, normalizes legacy blobs and filters the checklist', () => {
    const storage = uiStorage();
    expect(acquisitionUiKey('acq_ui_build')).toBe('atlas.acquisition.ui.acq_ui_build.v1');
    expect(acquisitionUiKey('build with/slash')).toBe('atlas.acquisition.ui.build%20with%2Fslash.v1');
    expect(defaultAcquisitionUiState()).toEqual({
      state: 'all', category: 'all', source: 'all', view: 'farm', stage: 'all', route: 'all', sort: 'route', phaseCollapsed: {},
    });
    expect(readAcquisitionUiState('acq_ui_build', storage)).toEqual(defaultAcquisitionUiState());
    writeAcquisitionUiState('acq_ui_build', uiState({ state: 'missing', category: 'spell', source: 'game' }), storage);
    expect(JSON.parse(storage.getItem(acquisitionUiKey('acq_ui_build'))!)).toMatchObject({
      version: ACQUISITION_UI_VERSION, state: 'missing', category: 'spell', source: 'game', view: 'farm', sort: 'route',
    });
    expect(readAcquisitionUiState('acq_ui_build', storage)).toEqual(uiState({ state: 'missing', category: 'spell', source: 'game' }));
    // New per-build prefs (view / stage / route / sort / collapsed phases) persist under the same key.
    writeAcquisitionUiState('acq_ui_build', uiState({
      view: 'route', stage: 'gate', route: 'nether', sort: 'source', phaseCollapsed: { unlock: true, story: false },
    }), storage);
    expect(readAcquisitionUiState('acq_ui_build', storage)).toMatchObject({
      view: 'route', stage: 'gate', route: 'nether', sort: 'source', phaseCollapsed: { unlock: true, story: false },
    });
    expect(readAcquisitionUiState('other_build', storage)).toEqual(defaultAcquisitionUiState());
    expect([...storage.dump().keys()]).toEqual([acquisitionUiKey('acq_ui_build')]);

    storage.setItem(acquisitionUiKey('bad'), '{not json');
    expect(readAcquisitionUiState('bad', storage)).toEqual(defaultAcquisitionUiState());
    storage.setItem(acquisitionUiKey('weird'), JSON.stringify({
      hideDone: 'yes', state: 'nope', category: 'nope', source: 'nope', view: 'table', stage: 'nope', route: 'nope', sort: 'nope',
      phaseCollapsed: { unlock: 'yes', bogus: true },
    }));
    expect(readAcquisitionUiState('weird', storage)).toEqual(defaultAcquisitionUiState());
    // Legacy hideDone + old pre-v2 blobs migrate field-by-field to the Farm board default.
    storage.setItem(acquisitionUiKey('legacy'), JSON.stringify({ hideDone: true, category: 'relic' }));
    expect(readAcquisitionUiState('legacy', storage)).toEqual(uiState({ state: 'missing', category: 'relic' }));
    expect(normalizeAcquisitionUiState(null)).toEqual(defaultAcquisitionUiState());
    expect(normalizeAcquisitionUiState([])).toEqual(defaultAcquisitionUiState());
    expect(() => writeAcquisitionUiState('x', defaultAcquisitionUiState(), null)).not.toThrow();
    expect(readAcquisitionUiState('x', null)).toEqual(defaultAcquisitionUiState());

    const base = smallUiBuild();
    const tasks = buildAcquisitionTasks(base, testData, testIndex);
    const creature = tasks.find((t) => t.category === 'creature')!;
    const build = setAcquisitionDone(base, [creature.id]);
    const prefStorage = uiStorage();
    writeAcquisitionUiState(build.id, uiState({ state: 'missing' }), prefStorage);
    const hidden = renderPanel({ build, data: testData, index: testIndex, storage: prefStorage });
    expect(hidden).not.toContain(`data-acq-id="${creature.id}"`);
    expect(hidden).not.toContain(`<strong>${creature.title}</strong>`);
    expect(hidden).toMatch(/aria-pressed="true" data-acq-state-filter="missing"/);
    expect(hidden).not.toContain('Hide done');
    expect(hidden).toContain('Creatures');
    writeAcquisitionUiState(build.id, uiState({ category: 'relic' }), prefStorage);
    const filtered = renderPanel({ build, data: testData, index: testIndex, storage: prefStorage });
    expect(filtered).toContain('Relics');
    expect(filtered).toMatch(/reliquary/i);
    expect(filtered).not.toContain('data-acq-category="creature"');
    expect(filtered).not.toContain('data-acq-category="spell"');
    expect(filtered).toMatch(/aria-pressed="true" data-acq-state-filter="all"/);

    // Pure filter helper: state, category, source, stage, farm route and search tokens.
    const demo = demoHkBuild();
    const demoTasks = buildAcquisitionTasks(demo, testData, testIndex);
    const sword = demoTasks.find((t) => t.id === 'artifact-type:sword')!;
    const all = (overrides: Partial<AcquisitionUiState> = {}) => uiState(overrides);
    expect(filterAcquisitionTasks(demoTasks, [], all(), '').length).toBe(demoTasks.length);
    expect(filterAcquisitionTasks(demoTasks, [], all({ state: 'unknown' }), '').map((t) => t.id))
      .toEqual([sword.id]);
    expect(filterAcquisitionTasks(demoTasks, [sword.id], all({ state: 'missing' }), '')
      .some((t) => t.id === sword.id)).toBe(false);
    expect(filterAcquisitionTasks(demoTasks, [sword.id], all({ state: 'done' }), '')
      .map((t) => t.id)).toEqual([sword.id]);
    const searchHits = filterAcquisitionTasks(demoTasks, [], all(), 'blacksmith');
    expect(searchHits.map((t) => t.id)).toContain(sword.id);
    const bothTask = demoTasks.find((t) => claimsSourceLabel(t.claims) === 'Game + Wiki');
    if (bothTask) {
      const bothHits = filterAcquisitionTasks(demoTasks, [], all({ source: 'both' }), '');
      expect(bothHits.map((t) => t.id)).toContain(bothTask.id);
      expect(bothHits.every((t) => claimsSourceLabel(t.claims) === 'Game + Wiki')).toBe(true);
    }
    const sourceCounts = summarizeAcquisitionSourceCounts(demoTasks);
    const unknownHits = filterAcquisitionTasks(demoTasks, [], all({ source: 'unknown' }), '');
    expect(unknownHits.length).toBe(sourceCounts.unknown);

    // Stage + farm-route buckets filter the same task list without changing ids.
    const stageHits = filterAcquisitionTasks(demoTasks, [], all({ stage: 'story' }), '');
    expect(stageHits.length).toBeGreaterThan(0);
    expect(stageHits.every((t) => t.phase === 'story')).toBe(true);
    const netherHits = filterAcquisitionTasks(demoTasks, [], all({ route: 'nether' }), '');
    expect(netherHits.length).toBeGreaterThan(0);
    expect(netherHits.every((t) => acquisitionRouteIdForTask(t) === 'nether')).toBe(true);
    expect(netherHits.some((t) => t.id === sword.id)).toBe(false);

    // Within-phase display sort: route order preserves input; gate/source sort deterministically.
    expect(sortAcquisitionTasks(demoTasks, 'route')).toEqual(demoTasks);
    const byGate = sortAcquisitionTasks(demoTasks, 'gate');
    const bySource = sortAcquisitionTasks(demoTasks, 'source');
    expect(byGate.length).toBe(demoTasks.length);
    expect(bySource.length).toBe(demoTasks.length);
    expect(new Set(byGate.map((t) => t.id))).toEqual(new Set(demoTasks.map((t) => t.id)));
    const gated = byGate.filter((t) => t.gate.trim() !== '');
    const ungated = byGate.filter((t) => t.gate.trim() === '');
    expect(byGate.slice(0, gated.length).every((t) => t.gate.trim() !== '')).toBe(true);
    expect(byGate.slice(gated.length).every((t) => t.gate.trim() === '')).toBe(true);
    expect(ungated.length + gated.length).toBe(demoTasks.length);
    expect(bySource[0]!.claims.length).toBeGreaterThan(0);
    expect(bySource[bySource.length - 1]!.claims.length).toBe(0);
  });

  it('renders the dialog trigger, panel modes and saved ticks from Build.acquisitionDone', () => {
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, testData, testIndex);
    expect(tasks.length).toBeGreaterThan(0);
    const trigger = renderToStaticMarkup(createElement(AcquisitionButton, { build, data: testData, index: testIndex, className: 'wb-acq-btn' }));
    expect(trigger).toContain('class="acq-btn acq-btn-compact wb-acq-btn"');
    expect(trigger).toContain('type="button"');
    expect(trigger).toContain('aria-haspopup="dialog"');
    expect(trigger).toContain('aria-expanded="false"');
    expect(trigger).toContain('Open Acquisition checklist for Demo Hell Knight');
    expect(trigger).toContain('<span class="acq-btn-label">Acquisition</span>');
    expect(trigger).toContain(`<span class="acq-btn-count" aria-hidden="true">0/${tasks.length}</span>`);
    expect(trigger).not.toContain('role="dialog"');

    // Default view is the source-first Farm board.
    const filled = renderPanel({ build, data: testData, index: testIndex, fill: true });
    expect(filled).toContain('acq-panel-fill');
    expect(filled).toContain('role="progressbar"');
    expect(filled).toContain('data-acq-view="farm" aria-pressed="true"');
    expect(filled).toContain('Farm run board');
    expect(filled).toContain('Source routes');
    expect(filled).toContain('Shopping list');
    expect(filled).toContain('Per-build checklist');
    expect(filled).toContain('Saved with this build');
    expect(filled).toContain('Snapshot');
    expect(filled).not.toContain('data-acq-nextup=');
    expect(filled).toContain('Copy remaining');
    expect(filled).toContain(`href="/build/${build.id}/playbook"`);
    expect(filled).toContain('No source recorded');
    expect(filled).toContain('No sources recorded — track manually');
    expect(filled).toContain('data-acq-route-card="unknown"');
    expect(filled).toContain('data-acq-route-card="relic"');
    expect(filled).toContain('Mark route done');
    expect(filled).toContain('data-acq-route-bulk=');
    expect(filled).toContain('data-acq-codex-link=');
    expect(filled).toContain('href="#/codex?entry=');
    expect(filled).toContain('data-acq-tile=');
    expect(filled).not.toMatch(/\stitle="/);
    expect(filled).not.toMatch(/Verified|Official/);
    const routeHtml = renderPanel({
      build, data: testData, index: testIndex, fill: true, storage: viewStorage(build.id, 'route'),
    });
    expect(routeHtml).toContain('acq-progress-fill');
    expect(routeHtml).toContain('data-acq-view="route" aria-pressed="true"');
    expect(routeHtml).toContain('data-acq-nextup=');
    expect(routeHtml).toContain('Next up');
    expect(routeHtml).toContain('Route map');
    expect(routeHtml).toContain('Where to find');
    expect(routeHtml).toContain('Shopping &amp; budget');
    expect(routeHtml).toContain('Then in route order');
    const inline = renderPanel({ build, data: testData, index: testIndex });
    expect(inline).toContain('class="acq-panel"');
    expect(inline).not.toContain('acq-panel-fill');
    const emptyHtml = renderPanel({
      build: createEmptyBuild(testData.meta.snapshot, 'Empty checklist'), data: testData, index: testIndex, fill: true,
    });
    expect(emptyHtml).toContain('acq-panel acq-panel-fill acq-empty');
    expect(emptyHtml).toContain('Nothing to acquire yet');
    expect(emptyHtml).not.toContain('role="progressbar"');
    expect(emptyHtml).not.toContain('data-acq-nextup=');

    const first = tasks[0]!;
    const ticked = setAcquisitionDone(build, [first.id]);
    const tickedHtml = renderPanel({ build: ticked, data: testData, index: testIndex });
    expect(tickedHtml).toContain(`data-acq-id="${first.id}"`);
    expect(tickedHtml).toContain(`<strong>1</strong>/${tasks.length} done`);
    expect(tickedHtml).toContain('aria-checked="true"');
    expect(tickedHtml).toContain('1/');
    expect(tickedHtml).toMatch(/Show done \(1\)/);
    expect(tickedHtml).not.toContain('data-acq-nextup=');
    const tickedRouteHtml = renderPanel({
      build: ticked, data: testData, index: testIndex, storage: viewStorage(build.id, 'route'),
    });
    expect(tickedRouteHtml).toContain(`data-acq-nextup="${tasks[1]!.id}"`);

    // All-done state: All caught up card, no Next up, unknown tasks still listed + counted.
    const allDone = setAcquisitionDone(build, tasks.map((t) => t.id));
    const allDoneHtml = renderPanel({ build: allDone, data: testData, index: testIndex });
    expect(allDoneHtml).toContain('All caught up');
    expect(allDoneHtml).toContain(`<strong>${tasks.length}</strong>/${tasks.length} done`);
    expect(allDoneHtml).not.toContain('data-acq-nextup=');
    expect(allDoneHtml).toContain('acq-caught-up');
    expect((allDoneHtml.match(/aria-checked="true"/g) ?? []).length).toBe(tasks.length);
    const allDoneRouteHtml = renderPanel({
      build: allDone, data: testData, index: testIndex, storage: viewStorage(build.id, 'route'),
    });
    expect(allDoneRouteHtml).toContain('All caught up');
    expect(allDoneRouteHtml).not.toContain('data-acq-nextup=');
    expect(allDoneRouteHtml).toContain('acq-caught-up');
  });

  it('groups claim-less tasks in No source recorded with honest labels and totals', () => {
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, testData, testIndex);
    // Farm board Unknown route card (default view).
    const farmHtml = renderPanel({ build, data: testData, index: testIndex });
    expect(farmHtml).toContain('data-acq-route-card="unknown"');
    expect(farmHtml).toMatch(/class="acq-route-card is-unknown"[^>]*data-acq-route-card="unknown"/);
    expect(farmHtml).toContain('data-acq-id="artifact-type:sword"');
    expect(farmHtml).toMatch(/data-acq-id="artifact-type:sword"[^>]*data-acq-source="Unknown"/);
    expect(farmHtml).toContain('0 claims');
    expect(farmHtml).toContain('Copy no-source list');
    // Phase-first Route command keeps the dashed No source recorded group below phases.
    const html = renderPanel({ build, data: testData, index: testIndex, storage: viewStorage(build.id, 'route') });
    expect(html).toContain('data-acq-unknown-group');
    expect(html).toContain('No source recorded');
    expect(html).toContain('No sources recorded — track manually');
    expect((html.match(/data-acq-id="artifact-type:sword"/g) ?? []).length).toBe(1);
    expect(html).toContain('data-acq-id="artifact-type:sword"');
    expect(html).toMatch(/data-acq-id="artifact-type:sword"[^>]*data-acq-source="Unknown"/);
    expect(html).toContain('0 claims');
    expect(html).toContain('1 no-source');
    // Claim-less result stays in the Unknown group, not inside a phase section.
    const unknownIndex = html.indexOf('data-acq-unknown-group');
    const swordIndex = html.indexOf('data-acq-id="artifact-type:sword"');
    expect(swordIndex).toBeGreaterThan(unknownIndex);
    // Totals include claim-less tasks and an aggregate source badge + claim count is shown per row.
    const counts = summarizeAcquisitionSourceCounts(tasks);
    expect(html).toContain(`${counts.unknown} no-source`);
    expect(html).toContain('data-acq-source="Game + Wiki"');
    expect(html).toMatch(/\d+ claims?<\/span>/);
    // Ticking the claim-less item updates counts and keeps it in the group.
    const tickedUnknown = setAcquisitionDone(build, ['artifact-type:sword']);
    const tickedHtml = renderPanel({ build: tickedUnknown, data: testData, index: testIndex, storage: viewStorage(build.id, 'route') });
    expect(tickedHtml).toContain(`<strong>1</strong>/${tasks.length} done`);
    expect(tickedHtml).toMatch(/<li class="[^"]*is-done"[^>]*data-acq-id="artifact-type:sword"/);
    const tickedFarmHtml = renderPanel({ build: tickedUnknown, data: testData, index: testIndex });
    expect(tickedFarmHtml).toContain(`<strong>1</strong>/${tasks.length} done`);
    expect(tickedFarmHtml).toMatch(/data-acq-route-card="unknown"/);
  });

  it('renders phases in route order with visible progress and per-phase bulk controls', () => {
    const build = demoHkBuild();
    const tasks = buildAcquisitionTasks(build, testData, testIndex);
    const phaseOrder = tasks.map((t) => t.phase).filter((p, i, a) => a.indexOf(p) === i);
    const storage = viewStorage(build.id, 'route');
    const html = renderPanel({ build, data: testData, index: testIndex, storage });
    const sectionOrder = [...html.matchAll(/data-acq-phase-section="([a-z]+)"/g)].map((m) => m[1]);
    expect(sectionOrder).toEqual(phaseOrder);
    expect(html).toContain('Unlock &amp; perks');
    expect(html).toContain('Story opening');
    expect(html).toContain('Campaign');
    expect(html).not.toContain('<details class="acq-route-summary"');
    expect(html).not.toContain('data-acq-phase-chip=');
    const nodes = [...html.matchAll(/data-acq-route-node="([a-z]+)"/g)].map((m) => m[1]);
    expect(nodes).toEqual(phaseOrder);
    expect((html.match(/class="acq-phase(?:\s|")/g) ?? []).length).toBeGreaterThanOrEqual(phaseOrder.length);
    expect((html.match(/class="acq-phase-head/g) ?? []).length).toBe(phaseOrder.length);
    expect((html.match(/acq-bulk-done/g) ?? []).length).toBe(phaseOrder.length);
    expect((html.match(/acq-bulk-clear/g) ?? []).length).toBe(phaseOrder.length);
    expect(html).toMatch(/acq-bulk-clear[^>]*disabled/);
    // Rows stay in the DOM hidden when a phase is collapsed (only active phase expanded by default).
    expect(html).toMatch(/aria-controls="acq-phase-body-story"[^>]*|id="acq-phase-body-story"[^>]*hidden/);
    // Next up points at the first task in route order and shows source label + claim count.
    expect(html).toContain(`data-acq-nextup="${tasks[0]!.id}"`);
    expect(html).toContain('Start · Unlock &amp; perks');
    // Ticking the whole first phase marks its rows done and moves Next up to the next phase.
    const firstPhaseIds = tasks.filter((t) => t.phase === phaseOrder[0]).map((t) => t.id);
    const phaseDone = setAcquisitionDone(build, firstPhaseIds);
    const htmlAfter = renderPanel({ build: phaseDone, data: testData, index: testIndex, storage });
    const nextTask = tasks.find((t) => t.phase !== phaseOrder[0])!;
    expect(htmlAfter).toContain(`data-acq-nextup="${nextTask.id}"`);
    expect(htmlAfter).toMatch(/acq-rnode is-done[^>]*data-acq-route-node="unlock"/);
    expect((htmlAfter.match(/acq-bulk-clear[^>]*disabled/g) ?? []).length).toBe(phaseOrder.length - 1);
  });

  it('renders the copy-progress prompt and applies Reset/Keep copy choices', () => {
    const build = setAcquisitionDone(demoHkBuild(), ['spell:flame-lash', 'relic:vitreous']);
    const reset = buildForCopy(build, 'reset');
    expect(reset.acquisitionDone).toBeUndefined();
    expect(buildForCopy(build, 'keep').acquisitionDone).toEqual(build.acquisitionDone);
    const openHtml = renderToStaticMarkup(createElement(AcquisitionCopyDialog, {
      open: true, buildName: 'Demo Hell Knight', tickCount: 2,
      onReset: () => {}, onKeep: () => {}, onCancel: () => {},
    }));
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('Copy build with acquisition progress?');
    expect(openHtml).toContain('Demo Hell Knight has 2 acquisition items ticked.');
    for (const label of ['Reset progress', 'Keep progress', 'Cancel']) expect(openHtml).toContain(label);
    expect(openHtml).toContain('data-autofocus');
    expect(openHtml).not.toMatch(/\stitle="/);
    const closedHtml = renderToStaticMarkup(createElement(AcquisitionCopyDialog, {
      open: false, buildName: 'Demo Hell Knight', tickCount: 2,
      onReset: () => {}, onKeep: () => {}, onCancel: () => {},
    }));
    expect(closedHtml).toBe('');
  });

  it('hosts the checklist on the workspace rail without box mirror badges in TeamWorkspace', () => {
    const build = demoHkBuild();
    const workspace = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/build/${build.id}/acquisition`] },
      createElement(AcquisitionWorkspace, { build, data: testData, index: testIndex })));
    expect(workspace).toContain('class="acq-page"');
    expect(workspace).toContain('class="build-nav"');
    expect(workspace).toContain(`href="/build/${build.id}/acquisition"`);
    expect(workspace).toMatch(/class="build-nav-tab is-active"[^>]*>[\s\S]*?<span>Acquisition<\/span>/);
    expect(workspace).toMatch(/class="build-nav-mobile-item is-active"[^>]*>[\s\S]*?<span>Acquisition<\/span>/);
    expect(workspace).toContain('Workspace tabs — Acquisition');
    expect(workspace).toContain('class="acq-panel"');
    expect(workspace).toContain('aria-label="Acquisition checklist"');
    expect(workspace).toContain('role="search"');
    expect(workspace).toContain('aria-label="Search acquisition items"');
    expect(workspace).toContain('Filter acquisition by category');
    expect(workspace).toContain('Filter acquisition by source');
    expect(workspace).toContain('data-acq-state-filter="all"');
    expect(workspace).toContain('data-acq-state-filter="missing"');
    expect(workspace).toContain('data-acq-state-filter="done"');
    expect(workspace).toContain('data-acq-state-filter="unknown"');
    expect(workspace).not.toContain('Hide done');
    expect(workspace).toContain('Reset progress');
    expect(workspace).toContain('Farm run board');
    expect(workspace).toContain('Route command');
    expect(workspace).toContain('No source recorded');
    expect(workspace).not.toContain('Unknown sources');
    expect(workspace).toContain('Mark route done');
    expect(workspace).toContain('Clear');
    expect(workspace).toContain('Copy remaining');
    expect(workspace).toContain(`href="/build/${build.id}/playbook"`);
    expect(workspace).toContain('How to get &amp; sources');
    expect(workspace).toContain('Creatures');
    expect(workspace).toContain('Spec, perks &amp; anointments');
    expect(workspace).not.toContain('Acquisition checklist views');
    expect(workspace).toContain('Shopping list');
    expect(workspace).toContain('Source routes');
    expect(workspace).toContain('Build budget');
    expect(workspace).toContain('Copy no-source list');
    expect(workspace).toContain('0/');
    expect(workspace).toContain(' done');
    expect(workspace).not.toMatch(/\stitle="/);

    const routeWorkspace = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/build/${build.id}/acquisition`] },
      createElement(AcquisitionWorkspace, {
        build, data: testData, index: testIndex,
      })));
    expect(routeWorkspace).toContain('Farm run board');
    const routeStorage = viewStorage(build.id, 'route');
    const routePanel = renderPanel({ build, data: testData, index: testIndex, storage: routeStorage });
    expect(routePanel).toContain('Next up');
    expect(routePanel).toContain('Route map');
    expect(routePanel).toContain('Then in route order');
    expect(routePanel).toContain('data-acq-route-node="unlock"');
    expect(routePanel).toContain('data-acq-phase-collapse="unlock"');
    expect(routePanel).toContain('Shopping &amp; budget');
    expect(routePanel).toContain('Where to find');
    expect(routePanel).toContain('data-acq-route-filter=');
    expect(routePanel).toContain('Sort acquisition items within phase');
    expect(routePanel).not.toMatch(/\stitle="/);

    const team = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(TeamWorkspace, teamProps(build))));
    expect(team).not.toContain('data-team-tab="acquisition"');
    expect(team).not.toContain('data-team-panel="acquisition"');
    expect(team).not.toContain('team-panel-acquisition');
    expect(team).not.toContain('role="tab"');
    expect(team).toContain('data-box="spec"');
    expect(team).toContain('data-box="notes"');
    expect(team).toContain('data-box="relics"');
    expect(team).toContain('Build-wide');
    expect(team).not.toContain('wb-box-acq');
    expect(team).not.toContain('Acquisition checklist:');
    expect(team).not.toContain('wb-box-head');

    const tickBuild = demoHkBuild();
    tickBuild.party[0].artifact = {
      typeId: 'sword', tier: 15, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
    };
    tickBuild.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    tickBuild.relics = [{ id: 'r1', relicId: 'relic:vitreous', bearer: 0, rank: 10 }];
    const tickedTasks = buildAcquisitionTasks(tickBuild, testData, testIndex);
    const artifact0 = tickedTasks.filter((t) => t.scopes.some((s) => s.box === 'artifact' && s.slotIndex === 0));
    expect(artifact0.length).toBeGreaterThan(1);
    const done = setAcquisitionDone(tickBuild, [artifact0[0]!.id]);
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(TeamWorkspace, teamProps(done))));
    expect(html).not.toContain('wb-box-acq');
    expect(html).not.toContain('Acquisition checklist:');
    const panel = renderPanel({ build: done, data: testData, index: testIndex });
    expect(panel).toContain(`data-acq-id="${artifact0[0]!.id}"`);
    expect(panel).toContain('aria-checked="true"');
    expect(panel).toContain(`<strong>1</strong>/${tickedTasks.length} done`);
    const relicScope = tickedTasks.filter((t) => t.scopes.some((s) => s.box === 'relics')).length;
    expect(relicScope).toBeGreaterThan(0);
    const specScope = tickedTasks.filter((t) => t.scopes.some((s) => s.box === 'spec')).length;
    expect(specScope).toBeGreaterThan(0);
  });
});
