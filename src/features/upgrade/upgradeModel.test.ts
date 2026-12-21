import { describe, expect, it } from 'vitest';
import type { AppData, AtlasGuideRecord, Build, SharedBuildRecord } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import { applyUpgradeActions, buildUpgradePlan, type ApplyUpgradeResult } from '../../lib/progression';
import { STAGE_ENVELOPES } from '../../lib/atlasGuides';
import { dataWithGuides, guideFixtureCore, guideTestData, guideTestIndex, makeGuideFixtureCore } from '../guides/guideTestFixtures';
import { makeTestSharedRecord } from '../playbook/playbookTestFixtures';
import {
  buildAtlasTarget, buildSavedTarget, buildSharedTarget, buildTargetOptions, defaultStageIdForGuide, dependentActionIds,
  finalizeUpgradeBuild, groupUpgradeActions, guideOptionsForBuild, resolveInitialUpgradeTarget, resolveTargetState,
  resolveUpgradeSelection, targetCoalesceKey, targetOriginFor, targetStateFromTarget, toggleUpgradeAction,
  upgradeCopyName, upgradeCostChips, UPGRADE_CATEGORY_ORDER,
} from './upgradeModel';

function planFixture() {
  const fixture = makeGuideFixtureCore();
  const data = dataWithGuides(fixture.guide);
  const index = buildIndexes(data);
  const current = createEmptyBuild(data.meta.snapshot, 'Current empty build');
  current.id = 'build_current';
  const endgame = fixture.guide.stages.find((s) => s.id === 'endgame')!;
  const target = buildAtlasTarget(fixture.guide, endgame);
  const plan = buildUpgradePlan(current, target.build, data, index);
  return { fixture, data, index, current, target, plan };
}

function emptyResult(build: Build, overrides: Partial<ApplyUpgradeResult> = {}): ApplyUpgradeResult {
  return {
    build, validation: [], errors: [], warnings: [], ok: true, exact: true, appliedActionIds: [], ...overrides,
  };
}

describe('initial upgrade target resolution', () => {
  const { guide } = makeGuideFixtureCore();
  const { guide: evokerGuide } = makeGuideFixtureCore({ slug: 'fixture-evoker-guide', name: 'Fixture Evoker Guide', specId: 'spec:evoker' });
  const data = dataWithGuides(guide, evokerGuide);
  const index = buildIndexes(data);
  const guides = [guide, evokerGuide];

  it('orders guides with specialization matches first', () => {
    const empty = createEmptyBuild(data.meta.snapshot, 'x');
    expect(guideOptionsForBuild(guides, empty).map((o) => [o.guide.slug, o.specMatched])).toEqual([
      ['fixture-cleric-guide', false], ['fixture-evoker-guide', false],
    ]);
    const evokerBuild = createEmptyBuild(data.meta.snapshot, 'evoker');
    evokerBuild.specializationId = 'spec:evoker';
    expect(guideOptionsForBuild(guides, evokerBuild).map((o) => [o.guide.slug, o.specMatched])).toEqual([
      ['fixture-evoker-guide', true], ['fixture-cleric-guide', false],
    ]);
  });

  it('defaults to the next stage after a matching stage, otherwise endgame (or a spec-matched guide)', () => {
    const earlyBuild = JSON.parse(JSON.stringify(guide.stages.find((s) => s.id === 'early')!.build)) as Build;
    earlyBuild.id = 'copy_early';
    // Exact unattributed match of the early stage -> next present stage (mid).
    expect(defaultStageIdForGuide(guide, earlyBuild, data, index)).toBe('mid');
    const midBuild = JSON.parse(JSON.stringify(guide.stages.find((s) => s.id === 'mid')!.build)) as Build;
    midBuild.id = 'copy_mid';
    expect(defaultStageIdForGuide(guide, midBuild, data, index)).toBe('endgame');
    const endgameBuild = JSON.parse(JSON.stringify(guide.stages.find((s) => s.id === 'endgame')!.build)) as Build;
    endgameBuild.id = 'copy_endgame';
    expect(defaultStageIdForGuide(guide, endgameBuild, data, index)).toBe('endgame');

    // Stored origin (even if locally edited) chooses the next stage.
    const edited = { ...earlyBuild, id: 'copy_early_edited', originGuideId: guide.id, originStageId: 'early' as const, notes: 'local note' };
    expect(defaultStageIdForGuide(guide, edited, data, index)).toBe('mid');

    // No match at all -> spec-matched guide + endgame.
    const fresh = createEmptyBuild(data.meta.snapshot, 'Fresh evoker');
    fresh.specializationId = 'spec:evoker';
    const res = resolveInitialUpgradeTarget({ guides, build: fresh, data, index });
    expect(res.source).toBe('spec');
    expect(res.notice).toBeNull();
    expect(res.target?.kind).toBe('atlas');
    if (res.target?.kind === 'atlas') {
      expect(res.target.guide.id).toBe(evokerGuide.id);
      expect(res.target.stage.id).toBe('endgame');
    }

    const originRes = resolveInitialUpgradeTarget({ guides, build: earlyBuild, data, index });
    expect(originRes.source).toBe('origin');
    if (originRes.target?.kind === 'atlas') {
      expect(originRes.target.guide.id).toBe(guide.id);
      expect(originRes.target.stage.id).toBe('mid');
    }
  });

  it('honors query params and degrades invalid query stages/guides with notices', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Query build');
    const exact = resolveInitialUpgradeTarget({ guides, build, data, index, queryGuide: guide.slug, queryStage: 'early' });
    expect(exact.source).toBe('query');
    expect(exact.notice).toBeNull();
    expect(exact.target?.kind).toBe('atlas');
    if (exact.target?.kind === 'atlas') {
      expect(exact.target.guide.slug).toBe('fixture-cleric-guide');
      expect(exact.target.stage.id).toBe('early');
    }
    // Guide id (not slug) also resolves.
    const byId = resolveInitialUpgradeTarget({ guides, build, data, index, queryGuide: guide.id, queryStage: 'mid' });
    expect(byId.target?.kind === 'atlas' && byId.target.stage.id).toBe('mid');

    // Stage omitted from guide (gate not present) -> default stage + notice.
    const badStage = resolveInitialUpgradeTarget({ guides, build, data, index, queryGuide: guide.slug, queryStage: 'gate' });
    expect(badStage.source).toBe('query');
    expect(badStage.notice).toMatch(/Stage "gate" is not part of Fixture Cleric Guide/);
    expect(badStage.target?.kind === 'atlas' && badStage.target.stage.id).toBe('endgame');

    // Unknown guide -> fallback default + notice.
    const badGuide = resolveInitialUpgradeTarget({ guides, build, data, index, queryGuide: 'no-such-guide', queryStage: 'early' });
    expect(badGuide.notice).toMatch(/Atlas guide "no-such-guide" was not found/);
    expect(badGuide.target?.kind).toBe('atlas');
  });

  it('uses persisted target selections and degrades on revision changes, missing guides or removed stages', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Persisted build');
    const persisted = resolveInitialUpgradeTarget({
      guides, build, data, index,
      persisted: { guideId: guide.id, guideRevision: guide.revision, targetStageId: 'early' },
    });
    expect(persisted.source).toBe('persisted');
    expect(persisted.notice).toBeNull();
    expect(persisted.target?.kind === 'atlas' && persisted.target.stage.id).toBe('early');

    const changed = resolveInitialUpgradeTarget({
      guides, build, data, index,
      persisted: { guideId: guide.id, guideRevision: guide.revision - 1, targetStageId: 'early' },
    });
    expect(changed.source).toBe('persisted');
    expect(changed.notice).toContain(`revision ${guide.revision - 1} → ${guide.revision}`);
    expect(changed.target?.kind === 'atlas' && changed.target.stage.id).toBe('endgame');

    const missing = resolveInitialUpgradeTarget({
      guides, build, data, index,
      persisted: { guideId: 'atlas:gone', guideRevision: 1, targetStageId: 'early' },
    });
    expect(missing.notice).toMatch(/no longer available/);
    expect(missing.target?.kind).toBe('atlas');

    const removedStage = resolveInitialUpgradeTarget({
      guides, build, data, index,
      persisted: { guideId: guide.id, guideRevision: guide.revision, targetStageId: 'gate' },
    });
    expect(removedStage.notice).toMatch(/Stage "gate" is no longer part/);
    expect(removedStage.target?.kind === 'atlas' && removedStage.target.stage.id).toBe('endgame');

    // Query params win over persisted selections.
    const queryWins = resolveInitialUpgradeTarget({
      guides, build, data, index, queryGuide: guide.slug, queryStage: 'mid',
      persisted: { guideId: guide.id, guideRevision: guide.revision, targetStageId: 'early' },
    });
    expect(queryWins.source).toBe('query');
    expect(queryWins.target?.kind === 'atlas' && queryWins.target.stage.id).toBe('mid');
  });

  it('returns no target gracefully when the library has no guides', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Empty library');
    const res = resolveInitialUpgradeTarget({ guides: [], build, data, index });
    expect(res.target).toBeNull();
    expect(res.source).toBe('none');
    expect(res.notice).toBeNull();
  });
});

describe('upgrade target conversions, shared build targets and origin finalization', () => {
  const { data, index, current, target, plan } = planFixture();
  void plan;
  void index;
  it('converts saved and shared targets and orders build options by spec match', () => {
    const savedA = { ...current, id: 'saved_a', name: 'Alpha', specializationId: 'spec:cleric' };
    const savedB = { ...current, id: 'saved_b', name: 'Beta', specializationId: 'spec:evoker' };
    const shared = makeTestSharedRecord(savedA, { id: 'shared:test-record', slug: 'test-record', name: 'Shared Cleric' });
    const dataWithShared: AppData = { ...data, sharedBuilds: { ...data.sharedBuilds, builds: [shared] } };
    const sharedTarget = buildSharedTarget(shared);
    expect(sharedTarget.kind).toBe('shared');
    expect(sharedTarget.build.originSharedId).toBe(shared.id);
    expect(sharedTarget.label).toBe('Shared Cleric');
    expect(sharedTarget.sublabel).toContain('Shared build');
    expect(targetOriginFor(sharedTarget)).toBeNull();

    const options = buildTargetOptions([], [savedA, savedB], dataWithShared, 'spec:cleric');
    expect(options.map((o) => [o.target.kind, o.target.label, o.specMatched])).toEqual([
      ['saved', 'Alpha', true],
      ['saved', 'Beta', false],
      ['shared', 'Shared Cleric', true],
    ]);
    const targetState = targetStateFromTarget(target);
    expect(resolveTargetState(targetState, [target.guide], [savedA], data)?.key).toBe(target.key);
    expect(resolveTargetState({ kind: 'saved', buildId: 'saved_b' }, [target.guide], [savedA], data)).toBeNull();
    expect(resolveTargetState({ kind: 'shared', recordId: shared.id }, [target.guide], [savedA], dataWithShared)?.kind).toBe('shared');
  });

  it('derives target origin, coalesce key and copy names', () => {
    expect(targetOriginFor(target)).toEqual({ guideId: target.guide.id, stageId: 'endgame' });
    expect(targetCoalesceKey(target)).toBe(`upgrade:${target.guide.slug}:endgame`);
    const saved = buildSavedTarget(current);
    expect(targetCoalesceKey(saved)).toBe('upgrade:saved:build_current');
    const savedFromGuide = buildSavedTarget({
      ...current,
      id: 'saved_guide', name: 'Guide copy', originGuideId: target.guide.id, originStageId: 'early',
    });
    expect(targetOriginFor(savedFromGuide)).toEqual({ guideId: target.guide.id, stageId: 'early' });
    const shared = makeTestSharedRecord(current, { id: 'shared:r1' });
    expect(targetCoalesceKey(buildSharedTarget(shared))).toBe('upgrade:shared:shared:r1');
    expect(upgradeCopyName('My Build', target, true)).toBe('My Build — Fixture Cleric Guide · Endgame');
    expect(upgradeCopyName('My Build', target, false)).toBe('My Build (copy)');
    const longName = 'x'.repeat(90);
    expect(upgradeCopyName(longName, target, false).length).toBeLessThanOrEqual(80);
    expect(upgradeCopyName('  ', target, false)).toBe('Untitled build (copy)');
  });

  it('stamps origin only when exact and clears stale origins otherwise', () => {
    const currentWithOldOrigin: Build = {
      ...current, originGuideId: 'atlas:old', originStageId: 'early', originSharedId: 'shared:old',
    };
    const exactAtlas = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), target);
    expect(exactAtlas.originGuideId).toBe(target.guide.id);
    expect(exactAtlas.originStageId).toBe('endgame');
    expect(exactAtlas.originSharedId).toBeUndefined();

    const partialAtlas = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: false }), target);
    expect(partialAtlas.originGuideId).toBe('atlas:old');
    expect(partialAtlas.originStageId).toBe('early');
    expect(partialAtlas.originSharedId).toBe('shared:old');

    const plainSaved = buildSavedTarget({ ...current, id: 'saved_plain', name: 'Plain saved' });
    const exactPlain = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), plainSaved);
    expect(exactPlain.originGuideId).toBeUndefined();
    expect(exactPlain.originStageId).toBeUndefined();
    expect(exactPlain.originSharedId).toBeUndefined();

    const sharedRecord = makeTestSharedRecord(current, { id: 'shared:finalize', slug: 'finalize' });
    const exactShared = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildSharedTarget(sharedRecord));
    expect(exactShared.originGuideId).toBeUndefined();
    expect(exactShared.originSharedId).toBe('shared:finalize');

    const savedGuide = buildSavedTarget({ ...current, id: 'saved_from_guide', name: 'Saved guide', originGuideId: target.guide.id, originStageId: 'early' });
    const exactSavedGuide = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), savedGuide);
    expect(exactSavedGuide.originGuideId).toBe(target.guide.id);
    expect(exactSavedGuide.originStageId).toBe('early');
    expect(exactSavedGuide.originSharedId).toBeUndefined();
  });
});

describe('upgrade selection, prerequisites, cascade and groups', () => {
  it('expands prerequisites when checking one action and preserves plan order', () => {
    const { plan } = planFixture();
    const propId = 'slot-0-gem-0-prop-0';
    expect(plan.actions.some((a) => a.id === propId)).toBe(true);
    const raw = toggleUpgradeAction(plan, new Set<string>(), propId);
    expect(raw).not.toBeNull();
    expect([...raw!]).toEqual([propId]);
    const selection = resolveUpgradeSelection(plan, raw);
    expect(selection.effectiveSet.has(propId)).toBe(true);
    expect(selection.effectiveSet.has('slot-0-gem-0-spell')).toBe(true);
    expect(selection.effectiveSet.has('slot-0-gem-0-tier')).toBe(true);
    expect(selection.effectiveSet.has('slot-0-creature')).toBe(true);
    expect(selection.autoIds).toEqual(expect.arrayContaining(['slot-0-creature', 'slot-0-gem-0-spell', 'slot-0-gem-0-tier']));
    expect(selection.autoIds).not.toContain(propId);
    // Effective ids follow plan order.
    const order = plan.actions.map((a) => a.id);
    const idx = selection.effectiveIds.map((id) => order.indexOf(id));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(selection.summary.totalActions).toBe(selection.actions.length);
  });

  it('cascades unchecking a prerequisite to dependents while keeping independent actions', () => {
    const { plan } = planFixture();
    expect(plan.actions.some((a) => a.id === 'slot-0-creature')).toBe(true);
    const dependents = dependentActionIds(plan, 'slot-0-creature');
    expect(dependents).toEqual(expect.arrayContaining([
      'slot-0-artifact-type', 'slot-0-artifact-tier', 'slot-0-artifact-stat-0', 'slot-0-artifact-trick-0',
      'slot-0-gem-0-spell', 'slot-0-gem-0-tier', 'slot-0-gem-0-prop-0',
    ]));
    expect(dependents).not.toContain('slot-1-creature');
    expect(dependents).not.toContain('specialization');

    const all = resolveUpgradeSelection(plan, null);
    expect(all.effectiveIds).toEqual(plan.actions.map((a) => a.id));
    expect(all.autoIds).toEqual([]);

    const after = toggleUpgradeAction(plan, null, 'slot-0-creature');
    expect(after).not.toBeNull();
    expect(after!.has('slot-0-creature')).toBe(false);
    for (const id of dependents) expect(after!.has(id), id).toBe(false);
    expect(after!.has('slot-3-creature')).toBe(true);
    expect(after!.has('specialization')).toBe(true);

    const selection = resolveUpgradeSelection(plan, after);
    expect(selection.effectiveSet.has('slot-0-creature')).toBe(false);
    expect(selection.effectiveSet.has('slot-0-artifact-type')).toBe(false);
    expect(selection.effectiveSet.has('slot-1-creature')).toBe(true);
    // Toggling the same action back on restores only its prerequisite closure.
    const restore = toggleUpgradeAction(plan, after, 'slot-0-creature');
    expect(restore!.has('slot-0-creature')).toBe(true);
    expect(restore!.has('slot-0-artifact-type')).toBe(false);

    // Unchecking an auto-selected prerequisite removes dependents too.
    const rawProp = new Set(['slot-0-gem-0-prop-0']);
    const uncheckCreature = toggleUpgradeAction(plan, rawProp, 'slot-0-creature');
    expect(uncheckCreature!.size).toBe(0);
    expect(resolveUpgradeSelection(plan, uncheckCreature).effectiveIds).toEqual([]);
  });

  it('previews via applyUpgradeActions, reaching exact target when all actions are applied', () => {
    const { plan, current, target, data, index } = planFixture();
    const partialSelection = resolveUpgradeSelection(plan, new Set(['perk-order']));
    expect(partialSelection.effectiveSet.has('specialization')).toBe(true);
    expect(partialSelection.effectiveSet.has('perk-order')).toBe(true);
    const partial = applyUpgradeActions(current, target.build, plan, partialSelection.effectiveIds, data, index, {
      targetOrigin: targetOriginFor(target),
    });
    expect(partial.ok).toBe(true);
    expect(partial.exact).toBe(false);
    expect(partial.appliedActionIds).toEqual(partialSelection.effectiveIds);
    expect(partial.build.originGuideId).toBeUndefined();

    const full = applyUpgradeActions(current, target.build, plan, plan.actions.map((a) => a.id), data, index, {
      targetOrigin: targetOriginFor(target),
    });
    expect(full.ok).toBe(true);
    expect(full.exact).toBe(true);
    expect(full.build.originGuideId).toBe(target.guide.id);
    expect(full.build.originStageId).toBe('endgame');
  });

  it('groups actions by category in a stable order and formats cost chips', () => {
    const { plan } = planFixture();
    const groups = groupUpgradeActions(plan.actions);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups[0].category).toBe('specialization');
    const order = groups.map((g) => UPGRADE_CATEGORY_ORDER.indexOf(g.category));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(groups.reduce((sum, g) => sum + g.actions.length, 0)).toBe(plan.actions.length);
    expect(groups.find((g) => g.category === 'artifact-type')?.label).toBe('Artifact type');
    expect(groups.find((g) => g.category === 'relic')?.label).toBe('Relics');

    const zeroChips = upgradeCostChips(plan.summary.cost, { includeZero: true });
    expect(zeroChips.map((c) => c.key)).toEqual(['brimstone', 'piety', 'perkPoints', 'cardCopies', 'guildRanks', 'netherRarity']);
    expect(zeroChips.map((c) => c.label)).toEqual(['Brimstone', 'Piety', 'Perk points', 'Card copies', 'Guild ranks', 'Nether rarity']);
    const nonzero = upgradeCostChips(plan.summary.cost);
    expect(nonzero.length).toBeGreaterThan(0);
    expect(nonzero.every((c) => c.value > 0)).toBe(true);
    const one = upgradeCostChips({ brimstone: 1200, piety: 504900, unmodeled: ['note'] });
    expect(one.map((c) => [c.key, c.text])).toEqual([['brimstone', '1,200'], ['piety', '504,900']]);
    expect(upgradeCostChips({})).toEqual([]);
  });

  it('keeps stage envelopes aligned with the model payload', () => {
    const { guide } = makeGuideFixtureCore();
    const stage = guide.stages.find((s) => s.id === 'early')!;
    const target = buildAtlasTarget(guide, stage);
    expect(target.stage.id).toBe('early');
    expect(target.sublabel).toContain('RD target');
    expect(STAGE_ENVELOPES.early.maxArtifactTier).toBe(5);
    // Keep fixture data/index referenced to avoid dead-import drift in this suite.
    expect(guideTestData.meta.snapshot).toBeTruthy();
    expect(guideTestIndex.creatureById.size).toBeGreaterThan(0);
    const core = guideFixtureCore();
    expect(core.spec.id).toBeTruthy();
  });
});
