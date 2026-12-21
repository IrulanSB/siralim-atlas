import { describe, expect, it } from 'vitest';
import {
  compareSpellRecommendations, recommendationsForPicker, recommendAnointments, recommendCards, recommendGemProps,
  recommendGuilds, recommendRelics, recommendSpells, recommendTraits,
} from './recommend';
import { FIXTURE, gem, newBuild, spellId, testEnv } from './testFixtures';
import type { SpellRecommendation } from './recommend';

function mockRec(exact: boolean, score: number, name: string): SpellRecommendation {
  return {
    id: `spell:${name.toLowerCase()}`,
    name,
    klass: 'Life',
    score,
    reasons: [],
    warnings: [],
    coverageTier: exact ? 'exact' : 'approx',
    exact,
    approx: !exact,
    facts: null as unknown as SpellRecommendation['facts'],
  };
}

describe('spell recommendations', () => {
  it('recommends modeled class spells for team needs, excludes unmodeled, and explains reasons', () => {
    const { data, index } = testEnv();
    const build = newBuild('Rec gem');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel; // Life; Hand of Light adds damage/avoid, no healing
    slot.gems = [gem({ spellId: null, tier: 5, propertyIds: [null, null, null] }), gem(), gem()];
    const result = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      currentGemIndex: 0,
      maxResults: 250,
    });
    expect(result.orderedIds).toContain(FIXTURE.healing);
    expect(result.orderedIds).not.toContain(FIXTURE.lycanthropy);
    expect(result.excludedUnmodeled).toContain(FIXTURE.lycanthropy);
    expect(result.reasons[FIXTURE.healing]).toContain('Healing');
    expect(result.reasons[FIXTURE.healing]).toContain('Matches Life class');
    expect(result.reasons[FIXTURE.healing]).toContain('Approx coverage');
    expect(result.recommendation.heuristic).toBe(true);
    expect(result.recommendation.title).toBe('Recommended for this slot');
    expect(result.recommendation.maxPinned).toBe(4);
    // Every scored entry has a reason line.
    for (const id of result.orderedIds) expect(result.reasons[id].length).toBeGreaterThan(0);
    // Class match raises the same spell's score for its matching class.
    const asLife = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, candidateSpellIds: [FIXTURE.fireball], effectiveClass: 'Life' });
    const asChaos = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, candidateSpellIds: [FIXTURE.fireball], effectiveClass: 'Chaos' });
    expect(asChaos.scores[FIXTURE.fireball]).toBeGreaterThan(asLife.scores[FIXTURE.fireball]);
    expect(asChaos.warnings[FIXTURE.fireball] ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/Off-class/)]));
    expect(asLife.warnings[FIXTURE.fireball]?.some((w) => /Off-class/.test(w))).toBe(true);
  });

  it('allows approx coverage with a badge/penalty and exact wins score ties', () => {
    const { data, index } = testEnv();
    const build = newBuild('Approx');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const result = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      candidateSpellIds: [FIXTURE.divineAegis, FIXTURE.healing],
      maxResults: 10,
    });
    expect(result.orderedIds).toContain(FIXTURE.divineAegis);
    expect(result.warnings[FIXTURE.divineAegis]).toEqual(expect.arrayContaining([expect.stringMatching(/Approx/)]));
    expect(result.reasons[FIXTURE.divineAegis]).toContain('Approx coverage');
    expect(result.scores[FIXTURE.healing]).toBeGreaterThan(0);
    const approxRec = result.ordered.find((r) => r.id === FIXTURE.divineAegis)!;
    expect(approxRec.approx).toBe(true);
    expect(approxRec.coverageTier).toBe('approx');

    // Direct comparator: equal scores put exact before approx.
    const exact = mockRec(true, 5, 'Exact');
    const approx = mockRec(false, 5, 'Approx');
    expect(compareSpellRecommendations(exact, approx)).toBeLessThan(0);
    expect(compareSpellRecommendations(approx, exact)).toBeGreaterThan(0);
    expect(compareSpellRecommendations(mockRec(true, 6, 'Higher'), exact)).toBeLessThan(0);
  });

  it('warns on off-class and duplicate picks with penalties', () => {
    const { data, index } = testEnv();
    const build = newBuild('Warnings');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel; // Life
    slot.gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: null, tier: 5, propertyIds: [null, null, null] }),
      gem(),
    ];
    const result = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      currentGemIndex: 1,
      candidateSpellIds: [FIXTURE.fireball, FIXTURE.healing],
      maxResults: 10,
    });
    const fireballWarnings = result.warnings[FIXTURE.fireball] ?? [];
    expect(fireballWarnings.some((w) => /Off-class/.test(w))).toBe(true);
    expect(fireballWarnings.some((w) => /Already in Gem 1/.test(w))).toBe(true);
    expect(result.scores[FIXTURE.fireball]).toBeLessThan(result.scores[FIXTURE.healing]);
  });

  it('handles artifact and nether modes, custom pool warnings, and picker compatibility', () => {
    const { data, index } = testEnv();
    const build = newBuild('Modes');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.gems[0] = gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [null, null, null] });
    slot.nether = { ...slot.nether, enabled: true, spellIds: [FIXTURE.fireball, null, null] };

    const artifact = recommendSpells({
      mode: 'artifact', slotIndex: 0, build, data, index,
      candidateSpellIds: [FIXTURE.healing, FIXTURE.fireball],
      maxResults: 10,
    });
    expect(artifact.warnings[FIXTURE.healing]?.some((w) => /Already in Spell Gem 1/.test(w))).toBe(true);
    expect(artifact.orderedIds).toContain(FIXTURE.fireball);

    const nether = recommendSpells({
      mode: 'nether', slotIndex: 0, build, data, index,
      candidateSpellIds: [FIXTURE.fireball, FIXTURE.healing],
      maxResults: 10,
    });
    expect(nether.warnings[FIXTURE.fireball]?.some((w) => /Already targeted/.test(w))).toBe(true);

    const pickerInput = recommendationsForPicker('gem', 0, build, data, index, {
      candidateSpellIds: [FIXTURE.healing],
      currentGemIndex: 0,
    });
    expect(pickerInput.orderedIds).toEqual([FIXTURE.healing]);
    expect(pickerInput.scores?.[FIXTURE.healing]).toBeGreaterThan(0);
    expect(pickerInput.reasons?.[FIXTURE.healing]).toBeTruthy();
    expect(pickerInput.heuristic).toBe(true);
    expect(pickerInput.title).toBe('Recommended for this slot');
    expect(pickerInput.maxPinned).toBe(4);

    const small = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      candidateSpellIds: [FIXTURE.healing],
    });
    expect(small.meta.customPoolNote).toContain('only 1 modeled spell');
    expect(spellId('Fireball')).toBe(FIXTURE.fireball);
  });

  it('down-ranks attack-leaning casters and flags low charges/auto-cast', () => {
    const { data, index } = testEnv();
    const build = newBuild('Caster');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.abominationBrute; // Attack 22 > Int 12
    const result = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      candidateSpellIds: [FIXTURE.healing, FIXTURE.blastwave],
      effectiveClass: 'All', // ignore class for this check
      maxResults: 10,
    });
    const blast = result.ordered.find((r) => r.id === FIXTURE.blastwave)!;
    expect(blast).toBeDefined();
    expect(blast.warnings.some((w) => /Attack \(22\) exceeds Intelligence \(12\)/.test(w))).toBe(true);
    expect(blast.warnings.some((w) => /Low charges \(5\)/.test(w))).toBe(true);

    const grace = recommendSpells({
      mode: 'gem', slotIndex: 0, build, data, index,
      candidateSpellIds: ['spell:saving-grace'],
      effectiveClass: 'All',
      maxResults: 10,
    });
    expect(grace.orderedIds).toContain('spell:saving-grace');
    expect(grace.warnings['spell:saving-grace']?.some((w) => /Cannot be cast manually/.test(w))).toBe(true);
    expect(grace.warnings['spell:saving-grace']?.some((w) => /Approx/.test(w))).toBe(true);
  });

  it('ranks generic gem props / traits / relics / anointments / cards / guilds', () => {
    const { data, index } = testEnv();
    const build = newBuild('Helpers');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.gems[0] = gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] });
    const props = recommendGemProps({ build, data, index, slotIndex: 0, gemIndex: 0, maxResults: 8 });
    expect(props.orderedIds[0]).toBe(FIXTURE.swapLife);
    expect(props.reasons[FIXTURE.swapLife]).toMatch(/Fixes off-class gem/);
    expect(props.heuristic).toBe(true);

    const traits = recommendTraits({
      build, data, index, slotIndex: 0,
      traitIds: ['trait:ferocity', 'trait:blood-weapon', 'trait:hand-of-light'],
      maxResults: 5,
    });
    expect(traits.orderedIds).toContain('trait:ferocity');
    expect(traits.orderedIds).not.toContain('trait:hand-of-light'); // already present in slot
    expect(traits.orderedIds.length).toBeGreaterThan(0);

    const relics = recommendRelics({ build, data, index, slotIndex: 0, maxResults: 5 });
    expect(relics.items.length).toBeGreaterThan(0);
    expect(relics.items.length).toBeLessThanOrEqual(5);

    const anoint = recommendAnointments({ build, data, index, maxResults: 5 });
    expect(anoint.items.length).toBeGreaterThan(0);
    const cards = recommendCards({ build, data, index, maxResults: 5 });
    expect(cards.items.length).toBeGreaterThan(0);
    const guilds = recommendGuilds({ build, data, index });
    expect(guilds.items.length).toBe(5);
    expect(guilds.orderedIds).toHaveLength(5);
  });
});
