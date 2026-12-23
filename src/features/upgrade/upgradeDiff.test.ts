import { describe, expect, it } from 'vitest';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';
import { buildUpgradePlan } from '../../lib/progression';
import type { Build } from '../../lib/types';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import {
  buildUpgradeDiff, collectUpgradeDiffChanges, diffFieldKeysForAction, diffFieldKind, filterUpgradeDiffSlots,
  groupUpgradeDiffByCost, groupUpgradeDiffByKind,
} from './upgradeDiff';
import type { UpgradeAction } from '../../lib/progression';

function fixtureBuilds() {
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
    ...target.party[0],
    creatureId: creatures[0].id,
    fusionId: creatures[1].id,
    artifact: {
      typeId: artifactType.id,
      tier: 15,
      extraUpgrade: false,
      statSlots: [statMod?.id ?? null, null, null],
      trickSlots: [trickMod?.id ?? null, null],
      spellSlotId: null,
    },
    artifactTraitId: trait.id,
    gems: [
      { spellId: spell.id, tier: 5, propertyIds: [gemProp.id, null, null] },
      makeEmptyGem(),
      makeEmptyGem(),
    ],
  };
  target.party[1] = { ...target.party[1], creatureId: creatures[2].id };
  target.relics = [{ id: 'relic_fixture', relicId: relic.id, bearer: 0, rank: 10 }];
  target.cardTargets = { [card.id]: 1 };
  target.guildTargets = { [guild.id]: 5 };
  return { current, target, creatures, spec };
}

describe('buildUpgradeDiff', () => {
  it('builds 6 slot cards + team with added/changed/removed statuses and counts', () => {
    const { current, target } = fixtureBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    expect(diff.slots.map((s) => s.key)).toEqual([
      'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5', 'slot-6', 'team',
    ]);
    expect(diff.slots[6].label).toBe('Team');

    const slot1 = diff.slots[0];
    const byKey = new Map(slot1.fields.map((f) => [f.key, f]));
    expect(byKey.get('slot-1:creature')?.status).toBe('unchanged');
    expect(byKey.get('slot-1:fusion')?.status).toBe('added');
    expect(byKey.get('slot-1:fused-trait')?.status).toBe('added');
    expect(byKey.get('slot-1:artifact-type')?.status).toBe('added');
    expect(byKey.get('slot-1:artifact-tier')?.status).toBe('changed');
    expect(byKey.get('slot-1:artifact-stat-1')?.status).toBe('added');
    expect(byKey.get('slot-1:artifact-trick-1')?.status).toBe('added');
    expect(byKey.get('slot-1:artifact-trait')?.status).toBe('added');
    expect(byKey.get('slot-1:gem-1')?.status).toBe('added');
    expect(byKey.get('slot-1:gem-1')?.to).toContain('T5');
    expect(byKey.get('slot-1:gem-slots')).toBeUndefined();

    const slot2 = diff.slots[1];
    expect(slot2.fields.find((f) => f.key === 'slot-2:creature')?.status).toBe('added');
    expect(slot2.changed).toBeGreaterThan(0);

    const team = diff.slots[6];
    expect(team.fields.find((f) => f.key === 'team:specialization')?.status).toBe('unchanged');
    expect(team.fields.find((f) => f.key === 'team:relics')?.status).toBe('added');
    expect(team.fields.find((f) => f.key === 'team:cards')?.status).toBe('added');
    expect(team.fields.find((f) => f.key === 'team:guilds')?.status).toBe('added');

    expect(diff.changed).toBe(diff.added + diff.removed + diff.modified);
    expect(diff.changed).toBeGreaterThan(0);
    expect(diff.slotsChanged).toBeGreaterThan(0);
    expect(diff.slots[2].changed).toBe(0);
    expect(diff.slots[2].fields.every((f) => f.status === 'unchanged')).toBe(true);
  });

  it('reports removed and changed statuses in reverse direction', () => {
    const { current, target } = fixtureBuilds();
    const reverse = buildUpgradeDiff(target, current, testData, testIndex);
    const slot1 = reverse.slots[0];
    const byKey = new Map(slot1.fields.map((f) => [f.key, f]));
    expect(byKey.get('slot-1:fusion')?.status).toBe('removed');
    expect(byKey.get('slot-1:artifact-type')?.status).toBe('removed');
    expect(byKey.get('slot-1:artifact-tier')?.status).toBe('changed');
    expect(reverse.removed).toBeGreaterThan(0);
    expect(reverse.added).toBe(0);
  });

  it('returns zero changes when both builds share a loadout', () => {
    const { current } = fixtureBuilds();
    const diff = buildUpgradeDiff(current, { ...current, name: 'Renamed', notes: 'Other note' }, testData, testIndex);
    expect(diff.changed).toBe(0);
    expect(diff.slotsChanged).toBe(0);
    expect(diff.slots).toHaveLength(7);
    expect(diff.slots.every((s) => s.changed === 0 && s.fields.length > 0)).toBe(true);
    expect(diff.unchanged).toBeGreaterThan(0);
    expect(collectUpgradeDiffChanges(diff)).toEqual([]);
  });

  it('filters diff slots by slot/team and changes-only', () => {
    const { current, target } = fixtureBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    const slot1Only = filterUpgradeDiffSlots(diff.slots, 'slot-1', false);
    expect(slot1Only.map((s) => s.key)).toEqual(['slot-1']);
    expect(slot1Only[0].fields.length).toBe(diff.slots[0].fields.length);

    const teamOnly = filterUpgradeDiffSlots(diff.slots, 'team', false);
    expect(teamOnly.map((s) => s.key)).toEqual(['team']);

    const changedOnly = filterUpgradeDiffSlots(diff.slots, 'all', true);
    const flat = changedOnly.flatMap((s) => s.fields);
    expect(flat.length).toBe(diff.changed);
    expect(flat.every((f) => f.status !== 'unchanged')).toBe(true);
    const emptySlot = changedOnly.find((s) => s.key === 'slot-3');
    expect(emptySlot?.fields).toEqual([]);
  });

  it('maps actions to diff field keys for highlight/affected state', () => {
    const { current, target } = fixtureBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    const keys = new Set(diff.slots.flatMap((s) => s.fields.map((f) => f.key)));
    const actions = buildUpgradePlan(current, target, testData, testIndex).actions;
    const byId = new Map(actions.map((a) => [a.id, a]));
    const expectKeys = (id: string, expected: string[]) => {
      const action = byId.get(id) as UpgradeAction | undefined;
      expect(action, id).toBeTruthy();
      const mapped = diffFieldKeysForAction(action!);
      expect(mapped).toEqual(expected);
      for (const key of mapped) expect(keys.has(key), `${id} -> ${key}`).toBe(true);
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
    expectKeys('relic-add:' + testData.relics[0].id, ['team:relics']);
    const cardAction = actions.find((a) => a.category === 'card');
    expect(cardAction).toBeTruthy();
    expect(diffFieldKeysForAction(cardAction!)).toEqual(['team:cards']);
    const guildAction = actions.find((a) => a.category === 'guild');
    expect(guildAction).toBeTruthy();
    expect(diffFieldKeysForAction(guildAction!)).toEqual(['team:guilds']);
  });

  it('groups diff rows by kind and by cost with accurate counts and cost totals', () => {
    const { current, target } = fixtureBuilds();
    const diff = buildUpgradeDiff(current, target, testData, testIndex);
    expect(diffFieldKind('slot-1:creature')).toBe('creature');
    expect(diffFieldKind('slot-1:fusion')).toBe('fusion');
    expect(diffFieldKind('slot-1:innate-trait')).toBe('traits');
    expect(diffFieldKind('slot-1:artifact-tier')).toBe('artifact');
    expect(diffFieldKind('slot-1:gem-1')).toBe('gems');
    expect(diffFieldKind('slot-1:nether')).toBe('nether');
    expect(diffFieldKind('team:perks')).toBe('team');

    const kinds = groupUpgradeDiffByKind(diff.slots);
    expect(kinds.map((g) => g.key)).toEqual(['creature', 'fusion', 'traits', 'artifact', 'gems', 'team']);
    expect(diffFieldKind('slot-1:nether')).toBe('nether');
    expect(kinds.reduce((sum, g) => sum + g.total, 0)).toBe(diff.slots.reduce((sum, s) => sum + s.fields.length, 0));
    expect(kinds.reduce((sum, g) => sum + g.changed, 0)).toBe(diff.changed);
    const artifactKind = kinds.find((g) => g.key === 'artifact')!;
    expect(artifactKind.entries.every((e) => e.slotLabel && e.field.key.includes('artifact'))).toBe(true);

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
});
