import { describe, expect, it } from 'vitest';
import type { Build, SourceClaim } from '../../lib/types';
import { createEmptyBuild, specPerks } from '../../lib/build';
import { buildAcquisitionGuide } from '../../lib/guide';
import { sourceLabel } from '../../lib/sourceLabels';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { buildGuideKeyIndex } from '../playbook/playbookModel';
import {
  buildAcquisitionChecklist,
  summarizeAcquisitionProgress,
  summarizeClaimSources,
  toAcquisitionClaimViews,
} from './acquisitionModel';

/** Rich real-data fixture modeled on the repo's demo_hk_end seed (Hell Knight endgame squad). */
function demoHkBuild(): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'Demo Hell Knight');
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
  const perks = specPerks(build, testData).filter((p) => !p.ascension).slice(0, 2);
  build.perkRanks = Object.fromEntries(perks.map((p, i) => [p.id, i + 1]));
  build.perkOrder = perks.map((p) => p.id);
  build.anointments = ['perk:gladiator:frenzy'];
  build.relics = [{ id: 'relic-slot-1', relicId: 'relic:vitreous', bearer: 0, rank: 100 }];
  build.cardTargets = { 'cardset:asura': 3 };
  build.guildTargets = { chaos: 50 };
  return build;
}

describe('acquisition checklist derivation (real 2.0 snapshot data)', () => {
  it('mirrors the Playbook acquisition guide steps, shopping rows and stable keys verbatim', () => {
    const build = demoHkBuild();
    const guide = buildAcquisitionGuide(build, testData, testIndex);
    const keyIndex = buildGuideKeyIndex(guide);
    const checklist = buildAcquisitionChecklist(build, testData, testIndex);

    expect(checklist.empty).toBe(false);
    expect(checklist.buildId).toBe('demo_hk_end_test');
    expect(checklist.snapshot).toBe(testData.meta.snapshot);
    expect(checklist.specName).toBe('Hell Knight');
    expect(checklist.guide).toBeTruthy();

    // Route steps: same order, titles, where/cost/gate, bullets, items and claims as the Playbook guide.
    const guideSteps = guide.phases.flatMap((p) => p.steps);
    expect(checklist.steps).toHaveLength(guideSteps.length);
    expect(checklist.route.map((p) => p.meta.id)).toEqual(guide.phases.map((p) => p.meta.id));
    expect(checklist.steps.map((s) => s.number)).toEqual(guideSteps.map((_, i) => i + 1));
    for (let i = 0; i < guideSteps.length; i += 1) {
      const gs = guideSteps[i];
      const vs = checklist.steps[i];
      expect(vs.key).toBe(keyIndex.steps[i].key);
      expect(vs.phase).toBe(gs.phase);
      expect(vs.kind).toBe(gs.kind);
      expect(vs.title).toBe(gs.title);
      expect(vs.where).toBe(gs.where);
      expect(vs.cost).toBe(gs.cost);
      expect(vs.gate).toBe(gs.gate);
      expect(vs.bullets).toEqual(gs.bullets ?? []);
      expect(vs.items).toEqual(gs.items ?? []);
      expect(vs.claims).toEqual(gs.claims);
    }
    expect(checklist.stepKeys).toEqual([...keyIndex.validStepKeys]);

    // Shopping list: same categories, names, quantities, sources and costs as the Playbook guide.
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
      steps: guideSteps.length,
      shop: guideShopItems.length,
      total: guideSteps.length + guideShopItems.length,
    });

    // Real content: creatures, fusions, artifacts, gems, relic, cards, guild and anointment are all present.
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

    // Sources keep honest Game / Wiki / Game + Wiki / Unknown labels from the snapshot claims.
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
  });

  it('yields an honest empty checklist for an empty build', () => {
    const empty = buildAcquisitionChecklist(createEmptyBuild(testData.meta.snapshot, 'Empty'), testData, testIndex);
    expect(empty.empty).toBe(true);
    expect(empty.route).toEqual([]);
    expect(empty.shopping).toEqual([]);
    expect(empty.steps).toEqual([]);
    expect(empty.shopItems).toEqual([]);
    expect(empty.grossTotals).toEqual({ steps: 0, shop: 0, total: 0 });
    expect(empty.stepKeys).toEqual([]);
    expect(empty.shopKeys).toEqual([]);
    const summary = summarizeAcquisitionProgress(empty, { steps: ['bogus'], shop: ['bogus'] });
    expect(summary).toMatchObject({ done: 0, total: 0, pct: 0, stepsDone: 0, stepsTotal: 0, shopDone: 0, shopTotal: 0 });
  });

  it('changes the content fingerprint when build content changes but ignores ids and timestamps', () => {
    const build = demoHkBuild();
    const base = buildAcquisitionChecklist(build, testData, testIndex);
    const clone: Build = { ...JSON.parse(JSON.stringify(build)), id: 'other-id', updatedAt: '2030-01-01T00:00:00.000Z' };
    const same = buildAcquisitionChecklist(clone, testData, testIndex);
    expect(same.contentHash).toBe(base.contentHash);
    const changed: Build = { ...clone, party: clone.party.map((s) => ({ ...s })) };
    changed.party[0].creatureId = null;
    const after = buildAcquisitionChecklist(changed, testData, testIndex);
    expect(after.contentHash).not.toBe(base.contentHash);
    expect(after.steps.length).toBeLessThan(base.steps.length);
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
    expect(views[0].url).toBe('https://example.test/a');
    expect(views[0].linkLabel).toBe('Siralim Wiki — A');
    expect(views[1].url).toBeUndefined();
    expect(views[2].url).toBeUndefined();
  });

  it('counts only valid keys, dedupes repeats and reports per-phase progress', () => {
    const build = demoHkBuild();
    const checklist = buildAcquisitionChecklist(build, testData, testIndex);
    const firstPhase = checklist.route[0];
    expect(firstPhase.steps.length).toBeGreaterThan(1);
    const stepA = firstPhase.steps[0].key;
    const stepB = firstPhase.steps[1].key;
    const otherPhaseStep = checklist.route.find((p) => p.meta.id !== firstPhase.meta.id)!.steps[0].key;
    const shopA = checklist.shopItems[0].key;
    const progress = {
      steps: [stepA, stepA, stepB, otherPhaseStep, 'stale-step-key'],
      shop: [shopA, 'stale-shop-key'],
    };
    const summary = summarizeAcquisitionProgress(checklist, progress);
    expect(summary.stepsTotal).toBe(checklist.steps.length);
    expect(summary.shopTotal).toBe(checklist.shopItems.length);
    expect(summary.stepsDone).toBe(3);
    expect(summary.shopDone).toBe(1);
    expect(summary.done).toBe(4);
    expect(summary.total).toBe(checklist.steps.length + checklist.shopItems.length);
    expect(summary.pct).toBe(Math.round((4 / summary.total) * 100));
    const firstSummary = summary.phases.find((p) => p.phaseId === firstPhase.meta.id)!;
    expect(firstSummary.total).toBe(firstPhase.steps.length);
    expect(firstSummary.done).toBe(2);
    expect(firstSummary.pct).toBe(Math.round((2 / firstPhase.steps.length) * 100));
    expect(firstSummary.keys).toContain(stepA);
    expect(summary.phases.reduce((sum, p) => sum + p.done, 0)).toBe(summary.stepsDone);
  });
});
