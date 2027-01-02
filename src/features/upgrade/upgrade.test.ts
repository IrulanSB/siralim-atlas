import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AppData, Build, DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';
import { encodeBuild } from '../../lib/codec';
import {
  applyUpgradeActions, buildUpgradePlan, expandPrerequisites, type ApplyUpgradeResult, type UpgradeAction,
} from '../../lib/progression';
import { STAGE_ENVELOPES } from '../../lib/stagePresets';
import { testData, testIndex, makeTestSharedRecord, dataWithShared } from '../playbook/playbookTestFixtures';
import {
  CURRENT_BUILD_TARGET_LABEL,
  UPGRADE_WIZARD_STEPS,
  actionMatchesSlotFilter, actionSlotFilter, buildPastedTarget, buildSavedTarget, buildSharedTarget, buildTargetOptions,
  buildTargetReachedProof, currentBuildTargetOption, defaultUpgradeSelection, dependentActionIds,
  excludeSelfUpgradeTargets, filterUpgradeActionsBySlot, filterUpgradeGroupsByQuery, filterUpgradeGroupsBySlot,
  filterUpgradeTargetOptions, finalizeUpgradeBuild, formatUpgradeSnapshotDate, groupSelectedCosts, groupTotalCosts,
  groupUpgradeActions, groupUpgradeTargetOptions, isSelfUpgradeTarget, nextUpgradeWizardStep, parseUpgradeTargetPaste,
  prevUpgradeWizardStep, readUpgradeRecentKeys, rememberUpgradeTargetKey, resolveTargetState,
  resolveUpgradeSelection, resolveUpgradeWizardStep, sumUpgradeCosts, targetCoalesceKey, targetReachedActions,
  targetSnapshotDate, targetSpecLabel, targetStateFromTarget, targetStateFromTargetKey, targetUrlKey,
  toggleUpgradeAction, uniqueUpgradeName, upgradeCopyName, upgradeCostChips, UPGRADE_CATEGORY_ORDER,
} from './upgradeModel';
import {
  NEXT_BEST_MAX_CANDIDATES, computeNextBestUpgrades, formatScoreGain, isSimulationAffectingAction, scoreDeltaBetween,
  selectNextBestCandidatePlan,
} from './upgradeNextBest';
import {
  buildUpgradeDiff, collectUpgradeDiffChanges, diffFieldKeysForAction, diffFieldKind, filterUpgradeDiffSlots,
  groupUpgradeDiffByCost, groupUpgradeDiffByKind,
} from './upgradeDiff';
import {
  assessEvidenceSanity, assessImpactComparison, deltaDirection, diffKindCounts, diffSlotCounts, evidenceMetricValue,
  formatImpactNumber, formatMetricDelta, impactBarWidths, partyBaseStats, statDeltaRows,
} from './upgradeImpactModel';
import { compactUnmodeledCosts, UpgradeWorkspace } from './UpgradePage';
import { isStageOptimizeRouteState, stageOptimizeRouteState } from './upgradeLinks';

const mockApp = vi.hoisted(() => ({
  data: null as unknown as AppData,
  index: null as unknown as DataIndexes,
  builds: [] as Build[],
  updateBuild: () => undefined,
  importBuild: () => ({ id: 'created_copy' }),
  undoBuild: () => undefined,
}));
vi.mock('../../lib/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/data')>();
  return { ...actual, useAppData: () => ({ data: mockApp.data, index: mockApp.index }) };
});
vi.mock('../../lib/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/store')>();
  return {
    ...actual,
    useBuilds: () => ({
      builds: mockApp.builds,
      updateBuild: mockApp.updateBuild,
      importBuild: mockApp.importBuild,
      undoBuild: mockApp.undoBuild,
      canUndo: () => false,
    }),
  };
});
mockApp.data = testData;
mockApp.index = testIndex;

function fixtureCore() {
  const data = testData;
  const index = testIndex;
  const spec = data.specs.find((s) => s.id === 'spec:cleric') ?? data.specs.find((s) => !s.isChallenge) ?? data.specs[0];
  const creatures = data.creatures.filter((c) => !!c.baseStats && !!c.traitId).slice(0, 6);
  const perks = data.perks.filter((p) => p.specId === spec.id && !p.ascension && p.ranks >= 2).slice(0, 2);
  const anoint = data.perks.find((p) => p.anointmentEligible && !p.ascension);
  const relic = data.relics[0];
  const card = data.cards[0];
  const guild = data.reference.guilds[0];
  const statMod = data.artifactMods.find((m) => m.category === 'stat');
  const trickMod = data.artifactMods.find((m) => m.category === 'trick' && m.key !== 'SPELLGEMSLOTS') ?? data.artifactMods.find((m) => m.category === 'trick');
  const trait = data.traits[0];
  const artifactType = data.rules.artifactTypes[0];
  const spell = data.spells.find((s) => s.klass === creatures[0]?.klass) ?? data.spells[0];
  const gemProp = data.gemProps[0];
  return { data, index, spec, creatures, perks, anoint, relic, card, guild, statMod, trickMod, trait, artifactType, spell, gemProp };
}

function makeTargetBuild(core = fixtureCore()): Build {
  const target = createEmptyBuild(core.data.meta.snapshot, 'Target Build');
  target.specializationId = core.spec.id;
  if (core.creatures[0]) {
    target.party[0] = {
      ...target.party[0],
      creatureId: core.creatures[0].id,
      fusionId: core.creatures[1]?.id ?? null,
      artifact: {
        typeId: core.artifactType.id, tier: 15, extraUpgrade: false,
        statSlots: [core.statMod?.id ?? null, null, null], trickSlots: [core.trickMod?.id ?? null, null], spellSlotId: null,
      },
      artifactTraitId: core.trait.id,
      gems: [
        { spellId: core.spell.id, tier: 5, propertyIds: [core.gemProp.id, null, null] },
        makeEmptyGem(), makeEmptyGem(),
      ],
    };
  }
  if (core.creatures[2]) target.party[1] = { ...target.party[1], creatureId: core.creatures[2].id };
  if (core.perks[0]) {
    target.perkRanks = { [core.perks[0].id]: 1 };
    target.perkOrder = [core.perks[0].id];
  }
  if (core.anoint) target.anointments = [core.anoint.id];
  target.relics = [{ id: 'relic_fixture', relicId: core.relic.id, bearer: 0, rank: 10 }];
  target.cardTargets = { [core.card.id]: 1 };
  target.guildTargets = { [core.guild.id]: 5 };
  return target;
}

function planFixture() {
  const core = fixtureCore();
  const current = createEmptyBuild(core.data.meta.snapshot, 'Current empty build');
  current.id = 'build_current';
  const targetBuild = makeTargetBuild(core);
  targetBuild.id = 'target_build';
  const target = buildSavedTarget(targetBuild);
  const plan = buildUpgradePlan(current, targetBuild, core.data, core.index);
  return { ...core, current, targetBuild, target, plan };
}

function emptyResult(build: Build, overrides: Partial<ApplyUpgradeResult> = {}): ApplyUpgradeResult {
  return { build, validation: [], errors: [], warnings: [], ok: true, exact: true, appliedActionIds: [], ...overrides };
}

function evidence(overrides: Partial<SharedBuildEvidence> = {}): SharedBuildEvidence {
  return {
    kind: 'simulated', generatedAt: '2026-12-20T00:00:00.000Z', dataVersion: 'test',
    coverage: { exact: 2, approx: 1, unmodeled: 1, exactPct: 50, approxPct: 25, modeledPct: 75, unmodeledPct: 25 },
    dummy: { expectedDamage: 1200, ttkTurns: 3, speed: 80, consistencyPct: 70 },
    enemy: { survivabilityPct: 40, control: 1.25, reliabilityPct: 65, ttkTurns: 4, enemyHpRemainingPct: 25 },
    score: 55, ...overrides,
  };
}

describe('upgrade targets, parsing, selection and groups', () => {
  const core = fixtureCore();
  const targetBuild = makeTargetBuild(core);
  targetBuild.id = 'target_build';
  const current = createEmptyBuild(core.data.meta.snapshot, 'Current');

  it('converts saved/shared/pasted targets, sorts options by spec match, resolves state and finalizes origins', () => {
    const saved = buildSavedTarget({ ...current, id: 'saved_a', name: 'Alpha', specializationId: core.spec.id });
    expect(saved).toMatchObject({ kind: 'saved', label: 'Alpha' });
    expect(targetSpecLabel(saved, core.index)).toBe(core.spec.name);
    const sharedRecord = makeTestSharedRecord(
      { ...current, id: 'shared_src', specializationId: core.spec.id },
      { id: 'shared:test-record', slug: 'test-record', name: 'Shared Cleric' },
    );
    const sharedTarget = buildSharedTarget(sharedRecord);
    expect(sharedTarget.kind).toBe('shared');
    expect(sharedTarget.build.originSharedId).toBe(sharedRecord.id);
    expect(sharedTarget).toMatchObject({ label: 'Shared Cleric' });
    expect(sharedTarget.sublabel).toContain('Shared build');
    expect(targetSpecLabel(sharedTarget, core.index)).toBe('Evoker');
    const pasted = buildPastedTarget({ ...targetBuild, name: 'Pasted Target' });
    expect(pasted).toMatchObject({ kind: 'pasted', label: 'Pasted Target' });
    expect(pasted.key).toContain('pasted:');
    expect(targetSpecLabel(pasted, core.index)).toBe(core.spec.name);
    expect(targetSpecLabel(buildSavedTarget({ ...current, id: 'x', specializationId: null }), core.index)).toBe('No specialization');
    expect(targetSpecLabel(buildSavedTarget({ ...current, id: 'y', specializationId: 'spec:missing' }), core.index)).toBe('Unknown specialization');

    const savedA = { ...current, id: 'saved_a', name: 'Alpha', specializationId: core.spec.id };
    const savedB = { ...current, id: 'saved_b', name: 'Beta', specializationId: 'spec:evoker' };
    const sharedOption = makeTestSharedRecord(savedA, { id: 'shared:test-record', slug: 'test-record', name: 'Shared Cleric' });
    const options = buildTargetOptions([savedA, savedB], dataWithShared(sharedOption), core.spec.id);
    expect(options.map((o) => [o.target.kind, o.target.label, o.specMatched])).toEqual([
      ['saved', 'Alpha', true], ['saved', 'Beta', false], ['shared', 'Shared Cleric', true],
    ]);

    expect(resolveTargetState(targetStateFromTarget(saved), [current, saved.build], core.data)?.key).toBe('saved:saved_a');
    expect(resolveTargetState({ kind: 'saved', buildId: 'missing' }, [current], core.data)).toBeNull();
    const shared = makeTestSharedRecord(current, { id: 'shared:r1', slug: 'r1' });
    const appData: AppData = dataWithShared(shared);
    expect(resolveTargetState({ kind: 'shared', recordId: shared.id }, [current], appData)?.kind).toBe('shared');
    const pastedTarget = buildPastedTarget({ ...targetBuild, name: 'Pasted target' });
    expect(resolveTargetState(targetStateFromTarget(pastedTarget), [current], core.data)?.label).toBe('Pasted target');
    expect(resolveTargetState(null, [current], core.data)).toBeNull();

    const target = buildSavedTarget(targetBuild);
    expect(targetCoalesceKey(target)).toBe('upgrade:saved:target_build');
    expect(targetCoalesceKey(buildPastedTarget(targetBuild))).toBe('upgrade:pasted:target_build');
    expect(targetCoalesceKey(buildSharedTarget(shared))).toBe('upgrade:shared:shared:r1');
    expect(upgradeCopyName('My Build', target, true)).toBe('My Build — Target Build');
    expect(upgradeCopyName('My Build', target, false)).toBe('My Build (copy)');
    expect(upgradeCopyName('x'.repeat(90), target, false).length).toBeLessThanOrEqual(80);
    expect(upgradeCopyName('  ', target, false)).toBe('Untitled build (copy)');
    expect(uniqueUpgradeName(['My Build', 'My Build (2)'], 'My Build')).toBe('My Build (3)');
    expect(uniqueUpgradeName([], 'Fresh')).toBe('Fresh');

    const currentWithOldOrigin: Build = { ...current, originSharedId: 'shared:old' };
    const savedWithShared: Build = { ...current, id: 'saved_from_shared', name: 'Saved shared copy', originSharedId: 'shared:saved' };
    expect(finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildSavedTarget(savedWithShared)).originSharedId).toBe('shared:saved');
    expect(finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: false }), buildSavedTarget(savedWithShared)).originSharedId).toBe('shared:old');
    expect(finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildSavedTarget({ ...current, id: 'saved_plain', name: 'Plain saved' })).originSharedId).toBeUndefined();
    const finalizeShared: SharedBuildRecord = makeTestSharedRecord(current, { id: 'shared:finalize', slug: 'finalize' });
    expect(finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildSharedTarget(finalizeShared)).originSharedId).toBe('shared:finalize');
    expect(finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildPastedTarget({ ...current, id: 'pasted_plain', name: 'Pasted plain' })).originSharedId).toBeUndefined();
  });

  it('parses SA1 share codes, import links and playbook bundles and rejects build JSON with clear errors', () => {
    const parseTarget = makeTargetBuild(core);
    parseTarget.name = 'Pasted Share Target';
    const code = encodeBuild(parseTarget);
    const res = parseUpgradeTargetPaste(code, core.data, core.index);
    expect(res.error).toBeNull();
    expect(res.target?.kind).toBe('pasted');
    expect(res.target?.label).toBe('Pasted Share Target');
    expect(res.target?.build).toMatchObject({ specializationId: core.spec.id });
    expect(res.target?.build.party[0].creatureId).toBe(parseTarget.party[0].creatureId);
    expect(targetSpecLabel(res.target!, core.index)).toBe(core.spec.name);
    expect(parseUpgradeTargetPaste(`https://atlas.example.test/#/import/${code}`, core.data, core.index).target?.label).toBe('Pasted Share Target');

    const jsonRes = parseUpgradeTargetPaste(JSON.stringify(parseTarget), core.data, core.index);
    expect(jsonRes.target).toBeNull();
    expect(jsonRes.error).toMatch(/playbook bundle/i);
    const legacy = {
      format: 'siralim-atlas-playbook-json', version: 1, exportedAt: '2026-12-22T12:00:00.000Z',
      snapshot: null, build: { ...parseTarget, originCommunityId: 'community:old', notes: 'My own note.' },
    };
    const legacyRes = parseUpgradeTargetPaste(JSON.stringify(legacy), core.data, core.index);
    expect(legacyRes.error).toBeNull();
    expect((legacyRes.target?.build as (Build & { originCommunityId?: string })).originCommunityId).toBeUndefined();
    expect(legacyRes.target?.build.notes).toBe('My own note.');

    const bundle = {
      format: 'siralim-atlas-playbook-json', version: 1, exportedAt: '2026-12-22T12:00:00.000Z',
      snapshot: { capturedAt: '2026-12-22T12:00:00.000Z' },
      playbookConfig: {
        version: 2, preset: 'compact', sections: ['summary', 'slots'], pageSize: 'a4', margins: 'standard',
        colorMode: 'color', assumptions: 'summary',
        detail: { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: false },
        hideCompleted: false,
      },
      build: parseTarget,
    };
    const bundleRes = parseUpgradeTargetPaste(JSON.stringify(bundle), core.data, core.index);
    expect(bundleRes).toMatchObject({ error: null, sourceFormat: 'playbook-json', playbookConfig: { preset: 'compact', sections: ['summary', 'slots'] } });
    expect(bundleRes.target?.label).toBe('Pasted Share Target');
    expect(bundleRes.target?.build.specializationId).toBe(core.spec.id);
    const missingBuild = parseUpgradeTargetPaste(JSON.stringify({ ...bundle, build: undefined }), core.data, core.index);
    expect(missingBuild.target).toBeNull();
    expect(missingBuild.error).toMatch(/missing its build/i);
    const badBuild = parseUpgradeTargetPaste(JSON.stringify({ ...bundle, build: { foo: 1 } }), core.data, core.index);
    expect(badBuild.target).toBeNull();
    expect(badBuild.error).toMatch(/does not contain a Siralim Atlas build/i);

    expect(parseUpgradeTargetPaste('', core.data, core.index).target).toBeNull();
    expect(parseUpgradeTargetPaste('   ', core.data, core.index).error).toMatch(/Paste a share code/);
    expect(parseUpgradeTargetPaste('SA1not-a-real-code', core.data, core.index).error).toMatch(/could not be decoded|incomplete/i);
    expect(parseUpgradeTargetPaste('{not json', core.data, core.index).error).toMatch(/JSON could not be parsed/);
    expect(parseUpgradeTargetPaste('{"foo":1}', core.data, core.index).error).toMatch(/Only Playbook bundle/i);
    expect(parseUpgradeTargetPaste('https://example.test/nope', core.data, core.index).target).toBeNull();
    expect(parseUpgradeTargetPaste('https://example.test/nope', core.data, core.index).error).toBeTruthy();
  });

  it('expands prerequisites, cascades dependent actions, applies previews and groups/costs actions', () => {
    const { plan, current: planCurrent, targetBuild: planTarget, data, index } = planFixture();
    const propId = 'slot-0-gem-0-prop-0';
    expect(plan.actions.some((a) => a.id === propId)).toBe(true);
    const raw = toggleUpgradeAction(plan, new Set<string>(), propId);
    expect([...raw!]).toEqual([propId]);
    const selection = resolveUpgradeSelection(plan, raw);
    for (const id of ['slot-0-gem-0-spell', 'slot-0-gem-0-tier', 'slot-0-creature']) {
      expect(selection.effectiveSet.has(id), id).toBe(true);
      expect(selection.autoIds, id).toContain(id);
    }
    expect(selection.autoIds).not.toContain(propId);
    const order = plan.actions.map((a) => a.id);
    const idx = selection.effectiveIds.map((id) => order.indexOf(id));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(selection.summary.totalActions).toBe(selection.actions.length);

    const dependents = dependentActionIds(plan, 'slot-0-creature');
    expect(dependents).toEqual(expect.arrayContaining([
      'slot-0-artifact-type', 'slot-0-artifact-tier', 'slot-0-artifact-stat-0', 'slot-0-artifact-trick-0',
      'slot-0-gem-0-spell', 'slot-0-gem-0-tier', 'slot-0-gem-0-prop-0',
    ]));
    expect(dependents).not.toContain('slot-1-creature');
    const all = resolveUpgradeSelection(plan, null);
    expect(all.effectiveIds).toEqual(plan.actions.map((a) => a.id));
    expect(all.autoIds).toEqual([]);
    const after = toggleUpgradeAction(plan, null, 'slot-0-creature')!;
    expect(after.has('slot-0-creature')).toBe(false);
    for (const id of dependents) expect(after.has(id), id).toBe(false);
    expect(after.has('slot-1-creature')).toBe(true);
    const afterSelection = resolveUpgradeSelection(plan, after);
    expect(afterSelection.effectiveSet.has('slot-0-artifact-type')).toBe(false);
    expect(afterSelection.effectiveSet.has('slot-1-creature')).toBe(true);
    const restore = toggleUpgradeAction(plan, after, 'slot-0-creature')!;
    expect(restore.has('slot-0-creature')).toBe(true);
    expect(restore.has('slot-0-artifact-type')).toBe(false);
    expect(toggleUpgradeAction(plan, new Set(['slot-0-gem-0-prop-0']), 'slot-0-creature')!.size).toBe(0);

    const partialSelection = resolveUpgradeSelection(plan, new Set(['perk-order']));
    expect(partialSelection.effectiveSet.has('specialization')).toBe(true);
    expect(partialSelection.effectiveSet.has('perk-order')).toBe(true);
    const partial = applyUpgradeActions(planCurrent, planTarget, plan, partialSelection.effectiveIds, data, index);
    expect(partial).toMatchObject({ ok: true, exact: false });
    expect(partial.appliedActionIds).toEqual(partialSelection.effectiveIds);
    const full = applyUpgradeActions(planCurrent, planTarget, plan, plan.actions.map((a) => a.id), data, index);
    expect(full).toMatchObject({ ok: true, exact: true });

    const groups = groupUpgradeActions(plan.actions);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups[0].category).toBe('specialization');
    const groupOrder = groups.map((g) => UPGRADE_CATEGORY_ORDER.indexOf(g.category));
    expect(groupOrder).toEqual([...groupOrder].sort((a, b) => a - b));
    expect(groups.reduce((sum, g) => sum + g.actions.length, 0)).toBe(plan.actions.length);
    expect(groups.find((g) => g.category === 'artifact-type')?.label).toBe('Artifact type');
    expect(groups.find((g) => g.category === 'relic')?.label).toBe('Relics');
    const zeroChips = upgradeCostChips(plan.summary.cost, { includeZero: true });
    expect(zeroChips.map((c) => c.key)).toEqual(['brimstone', 'piety', 'perkPoints', 'cardCopies', 'guildRanks', 'netherRarity']);
    expect(zeroChips.map((c) => c.label)).toEqual(['Brimstone', 'Piety', 'Perk points', 'Card copies', 'Guild ranks', 'Nether rarity']);
    const nonzero = upgradeCostChips(plan.summary.cost);
    expect(nonzero.length).toBeGreaterThan(0);
    expect(nonzero.every((c) => c.value > 0)).toBe(true);
    expect(upgradeCostChips({ brimstone: 1200, piety: 504900, unmodeled: ['note'] }).map((c) => [c.key, c.text]))
      .toEqual([['brimstone', '1,200'], ['piety', '504,900']]);
    expect(upgradeCostChips({})).toEqual([]);

    const allCost = sumUpgradeCosts(plan.actions);
    expect(allCost).toEqual(plan.summary.cost);
    const relicGroup = groups.find((g) => g.category === 'relic')!;
    expect(groupTotalCosts(relicGroup).piety).toBe(plan.summary.cost.piety);
    expect(groupSelectedCosts(relicGroup, new Set())).toMatchObject({ piety: 0, unmodeled: [] });
    const selectedCost = groupSelectedCosts(relicGroup, new Set(relicGroup.actions.map((a) => a.id)));
    expect(selectedCost.piety).toBe(groupTotalCosts(relicGroup).piety);
    const cardGroup = groups.find((g) => g.category === 'card')!;
    const firstCard = cardGroup.actions[0];
    expect(groupSelectedCosts(cardGroup, new Set([firstCard.id])).cardCopies).toBeGreaterThan(0);
    expect(groupTotalCosts(cardGroup).cardCopies).toBeGreaterThanOrEqual(groupSelectedCosts(cardGroup, new Set([firstCard.id])).cardCopies);
    const totals = groups.reduce((acc, g) => {
      const c = groupTotalCosts(g);
      acc.brimstone += c.brimstone; acc.piety += c.piety; acc.cardCopies += c.cardCopies;
      acc.guildRanks += c.guildRanks; acc.perkPoints += c.perkPoints; acc.netherRarity += c.netherRarity;
      return acc;
    }, { brimstone: 0, piety: 0, cardCopies: 0, guildRanks: 0, perkPoints: 0, netherRarity: 0 });
    expect(totals).toEqual({
      brimstone: allCost.brimstone, piety: allCost.piety, cardCopies: allCost.cardCopies,
      guildRanks: allCost.guildRanks, perkPoints: allCost.perkPoints, netherRarity: allCost.netherRarity,
    });
  });

  it('maps slot/team filters, safe defaults, legality pruning and target option grouping (no plan presets)', () => {
    const { plan, targetBuild: planTarget, current: planCurrent, data, index } = planFixture();
    const reversePlan = buildUpgradePlan(planTarget, planCurrent, data, index);
    expect(reversePlan.actions.some((a) => a.destructive || a.downgrade)).toBe(true);
    const defaultSafe = defaultUpgradeSelection(reversePlan);
    const byId = new Map(reversePlan.actions.map((a) => [a.id, a]));
    for (const id of defaultSafe) {
      const action = byId.get(id)!;
      expect(action.destructive, id).toBe(false);
      expect(action.downgrade, id).toBe(false);
    }
    const expectedDefault = reversePlan.actions.filter((action) => {
      if (action.destructive || action.downgrade) return false;
      return expandPrerequisites(reversePlan, [action.id]).every((id) => {
        const dep = byId.get(id)!;
        return !dep.destructive && !dep.downgrade;
      });
    }).map((a) => a.id);
    expect([...defaultSafe]).toEqual(expectedDefault);
    const safeSelection = resolveUpgradeSelection(reversePlan, defaultSafe);
    expect(safeSelection.effectiveIds.every((id) => {
      const a = byId.get(id)!;
      return !a.destructive && !a.downgrade;
    })).toBe(true);

    const groups = groupUpgradeActions(plan.actions);
    expect(actionSlotFilter({ slotIndex: 0 })).toBe('slot-1');
    expect(actionSlotFilter({ slotIndex: 5 })).toBe('slot-6');
    expect(actionSlotFilter({})).toBe('team');
    expect(actionMatchesSlotFilter({ slotIndex: 1 }, 'slot-2')).toBe(true);
    expect(actionMatchesSlotFilter({ slotIndex: 1 }, 'team')).toBe(false);
    expect(actionMatchesSlotFilter({}, 'all')).toBe(true);
    const slot1 = filterUpgradeActionsBySlot(plan.actions, 'slot-1');
    expect(slot1.length).toBeGreaterThan(0);
    expect(slot1.every((a) => a.slotIndex === 0)).toBe(true);
    const teamActions = filterUpgradeActionsBySlot(plan.actions, 'team');
    expect(teamActions.length).toBeGreaterThan(0);
    expect(teamActions.every((a) => a.slotIndex === undefined)).toBe(true);
    expect(filterUpgradeActionsBySlot(plan.actions, 'all').length).toBe(plan.actions.length);
    const slot1Groups = filterUpgradeGroupsBySlot(groups, 'slot-1');
    expect(slot1Groups.every((g) => g.actions.every((a) => a.slotIndex === 0) && g.actions.length > 0)).toBe(true);
    expect(slot1Groups.map((g) => g.category)).toContain('creature');
    expect(slot1Groups.map((g) => g.category)).not.toContain('specialization');
    const teamGroups = filterUpgradeGroupsBySlot(groups, 'team');
    expect(teamGroups.every((g) => g.actions.every((a) => a.slotIndex === undefined))).toBe(true);
    expect(teamGroups.map((g) => g.category)).toEqual(expect.arrayContaining(['specialization', 'relic']));
    expect(teamGroups.map((g) => g.category)).not.toContain('creature');
    expect(filterUpgradeGroupsBySlot(groups, 'slot-6')).toEqual([]);
    expect(filterUpgradeGroupsBySlot(groups, 'all').reduce((n, g) => n + g.actions.length, 0)).toBe(plan.actions.length);

    const safeDefault = defaultUpgradeSelection(plan);
    expect(safeDefault.size).toBeGreaterThan(0);
    expect(safeDefault.size).toBeLessThanOrEqual(plan.actions.length);
    const defaultSelection = resolveUpgradeSelection(plan, safeDefault);
    expect(defaultSelection.summary).toMatchObject({ destructiveCount: 0, downgradeCount: 0, requiresConfirmation: false });
    const reverseSafe = defaultUpgradeSelection(reversePlan);
    expect(reverseSafe.size).toBeLessThan(reversePlan.actions.length);

    const eligible = [...new Set(data.perks.filter((p) => p.anointmentEligible && !p.ascension).map((p) => p.id))];
    expect(eligible.length).toBeGreaterThanOrEqual(10);
    const base = createEmptyBuild(data.meta.snapshot, 'Current anoints');
    base.specializationId = data.specs[0]?.id ?? null;
    const target = structuredClone(base);
    base.anointments = eligible.slice(0, 5);
    target.anointments = eligible.slice(5, 10);
    const capPlan = buildUpgradePlan(base, target, data, index);
    const rawSafe = defaultUpgradeSelection(capPlan);
    expect(rawSafe.size).toBe(5);
    expect(applyUpgradeActions(base, target, capPlan, resolveUpgradeSelection(capPlan, rawSafe).effectiveIds, data, index).ok).toBe(false);
    const safe = defaultUpgradeSelection(capPlan, { current: base, target, data, index });
    expect(safe.size).toBe(0);
    const applied = applyUpgradeActions(base, target, capPlan, resolveUpgradeSelection(capPlan, safe).effectiveIds, data, index);
    expect(applied).toMatchObject({ ok: true, build: { anointments: expect.arrayContaining([]) } });
    expect(applied.build.anointments).toHaveLength(5);
    const base2 = structuredClone(base);
    base2.anointments = eligible.slice(0, 3);
    const target2 = structuredClone(base2);
    target2.anointments = eligible.slice(5, 10);
    const plan2 = buildUpgradePlan(base2, target2, data, index);
    const safe2 = defaultUpgradeSelection(plan2, { current: base2, target: target2, data, index });
    expect(safe2.size).toBe(2);
    expect([...safe2].every((id) => plan2.actions.find((a) => a.id === id)?.category === 'anointment')).toBe(true);
    expect(applyUpgradeActions(base2, target2, plan2, resolveUpgradeSelection(plan2, safe2).effectiveIds, data, index).build.anointments).toHaveLength(5);
    const relicCur = createEmptyBuild(data.meta.snapshot, 'Current relic');
    relicCur.relics = [{ id: 'relic_plan_cur', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
    const relicTarget = structuredClone(relicCur);
    relicTarget.relics = [{ id: 'relic_plan_new', relicId: data.relics[1].id, bearer: 0, rank: 1 }];
    const relicPlan = buildUpgradePlan(relicCur, relicTarget, data, index);
    const relicSafe = defaultUpgradeSelection(relicPlan, { current: relicCur, target: relicTarget, data, index });
    expect(relicSafe.size).toBe(0);
    expect(applyUpgradeActions(relicCur, relicTarget, relicPlan, resolveUpgradeSelection(relicPlan, relicSafe).effectiveIds, data, index).build.relics).toHaveLength(1);

    const cur = createEmptyBuild(core.data.meta.snapshot, 'Current');
    const a = { ...cur, id: 'saved_a', name: 'Alpha Cleric', specializationId: core.spec.id };
    const b = { ...cur, id: 'saved_b', name: 'Beta Evoker', specializationId: 'spec:evoker' };
    const c = { ...cur, id: 'saved_c', name: 'Gamma Cleric', specializationId: core.spec.id };
    const savedTargets = [a, b, c].map((build) => buildSavedTarget(build));
    const targetOptions = savedTargets.map((t) => ({ target: t, specMatched: core.spec.id === t.build.specializationId }));
    const ordered = [targetOptions[0], targetOptions[2], targetOptions[1]];
    const optionGroups = groupUpgradeTargetOptions(ordered, '', ['saved:saved_c']);
    expect(optionGroups.map((g) => [g.key, g.label, g.options.map((o) => o.target.build.id)])).toEqual([
      ['recent', 'Recent', ['saved_c']], ['same-spec', 'Same specialization', ['saved_a']], ['other', 'Other specializations', ['saved_b']],
    ]);
    expect(groupUpgradeTargetOptions(ordered, 'gamma', []).map((g) => g.options.map((o) => o.target.build.id))).toEqual([['saved_c']]);
    expect(filterUpgradeTargetOptions(ordered, 'evoker').map((o) => o.target.build.id)).toEqual(['saved_b']);
    expect(groupUpgradeTargetOptions(ordered, 'zzz', []).length).toBe(0);
    const fakeStore = {
      map: new Map<string, string>(),
      getItem(k: string) { return this.map.get(k) ?? null; },
      setItem(k: string, v: string) { this.map.set(k, v); },
    };
    expect(readUpgradeRecentKeys(fakeStore)).toEqual([]);
    expect(rememberUpgradeTargetKey('saved:a', fakeStore)).toEqual(['saved:a']);
    expect(rememberUpgradeTargetKey('saved:b', fakeStore)).toEqual(['saved:b', 'saved:a']);
    expect(rememberUpgradeTargetKey('saved:a', fakeStore)).toEqual(['saved:a', 'saved:b']);
    expect(readUpgradeRecentKeys(fakeStore)).toEqual(['saved:a', 'saved:b']);
  });

  it('detects self targets, labels the current-build row and builds reached proof/next steps', () => {
    const currentBuild: Build = {
      ...createEmptyBuild(core.data.meta.snapshot, 'Current'), id: 'build_current', name: 'Current Build', specializationId: core.spec.id,
    };
    const other: Build = { ...currentBuild, id: 'build_other', name: 'Other Build' };
    const options = [currentBuild, other].map((build) => ({ target: buildSavedTarget(build), specMatched: true }));
    expect(isSelfUpgradeTarget(options[0].target, currentBuild.id)).toBe(true);
    expect(isSelfUpgradeTarget(options[1].target, currentBuild.id)).toBe(false);
    expect(isSelfUpgradeTarget(buildPastedTarget(currentBuild), currentBuild.id)).toBe(false);
    expect(isSelfUpgradeTarget(buildSavedTarget(currentBuild), '')).toBe(false);
    expect(excludeSelfUpgradeTargets(options, currentBuild.id).map((o) => o.target.kind === 'saved' ? o.target.build.id : '')).toEqual(['build_other']);
    expect(excludeSelfUpgradeTargets(options, 'some_other_build')).toHaveLength(2);
    expect(CURRENT_BUILD_TARGET_LABEL).toBe('This build — current');
    const row = currentBuildTargetOption(currentBuild);
    expect(row.target).toMatchObject({ kind: 'saved', key: 'saved:build_current' });
    expect(targetSpecLabel(row.target, core.index)).toBe(core.spec.name);

    expect(targetReachedActions('demo_hk_mid').map((a) => [a.id, a.label, a.to ?? null, !!a.primary])).toEqual([
      ['optimize', 'Run Optimize on this build', '/build/demo_hk_mid/numbers?tab=optimize', true],
      ['compare', 'Compare with target', '/build/demo_hk_mid/compare', false],
      ['choose-target', 'Choose another target', null, false],
      ['save-new', 'Save as new build', null, false],
    ]);
    const proofTargetBuild = makeTargetBuild(core);
    proofTargetBuild.id = 'target_build';
    proofTargetBuild.updatedAt = '2026-12-20T18:40:00.000Z';
    const proofTarget = buildSavedTarget(proofTargetBuild);
    const reached = buildTargetReachedProof({ target: proofTarget, mode: 'reached', sectionCount: 7 });
    expect(reached).toMatchObject({
      headline: `Target reached — matches ${proofTarget.label}`,
      proofLine: '0 differences across 7 sections · snapshot Dec 20, 2026',
      snapshotDate: 'Dec 20, 2026', sectionCount: 7,
    });
    expect(buildTargetReachedProof({ target: proofTarget, mode: 'already', sectionCount: 7 }).headline).toBe(`Already matches ${proofTarget.label}`);
    expect(formatUpgradeSnapshotDate('2026-12-20T23:59:00.000Z')).toBe('Dec 20, 2026');
    expect(formatUpgradeSnapshotDate('not-a-date')).toBeNull();
    expect(formatUpgradeSnapshotDate('')).toBeNull();
    expect(formatUpgradeSnapshotDate(null)).toBeNull();
    expect(targetSnapshotDate(proofTarget)).toBe('Dec 20, 2026');
    const noDateTarget = buildPastedTarget({ ...proofTargetBuild, updatedAt: '', createdAt: '' });
    expect(targetSnapshotDate(noDateTarget)).toBeNull();
    expect(buildTargetReachedProof({ target: noDateTarget, mode: 'already', sectionCount: 1 })).toMatchObject({
      proofLine: '0 differences across 1 section', snapshotDate: null,
    });
    expect(buildTargetReachedProof({ target: proofTarget, mode: 'reached', sectionCount: 7, snapshotAt: null }).proofLine)
      .toBe('0 differences across 7 sections');
  });
});

describe('upgrade diff, impact helpers, cost compaction and stage routes', () => {
  function diffBuilds() {
    const spec = testData.specs.find((s) => s.id === 'spec:cleric') ?? testData.specs.find((s) => !s.isChallenge) ?? testData.specs[0];
    const creatures = testData.creatures.filter((c) => !!c.baseStats && !!c.traitId).slice(0, 4);
    const relic = testData.relics[0];
    const card = testData.cards[0];
    const guild = testData.reference.guilds[0];
    const artifactType = testData.rules.artifactTypes[0];
    const statMod = testData.artifactMods.find((m) => m.category === 'stat');
    const trickMod = testData.artifactMods.find((m) => m.category === 'trick' && m.key !== 'SPELLGEMSLOTS') ?? testData.artifactMods.find((m) => m.category === 'trick');
    const trait = testData.traits[0];
    const spell = testData.spells.find((s) => s.klass === creatures[0]?.klass) ?? testData.spells[0];
    const gemProp = testData.gemProps[0];
    const current = createEmptyBuild(testData.meta.snapshot, 'Current');
    current.party[0] = { ...current.party[0], creatureId: creatures[0].id };
    current.specializationId = spec.id;
    const target = createEmptyBuild(testData.meta.snapshot, 'Target');
    target.specializationId = spec.id;
    target.party[0] = {
      ...target.party[0], creatureId: creatures[0].id, fusionId: creatures[1].id,
      artifact: {
        typeId: artifactType.id, tier: 15, extraUpgrade: false,
        statSlots: [statMod?.id ?? null, null, null], trickSlots: [trickMod?.id ?? null, null], spellSlotId: null,
      },
      artifactTraitId: trait.id,
      gems: [
        { spellId: spell.id, tier: 5, propertyIds: [gemProp.id, null, null] },
        makeEmptyGem(), makeEmptyGem(),
      ],
    };
    target.party[1] = { ...target.party[1], creatureId: creatures[2].id };
    target.relics = [{ id: 'relic_fixture', relicId: relic.id, bearer: 0, rank: 10 }];
    target.cardTargets = { [card.id]: 1 };
    target.guildTargets = { [guild.id]: 5 };
    return { current, target };
  }

  it('builds slot/team diffs with added/changed/removed statuses, reverse direction and zero-change builds', () => {
    const { current, target } = diffBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    expect(diff.slots.map((s) => s.key)).toEqual(['slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5', 'slot-6', 'team']);
    expect(diff.slots[6].label).toBe('Team');
    const slot1 = diff.slots[0];
    const byKey = new Map(slot1.fields.map((f) => [f.key, f]));
    expect(byKey.get('slot-1:creature')?.status).toBe('unchanged');
    for (const key of ['slot-1:fusion', 'slot-1:fused-trait', 'slot-1:artifact-type', 'slot-1:artifact-stat-1', 'slot-1:artifact-trick-1', 'slot-1:artifact-trait', 'slot-1:gem-1']) {
      expect(byKey.get(key)?.status, key).toBe('added');
    }
    expect(byKey.get('slot-1:artifact-tier')?.status).toBe('changed');
    expect(byKey.get('slot-1:gem-1')?.to).toContain('T5');
    expect(byKey.get('slot-1:gem-slots')).toBeUndefined();
    expect(diff.slots[1].fields.find((f) => f.key === 'slot-2:creature')?.status).toBe('added');
    expect(diff.slots[1].changed).toBeGreaterThan(0);
    const team = diff.slots[6];
    expect(team.fields.find((f) => f.key === 'team:specialization')?.status).toBe('unchanged');
    for (const key of ['team:relics', 'team:cards', 'team:guilds']) expect(team.fields.find((f) => f.key === key)?.status, key).toBe('added');
    expect(diff.changed).toBe(diff.added + diff.removed + diff.modified);
    expect(diff.changed).toBeGreaterThan(0);
    expect(diff.slotsChanged).toBeGreaterThan(0);
    expect(diff.slots[2].changed).toBe(0);
    expect(diff.slots[2].fields.every((f) => f.status === 'unchanged')).toBe(true);

    const reverse = buildUpgradeDiff(target, current, testData, testIndex);
    const revSlot1 = new Map(reverse.slots[0].fields.map((f) => [f.key, f]));
    expect(revSlot1.get('slot-1:fusion')?.status).toBe('removed');
    expect(revSlot1.get('slot-1:artifact-type')?.status).toBe('removed');
    expect(revSlot1.get('slot-1:artifact-tier')?.status).toBe('changed');
    expect(reverse.removed).toBeGreaterThan(0);
    expect(reverse.added).toBe(0);

    const same = buildUpgradeDiff(current, { ...current, name: 'Renamed', notes: 'Other note' }, testData, testIndex);
    expect(same).toMatchObject({ changed: 0, slotsChanged: 0 });
    expect(same.slots).toHaveLength(7);
    expect(same.slots.every((s) => s.changed === 0 && s.fields.length > 0)).toBe(true);
    expect(same.unchanged).toBeGreaterThan(0);
    expect(collectUpgradeDiffChanges(same)).toEqual([]);
  });

  it('filters diff slots, maps action keys and groups rows by kind and cost', () => {
    const { current, target } = diffBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    expect(filterUpgradeDiffSlots(diff.slots, 'slot-1', false).map((s) => s.key)).toEqual(['slot-1']);
    expect(filterUpgradeDiffSlots(diff.slots, 'slot-1', false)[0].fields.length).toBe(diff.slots[0].fields.length);
    expect(filterUpgradeDiffSlots(diff.slots, 'team', false).map((s) => s.key)).toEqual(['team']);
    const changedOnly = filterUpgradeDiffSlots(diff.slots, 'all', true);
    const flat = changedOnly.flatMap((s) => s.fields);
    expect(flat.length).toBe(diff.changed);
    expect(flat.every((f) => f.status !== 'unchanged')).toBe(true);
    expect(changedOnly.find((s) => s.key === 'slot-3')?.fields).toEqual([]);

    const keys = new Set(diff.slots.flatMap((s) => s.fields.map((f) => f.key)));
    const actions = buildUpgradePlan(current, target, testData, testIndex).actions;
    const byId = new Map(actions.map((a) => [a.id, a]));
    const expectKeys = (id: string, expected: string[]) => {
      const action = byId.get(id) as UpgradeAction | undefined;
      expect(action, id).toBeTruthy();
      expect(diffFieldKeysForAction(action!)).toEqual(expected);
      for (const key of expected) expect(keys.has(key), `${id} -> ${key}`).toBe(true);
    };
    expectKeys('slot-0-artifact-type', ['slot-1:artifact-type']);
    expectKeys('slot-0-artifact-tier', ['slot-1:artifact-tier']);
    expectKeys('slot-0-artifact-stat-0', ['slot-1:artifact-stat-1']);
    expectKeys('slot-0-artifact-trick-0', ['slot-1:artifact-trick-1']);
    expectKeys('slot-0-artifact-trait', ['slot-1:artifact-trait']);
    expectKeys('slot-0-gem-0-spell', ['slot-1:gem-1']);
    expectKeys('slot-0-gem-0-tier', ['slot-1:gem-1']);
    expectKeys('slot-0-gem-0-prop-0', ['slot-1:gem-1']);
    expectKeys('slot-0-fusion', ['slot-1:fusion', 'slot-1:fused-trait']);
    expect(diffFieldKeysForAction({ id: 'specialization', category: 'specialization' })).toEqual(['team:specialization']);
    expect(diffFieldKeysForAction({ id: 'perk-rank:p', category: 'perk' })).toEqual(['team:perks']);
    expect(diffFieldKeysForAction({ id: 'perk-order', category: 'perk-order' })).toEqual(['team:perk-order']);
    expect(diffFieldKeysForAction({ id: 'anointment-add:x', category: 'anointment' })).toEqual(['team:anointments']);
    expect(diffFieldKeysForAction({ id: 'ascension-all-specs', category: 'ascension' })).toEqual(['team:ascension']);
    expectKeys(`relic-add:${testData.relics[0].id}`, ['team:relics']);
    expect(diffFieldKeysForAction(actions.find((a) => a.category === 'card')!)).toEqual(['team:cards']);
    expect(diffFieldKeysForAction(actions.find((a) => a.category === 'guild')!)).toEqual(['team:guilds']);

    expect(diffFieldKind('slot-1:creature')).toBe('creature');
    expect(diffFieldKind('slot-1:fusion')).toBe('fusion');
    expect(diffFieldKind('slot-1:innate-trait')).toBe('traits');
    expect(diffFieldKind('slot-1:artifact-tier')).toBe('artifact');
    expect(diffFieldKind('slot-1:gem-1')).toBe('gems');
    expect(diffFieldKind('slot-1:nether')).toBe('nether');
    expect(diffFieldKind('team:perks')).toBe('team');
    const kinds = groupUpgradeDiffByKind(diff.slots);
    expect(kinds.map((g) => g.key)).toEqual(['creature', 'fusion', 'traits', 'artifact', 'gems', 'team']);
    expect(kinds.reduce((sum, g) => sum + g.total, 0)).toBe(diff.slots.reduce((sum, s) => sum + s.fields.length, 0));
    expect(kinds.reduce((sum, g) => sum + g.changed, 0)).toBe(diff.changed);
    expect(kinds.find((g) => g.key === 'artifact')!.entries.every((e) => e.slotLabel && e.field.key.includes('artifact'))).toBe(true);
    const plan = buildUpgradePlan(current, target, testData, testIndex);
    const costGroups = groupUpgradeDiffByCost(diff.slots, plan.actions);
    expect(costGroups.length).toBeGreaterThan(0);
    expect(costGroups.every((g) => g.changed > 0 && g.entries.length === g.changed)).toBe(true);
    const mappedKeys = new Set(costGroups.flatMap((g) => g.entries.map((e) => e.field.key)));
    const changedKeys = new Set(collectUpgradeDiffChanges(diff).map((c) => c.key));
    expect(mappedKeys.size).toBeGreaterThan(0);
    expect([...mappedKeys].every((key) => changedKeys.has(key))).toBe(true);
    expect(costGroups.some((g) => !!g.costText)).toBe(true);
  });

  it('formats benchmark metrics/deltas, flags implausible snapshots and counts diff/stat deltas', () => {
    const before = evidence();
    const after = evidence({
      dummy: { expectedDamage: 1800, ttkTurns: 2, speed: 80, consistencyPct: 70 },
      enemy: { survivabilityPct: 60, control: 1.25, reliabilityPct: 65, ttkTurns: 2, enemyHpRemainingPct: 0 }, score: 70,
    });
    expect(evidenceMetricValue(before, 'damage')).toBe(1200);
    expect(evidenceMetricValue(before, 'ttk')).toBe(3);
    expect(evidenceMetricValue(before, 'enemyTtk')).toBe(4);
    expect(evidenceMetricValue(after, 'ttk')).toBe(2);
    expect(evidenceMetricValue(after, 'enemyTtk')).toBe(2);
    expect(evidenceMetricValue(evidence({
      dummy: { expectedDamage: 1200, ttkTurns: 3, speed: 80, consistencyPct: 70 },
      enemy: { survivabilityPct: 40, control: 1.25, reliabilityPct: 65, ttkTurns: 7 },
    }), 'ttk')).toBe(3);
    expect(formatMetricDelta('damage', 1200, 1800)).toBe('+50%');
    expect(formatMetricDelta('survivability', 40, 60)).toBe('+20pt');
    expect(formatMetricDelta('ttk', 4, 2)).toBe('−2t');
    expect(deltaDirection(40, 60, true)).toBe('up');
    expect(deltaDirection(4, 2, false)).toBe('up');
    expect(deltaDirection(60, 40, true)).toBe('down');
    expect(impactBarWidths('survivability', 40, 60, 80)).toEqual({ before: 40, after: 60, target: 80 });
    expect(impactBarWidths('damage', 100, 200, null)).toEqual({ before: 50, after: 100, target: null });
    expect(formatImpactNumber(69798391108343)).toBe('69.8T');
    expect(formatImpactNumber(17198602)).toBe('17.2M');
    expect(formatImpactNumber(28629172)).toBe('28.6M');
    expect(formatImpactNumber(1200)).toBe('1.2k');
    expect(formatImpactNumber(999)).toBe('999');
    expect(formatImpactNumber(null)).toBe('—');
    expect(formatImpactNumber(Number.NaN)).toBe('—');
    expect(formatMetricDelta('damage', 1000, 800)).toBe('−20%');
    expect(deltaDirection(1000, 800, true)).toBe('down');
    expect(formatMetricDelta('survivability', 100, 82.6)).toBe('−17.4pt');
    expect(deltaDirection(100, 82.6, true)).toBe('down');
    expect(formatMetricDelta('speed', 753.9, 736.2)).toBe('−2.3%');
    expect(deltaDirection(753.9, 736.2, true)).toBe('down');
    expect(formatMetricDelta('ttk', 2, 3)).toBe('+1t');
    expect(deltaDirection(2, 3, false)).toBe('down');
    expect(formatMetricDelta('ttk', 3, 2)).toBe('−1t');
    expect(deltaDirection(3, 2, false)).toBe('up');

    expect(assessEvidenceSanity(before)).toEqual([]);
    expect(assessImpactComparison([
      { label: 'current build', evidence: before },
      { label: 'selected preview', evidence: evidence({ dummy: { expectedDamage: 1800, ttkTurns: 2, speed: 80, consistencyPct: 70 } }) },
    ]).ok).toBe(true);
    const blownUp = evidence({
      dummy: { expectedDamage: 69798391108343, ttkTurns: 1, speed: 736.2, consistencyPct: 45 },
      enemy: { survivabilityPct: 100, control: 1.02, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 }, score: 61.8,
    });
    const issues = assessEvidenceSanity(blownUp, 'current build');
    expect(issues.some((i) => i.includes('dummy damage') && i.includes('plausibility'))).toBe(true);
    expect(issues.join(' ')).not.toContain('69798');
    const comparison = assessImpactComparison([
      { label: 'current build', evidence: blownUp },
      { label: 'selected preview', evidence: evidence({
        dummy: { expectedDamage: 28629172, ttkTurns: 1, speed: 753.9, consistencyPct: 100 },
        enemy: { survivabilityPct: 82.6, control: 2.24, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 }, score: 70.4,
      }) },
      { label: 'target build', evidence: evidence({
        dummy: { expectedDamage: 17198602, ttkTurns: 1, speed: 769.6, consistencyPct: 100 },
        enemy: { survivabilityPct: 82.5, control: 2.24, reliabilityPct: 0, ttkTurns: 1, enemyHpRemainingPct: 0 }, score: 70.5,
      }) },
    ]);
    expect(comparison.ok).toBe(false);
    expect(comparison.issues.some((i) => i.includes('current build'))).toBe(true);
    const ratioOutlier = assessImpactComparison([
      { label: 'current build', evidence: evidence({ dummy: { expectedDamage: 1e11, ttkTurns: 3, speed: 80, consistencyPct: 70 } }) },
      { label: 'selected preview', evidence: evidence({ dummy: { expectedDamage: 1e5, ttkTurns: 3, speed: 80, consistencyPct: 70 } }) },
    ]);
    expect(ratioOutlier.ok).toBe(false);
    expect(ratioOutlier.issues.some((i) => i.includes('implausible ratio'))).toBe(true);
    expect(assessEvidenceSanity(null, 'target build').length).toBeGreaterThan(0);
    expect(assessEvidenceSanity(evidence({ enemy: { survivabilityPct: 150, control: 1.25, reliabilityPct: 65, ttkTurns: 4 } })).some((i) => i.includes('survivability'))).toBe(true);
    expect(assessEvidenceSanity(evidence({ dummy: { expectedDamage: Number.NaN, ttkTurns: 3, speed: 80, consistencyPct: 70 } })).some((i) => i.includes('not finite'))).toBe(true);

    const build = createEmptyBuild(testData.meta.snapshot, 'Impact');
    build.party[0].creatureId = testData.creatures.find((c) => c.baseStats)?.id ?? null;
    const target = structuredClone(build);
    target.party[1].creatureId = testData.creatures.filter((c) => c.baseStats)[1]?.id ?? null;
    const diff = buildUpgradeDiff(build, target, testData, testIndex);
    expect(diffKindCounts(diff).some((k) => k.key === 'creature' && k.changed >= 1)).toBe(true);
    const slots = diffSlotCounts(diff);
    expect(slots).toHaveLength(7);
    expect(slots.find((s) => s.key === 'slot-2')?.changed).toBeGreaterThan(0);
    const statBefore = partyBaseStats(build, testIndex);
    const statAfter = partyBaseStats(target, testIndex);
    expect(statAfter.slots).toBe(statBefore.slots + 1);
    expect(statDeltaRows(statBefore, statAfter).some((row) => row.delta !== 0)).toBe(true);
  });

  it('compacts unmodeled costs and validates stage-preset Optimize route state', () => {
    expect(compactUnmodeledCosts([
      'Trait material/Amber cost is not modeled.',
      'Spell Gem inscription/Crystal cost is not modeled.',
      'Stat Amber/material cost is not modeled.',
      'Trick material cost is not modeled.',
      'Gem property jewel cost is not modeled.',
      'Spell Gem tier/material cost (Crystal) is not modeled.',
      'Trait material/Amber cost is not modeled.',
    ])).toEqual([
      'Trait material/Amber', 'Spell Gem inscription/Crystal', 'Stat Amber/material',
      'Trick material', 'Gem property jewel', 'Spell Gem tier/material',
    ]);
    expect(compactUnmodeledCosts(undefined)).toEqual([]);
    expect(compactUnmodeledCosts(['Creature acquisition/copy cost is not modeled.'])).toEqual(['Creature acquisition/copy']);

    const state = stageOptimizeRouteState('gate', 'upgrade');
    expect(state).toMatchObject({ stageId: 'gate', from: 'upgrade', gearCaps: { ...STAGE_ENVELOPES.gate } });
    expect(isStageOptimizeRouteState(state)).toBe(true);
    expect(isStageOptimizeRouteState(JSON.parse(JSON.stringify(state)))).toBe(true);
    const early = stageOptimizeRouteState('early');
    expect(early.from).toBe('upgrade');
    expect('guideId' in early).toBe(false);
    expect(early.gearCaps).toEqual({ ...STAGE_ENVELOPES.early });
    expect(isStageOptimizeRouteState({ preselectGearPolicy: 'upgrade', from: 'compare' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'story', gearCaps: {}, from: 'upgrade' })).toBe(false);
    expect(isStageOptimizeRouteState({ stageId: 'early', gearCaps: {}, from: 'other' })).toBe(false);
    expect(isStageOptimizeRouteState(null)).toBe(false);
  });

  it('defines the 2-step Target → Plan & Apply flow and URL target-key helpers', () => {
    expect(UPGRADE_WIZARD_STEPS.map((s) => [s.id, s.label])).toEqual([
      ['target', 'Target'], ['plan', 'Plan & Apply'],
    ]);
    expect(nextUpgradeWizardStep('target')).toBe('plan');
    expect(nextUpgradeWizardStep('plan')).toBeNull();
    expect(prevUpgradeWizardStep('plan')).toBe('target');
    expect(prevUpgradeWizardStep('target')).toBeNull();
    expect(resolveUpgradeWizardStep('plan', { hasTarget: false, onTarget: false })).toBe('target');
    expect(resolveUpgradeWizardStep('plan', { hasTarget: true, onTarget: true })).toBe('plan');
    expect(resolveUpgradeWizardStep('target', { hasTarget: true, onTarget: true })).toBe('target');
    expect(resolveUpgradeWizardStep('plan', { hasTarget: true, onTarget: false })).toBe('plan');
    expect(resolveUpgradeWizardStep('target', { hasTarget: true, onTarget: false })).toBe('target');

    const core = fixtureCore();
    const targetBuild = makeTargetBuild(core);
    targetBuild.id = 'target_build';
    const saved = buildSavedTarget(targetBuild);
    expect(targetUrlKey(saved)).toBe('saved:target_build');
    expect(targetStateFromTargetKey(targetUrlKey(saved))).toEqual({ kind: 'saved', buildId: 'target_build' });
    const sharedRecord = makeTestSharedRecord(targetBuild, { id: 'shared:r1', slug: 'r1', name: 'Shared target' });
    const shared = buildSharedTarget(sharedRecord);
    expect(targetUrlKey(shared)).toBe('shared:shared:r1');
    expect(targetStateFromTargetKey('shared:shared:r1')).toEqual({ kind: 'shared', recordId: 'shared:r1' });
    expect(targetUrlKey(buildPastedTarget(targetBuild))).toBeNull();
    expect(targetStateFromTargetKey('pasted:target_build')).toBeNull();
    expect(targetStateFromTargetKey('')).toBeNull();
    expect(targetStateFromTargetKey('saved:')).toBeNull();
    expect(targetStateFromTargetKey(null)).toBeNull();
    expect(targetStateFromTargetKey('bogus')).toBeNull();

    const groups = groupUpgradeActions(planFixture().plan.actions);
    const queried = filterUpgradeGroupsByQuery(groups, 'artifact');
    expect(queried.length).toBeGreaterThan(0);
    expect(queried.every((g) => g.actions.every((a) => `${a.title} ${a.detail} ${g.label}`.toLowerCase().includes('artifact')))).toBe(true);
    expect(filterUpgradeGroupsByQuery(groups, 'zzzz-no-match')).toEqual([]);
    expect(filterUpgradeGroupsByQuery(groups, '   ').reduce((n, g) => n + g.actions.length, 0)).toBe(planFixture().plan.actions.length);
  });

  it('ranks Next best upgrades honestly from simulated per-action score gains', () => {
    const core = fixtureCore();
    const current = createEmptyBuild(core.data.meta.snapshot, 'Current');
    current.id = 'build_current';
    current.specializationId = core.spec.id;
    current.party[0] = { ...current.party[0], creatureId: core.creatures[0].id };
    const targetBuild = makeTargetBuild(core);
    targetBuild.id = 'target_build';
    const plan = buildUpgradePlan(current, targetBuild, core.data, core.index);
    expect(plan.actions.length).toBeGreaterThan(0);

    const result = computeNextBestUpgrades(current, targetBuild, plan, core.data, core.index, { limit: 3 });
    // Bounded honest scope: only sim-affecting safe candidates are scored (no fabricated gains for meta actions).
    expect(result.selection.totalActions).toBe(plan.actions.length);
    expect(result.selection.candidateIds.length).toBeGreaterThan(0);
    expect(result.selection.candidateIds.length).toBeLessThanOrEqual(NEXT_BEST_MAX_CANDIDATES);
    expect(result.selection.candidateIds.length).toBeLessThanOrEqual(result.selection.eligibleCount);
    expect(result.gains.size).toBe(result.selection.candidateIds.length);
    for (const id of result.selection.candidateIds) expect(result.gains.has(id)).toBe(true);
    for (const action of plan.actions) {
      if (!isSimulationAffectingAction(action) || action.destructive || action.downgrade) {
        expect(result.gains.has(action.id)).toBe(false);
      }
    }
    const selectionAgain = selectNextBestCandidatePlan(plan);
    expect(selectionAgain.candidateIds).toEqual(result.selection.candidateIds);
    if (result.available) {
      expect(result.currentScore).not.toBeNull();
      expect(result.items.length).toBeLessThanOrEqual(3);
      expect(result.items.length).toBeGreaterThan(0);
      for (let i = 0; i < result.items.length; i += 1) {
        const item = result.items[i];
        expect(item.gain).toBeGreaterThan(0);
        expect(item.gainText).toBe(formatScoreGain(item.gain));
        expect(item.gainText.startsWith('+')).toBe(true);
        if (i > 0) expect(result.items[i - 1].gain).toBeGreaterThanOrEqual(item.gain);
        const action = plan.actions.find((a) => a.id === item.actionId)!;
        expect(action.destructive).toBe(false);
        expect(action.downgrade).toBe(false);
        expect(isSimulationAffectingAction(action)).toBe(true);
        expect(result.gains.get(item.actionId)).toBe(item.gain);
        expect(item.costChips.length + item.unpricedCount).toBeGreaterThan(0);
      }
      const gainsForRows = result.selection.candidateIds.map((id) => result.gains.get(id));
      expect(gainsForRows.some((g) => typeof g === 'number')).toBe(true);
    }

    expect(formatScoreGain(1.4)).toBe('+1.4');
    expect(formatScoreGain(-0.8)).toBe('−0.8');
    expect(formatScoreGain(0)).toBe('±0');
    expect(formatScoreGain(null)).toBe('—');
    const before = evidence({ score: 61.8 });
    const after = evidence({ score: 68.2 });
    expect(scoreDeltaBetween(before, after)).toBe(6.4);
    expect(scoreDeltaBetween(before, null)).toBeNull();
    expect(scoreDeltaBetween(before, evidence({ score: 68.2, dummy: { expectedDamage: 1e12, ttkTurns: 1, speed: 80, consistencyPct: 70 } }))).toBeNull();
  });

  it('renders 2 steps (Target → Plan & Apply), Next best ticks above Changes, impact/diff open and unified count', () => {
    const core = fixtureCore();
    const current = createEmptyBuild(core.data.meta.snapshot, 'Current');
    current.id = 'build_current';
    current.specializationId = core.spec.id;
    current.party[0] = { ...current.party[0], creatureId: core.creatures[0].id };
    const targetBuild = makeTargetBuild(core);
    targetBuild.id = 'target_build';
    mockApp.builds = [current, targetBuild];
    const renderWizard = (props: { targetKey?: string | null; initialStep?: 'target' | 'plan' }) => renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(UpgradeWorkspace, { build: current, ...props })),
    );

    const targetHtml = renderWizard({ targetKey: 'saved:target_build', initialStep: 'target' });
    expect(targetHtml).toContain('data-testid="upgrade-step-target"');
    expect(targetHtml).toContain('data-testid="upgrade-target-combobox"');
    expect(targetHtml).toContain('data-testid="upgrade-next-plan"');
    expect(targetHtml).toContain('up-target-summary');
    expect(targetHtml).not.toContain('data-testid="upgrade-preset-panel"');
    expect(targetHtml).not.toContain('data-preset=');
    expect(targetHtml).not.toContain('role="tablist"');
    expect((targetHtml.match(/data-step="/g) || []).length).toBe(2);
    expect(targetHtml.indexOf('data-step="target"')).toBeLessThan(targetHtml.indexOf('data-step="plan"'));
    expect(targetHtml).toContain('Plan &amp; Apply');
    expect(targetHtml).not.toContain('data-step="review"');

    // Landing on the URL target without an explicit step opens Plan & Apply directly.
    const autoPlanHtml = renderWizard({ targetKey: 'saved:target_build' });
    expect(autoPlanHtml).toContain('data-testid="upgrade-step-plan"');

    const planHtml = renderWizard({ targetKey: 'saved:target_build', initialStep: 'plan' });
    expect(planHtml).toContain('data-testid="upgrade-step-plan"');
    expect(planHtml).toContain('data-testid="upgrade-locked-target"');
    expect(planHtml).toContain('data-testid="upgrade-next-best"');
    expect(planHtml).toContain('data-testid="upgrade-changes"');
    expect(planHtml.indexOf('data-testid="upgrade-next-best"')).toBeLessThan(planHtml.indexOf('data-testid="upgrade-changes"'));
    expect(planHtml).toContain('Next best upgrades');
    expect(planHtml).toContain('Simulated');
    expect(planHtml).toContain('Projected impact');
    expect(planHtml).toContain('data-testid="upgrade-impact"');
    expect(planHtml).toContain('Before → After');
    expect(planHtml).toContain('data-testid="upgrade-diff"');
    expect(planHtml).not.toContain('<details class="up-diff');
    expect(planHtml).toContain('aria-label="Search upgrade actions"');
    expect(planHtml).toContain('aria-label="Filter actions by section"');
    expect(planHtml).not.toContain('<select');
    // Plan & Apply paints immediately: heavy Simulated evidence + next-best run async with lean placeholders.
    expect(planHtml).toContain('data-testid="upgrade-impact-computing"');
    expect(planHtml).toContain('data-testid="upgrade-next-best-computing"');
    expect(planHtml).toContain('data-testid="upgrade-next-best-progress"');
    expect(planHtml).toContain('data-testid="upgrade-gain-computing"');
    expect(planHtml).toContain('Simulated · computing…');
    expect(planHtml).toContain('Simulated</span> computing…');
    expect(planHtml).toContain('Simulated</span> gain · computing…');
    expect(planHtml).not.toContain('up-gain-chip');
    expect(planHtml).toContain('data-testid="upgrade-apply-bar"');
    expect(planHtml).toContain('data-testid="upgrade-back-target"');
    expect(planHtml).toContain('data-testid="upgrade-apply-primary"');
    // Unified action count everywhere: "X of Y actions selected" + "Apply X of Y actions".
    expect(planHtml).toMatch(/<strong>\d+<\/strong> of <strong>\d+<\/strong> actions selected/);
    expect(planHtml).toMatch(/Apply \d+ of \d+ actions/);
    // Every group exposes All/None helpers; next-best rows are tickable and synced to actions.
    expect(planHtml).toMatch(/data-testid="group-all-[a-z-]+"/);
    expect(planHtml).toMatch(/data-testid="group-none-[a-z-]+"/);
    // Action rows are focusable for Shift+F10 / ContextMenu keyboard invocation.
    expect(planHtml).toMatch(/<li class="upgrade-action[^"]*" tabindex="0" data-action-id="/);
    expect(planHtml).toContain('Next best upgrades');
    expect(planHtml).not.toContain('data-testid="upgrade-step-review"');
    expect(planHtml).not.toContain('data-testid="upgrade-step-apply"');
    expect(planHtml).not.toContain('data-testid="upgrade-next-review"');
    expect(planHtml).not.toContain('data-testid="upgrade-next-apply"');
    expect(planHtml).not.toContain('data-testid="upgrade-back-review"');
    expect(planHtml).not.toContain('data-testid="upgrade-final-review"');
    expect(planHtml).not.toContain('Selection presets');
    expect(planHtml).not.toContain('data-preset=');

    const emptyHtml = renderWizard({ targetKey: null, initialStep: 'target' });
    expect(emptyHtml).toContain('Choose a target');
    expect(emptyHtml).toContain('data-testid="upgrade-step-target"');
  });
});
