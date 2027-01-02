import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Build, SharedBuildEvidence } from '../../lib/types';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';
import {
  applyUpgradeActions, buildUpgradePlan, type UpgradeAction, type UpgradePlan,
} from '../../lib/progression';
import {
  SIMULATED_EVIDENCE_CACHE_MAX, clearSimulatedEvidenceCache, computeSimulatedEvidence,
  simulatedEvidenceCacheSize,
} from '../../lib/communityEvidence';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { buildUpgradeDiff } from './upgradeDiff';
import {
  NEXT_BEST_MAX_CANDIDATES, computeNextBestUpgrades, isSimulationAffectingAction,
  selectNextBestCandidatePlan,
} from './upgradeNextBest';
import { runUpgradeEvidenceRequest, type UpgradeEvidenceProgress } from './upgradeEvidenceRunner';
import { pendingUpgradeEvidenceRequests, requestUpgradeEvidence } from './upgradeEvidenceClient';
import { UpgradeImpact } from './UpgradeImpact';

function sampleBuild(id: string): Build {
  const build = createEmptyBuild(testData.meta.snapshot, id);
  build.id = id;
  build.specializationId = 'spec:evoker';
  const creature = testData.creatures.find((c) => !!c.baseStats && !!c.traitId)!;
  build.party[0] = {
    ...build.party[0],
    creatureId: creature.id,
    gems: [makeEmptyGem(), makeEmptyGem(), makeEmptyGem()],
  };
  return build;
}

function actionFixture(id: string, category: UpgradeAction['category'], overrides: Partial<UpgradeAction> = {}): UpgradeAction {
  return {
    id,
    category,
    title: id,
    detail: '',
    path: id,
    from: null,
    to: 1,
    requires: [],
    cost: {},
    destructive: false,
    downgrade: false,
    effect: { kind: 'set', segments: ['cardTargets', id], value: 1 },
    ...overrides,
  };
}

function planFixture(actions: UpgradeAction[]): UpgradePlan {
  return {
    fromFingerprint: 'from',
    targetFingerprint: 'target',
    actions,
    summary: {
      totalActions: actions.length,
      byCategory: {},
      cost: { brimstone: 0, piety: 0, perkPoints: 0, cardCopies: 0, guildRanks: 0, netherRarity: 0, unmodeled: [] },
      destructiveCount: 0,
      downgradeCount: 0,
      requiresConfirmation: false,
      empty: actions.length === 0,
    },
  };
}

/** 120 unique single-field personality changes spread across party slots. */
function personalityActions(count: number): UpgradeAction[] {
  const personalityIds = (testData.rules.personalities ?? []).map((p) => p.id);
  const actions: UpgradeAction[] = [];
  for (let i = 0; i < count; i += 1) {
    const personality = personalityIds[i % personalityIds.length];
    const slot = Math.floor(i / Math.max(1, personalityIds.length)) % 6;
    actions.push(actionFixture(`personality:${i}`, 'personality', {
      path: `party.${slot}.personality`,
      effect: { kind: 'set', segments: ['party', slot, 'personality'], value: personality },
    }));
  }
  return actions;
}

function evidenceFixture(overrides: Partial<SharedBuildEvidence> = {}): SharedBuildEvidence {
  return {
    kind: 'simulated', generatedAt: '2026-12-22T12:00:00.000Z', dataVersion: String(testData.meta.snapshot),
    coverage: { exact: 2, approx: 1, unmodeled: 1, exactPct: 50, approxPct: 25, modeledPct: 75, unmodeledPct: 25 },
    dummy: { expectedDamage: 1200, ttkTurns: 3, speed: 80, consistencyPct: 70 },
    enemy: { survivabilityPct: 40, control: 1.25, reliabilityPct: 65, ttkTurns: 4, enemyHpRemainingPct: 25 },
    score: 55, ...overrides,
  };
}

describe('upgrade evidence cache', () => {
  it('caches by semantic loadout, shares across ids, honors explicit generatedAt and stays bounded', () => {
    clearSimulatedEvidenceCache();
    const build = sampleBuild('cache_a');
    const first = computeSimulatedEvidence(testData, build, { index: testIndex });
    expect(first).not.toBeNull();
    expect(simulatedEvidenceCacheSize()).toBe(1);
    const second = computeSimulatedEvidence(testData, build, { index: testIndex });
    expect(second).toBe(first);
    // Equal loadout with a different build id reuses the cached snapshot.
    const sameLoadoutDifferentId = computeSimulatedEvidence(testData, { ...build, id: 'cache_b' }, { index: testIndex });
    expect(sameLoadoutDifferentId).toBe(first);
    expect(simulatedEvidenceCacheSize()).toBe(1);
    // Changed loadout computes a new entry.
    const changed = computeSimulatedEvidence(testData, {
      ...build,
      party: build.party.map((slot, i) => (i === 0 ? { ...slot, personality: 'personality:lazy' } : slot)),
    }, { index: testIndex });
    expect(changed).not.toBeNull();
    expect(changed).not.toBe(first);
    expect(simulatedEvidenceCacheSize()).toBe(2);
    // Explicit generatedAt is distinct and honored.
    const dated = computeSimulatedEvidence(testData, build, {
      index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z',
    });
    expect(dated?.generatedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(dated).not.toBe(first);
    // cache:false bypasses without growing the cache.
    const beforeBypass = simulatedEvidenceCacheSize();
    const uncached = computeSimulatedEvidence(testData, build, { index: testIndex, cache: false });
    expect(uncached).not.toBeNull();
    expect(uncached).not.toBe(first);
    expect(simulatedEvidenceCacheSize()).toBe(beforeBypass);

    clearSimulatedEvidenceCache();
    const specs = testData.specs.map((s) => s.id);
    const personalities = (testData.rules.personalities ?? []).map((p) => p.id);
    const total = SIMULATED_EVIDENCE_CACHE_MAX + 5;
    for (let i = 0; i < total; i += 1) {
      const b = createEmptyBuild(testData.meta.snapshot, `evict_${i}`);
      b.id = `evict_${i}`;
      b.specializationId = specs[i % specs.length] ?? null;
      b.party[0] = { ...b.party[0], personality: personalities[i % personalities.length] ?? null };
      expect(computeSimulatedEvidence(testData, b, { index: testIndex })).not.toBeNull();
    }
    expect(simulatedEvidenceCacheSize()).toBe(SIMULATED_EVIDENCE_CACHE_MAX);
    clearSimulatedEvidenceCache();
    expect(simulatedEvidenceCacheSize()).toBe(0);
  });
});

describe('bounded next-best selection', () => {
  it('prefilters meta/unsafe actions and caps deterministically with category balance', () => {
    const actions: UpgradeAction[] = [];
    for (let i = 0; i < 5; i += 1) actions.push(actionFixture(`order:${i}`, 'perk-order', { path: 'perkOrder', effect: { kind: 'set', segments: ['perkOrder'], value: [] } }));
    actions.push(actionFixture('notes:1', 'guild', { path: 'notes', effect: { kind: 'set', segments: ['notes'], value: 'x' } }));
    actions.push(actionFixture('destructive:1', 'guild', { destructive: true }));
    actions.push(actionFixture('downgrade:1', 'guild', { downgrade: true }));
    actions.push(actionFixture('requires-destructive', 'guild', { requires: ['destructive:1'] }));
    for (let i = 0; i < 30; i += 1) actions.push(actionFixture(`perk:${i}`, 'perk'));
    for (let i = 0; i < 12; i += 1) actions.push(actionFixture(`creature:${i}`, 'creature'));
    for (let i = 0; i < 10; i += 1) actions.push(actionFixture(`guild:${i}`, 'guild'));
    const plan = planFixture(actions);

    expect(isSimulationAffectingAction(actions.find((a) => a.category === 'perk-order')!)).toBe(false);
    expect(isSimulationAffectingAction(actions.find((a) => a.id === 'notes:1')!)).toBe(false);
    expect(isSimulationAffectingAction(actions.find((a) => a.id === 'perk:0')!)).toBe(true);

    const selection = selectNextBestCandidatePlan(plan);
    expect(selection.totalActions).toBe(actions.length);
    expect(selection.eligibleCount).toBe(52);
    expect(selection.candidateIds.length).toBe(NEXT_BEST_MAX_CANDIDATES);
    expect(selection.maxCandidates).toBe(NEXT_BEST_MAX_CANDIDATES);
    expect(selection.capped).toBe(true);
    expect(selectNextBestCandidatePlan(plan).candidateIds).toEqual(selection.candidateIds);
    for (const skipped of ['order:0', 'notes:1', 'destructive:1', 'downgrade:1', 'requires-destructive']) {
      expect(selection.candidateIds).not.toContain(skipped);
    }
    const counts = { perk: 0, creature: 0, guild: 0 };
    for (const id of selection.candidateIds) {
      if (id.startsWith('perk:')) counts.perk += 1;
      else if (id.startsWith('creature:')) counts.creature += 1;
      else if (id.startsWith('guild:')) counts.guild += 1;
    }
    // Round-robin sweep spreads the capped scan evenly across changed categories.
    expect(counts).toEqual({ perk: 8, creature: 8, guild: 8 });

    const clamped = selectNextBestCandidatePlan(plan, { maxCandidates: 999 });
    expect(clamped.maxCandidates).toBe(NEXT_BEST_MAX_CANDIDATES);
    expect(clamped.candidateIds.length).toBe(NEXT_BEST_MAX_CANDIDATES);
    const none = selectNextBestCandidatePlan(plan, { maxCandidates: 0 });
    expect(none.candidateIds).toEqual([]);
    expect(none.capped).toBe(true);
  });

  it('scores only the capped candidate set and reports honest selection metadata', () => {
    clearSimulatedEvidenceCache();
    const build = createEmptyBuild(testData.meta.snapshot, 'Synthetic current');
    build.id = 'synthetic_current';
    build.specializationId = 'spec:evoker';
    const plan = planFixture(personalityActions(40));
    const result = computeNextBestUpgrades(build, build, plan, testData, testIndex, { limit: 3, maxCandidates: 5 });
    expect(result.selection.totalActions).toBe(40);
    expect(result.selection.eligibleCount).toBe(40);
    expect(result.selection.candidateIds.length).toBe(5);
    expect(result.selection.capped).toBe(true);
    expect(result.gains.size).toBe(5);
    for (const id of result.selection.candidateIds) expect(result.gains.has(id)).toBe(true);
    expect(result.items.length).toBeLessThanOrEqual(3);
    for (const item of result.items) {
      expect(result.selection.candidateIds).toContain(item.actionId);
      expect(item.gain).toBeGreaterThan(0);
    }
  });

  it('supports the loadout-only apply fast path without changing full apply semantics', () => {
    const current = createEmptyBuild(testData.meta.snapshot, 'Skip current');
    current.id = 'skip_current';
    const target = createEmptyBuild(testData.meta.snapshot, 'Skip target');
    target.id = 'skip_target';
    target.specializationId = 'spec:evoker';
    const creature = testData.creatures.find((c) => !!c.baseStats && !!c.traitId)!;
    target.party[0] = { ...target.party[0], creatureId: creature.id };
    const plan = buildUpgradePlan(current, target, testData, testIndex);
    const ids = plan.actions.map((a) => a.id);
    const now = '2026-01-01T00:00:00.000Z';
    const full = applyUpgradeActions(current, target, plan, ids, testData, testIndex, { now });
    expect(full.ok).toBe(true);
    expect(full.exact).toBe(true);
    const fast = applyUpgradeActions(current, target, plan, ids, testData, testIndex, {
      skipValidation: true, skipExact: true, now,
    });
    expect(fast.validation).toEqual([]);
    expect(fast.errors).toEqual([]);
    expect(fast.ok).toBe(true);
    expect(fast.exact).toBe(false);
    expect(fast.build).toEqual(full.build);
  });
});

describe('cooperative upgrade evidence runner', () => {
  it('bounds a 120-action plan to the candidate cap, yields between chunks and streams gains', async () => {
    clearSimulatedEvidenceCache();
    const build = createEmptyBuild(testData.meta.snapshot, 'Large current');
    build.id = 'large_current';
    build.specializationId = 'spec:evoker';
    const plan = planFixture(personalityActions(120));
    const progress: UpgradeEvidenceProgress[] = [];
    let yields = 0;
    const started = performance.now();
    const response = await runUpgradeEvidenceRequest(
      { kind: 'nextBest', build, targetBuild: build, plan, limit: 3 },
      testData,
      testIndex,
      {
        onProgress: (p) => progress.push(p),
        yieldNow: async () => {
          yields += 1;
          await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
        },
      },
    );
    const elapsed = performance.now() - started;
    expect(response).not.toBeNull();
    if (!response || response.kind !== 'nextBest' || !response.nextBest) throw new Error('expected next-best response');
    const nb = response.nextBest;
    expect(nb.selection.totalActions).toBe(120);
    expect(nb.selection.eligibleCount).toBe(120);
    expect(nb.selection.capped).toBe(true);
    expect(nb.selection.candidateIds.length).toBe(NEXT_BEST_MAX_CANDIDATES);
    expect(nb.gains.size).toBe(NEXT_BEST_MAX_CANDIDATES);
    for (const id of nb.selection.candidateIds) expect(nb.gains.has(id)).toBe(true);
    expect(yields).toBeGreaterThanOrEqual(NEXT_BEST_MAX_CANDIDATES);
    expect(progress[0]?.selection?.candidateIds.length).toBe(NEXT_BEST_MAX_CANDIDATES);
    const gainEvents = progress.filter((p) => p.gain);
    expect(gainEvents.length).toBe(NEXT_BEST_MAX_CANDIDATES);
    expect(gainEvents[gainEvents.length - 1]?.done).toBe(NEXT_BEST_MAX_CANDIDATES);
    // Timing sanity: bounded to 24 candidates on node/test data (no unbounded plan scan hang).
    expect(elapsed).toBeLessThan(5000);
  });

  it('cancels between chunks without returning stale results and resolves client cancellations to null', async () => {
    clearSimulatedEvidenceCache();
    const build = createEmptyBuild(testData.meta.snapshot, 'Cancel current');
    build.id = 'cancel_current';
    build.specializationId = 'spec:evoker';
    const plan = planFixture(personalityActions(30));
    let cancelled = false;
    const progress: UpgradeEvidenceProgress[] = [];
    const response = await runUpgradeEvidenceRequest(
      { kind: 'nextBest', build, targetBuild: build, plan, limit: 3 },
      testData,
      testIndex,
      {
        isCancelled: () => cancelled,
        onProgress: (p) => {
          progress.push(p);
          if (p.gain) cancelled = true;
        },
        yieldNow: async () => { await new Promise<void>((resolve) => { setTimeout(resolve, 0); }); },
      },
    );
    expect(response).toBeNull();
    expect(progress.filter((p) => p.gain).length).toBe(1);

    const direct = requestUpgradeEvidence(
      { kind: 'preview', build, previewBuild: build },
      { data: testData, index: testIndex },
    );
    const preview = await direct.promise;
    expect(preview?.kind).toBe('preview');
    if (preview && preview.kind === 'preview') expect(preview.previewEvidence).not.toBeNull();
    expect(pendingUpgradeEvidenceRequests()).toBe(0);
    const cancelHandle = requestUpgradeEvidence(
      { kind: 'nextBest', build, targetBuild: build, plan, limit: 3 },
      { data: testData, index: testIndex },
    );
    cancelHandle.cancel();
    expect(await cancelHandle.promise).toBeNull();
    expect(pendingUpgradeEvidenceRequests()).toBe(0);
  });
});

describe('UpgradeImpact async props', () => {
  it('renders lean Simulated placeholders while computing and reuses supplied target evidence', () => {
    const current = createEmptyBuild(testData.meta.snapshot, 'Impact current');
    current.id = 'impact_current';
    const target = createEmptyBuild(testData.meta.snapshot, 'Impact target');
    target.id = 'impact_target';
    const creature = testData.creatures.find((c) => !!c.baseStats && !!c.traitId)!;
    target.party[0] = { ...target.party[0], creatureId: creature.id };
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    const baseProps = {
      build: current,
      previewBuild: target,
      targetBuild: target,
      data: testData,
      index: testIndex,
      diff,
      selectedCount: 1,
      totalCount: 1,
      slotFilter: 'all' as const,
      onSelectSlot: () => undefined,
    };
    const computingHtml = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(UpgradeImpact, {
        ...baseProps, evidenceCurrent: null, evidencePreview: null, evidenceTarget: null, evidenceComputing: true,
      })),
    );
    expect(computingHtml).toContain('Simulated · computing…');
    expect(computingHtml).toContain('data-testid="upgrade-impact-computing"');
    expect(computingHtml).toContain('data-computing="true"');

    const readyHtml = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(UpgradeImpact, {
        ...baseProps,
        evidenceCurrent: evidenceFixture({ score: 50 }),
        evidencePreview: evidenceFixture({ score: 60 }),
        evidenceTarget: evidenceFixture({ score: 77 }),
        evidenceComputing: false,
      })),
    );
    expect(readyHtml).toContain('Simulated · all actions');
    // Target evidence prop is rendered directly (77), never recomputed from targetBuild.
    expect(readyHtml).toContain('Target 77');
    expect(readyHtml).not.toContain('upgrade-impact-computing');
  });
});
