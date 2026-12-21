// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from './types';
import {
  applyUpgradeActions, buildUpgradePlan, expandPrerequisites, upgradePlanSummary,
  type UpgradeAction, type UpgradePlan,
} from './progression';
import { ATLAS_STAGE_META, STAGE_ENVELOPES, stageEnvelopeViolations } from './progression';
import { artifactCost, createEmptyBuild, makeEmptyGem, makeEmptyNether, relicCostTotal, validateBuild } from './build';
import { buildIndexes } from './sim/dataCore';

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
  atlasGuides: readShard<NonNullable<AppData['atlasGuides']>>('atlasGuides'),
};
const index = buildIndexes(data);

const specId = 'spec:cleric';
const creatureIds = data.creatures.filter((c) => !!c.baseStats).slice(0, 6).map((c) => c.id);
const perks = data.perks.filter((p) => p.specId === specId && !p.ascension && p.ranks >= 2).slice(0, 2);
const perk0 = perks[0];
const perk1 = perks[1];
const ascPerkId = data.perks.find((p) => p.specId === specId && p.ascension)?.id ?? '';
const anointPerkId = data.perks.find((p) => p.anointmentEligible)!.id;
const relic0 = data.relics[0].id;
const relic1 = data.relics[1].id;
const card = data.cards[0];
const cardId = card.id;
const guildId = data.reference.guilds[0].id;
const spells = data.spells.filter((s) => !!s.id).slice(0, 2);
const spellA = spells[0].id;
const spellB = spells[1].id;
const propIds = data.gemProps.slice(0, 3).map((g) => g.id);
const statModId = data.artifactMods.find((m) => m.category === 'stat')!.id;
const trickGemModId = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
const traitId = data.traits[0].id;
const artifactTypeId = data.rules.artifactTypes.find((t) => t.id === 'shield')?.id ?? data.rules.artifactTypes[0].id;

function makeCurrent(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'My current build');
  b.id = 'build_mine';
  b.createdAt = '2026-01-01T00:00:00.000Z';
  b.updatedAt = '2026-01-02T00:00:00.000Z';
  b.notes = 'User build notes must survive.';
  b.specializationId = specId;
  b.party = b.party.map((slot, i) => ({ ...slot, id: `my_slot_${i}`, notes: i === 0 ? 'User slot note.' : '' }));
  b.party[0].creatureId = creatureIds[0];
  b.party[0].gems[0] = { spellId: spellA, tier: 5, propertyIds: [propIds[0], null, null] };
  b.party[0].nether = { ...makeEmptyNether(), note: 'User nether note.' };
  b.party[1].creatureId = creatureIds[5];
  b.relics = [{ id: 'my_relic_plan', relicId: relic0, bearer: 1, rank: 5 }];
  b.cardTargets = { [cardId]: 1 };
  b.guildTargets = { [guildId]: 3 };
  b.perkRanks = { [perk0.id]: 1 };
  b.perkOrder = [perk0.id];
  return b;
}

function makeTarget(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Target guide build');
  b.id = 'guide_build';
  b.createdAt = '2026-12-01T00:00:00.000Z';
  b.updatedAt = '2026-12-02T00:00:00.000Z';
  b.notes = 'Guide notes are ignored by progression.';
  b.specializationId = specId;
  b.party = b.party.map((slot, i) => ({ ...slot, notes: i === 0 ? 'Guide slot note ignored.' : '' }));
  for (let i = 0; i < 6; i += 1) b.party[i].creatureId = creatureIds[i];
  b.party[0].fusionId = creatureIds[4];
  b.party[0].artifact = {
    typeId: artifactTypeId,
    tier: 50,
    extraUpgrade: true,
    statSlots: [statModId, null, null],
    trickSlots: [trickGemModId, null],
    spellSlotId: spellA,
  };
  b.party[0].artifactTraitId = traitId;
  b.party[0].nether = {
    enabled: true,
    rarity: 100,
    traitIds: [traitId, null, null],
    spellIds: [spellB, null, null],
    extraGemSlots: 1,
    note: 'Guide nether note ignored.',
  };
  b.party[0].gems = [
    { spellId: spellA, tier: 15, propertyIds: [propIds[0], propIds[1], propIds[2]] },
    { spellId: spellB, tier: 10, propertyIds: [propIds[1], propIds[2], null] },
    makeEmptyGem(),
    makeEmptyGem(),
    makeEmptyGem(),
  ];
  b.party[1].fusionId = creatureIds[3];
  b.party[1].gems[0] = { spellId: spellB, tier: 5, propertyIds: [propIds[1], null, null] };
  b.relics = [
    { id: 'guide_r1', relicId: relic0, bearer: 0, rank: 20 },
    { id: 'guide_r2', relicId: relic1, bearer: 1, rank: 10 },
  ];
  b.cardTargets = { [cardId]: 2 };
  b.guildTargets = { [guildId]: 10 };
  b.anointments = [anointPerkId];
  b.ascensionAllSpecs = true;
  b.perkRanks = { [perk0.id]: 2, [perk1.id]: 1 };
  b.perkOrder = [perk1.id, perk0.id];
  return b;
}

function findAction(actions: UpgradeAction[], id: string): UpgradeAction {
  const action = actions.find((a) => a.id === id);
  if (!action) throw new Error(`Missing action ${id}; have ${actions.map((a) => a.id).join(', ')}`);
  return action;
}

describe('buildUpgradePlan', () => {
  it('fixture builds are legal snapshots', () => {
    const current = makeCurrent();
    const target = makeTarget();
    expect(validateBuild(current, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateBuild(target, data, index).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('derives a stable semantic diff covering every build area with costs and flags', () => {
    const current = makeCurrent();
    const target = makeTarget();
    const plan = buildUpgradePlan(current, target, data, index);
    const plan2 = buildUpgradePlan(current, target, data, index);
    expect(plan.actions.map((a) => a.id)).toEqual(plan2.actions.map((a) => a.id));
    expect(plan.fromFingerprint).not.toBe(plan.targetFingerprint);
    expect(plan.summary.totalActions).toBe(plan.actions.length);
    expect(plan.summary.empty).toBe(false);
    expect(plan.summary.requiresConfirmation).toBe(true);
    expect(plan.summary.destructiveCount).toBeGreaterThan(0);
    expect(plan.summary.downgradeCount).toBe(0);

    const ids = new Set(plan.actions.map((a) => a.id));
    for (const expected of [
      'ascension-all-specs',
      `perk-rank:${perk0.id}`,
      `perk-rank:${perk1.id}`,
      'perk-order',
      `anointment-add:${anointPerkId}`,
      'slot-0-fusion',
      'slot-0-artifact-type',
      'slot-0-artifact-tier',
      'slot-0-artifact-extra',
      'slot-0-artifact-stat-0',
      'slot-0-artifact-trick-0',
      'slot-0-artifact-trait',
      'slot-0-artifact-spell',
    ]) {
      expect(ids.has(expected), expected).toBe(true);
    }
    // Nether action ids use the nether prefix in this engine.
    expect(ids.has('slot-0-nether-enabled')).toBe(true);
    expect(ids.has('slot-0-nether-rarity')).toBe(true);
    expect(ids.has('slot-0-nether-trait-0')).toBe(true);
    expect(ids.has('slot-0-nether-spell-0')).toBe(true);
    expect(ids.has('slot-0-nether-extra-gems')).toBe(true);
    expect(ids.has('slot-0-gem-0-tier')).toBe(true);
    expect(ids.has('slot-0-gem-0-prop-1')).toBe(true);
    expect(ids.has('slot-0-gem-0-prop-2')).toBe(true);
    expect(ids.has('slot-0-gem-1-spell')).toBe(true);
    expect(ids.has('slot-0-gem-1-tier')).toBe(true);
    expect(ids.has('slot-0-gems-length')).toBe(true);
    expect(ids.has('slot-1-creature')).toBe(true);
    expect(ids.has('slot-1-fusion')).toBe(true);
    expect(ids.has('slot-1-gem-0-spell')).toBe(true);
    expect(ids.has('slot-1-gem-0-tier')).toBe(true);
    expect(ids.has('slot-1-gem-0-prop-0')).toBe(true);
    for (let i = 2; i < 6; i += 1) expect(ids.has(`slot-${i}-creature`)).toBe(true);
    expect(ids.has(`relic-rank:${relic0}`)).toBe(true);
    expect(ids.has(`relic-bearer:${relic0}`)).toBe(true);
    expect(ids.has(`relic-add:${relic1}`)).toBe(true);
    expect(ids.has(`card-tier:${cardId}`)).toBe(true);
    expect(ids.has(`guild:${guildId}`)).toBe(true);

    for (const a of plan.actions) {
      expect(a.title.length, a.id).toBeGreaterThan(0);
      expect(a.detail.length, a.id).toBeGreaterThan(0);
      expect(a.path.length, a.id).toBeGreaterThan(0);
      expect(Array.isArray(a.requires), a.id).toBe(true);
    }

    // Artifact cost reuse: craft + tier upgrades + extra upgrade = artifactCost(50, true).
    const artifactExpected = artifactCost(50, true, data).total;
    expect(findAction(plan.actions, 'slot-0-artifact-type').cost.brimstone).toBe(data.rules.artifactCosts.craft);
    expect(findAction(plan.actions, 'slot-0-artifact-extra').cost.brimstone).toBe(data.rules.artifactCosts.extraUpgrade);
    expect(plan.summary.cost.brimstone).toBe(artifactExpected);

    // Relic cost reuse: rank diff on an existing Relic + full unlock/rank cost for a new Relic.
    const relicRankCost = relicCostTotal(20, data).total - relicCostTotal(5, data).total;
    const newRelicCost = relicCostTotal(10, data).total;
    expect(findAction(plan.actions, `relic-rank:${relic0}`).cost.piety).toBe(relicRankCost);
    expect(findAction(plan.actions, `relic-add:${relic1}`).cost.piety).toBe(newRelicCost);
    expect(plan.summary.cost.piety).toBe(relicRankCost + newRelicCost);

    // Perk points, cards, guilds, nether rarity.
    const perkPoints = perk0.costPerRank + perk1.costPerRank;
    expect(plan.summary.cost.perkPoints).toBe(perkPoints);
    expect(findAction(plan.actions, `perk-rank:${perk0.id}`).cost.perkPoints).toBe(perk0.costPerRank);
    expect(findAction(plan.actions, `perk-rank:${perk1.id}`).cost.perkPoints).toBe(perk1.costPerRank);

    const req1 = card.tiers.find((t) => t.tier === 1)?.required ?? 0;
    const req2 = card.tiers.find((t) => t.tier === 2)?.required ?? 0;
    expect(findAction(plan.actions, `card-tier:${cardId}`).cost.cardCopies).toBe(req2 - req1);
    expect(plan.summary.cost.cardCopies).toBe(req2 - req1);
    expect(findAction(plan.actions, `guild:${guildId}`).cost.guildRanks).toBe(7);
    expect(plan.summary.cost.guildRanks).toBe(7);
    expect(plan.summary.cost.netherRarity).toBe(225);
    expect(findAction(plan.actions, 'slot-0-nether-trait-0').cost.netherRarity).toBe(150);
    expect(findAction(plan.actions, 'slot-0-nether-spell-0').cost.netherRarity).toBe(75);

    // Unmodeled gem/craft/creature notes are attached.
    expect(plan.summary.cost.unmodeled.length).toBeGreaterThan(0);
    expect(plan.summary.cost.unmodeled.join(' ')).toMatch(/Creature/i);
    expect(plan.summary.cost.unmodeled.join(' ')).toMatch(/Spell Gem/i);
    expect(plan.summary.cost.unmodeled.join(' ')).toMatch(/not modeled/i);

    // Flags: replacements/removals are destructive, additions are not.
    expect(findAction(plan.actions, 'slot-1-creature').destructive).toBe(true);
    expect(findAction(plan.actions, 'slot-2-creature').destructive).toBe(false);
    expect(findAction(plan.actions, 'slot-0-artifact-type').destructive).toBe(false);
    expect(findAction(plan.actions, `relic-add:${relic1}`).destructive).toBe(false);
    expect(findAction(plan.actions, 'slot-0-nether-trait-0').destructive).toBe(false);
    expect(plan.summary.byCategory.creature).toBeGreaterThanOrEqual(5);
    expect(plan.summary.byCategory.relic).toBe(3);
    expect(plan.summary.byCategory['artifact-tier']).toBe(1);
    expect(plan.summary.byCategory['artifact-type']).toBe(1);
  });

  it('handles identical builds and reorder-only perk order changes', () => {
    const current = makeCurrent();
    const emptyPlan = buildUpgradePlan(current, current, data, index);
    expect(emptyPlan.actions).toEqual([]);
    expect(emptyPlan.summary.empty).toBe(true);
    expect(emptyPlan.summary.requiresConfirmation).toBe(false);
    expect(emptyPlan.fromFingerprint).toBe(emptyPlan.targetFingerprint);

    const reordered: Build = JSON.parse(JSON.stringify(current)) as Build;
    reordered.perkRanks[perk1.id] = 1;
    reordered.perkOrder = [perk1.id, perk0.id];
    const hasOrder = buildUpgradePlan(current, reordered, data, index);
    expect(hasOrder.actions.map((a) => a.id).sort()).toEqual([`perk-rank:${perk1.id}`, 'perk-order'].sort());
    const both: Build = JSON.parse(JSON.stringify(reordered)) as Build;
    both.perkOrder = [perk0.id, perk1.id];
    const reorderOnly = buildUpgradePlan(reordered, both, data, index);
    expect(reorderOnly.actions.map((a) => a.id)).toEqual(['perk-order']);
    expect(reorderOnly.summary.cost.perkPoints).toBe(0);
  });

  it('reports downgrade/destructive flags and zero incremental cost when going backwards', () => {
    const current = makeCurrent();
    const target = makeTarget();
    const reverse = buildUpgradePlan(target, current, data, index);
    expect(reverse.summary.empty).toBe(false);
    expect(reverse.summary.destructiveCount).toBeGreaterThan(0);
    expect(reverse.summary.downgradeCount).toBeGreaterThan(0);
    expect(reverse.summary.requiresConfirmation).toBe(true);
    expect(reverse.summary.cost.brimstone).toBe(0);
    expect(reverse.summary.cost.piety).toBe(0);
    expect(reverse.summary.cost.perkPoints).toBe(0);
    expect(reverse.summary.cost.cardCopies).toBe(0);
    expect(reverse.summary.cost.guildRanks).toBe(0);
    expect(reverse.summary.cost.netherRarity).toBe(0);
    for (const id of ['slot-0-artifact-tier', 'slot-0-artifact-extra', 'slot-0-nether-trait-0', `perk-rank:${perk0.id}`]) {
      expect(findAction(reverse.actions, id).downgrade, id).toBe(true);
    }
    expect(findAction(reverse.actions, 'slot-1-creature').destructive).toBe(true);
    expect(findAction(reverse.actions, 'slot-2-creature').downgrade).toBe(true);
    expect(findAction(reverse.actions, `relic-rank:${relic0}`).downgrade).toBe(true);
    expect(findAction(reverse.actions, `relic-remove:${relic1}`).downgrade).toBe(true);
    expect(findAction(reverse.actions, `card-tier:${cardId}`).downgrade).toBe(true);
    expect(findAction(reverse.actions, `guild:${guildId}`).downgrade).toBe(true);
    // Reverse apply round-trips the loadout too.
    const result = applyUpgradeActions(target, current, reverse, reverse.actions.map((a) => a.id), data, index, {
      now: '2026-12-21T00:00:00Z',
    });
    expect(result.exact).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

describe('expandPrerequisites', () => {
  const current = makeCurrent();
  const target = makeTarget();
  const plan = buildUpgradePlan(current, target, data, index);

  it('expands implicit dependencies transitively in plan order', () => {
    // Artifact stat mod requires artifact tier and type.
    const stat = expandPrerequisites(plan, ['slot-0-artifact-stat-0']);
    expect(stat).toContain('slot-0-artifact-stat-0');
    expect(stat).toContain('slot-0-artifact-tier');
    expect(stat).toContain('slot-0-artifact-type');

    // Artifact extra upgrade requires T50 tier action.
    const extra = expandPrerequisites(plan, ['slot-0-artifact-extra']);
    expect(extra).toContain('slot-0-artifact-tier');
    expect(extra).toContain('slot-0-artifact-type');

    // Artifact trait/spell require the tier unlock.
    expect(expandPrerequisites(plan, ['slot-0-artifact-trait'])).toContain('slot-0-artifact-tier');
    expect(expandPrerequisites(plan, ['slot-0-artifact-spell'])).toContain('slot-0-artifact-tier');

    // Nether content requires enabling, extra upgrade, T50 tier and artifact type.
    const netherTrait = expandPrerequisites(plan, ['slot-0-nether-trait-0']);
    for (const req of ['slot-0-nether-enabled', 'slot-0-artifact-extra', 'slot-0-artifact-tier', 'slot-0-artifact-type']) {
      expect(netherTrait, req).toContain(req);
    }

    // Gem properties require gem tier (and gem spell / slot creature when those actions exist).
    const gemProp0 = expandPrerequisites(plan, ['slot-0-gem-0-prop-1']);
    expect(gemProp0).toContain('slot-0-gem-0-tier');
    const slot1Prop = expandPrerequisites(plan, ['slot-1-gem-0-prop-0']);
    expect(slot1Prop).toContain('slot-1-gem-0-tier');
    expect(slot1Prop).toContain('slot-1-gem-0-spell');
    expect(slot1Prop).toContain('slot-1-creature');

    // Slot gear requires the slot creature when a creature action exists.
    expect(expandPrerequisites(plan, ['slot-1-gem-0-spell'])).toContain('slot-1-creature');
    // Adding a Relic whose bearer slot's creature changes requires that creature action.
    expect(expandPrerequisites(plan, [`relic-add:${relic1}`])).toContain('slot-1-creature');

    // Perk order requires newly added/increased perk ranks.
    const order = expandPrerequisites(plan, ['perk-order']);
    expect(order).toContain(`perk-rank:${perk0.id}`);
    expect(order).toContain(`perk-rank:${perk1.id}`);

    // Ordering follows plan order and tolerates unknown ids/cycles.
    const all = expandPrerequisites(plan, plan.actions.map((a) => a.id));
    expect(all).toEqual(plan.actions.map((a) => a.id));
    expect(expandPrerequisites(plan, ['unknown-action'])).toEqual([]);
    const cyclicPlan: UpgradePlan = {
      fromFingerprint: '', targetFingerprint: '', summary: upgradePlanSummary([]),
      actions: [
        { ...plan.actions[0], id: 'a', requires: ['b'], effect: { kind: 'delete', segments: ['x'] } },
        { ...plan.actions[1], id: 'b', requires: ['a'], effect: { kind: 'delete', segments: ['y'] } },
      ],
    };
    expect(expandPrerequisites(cyclicPlan, ['a'])).toEqual(['a', 'b']);
  });
});

describe('applyUpgradeActions', () => {
  it('applies the full plan preserving identity/notes/slot ids and matching the target loadout', () => {
    const current = makeCurrent();
    const target = makeTarget();
    const plan = buildUpgradePlan(current, target, data, index);
    const result = applyUpgradeActions(
      current, target, plan, plan.actions.map((a) => a.id), data, index,
      { now: '2026-12-21T00:00:00Z', targetOrigin: { guideId: 'atlas:fixture-guide', stageId: 'endgame' } },
    );
    expect(result.exact).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.appliedActionIds).toEqual(plan.actions.map((a) => a.id));
    expect(result.build.id).toBe('build_mine');
    expect(result.build.name).toBe('My current build');
    expect(result.build.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(result.build.updatedAt).toBe('2026-12-21T00:00:00Z');
    expect(result.build.notes).toBe('User build notes must survive.');
    expect(result.build.party.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5].map((i) => `my_slot_${i}`));
    expect(result.build.party[0].notes).toBe('User slot note.');
    expect(result.build.party[0].nether.note).toBe('User nether note.');
    expect(result.build.originGuideId).toBe('atlas:fixture-guide');
    expect(result.build.originStageId).toBe('endgame');
    // Inputs are not mutated.
    expect(current.party[0].artifact.typeId).toBeNull();
    expect(current.party[0].gems).toHaveLength(3);
    // Result loadout equals target even though notes/ids/names differ.
    const planAfter = buildUpgradePlan(result.build, target, data, index);
    expect(planAfter.actions).toEqual([]);
  });

  it('stamps target origins automatically when target carries them', () => {
    const current = makeCurrent();
    const target = makeTarget();
    target.originGuideId = 'atlas:auto-guide';
    target.originStageId = 'gate';
    const plan = buildUpgradePlan(current, target, data, index);
    const result = applyUpgradeActions(current, target, plan, plan.actions.map((a) => a.id), data, index, {
      now: '2026-12-21T00:00:00Z',
    });
    expect(result.exact).toBe(true);
    expect(result.build.originGuideId).toBe('atlas:auto-guide');
    expect(result.build.originStageId).toBe('gate');
  });

  it('supports partial application with prerequisite expansion and preserves current origins', () => {
    const current = makeCurrent();
    current.originGuideId = 'atlas:old-guide';
    current.originStageId = 'early';
    const target = makeTarget();
    const plan = buildUpgradePlan(current, target, data, index);
    const result = applyUpgradeActions(current, target, plan, ['slot-1-gem-0-prop-0'], data, index, {
      now: '2026-12-21T00:00:00Z',
      targetOrigin: { guideId: 'atlas:fixture-guide', stageId: 'endgame' },
    });
    expect(result.exact).toBe(false);
    expect(result.appliedActionIds).toContain('slot-1-gem-0-prop-0');
    expect(result.appliedActionIds).toContain('slot-1-gem-0-tier');
    expect(result.appliedActionIds).toContain('slot-1-gem-0-spell');
    expect(result.appliedActionIds).toContain('slot-1-creature');
    expect(result.build.party[1].creatureId).toBe(creatureIds[1]);
    expect(result.build.party[1].gems[0]).toEqual({
      spellId: spellB, tier: 5, propertyIds: [propIds[1], null, null],
    });
    expect(result.build.party[0].artifact.typeId).toBeNull();
    expect(result.build.id).toBe('build_mine');
    expect(result.build.notes).toBe('User build notes must survive.');
    expect(result.build.originGuideId).toBe('atlas:old-guide');
    expect(result.build.originStageId).toBe('early');
    // Partial apply is not exact even if a caller passed a target origin.
    expect(plan.fromFingerprint).not.toBe(buildUpgradePlan(result.build, target, data, index).fromFingerprint);
  });

  it('reports validation errors without throwing for illegal states', () => {
    const illegal = makeCurrent();
    illegal.anointments = [anointPerkId, anointPerkId];
    const plan = buildUpgradePlan(illegal, illegal, data, index);
    expect(plan.actions).toEqual([]);
    const result = applyUpgradeActions(illegal, illegal, plan, [], data, index, { now: '2026-12-21T00:00:00Z' });
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.validation.some((i) => i.severity === 'error')).toBe(true);
    // The returned build is still a clone (not the same object).
    expect(result.build).not.toBe(illegal);
    expect(result.exact).toBe(true);
  });

  it('handles empty plans and unknown selected ids gracefully', () => {
    const current = makeCurrent();
    const target = makeTarget();
    const plan = buildUpgradePlan(current, target, data, index);
    const result = applyUpgradeActions(current, target, plan, ['no-such-action'], data, index, {
      now: '2026-12-21T00:00:00Z',
    });
    expect(result.appliedActionIds).toEqual([]);
    expect(result.exact).toBe(false);
    expect(result.build.id).toBe('build_mine');
    expect(result.build.name).toBe('My current build');
  });
});

describe('stage envelope helpers are re-exported from progression', () => {
  it('exposes the same stage meta, envelopes and violation helper', () => {
    expect(ATLAS_STAGE_META.early.stageLabel).toBe('Early · RD 1–25');
    expect(STAGE_ENVELOPES.early.maxArtifactTier).toBe(5);
    expect(stageEnvelopeViolations(makeTarget(), 'early', data, index).some((v) => /Artifact tier T50/.test(v))).toBe(true);
    expect(typeof upgradePlanSummary([]).empty).toBe('boolean');
  });
});
