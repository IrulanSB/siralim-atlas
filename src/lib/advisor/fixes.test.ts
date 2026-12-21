import { describe, expect, it } from 'vitest';
import { applyAdviceFix } from './fixes';
import { FIXTURE, gem, newBuild, testEnv } from './testFixtures';
import { validateBuild } from '../build';

describe('applyAdviceFix', () => {
  it('raises artifact tiers to the minimum and extra upgrade only when needed (never lowers)', () => {
    const { data, index } = testEnv();
    const build = newBuild('Artifact fixes');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].artifact = {
      typeId: 'shield', tier: 6, extraUpgrade: false,
      statSlots: [FIXTURE.healthMod, null, null], trickSlots: [null, null], spellSlotId: null,
    };
    const before = structuredClone(build);
    const res = applyAdviceFix(build, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 10 });
    expect(build).toEqual(before);
    expect(res.changed).toBe(true);
    expect(res.build.party[0].artifact.tier).toBe(10);
    expect(res.build.party[0].artifact.typeId).toBe('shield');
    // Never lowers.
    const lower = applyAdviceFix(res.build, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 3 });
    expect(lower.changed).toBe(false);
    expect(lower.build).toBe(res.build);
    // Extra upgrade requires nether tier.
    const extra = applyAdviceFix(build, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 50, extraUpgrade: true });
    expect(extra.build.party[0].artifact.tier).toBe(50);
    expect(extra.build.party[0].artifact.extraUpgrade).toBe(true);
    expect(validateBuild(extra.build, data, index).filter((i) => i.scope === 'slot' && i.slotIndex === 0 && i.field === 'artifact')).toEqual([]);
  });

  it('raises gem tiers to cover properties, milestones, and trims/dedupes gems', () => {
    const { data, index } = testEnv();
    const build = newBuild('Gem fixes');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    const props = data.gemProps.slice(0, 3).map((p) => p.id);
    slot.gems = [
      gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [props[0], props[1], props[2]] }),
      gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 1, propertyIds: [null, null, null] }),
    ];
    const before = structuredClone(build);
    const raise = applyAdviceFix(build, data, { type: 'set-gem-tier-for-props', slotIndex: 0, gemIndex: 0 });
    expect(build).toEqual(before);
    expect(raise.changed).toBe(true);
    expect(raise.build.party[0].gems[0].tier).toBe(15);

    const trim = applyAdviceFix(build, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(trim.changed).toBe(true);
    expect(trim.build.party[0].gems.length).toBe(3);
    expect(trim.build.party[0].gems.map((g) => g.spellId)).toEqual([FIXTURE.healing, FIXTURE.healing, FIXTURE.fireball]);

    const dedupe = applyAdviceFix(build, data, { type: 'dedupe-gems', slotIndex: 0 });
    expect(dedupe.changed).toBe(true);
    expect(dedupe.build.party[0].gems[1].spellId).toBeNull();
    expect(dedupe.build.party[0].gems[0].spellId).toBe(FIXTURE.healing);
    expect(validateBuild(dedupe.build, data, index).some((i) => i.id === 'slot-1-gem-duplicate-1')).toBe(false);

    const milestone = applyAdviceFix(build, data, { type: 'raise-gem-milestone', slotIndex: 0, tier: 5 });
    expect(milestone.changed).toBe(true);
    expect(milestone.build.party[0].gems.every((g) => g.tier >= 5)).toBe(true);

    const invalid = applyAdviceFix(build, data, { type: 'set-gem-tier', slotIndex: 0, gemIndex: 2, tier: 999 });
    expect(invalid.build.party[0].gems[2].tier).toBe(data.rules.spellGemRules.maxTier);
    // no-op keeps reference
    const noop = applyAdviceFix(build, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(noop.changed).toBe(true); // still 4 gems > 3
    const noop2 = applyAdviceFix(trim.build, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(noop2.changed).toBe(false);
    expect(noop2.build).toBe(trim.build);
  });

  it('clears duplicate and stray gem properties purely', () => {
    const { data } = testEnv();
    const build = newBuild('Props');
    const p = data.gemProps.slice(0, 3).map((x) => x.id);
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: null, tier: 1, propertyIds: [p[0], p[1], p[0]] });
    const clearDup = applyAdviceFix(build, data, { type: 'clear-duplicate-props', slotIndex: 0, gemIndex: 0 });
    expect(clearDup.build.party[0].gems[0].propertyIds).toEqual([p[0], p[1], null]);
    const clearAll = applyAdviceFix(build, data, { type: 'clear-gem-props', slotIndex: 0, gemIndex: 0 });
    expect(clearAll.build.party[0].gems[0].propertyIds).toEqual([null, null, null]);
    const noop = applyAdviceFix(clearAll.build, data, { type: 'clear-gem-props', slotIndex: 0, gemIndex: 0 });
    expect(noop.changed).toBe(false);
    expect(noop.build).toBe(clearAll.build);
  });

  it('trims anointments, raises relic ranks and uses maximize helpers additively', () => {
    const { data } = testEnv();
    const build = newBuild('Team fixes');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const eligible = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);
    build.anointments = [eligible[0], eligible[0], ...eligible.slice(1, 8)];
    const trim = applyAdviceFix(build, data, { type: 'trim-anointments' });
    expect(trim.changed).toBe(true);
    expect(trim.build.anointments).toEqual(eligible.slice(0, 5));
    expect(applyAdviceFix(trim.build, data, { type: 'trim-anointments' }).changed).toBe(false);

    const relic = data.relics[0];
    build.relics = [{ id: 'rp1', relicId: relic.id, bearer: 0, rank: 3 }];
    const rank = applyAdviceFix(build, data, { type: 'set-relic-rank', planId: 'rp1', rank: 10 });
    expect(rank.changed).toBe(true);
    expect(rank.build.relics[0].rank).toBe(10);
    expect(applyAdviceFix(rank.build, data, { type: 'set-relic-rank', planId: 'rp1', rank: 5 }).changed).toBe(false);
    expect(applyAdviceFix(build, data, { type: 'set-relic-rank', planId: 'missing', rank: 10 }).changed).toBe(false);

    const perks = applyAdviceFix(build, data, { type: 'max-perks' });
    expect(perks.changed).toBe(true);
    const cards = applyAdviceFix({ ...build, cardTargets: { [data.cards[0].id]: 1 } }, data, { type: 'max-cards' });
    expect(cards.changed).toBe(true);
    const guilds = applyAdviceFix({ ...build, guildTargets: { life: 2 } }, data, { type: 'max-guilds' });
    expect(guilds.changed).toBe(true);
    expect(guilds.build.guildTargets.life).toBe(50);
    const gems = applyAdviceFix({ ...build, party: build.party.map((s, i) => i === 0 ? { ...s, gems: [gem({ spellId: FIXTURE.healing, tier: 1 }), gem(), gem()] } : s) }, data, { type: 'max-gems' });
    expect(gems.changed).toBe(true);
    expect(gems.build.party[0].gems[0].tier).toBe(15);
  });

  it('is safe on malformed actions/slots', () => {
    const { data } = testEnv();
    const build = newBuild('Malformed');
    const res = applyAdviceFix(build, data, { type: 'raise-artifact-tier', slotIndex: 99, minTier: 10 });
    expect(res.changed).toBe(false);
    expect(res.build).toBe(build);
    const res2 = applyAdviceFix(build, data, { type: 'set-gem-tier-for-props', slotIndex: 0, gemIndex: 99 });
    expect(res2.changed).toBe(false);
    expect(res2.build).toBe(build);
  });
});
