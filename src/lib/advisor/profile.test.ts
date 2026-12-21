import { describe, expect, it } from 'vitest';
import { buildFingerprint, buildTeamProfile } from './profile';
import { FIXTURE, gem, newBuild, spellId, testEnv, traitId } from './testFixtures';

describe('buildTeamProfile', () => {
  it('is empty/partial aware without noisy picks', () => {
    const { data, index } = testEnv();
    const empty = newBuild('Empty');
    const emptyProfile = buildTeamProfile(empty, data, index);
    expect(emptyProfile.empty).toBe(true);
    expect(emptyProfile.partial).toBe(false);
    expect(emptyProfile.filledSlots).toBe(0);
    expect(emptyProfile.emptySlotIndexes.length).toBe(6);
    expect(emptyProfile.picks).toEqual([]);
    expect(emptyProfile.teamRoles).toEqual([]);

    const partial = newBuild('Partial');
    partial.party[0].creatureId = FIXTURE.aegisAngel;
    const pp = buildTeamProfile(partial, data, index);
    expect(pp.empty).toBe(false);
    expect(pp.partial).toBe(true);
    expect(pp.filledSlots).toBe(1);
    expect(pp.filledSlotIndexes).toEqual([0]);
    expect(pp.emptySlotIndexes).toEqual([1, 2, 3, 4, 5]);
    expect(pp.slots[1].hasCreature).toBe(false);
  });

  it('memoizes by content fingerprint and recomputes after edits', () => {
    const { data, index } = testEnv();
    const build = newBuild('Memo');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const fp1 = buildFingerprint(build, data);
    const p1 = buildTeamProfile(build, data, index);
    const p2 = buildTeamProfile(build, data, index);
    expect(p2).toBe(p1);
    expect(p1.fingerprint).toBe(fp1);

    build.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5 });
    const fp2 = buildFingerprint(build, data);
    expect(fp2).not.toBe(fp1);
    const p3 = buildTeamProfile(build, data, index);
    expect(p3).not.toBe(p1);
    expect(p3.teamRoles).toContain('heal');
  });

  it('collects per-slot roles, gems, coverage and unmodeled/approx picks', () => {
    const { data, index } = testEnv();
    const build = newBuild('Coverage');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel; // Life
    slot.gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 5, propertyIds: [null, null, null] }),
    ];
    build.party[1].creatureId = FIXTURE.abominationBrute;
    build.party[1].gems = [
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.blastwave, tier: 5, propertyIds: [null, null, null] }),
    ];
    const profile = buildTeamProfile(build, data, index);
    expect(profile.filledSlots).toBe(2);
    expect(profile.partial).toBe(true);

    const s0 = profile.slots[0];
    expect(s0.creatureName).toBe('Aegis Angel');
    expect(s0.effectiveClass).toBe('Life');
    expect(s0.roles).toEqual(expect.arrayContaining(['damage', 'heal', 'barrier']));
    expect(s0.spellClasses.map((c) => c.klass).sort()).toEqual(['Chaos', 'Life']);
    expect(s0.gems[0].spellName).toBe('Fireball');
    expect(s0.gems[0].offClass).toBe(true);
    expect(s0.gems[1].spellName).toBe('Healing');
    expect(s0.gems[1].swappedClass).toBe('Life');
    expect(s0.gems[1].offClass).toBe(false);
    expect(s0.approxPicks.some((p) => p.name === 'Divine Aegis')).toBe(true);
    expect(s0.unmodeledPicks).toEqual([]);

    const s1 = profile.slots[1];
    expect(s1.gems[0].spellName).toBe('Lycanthropy');
    expect(s1.gems[1].duplicate).toBe(true);
    expect(s1.unmodeledPicks.filter((p) => p.name === 'Lycanthropy').length).toBe(2);
    expect(s1.unmodeledPicks.every((p) => p.coverageTier === 'unmodeled' || p.coverage.unmodeled > 0)).toBe(true);
    expect(s1.gems[2].spellName).toBe('Blastwave');
    expect(s1.gems[2].duplicate).toBe(false);

    expect(profile.teamRoles).toEqual(expect.arrayContaining(['damage', 'heal', 'barrier', 'debuff']));
    expect(profile.roleGroups.healing.present).toBe(true);
    expect(profile.roleGroups.damage.present).toBe(true);
    expect(profile.coverage.total).toBeGreaterThan(0);
    expect(profile.coverage.modeledPct).toBeGreaterThan(0);
    expect(profile.unmodeledPicks.length).toBeGreaterThanOrEqual(2);
    expect(profile.approxPicks.some((p) => p.name === 'Divine Aegis')).toBe(true);
    expect(profile.hasCritEnabler).toBe(false);
    expect(profile.hasCritPayoff).toBe(false);
  });

  it('records inert nether spell targets and artifact spell without type', () => {
    const { data, index } = testEnv();
    const build = newBuild('Inert');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.nether = { ...slot.nether, enabled: true, spellIds: [FIXTURE.fireball, null, null] };
    slot.artifact.spellSlotId = FIXTURE.healing;
    const profile = buildTeamProfile(build, data, index);
    expect(profile.slots[0].inertPicks.some((p) => p.kind === 'nether-spell' && p.name === 'Fireball')).toBe(true);
    expect(profile.slots[0].inertPicks.some((p) => p.kind === 'artifact-spell' && p.name === 'Healing')).toBe(true);
    expect(profile.slots[0].roles).not.toContain('heal');
  });

  it('exposes spec, anointment and team-level picks', () => {
    const { data, index } = testEnv();
    const build = newBuild('Team picks');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const eligible = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);
    build.anointments = [eligible[0], eligible[0], ...eligible.slice(1, 7)];
    build.perkRanks = { 'perk:evoker:spell-power': 5 };
    build.guildTargets = { life: 10 };
    build.cardTargets = { [data.cards.find((c) => c.id === 'cardset:amaranth')!.id]: 1 };
    const profile = buildTeamProfile(build, data, index);
    expect(profile.spec.valid).toBe(true);
    expect(profile.spec.name).toBe('Evoker');
    expect(profile.spec.unmaxedPerkIds.length).toBeGreaterThan(0);
    expect(profile.anointments.duplicates.length).toBe(1);
    expect(profile.anointments.overCap).toBe(true);
    expect(profile.guilds).toEqual([{ id: 'life', name: 'Life Guild', rank: 10 }]);
    expect(profile.cards.length).toBe(1);
    expect(profile.picks.some((p) => p.kind === 'perk')).toBe(true);
    expect(profile.picks.some((p) => p.kind === 'anointment')).toBe(true);
    expect(profile.picks.some((p) => p.kind === 'card')).toBe(true);
  });

  it('marks inert nether spell targets as unmodeled but does not add coverage', () => {
    const { data, index } = testEnv();
    const build = newBuild('Nether traits');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.nether = {
      ...slot.nether,
      enabled: true,
      traitIds: [traitId('Master of Abominations'), null, null],
      spellIds: [FIXTURE.fireball, null, null],
    };
    const profile = buildTeamProfile(build, data, index);
    expect(profile.slots[0].picks.some((p) => p.kind === 'trait' && p.name === 'Master of Abominations')).toBe(true);
    expect(profile.slots[0].inertPicks.some((p) => p.kind === 'nether-spell')).toBe(true);
    expect(profile.dependencies.some((d) => d.kind === 'race' || d.kind === 'team')).toBe(true);
  });
});
