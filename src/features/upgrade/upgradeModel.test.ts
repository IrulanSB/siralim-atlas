import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from '../../lib/types';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';
import { encodeBuild } from '../../lib/codec';
import { applyUpgradeActions, buildUpgradePlan, expandPrerequisites, type ApplyUpgradeResult } from '../../lib/progression';
import { testData, testIndex, makeTestSharedRecord, dataWithShared } from '../playbook/playbookTestFixtures';
import {
  CURRENT_BUILD_TARGET_LABEL,
  UPGRADE_CREATURE_TEAM_CATEGORIES, UPGRADE_GEAR_CATEGORIES, UPGRADE_PRESETS,
  actionMatchesSlotFilter, actionSlotFilter, buildPastedTarget, buildSavedTarget, buildSharedTarget, buildTargetOptions,
  buildTargetReachedProof, currentBuildTargetOption, defaultUpgradeSelection, dependentActionIds,
  excludeSelfUpgradeTargets, filterUpgradeActionsBySlot, filterUpgradeGroupsBySlot, filterUpgradeTargetOptions,
  finalizeUpgradeBuild, formatUpgradeSnapshotDate, groupSelectedCosts, groupTotalCosts, groupUpgradeActions,
  groupUpgradeTargetOptions, isSelfUpgradeTarget, parseUpgradeTargetPaste, readUpgradeRecentKeys,
  rememberUpgradeTargetKey, resolveTargetState, resolveUpgradeSelection, sumUpgradeCosts, targetCoalesceKey,
  targetReachedActions, targetSnapshotDate, targetSpecLabel, targetStateFromTarget, toggleUpgradeAction,
  uniqueUpgradeName, upgradeCopyName, upgradeCostChips, upgradePresetForSelection, upgradePresetSelection,
  UPGRADE_CATEGORY_ORDER,
} from './upgradeModel';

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
        typeId: core.artifactType.id,
        tier: 15,
        extraUpgrade: false,
        statSlots: [core.statMod?.id ?? null, null, null],
        trickSlots: [core.trickMod?.id ?? null, null],
        spellSlotId: null,
      },
      artifactTraitId: core.trait.id,
      gems: [
        { spellId: core.spell.id, tier: 5, propertyIds: [core.gemProp.id, null, null] },
        makeEmptyGem(),
        makeEmptyGem(),
      ],
    };
  }
  if (core.creatures[2]) {
    target.party[1] = { ...target.party[1], creatureId: core.creatures[2].id };
  }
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
  return {
    build, validation: [], errors: [], warnings: [], ok: true, exact: true, appliedActionIds: [], ...overrides,
  };
}

describe('upgrade target conversions, shared/pasted targets and origin finalization', () => {
  const core = fixtureCore();
  const targetBuild = makeTargetBuild(core);
  targetBuild.id = 'target_build';
  const current = createEmptyBuild(core.data.meta.snapshot, 'Current');

  it('converts saved, shared and pasted targets with stable keys and spec labels', () => {
    const saved = buildSavedTarget({ ...current, id: 'saved_a', name: 'Alpha', specializationId: core.spec.id });
    expect(saved.kind).toBe('saved');
    expect(saved.label).toBe('Alpha');
    expect(targetSpecLabel(saved, core.index)).toBe(core.spec.name);

    const sharedRecord = makeTestSharedRecord(
      { ...current, id: 'shared_src', specializationId: core.spec.id },
      { id: 'shared:test-record', slug: 'test-record', name: 'Shared Cleric' },
    );
    const shared = buildSharedTarget(sharedRecord);
    expect(shared.kind).toBe('shared');
    expect(shared.build.originSharedId).toBe(sharedRecord.id);
    expect(shared.label).toBe('Shared Cleric');
    expect(shared.sublabel).toContain('Shared build');
    expect(targetSpecLabel(shared, core.index)).toBe('Evoker');

    const pasted = buildPastedTarget({ ...targetBuild, name: 'Pasted Target' });
    expect(pasted.kind).toBe('pasted');
    expect(pasted.label).toBe('Pasted Target');
    expect(pasted.key).toContain('pasted:');
    expect(targetSpecLabel(pasted, core.index)).toBe(core.spec.name);
    expect(targetSpecLabel(buildSavedTarget({ ...current, id: 'x', specializationId: null }), core.index)).toBe('No specialization');
    expect(targetSpecLabel(buildSavedTarget({ ...current, id: 'y', specializationId: 'spec:missing' }), core.index)).toBe('Unknown specialization');
  });

  it('orders saved and shared build options by spec match', () => {
    const savedA = { ...current, id: 'saved_a', name: 'Alpha', specializationId: core.spec.id };
    const savedB = { ...current, id: 'saved_b', name: 'Beta', specializationId: 'spec:evoker' };
    const shared = makeTestSharedRecord(savedA, { id: 'shared:test-record', slug: 'test-record', name: 'Shared Cleric' });
    const appData: AppData = dataWithShared(shared);
    const options = buildTargetOptions([savedA, savedB], appData, core.spec.id);
    expect(options.map((o) => [o.target.kind, o.target.label, o.specMatched])).toEqual([
      ['saved', 'Alpha', true],
      ['saved', 'Beta', false],
      ['shared', 'Shared Cleric', true],
    ]);
  });

  it('resolves target state back and forth for saved, shared and pasted targets', () => {
    const saved = buildSavedTarget({ ...current, id: 'saved_b', name: 'Beta' });
    expect(resolveTargetState(targetStateFromTarget(saved), [current, saved.build], core.data)?.key).toBe('saved:saved_b');
    expect(resolveTargetState({ kind: 'saved', buildId: 'missing' }, [current], core.data)).toBeNull();

    const shared = makeTestSharedRecord(current, { id: 'shared:r1', slug: 'r1' });
    const appData: AppData = dataWithShared(shared);
    expect(resolveTargetState({ kind: 'shared', recordId: shared.id }, [current], appData)?.kind).toBe('shared');

    const pasted = buildPastedTarget({ ...targetBuild, name: 'Pasted target' });
    const pastedState = targetStateFromTarget(pasted);
    expect(pastedState?.kind).toBe('pasted');
    expect(resolveTargetState(pastedState, [current], core.data)?.label).toBe('Pasted target');
    expect(resolveTargetState(null, [current], core.data)).toBeNull();
  });

  it('derives coalesce key and copy names', () => {
    const target = buildSavedTarget(targetBuild);
    expect(targetCoalesceKey(target)).toBe('upgrade:saved:target_build');
    expect(targetCoalesceKey(buildPastedTarget(targetBuild))).toBe('upgrade:pasted:target_build');

    const shared = makeTestSharedRecord(current, { id: 'shared:r1' });
    expect(targetCoalesceKey(buildSharedTarget(shared))).toBe('upgrade:shared:shared:r1');

    const plain = buildSavedTarget(targetBuild);
    expect(upgradeCopyName('My Build', plain, true)).toBe('My Build — Target Build');
    expect(upgradeCopyName('My Build', plain, false)).toBe('My Build (copy)');
    const longName = 'x'.repeat(90);
    expect(upgradeCopyName(longName, plain, false).length).toBeLessThanOrEqual(80);
    expect(upgradeCopyName('  ', plain, false)).toBe('Untitled build (copy)');
    expect(uniqueUpgradeName(['My Build', 'My Build (2)'], 'My Build')).toBe('My Build (3)');
    expect(uniqueUpgradeName([], 'Fresh')).toBe('Fresh');
  });

  it('stamps shared origin only when exact and clears stale shared origins otherwise', () => {
    const currentWithOldOrigin: Build = {
      ...current, originSharedId: 'shared:old',
    };
    const savedWithShared: Build = {
      ...current, id: 'saved_from_shared', name: 'Saved shared copy', originSharedId: 'shared:saved',
    };
    const savedTarget = buildSavedTarget(savedWithShared);
    const exactSaved = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), savedTarget);
    expect(exactSaved.originSharedId).toBe('shared:saved');

    const partialSaved = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: false }), savedTarget);
    expect(partialSaved.originSharedId).toBe('shared:old');

    const plainSaved = buildSavedTarget({ ...current, id: 'saved_plain', name: 'Plain saved' });
    const exactPlain = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), plainSaved);
    expect(exactPlain.originSharedId).toBeUndefined();

    const sharedRecord: SharedBuildRecord = makeTestSharedRecord(current, { id: 'shared:finalize', slug: 'finalize' });
    const exactShared = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), buildSharedTarget(sharedRecord));
    expect(exactShared.originSharedId).toBe('shared:finalize');

    const pasted = buildPastedTarget({ ...current, id: 'pasted_plain', name: 'Pasted plain' });
    const exactPasted = finalizeUpgradeBuild(emptyResult({ ...currentWithOldOrigin }, { exact: true }), pasted);
    expect(exactPasted.originSharedId).toBeUndefined();
  });
});

describe('pasted target parsing (share code, import link, exported JSON)', () => {
  const core = fixtureCore();
  const targetBuild = makeTargetBuild(core);
  targetBuild.name = 'Pasted Share Target';

  it('accepts SA1 share codes', () => {
    const code = encodeBuild(targetBuild);
    const res = parseUpgradeTargetPaste(code, core.data, core.index);
    expect(res.error).toBeNull();
    expect(res.target?.kind).toBe('pasted');
    expect(res.target?.label).toBe('Pasted Share Target');
    expect(res.target?.build.specializationId).toBe(core.spec.id);
    expect(res.target?.build.party[0].creatureId).toBe(targetBuild.party[0].creatureId);
    expect(targetSpecLabel(res.target!, core.index)).toBe(core.spec.name);
  });

  it('accepts import links containing #/import/SA1…', () => {
    const code = encodeBuild(targetBuild);
    const url = `https://atlas.example.test/#/import/${code}`;
    const res = parseUpgradeTargetPaste(url, core.data, core.index);
    expect(res.error).toBeNull();
    expect(res.target?.label).toBe('Pasted Share Target');
  });

  it('accepts exported build JSON (and migrates legacy fields)', () => {
    const json = JSON.stringify(targetBuild);
    const res = parseUpgradeTargetPaste(json, core.data, core.index);
    expect(res.error).toBeNull();
    expect(res.sourceFormat).toBe('build-json');
    expect(res.target?.label).toBe('Pasted Share Target');

    const legacy = JSON.stringify({
      ...targetBuild,
      originCommunityId: 'community:old',
      notes: 'My own note.',
    });
    const legacyRes = parseUpgradeTargetPaste(legacy, core.data, core.index);
    expect(legacyRes.error).toBeNull();
    expect((legacyRes.target?.build as (Build & { originCommunityId?: string })).originCommunityId).toBeUndefined();
    expect(legacyRes.target?.build.notes).toBe('My own note.');
  });

  it('accepts .playbook.json bundles and unwraps build + optional playbook config', () => {
    const bundle = {
      format: 'siralim-atlas-playbook-json',
      version: 1,
      exportedAt: '2026-12-22T12:00:00.000Z',
      snapshot: { capturedAt: '2026-12-22T12:00:00.000Z' },
      playbookConfig: {
        version: 2,
        preset: 'compact',
        sections: ['summary', 'slots'],
        pageSize: 'a4',
        margins: 'standard',
        colorMode: 'color',
        assumptions: 'summary',
        detail: { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: false },
        hideCompleted: false,
        includeConfigInJson: false,
      },
      build: targetBuild,
    };
    const res = parseUpgradeTargetPaste(JSON.stringify(bundle), core.data, core.index);
    expect(res.error).toBeNull();
    expect(res.sourceFormat).toBe('playbook-json');
    expect(res.target?.label).toBe('Pasted Share Target');
    expect(res.target?.build.specializationId).toBe(core.spec.id);
    expect(res.playbookConfig?.preset).toBe('compact');
    expect(res.playbookConfig?.sections).toEqual(['summary', 'slots']);

    const missingBuild = parseUpgradeTargetPaste(JSON.stringify({ ...bundle, build: undefined }), core.data, core.index);
    expect(missingBuild.target).toBeNull();
    expect(missingBuild.error).toMatch(/missing its build/i);
  });

  it('returns clear inline errors for invalid input', () => {
    expect(parseUpgradeTargetPaste('', core.data, core.index).target).toBeNull();
    expect(parseUpgradeTargetPaste('   ', core.data, core.index).error).toMatch(/Paste a share code/);
    expect(parseUpgradeTargetPaste('SA1not-a-real-code', core.data, core.index).error).toMatch(/could not be decoded|incomplete/i);
    expect(parseUpgradeTargetPaste('{not json', core.data, core.index).error).toMatch(/JSON could not be parsed/);
    expect(parseUpgradeTargetPaste('{"foo":1}', core.data, core.index).error).toMatch(/does not look like a Siralim Atlas build/);
    expect(parseUpgradeTargetPaste('https://example.test/nope', core.data, core.index).target).toBeNull();
    expect(parseUpgradeTargetPaste('https://example.test/nope', core.data, core.index).error).toBeTruthy();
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

    const all = resolveUpgradeSelection(plan, null);
    expect(all.effectiveIds).toEqual(plan.actions.map((a) => a.id));
    expect(all.autoIds).toEqual([]);

    const after = toggleUpgradeAction(plan, null, 'slot-0-creature');
    expect(after).not.toBeNull();
    expect(after!.has('slot-0-creature')).toBe(false);
    for (const id of dependents) expect(after!.has(id), id).toBe(false);
    expect(after!.has('slot-1-creature')).toBe(true);

    const selection = resolveUpgradeSelection(plan, after);
    expect(selection.effectiveSet.has('slot-0-creature')).toBe(false);
    expect(selection.effectiveSet.has('slot-0-artifact-type')).toBe(false);
    expect(selection.effectiveSet.has('slot-1-creature')).toBe(true);
    const restore = toggleUpgradeAction(plan, after, 'slot-0-creature');
    expect(restore!.has('slot-0-creature')).toBe(true);
    expect(restore!.has('slot-0-artifact-type')).toBe(false);

    const rawProp = new Set(['slot-0-gem-0-prop-0']);
    const uncheckCreature = toggleUpgradeAction(plan, rawProp, 'slot-0-creature');
    expect(uncheckCreature!.size).toBe(0);
    expect(resolveUpgradeSelection(plan, uncheckCreature).effectiveIds).toEqual([]);
  });

  it('previews via applyUpgradeActions, reaching exact target when all actions are applied', () => {
    const { plan, current, targetBuild, data, index } = planFixture();
    const partialSelection = resolveUpgradeSelection(plan, new Set(['perk-order']));
    expect(partialSelection.effectiveSet.has('specialization')).toBe(true);
    expect(partialSelection.effectiveSet.has('perk-order')).toBe(true);
    const partial = applyUpgradeActions(current, targetBuild, plan, partialSelection.effectiveIds, data, index);
    expect(partial.ok).toBe(true);
    expect(partial.exact).toBe(false);
    expect(partial.appliedActionIds).toEqual(partialSelection.effectiveIds);

    const full = applyUpgradeActions(current, targetBuild, plan, plan.actions.map((a) => a.id), data, index);
    expect(full.ok).toBe(true);
    expect(full.exact).toBe(true);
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

  it('computes grouped cost totals for total and selected actions', () => {
    const { plan } = planFixture();
    const groups = groupUpgradeActions(plan.actions);
    const allCost = sumUpgradeCosts(plan.actions);
    expect(allCost).toEqual(plan.summary.cost);

    const relicGroup = groups.find((g) => g.category === 'relic')!;
    expect(relicGroup).toBeTruthy();
    expect(groupTotalCosts(relicGroup).piety).toBe(plan.summary.cost.piety);
    expect(groupSelectedCosts(relicGroup, new Set()).piety).toBe(0);
    expect(groupSelectedCosts(relicGroup, new Set()).unmodeled).toEqual([]);

    const selectedCost = groupSelectedCosts(relicGroup, new Set(relicGroup.actions.map((a) => a.id)));
    expect(selectedCost.piety).toBe(groupTotalCosts(relicGroup).piety);

    const cardGroup = groups.find((g) => g.category === 'card')!;
    expect(cardGroup).toBeTruthy();
    const firstCard = cardGroup.actions[0];
    expect(groupSelectedCosts(cardGroup, new Set([firstCard.id])).cardCopies).toBeGreaterThan(0);
    expect(groupTotalCosts(cardGroup).cardCopies).toBeGreaterThanOrEqual(groupSelectedCosts(cardGroup, new Set([firstCard.id])).cardCopies);

    const groupSums = groups.reduce((acc, g) => {
      const c = groupTotalCosts(g);
      acc.brimstone += c.brimstone;
      acc.piety += c.piety;
      acc.cardCopies += c.cardCopies;
      acc.guildRanks += c.guildRanks;
      acc.perkPoints += c.perkPoints;
      acc.netherRarity += c.netherRarity;
      return acc;
    }, { brimstone: 0, piety: 0, cardCopies: 0, guildRanks: 0, perkPoints: 0, netherRarity: 0 });
    expect(groupSums).toEqual({
      brimstone: allCost.brimstone,
      piety: allCost.piety,
      cardCopies: allCost.cardCopies,
      guildRanks: allCost.guildRanks,
      perkPoints: allCost.perkPoints,
      netherRarity: allCost.netherRarity,
    });
  });
});

describe('quick presets and slot filtering', () => {
  it('maps presets deterministically over categories and destructive/downgrade flags', () => {
    const { plan, targetBuild, current, data, index } = planFixture();
    const reversePlan = buildUpgradePlan(targetBuild, current, data, index);
    expect(reversePlan.actions.some((a) => a.destructive || a.downgrade)).toBe(true);

    expect(UPGRADE_PRESETS.map((p) => p.id)).toEqual(['non-destructive', 'all', 'gear', 'creatures-team', 'none']);
    expect(UPGRADE_PRESETS[0]?.label).toBe('Non-destructive');
    expect(upgradePresetSelection(plan, 'all')).toBeNull();
    expect(upgradePresetSelection(plan, 'none')?.size).toBe(0);

    const nonDestructive = upgradePresetSelection(reversePlan, 'non-destructive')!;
    for (const id of nonDestructive) {
      const action = reversePlan.actions.find((a) => a.id === id)!;
      expect(action.destructive, id).toBe(false);
      expect(action.downgrade, id).toBe(false);
    }
    const byId = new Map(reversePlan.actions.map((a) => [a.id, a]));
    const expectedNonDestructive = reversePlan.actions.filter((action) => {
      if (action.destructive || action.downgrade) return false;
      return expandPrerequisites(reversePlan, [action.id]).every((id) => {
        const dep = byId.get(id)!;
        return !dep.destructive && !dep.downgrade;
      });
    }).map((a) => a.id);
    expect([...nonDestructive]).toEqual(expectedNonDestructive);
    // Effective selection expanded from the preset stays free of destructive/downgrade actions.
    const safeSelection = resolveUpgradeSelection(reversePlan, nonDestructive);
    expect(safeSelection.effectiveIds.every((id) => {
      const a = byId.get(id)!;
      return !a.destructive && !a.downgrade;
    })).toBe(true);

    const gear = upgradePresetSelection(plan, 'gear')!;
    const team = upgradePresetSelection(plan, 'creatures-team')!;
    const gearCats = new Set(UPGRADE_GEAR_CATEGORIES);
    const teamCats = new Set(UPGRADE_CREATURE_TEAM_CATEGORIES);
    expect([...gearCats].some((c) => teamCats.has(c))).toBe(false);
    expect(gear.size + team.size).toBe(plan.actions.length);
    for (const action of plan.actions) {
      expect(gear.has(action.id) !== team.has(action.id), action.id).toBe(true);
      expect(gear.has(action.id), action.id).toBe(gearCats.has(action.category));
    }
  });

  it('filters actions and groups by slot or team without losing category order', () => {
    const { plan } = planFixture();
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
    const team = filterUpgradeActionsBySlot(plan.actions, 'team');
    expect(team.length).toBeGreaterThan(0);
    expect(team.every((a) => a.slotIndex === undefined)).toBe(true);
    expect(filterUpgradeActionsBySlot(plan.actions, 'all').length).toBe(plan.actions.length);

    const slot1Groups = filterUpgradeGroupsBySlot(groups, 'slot-1');
    expect(slot1Groups.every((g) => g.actions.every((a) => a.slotIndex === 0))).toBe(true);
    expect(slot1Groups.every((g) => g.actions.length > 0)).toBe(true);
    expect(slot1Groups.map((g) => g.category)).toContain('creature');
    expect(slot1Groups.map((g) => g.category)).not.toContain('specialization');

    const teamGroups = filterUpgradeGroupsBySlot(groups, 'team');
    expect(teamGroups.every((g) => g.actions.every((a) => a.slotIndex === undefined))).toBe(true);
    expect(teamGroups.map((g) => g.category)).toContain('specialization');
    expect(teamGroups.map((g) => g.category)).toContain('relic');
    expect(teamGroups.map((g) => g.category)).not.toContain('creature');
    expect(filterUpgradeGroupsBySlot(groups, 'slot-6')).toEqual([]);
    expect(filterUpgradeGroupsBySlot(groups, 'all').reduce((n, g) => n + g.actions.length, 0)).toBe(plan.actions.length);
  });

  it('defaults to the safe non-destructive selection and detects the active preset', () => {
    const { plan, targetBuild, current, data, index } = planFixture();
    const reversePlan = buildUpgradePlan(targetBuild, current, data, index);
    expect(reversePlan.actions.some((a) => a.destructive)).toBe(true);

    const safeDefault = defaultUpgradeSelection(plan);
    expect(safeDefault.size).toBeGreaterThan(0);
    expect(safeDefault.size).toBeLessThanOrEqual(plan.actions.length);
    const defaultSelection = resolveUpgradeSelection(plan, safeDefault);
    expect(defaultSelection.summary.destructiveCount).toBe(0);
    expect(defaultSelection.summary.downgradeCount).toBe(0);
    expect(defaultSelection.summary.requiresConfirmation).toBe(false);
    const reverseSafe = defaultUpgradeSelection(reversePlan);
    expect(reverseSafe.size).toBeLessThan(reversePlan.actions.length);
    expect(upgradePresetForSelection(reversePlan, reverseSafe)).toBe('non-destructive');
    expect(upgradePresetForSelection(plan, safeDefault)).toBe('non-destructive');
    expect(upgradePresetForSelection(plan, null)).toBe('all');
    expect(upgradePresetForSelection(plan, new Set())).toBe('none');
    expect(upgradePresetForSelection(plan, upgradePresetSelection(plan, 'gear'))).toBe('gear');
    expect(upgradePresetForSelection(plan, new Set([plan.actions[0]?.id ?? 'x']))).toBeNull();
  });

  it('legality-prunes default/preset selections so anointments never exceed the cap or conflict', () => {
    const data = testData;
    const index = testIndex;
    const eligible = [...new Set(data.perks.filter((p) => p.anointmentEligible && !p.ascension).map((p) => p.id))];
    expect(eligible.length).toBeGreaterThanOrEqual(10);
    const base = createEmptyBuild(data.meta.snapshot, 'Current anoints');
    base.specializationId = data.specs[0]?.id ?? null;
    const target = structuredClone(base);
    // Full cap: 5 current anointments vs 5 different target anointments. The non-destructive
    // preset excludes the 5 removals, so adding all 5 target anointments would equip 10.
    base.anointments = eligible.slice(0, 5);
    target.anointments = eligible.slice(5, 10);
    const plan = buildUpgradePlan(base, target, data, index);
    const ctx = { current: base, target, data, index };

    // Raw flag-only selection still exposes the 5 additions (illegal when applied) ...
    const raw = upgradePresetSelection(plan, 'non-destructive')!;
    expect(raw.size).toBe(5);
    expect(applyUpgradeActions(base, target, plan, resolveUpgradeSelection(plan, raw).effectiveIds, data, index).ok).toBe(false);
    // ... but legality-aware default selection drops every overflow addition.
    const safe = defaultUpgradeSelection(plan, ctx);
    expect(safe.size).toBe(0);
    expect(upgradePresetForSelection(plan, safe, ctx)).toBe('non-destructive');
    const applied = applyUpgradeActions(base, target, plan, resolveUpgradeSelection(plan, safe).effectiveIds, data, index);
    expect(applied.ok).toBe(true);
    expect(applied.build.anointments).toHaveLength(5);

    // Headroom: 3 current -> 5 different target anointments; only 2 additions fit the cap.
    const base2 = structuredClone(base);
    base2.anointments = eligible.slice(0, 3);
    const target2 = structuredClone(base2);
    target2.anointments = eligible.slice(5, 10);
    const plan2 = buildUpgradePlan(base2, target2, data, index);
    const ctx2 = { current: base2, target: target2, data, index };
    const safe2 = defaultUpgradeSelection(plan2, ctx2);
    expect(safe2.size).toBe(2);
    expect([...safe2].every((id) => plan2.actions.find((a) => a.id === id)?.category === 'anointment')).toBe(true);
    const applied2 = applyUpgradeActions(base2, target2, plan2, resolveUpgradeSelection(plan2, safe2).effectiveIds, data, index);
    expect(applied2.ok).toBe(true);
    expect(applied2.build.anointments).toHaveLength(5);

    // Other legality constraints use the same guard: a new Relic on an occupied bearer is skipped.
    const relicCur = createEmptyBuild(data.meta.snapshot, 'Current relic');
    relicCur.relics = [{ id: 'relic_plan_cur', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
    const relicTarget = structuredClone(relicCur);
    relicTarget.relics = [{ id: 'relic_plan_new', relicId: data.relics[1].id, bearer: 0, rank: 1 }];
    const relicPlan = buildUpgradePlan(relicCur, relicTarget, data, index);
    const relicCtx = { current: relicCur, target: relicTarget, data, index };
    const relicSafe = defaultUpgradeSelection(relicPlan, relicCtx);
    expect(relicSafe.size).toBe(0);
    const relicApplied = applyUpgradeActions(relicCur, relicTarget, relicPlan, resolveUpgradeSelection(relicPlan, relicSafe).effectiveIds, data, index);
    expect(relicApplied.ok).toBe(true);
    expect(relicApplied.build.relics).toHaveLength(1);
  });

  it('groups target options by recency and same-spec match, and filters by search', () => {
    const core = fixtureCore();
    const current = createEmptyBuild(core.data.meta.snapshot, 'Current');
    const a = { ...current, id: 'saved_a', name: 'Alpha Cleric', specializationId: core.spec.id };
    const b = { ...current, id: 'saved_b', name: 'Beta Evoker', specializationId: 'spec:evoker' };
    const c = { ...current, id: 'saved_c', name: 'Gamma Cleric', specializationId: core.spec.id };
    const savedTargets = [a, b, c].map((build) => buildSavedTarget(build));
    const options = savedTargets.map((target) => ({ target, specMatched: core.spec.id === target.build.specializationId }));
    // Input order is assumed same-spec first; helper preserves order inside groups.
    const ordered = [options[0], options[2], options[1]];
    const groups = groupUpgradeTargetOptions(ordered, '', ['saved:saved_c']);
    expect(groups.map((g) => [g.key, g.label, g.options.map((o) => o.target.build.id)])).toEqual([
      ['recent', 'Recent', ['saved_c']],
      ['same-spec', 'Same specialization', ['saved_a']],
      ['other', 'Other specializations', ['saved_b']],
    ]);
    expect(groupUpgradeTargetOptions(ordered, 'gamma', []).map((g) => g.options.map((o) => o.target.build.id))).toEqual([['saved_c']]);
    expect(filterUpgradeTargetOptions(ordered, 'evoker').map((o) => o.target.build.id)).toEqual(['saved_b']);
    expect(groupUpgradeTargetOptions(ordered, 'zzz', []).length).toBe(0);

    const fake = {
      map: new Map<string, string>(),
      getItem(k: string) { return this.map.get(k) ?? null; },
      setItem(k: string, v: string) { this.map.set(k, v); },
    };
    expect(readUpgradeRecentKeys(fake)).toEqual([]);
    expect(rememberUpgradeTargetKey('saved:a', fake)).toEqual(['saved:a']);
    expect(rememberUpgradeTargetKey('saved:b', fake)).toEqual(['saved:b', 'saved:a']);
    expect(rememberUpgradeTargetKey('saved:a', fake)).toEqual(['saved:a', 'saved:b']);
    expect(readUpgradeRecentKeys(fake)).toEqual(['saved:a', 'saved:b']);
  });
});

describe('self-target exclusion and current-build row', () => {
  const core = fixtureCore();
  const current: Build = {
    ...createEmptyBuild(core.data.meta.snapshot, 'Current'),
    id: 'build_current',
    name: 'Current Build',
    specializationId: core.spec.id,
  };
  const other: Build = { ...current, id: 'build_other', name: 'Other Build' };
  const options = [current, other].map((build) => ({ target: buildSavedTarget(build), specMatched: true }));

  it('identifies only the open saved build as self and excludes it from selectable targets', () => {
    expect(isSelfUpgradeTarget(options[0].target, current.id)).toBe(true);
    expect(isSelfUpgradeTarget(options[1].target, current.id)).toBe(false);
    expect(isSelfUpgradeTarget(buildPastedTarget(current), current.id)).toBe(false);
    expect(isSelfUpgradeTarget(buildSavedTarget(current), '')).toBe(false);

    const selectable = excludeSelfUpgradeTargets(options, current.id);
    expect(selectable.map((o) => o.target.kind === 'saved' ? o.target.build.id : '')).toEqual(['build_other']);
    expect(excludeSelfUpgradeTargets(options, 'some_other_build')).toHaveLength(2);
  });

  it('labels the non-selectable current-build picker row distinctly', () => {
    expect(CURRENT_BUILD_TARGET_LABEL).toBe('This build — current');
    const row = currentBuildTargetOption(current);
    expect(row.target.kind).toBe('saved');
    expect(row.target.key).toBe('saved:build_current');
    expect(targetSpecLabel(row.target, core.index)).toBe(core.spec.name);
  });
});

describe('target reached next steps and proof', () => {
  const core = fixtureCore();
  const targetBuild = makeTargetBuild(core);
  targetBuild.id = 'target_build';
  targetBuild.updatedAt = '2026-12-20T18:40:00.000Z';
  const target = buildSavedTarget(targetBuild);

  it('returns the locked action set with Optimize primary and build-scoped Compare route', () => {
    const actions = targetReachedActions('demo_hk_mid');
    expect(actions.map((a) => [a.id, a.label, a.to ?? null, !!a.primary])).toEqual([
      ['optimize', 'Run Optimize on this build', '/build/demo_hk_mid/optimize', true],
      ['compare', 'Compare with target', '/build/demo_hk_mid/compare', false],
      ['choose-target', 'Choose another target', null, false],
      ['save-new', 'Save as new build', null, false],
    ]);
    expect(actions.filter((a) => a.primary)).toHaveLength(1);
  });

  it('builds reached/already headlines and proof from real section + snapshot data', () => {
    const reached = buildTargetReachedProof({ target, mode: 'reached', sectionCount: 7 });
    expect(reached.headline).toBe(`Target reached — matches ${target.label}`);
    expect(reached.proofLine).toBe('0 differences across 7 sections · snapshot Dec 20, 2026');
    expect(reached.snapshotDate).toBe('Dec 20, 2026');
    expect(reached.sectionCount).toBe(7);

    const already = buildTargetReachedProof({ target, mode: 'already', sectionCount: 7 });
    expect(already.headline).toBe(`Already matches ${target.label}`);
    expect(already.proofLine).toBe('0 differences across 7 sections · snapshot Dec 20, 2026');
  });

  it('formats snapshot dates in UTC and omits missing/invalid metadata instead of inventing it', () => {
    expect(formatUpgradeSnapshotDate('2026-12-20T23:59:00.000Z')).toBe('Dec 20, 2026');
    expect(formatUpgradeSnapshotDate('not-a-date')).toBeNull();
    expect(formatUpgradeSnapshotDate('')).toBeNull();
    expect(formatUpgradeSnapshotDate(null)).toBeNull();
    expect(targetSnapshotDate(target)).toBe('Dec 20, 2026');

    const noDateTarget = buildPastedTarget({ ...targetBuild, updatedAt: '', createdAt: '' });
    expect(targetSnapshotDate(noDateTarget)).toBeNull();
    const proof = buildTargetReachedProof({ target: noDateTarget, mode: 'already', sectionCount: 1 });
    expect(proof.proofLine).toBe('0 differences across 1 section');
    expect(proof.snapshotDate).toBeNull();
    const override = buildTargetReachedProof({ target, mode: 'reached', sectionCount: 7, snapshotAt: null });
    expect(override.proofLine).toBe('0 differences across 7 sections');
  });
});
