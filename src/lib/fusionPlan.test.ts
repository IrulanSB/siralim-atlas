// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FUSION_PAIR_COUNT, addRosterCreature, assignSeat, clearSeat, computeFusionApply, createFusionDraft, draftDiffSummary,
  fusionPreview, moveOrSwapSeat, pairInOrder, removeRosterCreature, seatCounts, swapPairRoles, validateFusionDraft,
  type FusionDraft,
} from './fusionPlan';
import {
  createEmptyBuild, createEmptySlot, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, validateBuild,
} from './build';
import { buildIndexes } from './data';
import type { AppData, Build, GemPlan, PartySlot } from './types';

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
};
const index = buildIndexes(data);

const AEGIS = 'creature:aegis-angel'; // Life, Hand of Light, 31/21/16/17/22
const SMOKE = 'creature:smoke-devil'; // Chaos, Smoking Kills, 32/23/23/18/13
const DIAMOND = 'creature:diamond-paragon'; // Life, Diamond Attunement (doesNotStack), 38/3/13/28/28
const ASURA = 'creature:asura-blooddrinker'; // Chaos
const BESIEGED = 'creature:besieged-beast'; // Life, Lord of the Castle (doesNotStack)
const HAND_TRAIT = 'trait:hand-of-light';
const DIAMOND_TRAIT = 'trait:diamond-attunement';
const LORD_TRAIT = 'trait:lord-of-the-castle';
const HEALING = 'spell:healing';
const CHAOS_BOLT = 'spell:chaos-bolt';
const SWAPLIFE_PROP = 'gemprop:swaplife';
const SWAPCHAOS_PROP = 'gemprop:swapchaos';
const HEALTH_MOD = data.artifactMods.find((m) => m.key === 'HEALTH')!.id;
const SPELL_GEM_SLOTS_MOD = data.artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')!.id;
const ARBITER = data.relics.find((r) => r.name === 'Arbiter')!.id;

function buildWith(primary: string | null = AEGIS, partner: string | null = null): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Fusion test');
  b.specializationId = 'spec:cleric';
  b.party[0].creatureId = primary;
  b.party[0].fusionId = partner;
  return b;
}

function emptyDraft(): FusionDraft {
  return createFusionDraft(createEmptyBuild(data.meta.snapshot), data);
}

function draftWithPairs(pairs: Array<[string | null, string | null]>): FusionDraft {
  const draft = emptyDraft();
  return {
    ...draft,
    pairs: Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => ({
      primary: pairs[i]?.[0] ?? null,
      partner: pairs[i]?.[1] ?? null,
    })),
  };
}

function gem(overrides: Partial<GemPlan> = {}): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}

// ---------------------------------------------------------------------------
// Draft creation and roster tray
// ---------------------------------------------------------------------------
describe('createFusionDraft', () => {
  it('prefills six anchored pairs from the current build and starts with an empty roster', () => {
    const b = buildWith(AEGIS, SMOKE);
    b.party[2].creatureId = ASURA;
    b.party[4].fusionId = DIAMOND;
    const before = structuredClone(b);
    const draft = createFusionDraft(b, data);
    expect(draft.pairs).toHaveLength(FUSION_PAIR_COUNT);
    expect(draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    expect(draft.pairs[1]).toEqual({ primary: null, partner: null });
    expect(draft.pairs[2]).toEqual({ primary: ASURA, partner: null });
    expect(draft.pairs[4]).toEqual({ primary: null, partner: DIAMOND }); // raw prefill preserves existing data
    expect(draft.roster).toEqual([]);
    expect(b).toEqual(before);

    const partial = baseBuildPartial();
    const partialDraft = createFusionDraft(partial, data);
    expect(partialDraft.pairs).toHaveLength(6);
    expect(partialDraft.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(partialDraft.pairs[5]).toEqual({ primary: null, partner: null });
  });
});

function baseBuildPartial(): Build {
  const b = createEmptyBuild(data.meta.snapshot);
  b.party = [createEmptySlot()];
  b.party[0].creatureId = AEGIS;
  return b;
}

describe('roster helpers and seatCounts', () => {
  it('adds and removes roster creatures with duplicate multiplicity', () => {
    const draft0 = emptyDraft();
    const draft1 = addRosterCreature(draft0, AEGIS);
    const draft2 = addRosterCreature(draft1, AEGIS);
    const draft3 = addRosterCreature(draft2, SMOKE);
    const draft4 = addRosterCreature(draft3, AEGIS);
    expect(draft0.roster).toEqual([]);
    expect(draft4.roster).toEqual([AEGIS, AEGIS, SMOKE, AEGIS]);
    expect(addRosterCreature(draft4, '')).toBe(draft4);
    expect(addRosterCreature(draft4, '   ')).toBe(draft4);

    // Remove first occurrence by id (default).
    const firstRemoved = removeRosterCreature(draft4, AEGIS);
    expect(firstRemoved.roster).toEqual([AEGIS, SMOKE, AEGIS]);
    // Remove second occurrence of Aegis.
    const secondRemoved = removeRosterCreature(draft4, AEGIS, 1);
    expect(secondRemoved.roster).toEqual([AEGIS, SMOKE, AEGIS]);
    // Occurrence out of range / missing id no-ops with same reference.
    expect(removeRosterCreature(draft4, AEGIS, 5)).toBe(draft4);
    expect(removeRosterCreature(draft4, ASURA)).toBe(draft4);
    // Remove by roster index.
    expect(removeRosterCreature(draft4, 2).roster).toEqual([AEGIS, AEGIS, AEGIS]);
    expect(removeRosterCreature(draft4, 99)).toBe(draft4);
    expect(removeRosterCreature(draft4, -1)).toBe(draft4);
    expect(removeRosterCreature(emptyDraft(), AEGIS)).toEqual(emptyDraft());
  });

  it('seatCounts counts identifiers across all 12 seats with multiplicity', () => {
    const draft: FusionDraft = {
      ...draftWithPairs([
        [AEGIS, SMOKE],
        [AEGIS, DIAMOND],
        [ASURA, SMOKE],
        [AEGIS, AEGIS], // duplicates allowed on a raw board
      ]),
      roster: [AEGIS, ASURA],
    };
    expect(seatCounts(draft)).toEqual({ [AEGIS]: 4, [SMOKE]: 2, [DIAMOND]: 1, [ASURA]: 1 });
    expect(seatCounts(emptyDraft())).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Seat assignment and collisions
// ---------------------------------------------------------------------------
describe('assignSeat and collision rules', () => {
  it('assigns primary and partner seats without mutating the draft', () => {
    const draft0 = emptyDraft();
    const r1 = assignSeat(draft0, 0, 'primary', AEGIS, data);
    expect(r1).toMatchObject({ changed: true, blocked: false });
    expect(r1.draft.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(draft0.pairs[0]).toEqual({ primary: null, partner: null });

    const r2 = assignSeat(r1.draft, 0, 'partner', SMOKE, data);
    expect(r2).toMatchObject({ changed: true, blocked: false });
    expect(r2.draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    expect(r1.draft.pairs[0].partner).toBeNull();

    // Replacing primary keeps the partner; replacing partner keeps the primary.
    expect(assignSeat(r2.draft, 0, 'primary', ASURA, data).draft.pairs[0])
      .toEqual({ primary: ASURA, partner: SMOKE });
    expect(assignSeat(r2.draft, 0, 'partner', DIAMOND, data).draft.pairs[0])
      .toEqual({ primary: AEGIS, partner: DIAMOND });

    // Same value no-ops with the same draft reference.
    expect(assignSeat(r2.draft, 0, 'primary', AEGIS, data)).toMatchObject({ changed: false, blocked: false });
    expect(assignSeat(r2.draft, 0, 'primary', AEGIS, data).draft).toBe(r2.draft);
    expect(assignSeat(r2.draft, 0, 'partner', SMOKE, data).draft).toBe(r2.draft);
  });

  it('auto-swaps roles when assigning a primary equal to the current partner, returning a notice', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE]]);
    const res = assignSeat(draft, 0, 'primary', SMOKE, data);
    expect(res.changed).toBe(true);
    expect(res.blocked).toBe(false);
    expect(res.autoSwapped).toBe(true);
    expect(res.notice).toContain('Smoke Devil');
    expect(res.notice).toContain('Aegis Angel');
    expect(res.draft.pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });
    expect(draft.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });

    // Assigning the partner as primary on an orphan raw pair just fills the primary seat.
    const orphan = draftWithPairs([[null, SMOKE]]);
    const fixed = assignSeat(orphan, 0, 'primary', SMOKE, data);
    expect(fixed.changed).toBe(true);
    expect(fixed.autoSwapped).toBe(true);
    expect(fixed.draft.pairs[0]).toEqual({ primary: SMOKE, partner: null });
    expect(fixed.notice).toContain('primary');
  });

  it('blocks assigning a partner equal to the current primary and offers swapPairRoles', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE]]);
    const res = assignSeat(draft, 0, 'partner', AEGIS, data);
    expect(res.changed).toBe(false);
    expect(res.blocked).toBe(true);
    expect(res.code).toBe('partner-collision');
    expect(res.canSwapRoles).toBe(true);
    expect(res.draft).toBe(draft);
    expect(res.notice).toContain('Swap roles');
    expect(res.notice).toContain('Aegis Angel');
    expect(res.notice).toContain('Smoke Devil');

    const swapped = swapPairRoles(res.draft, 0);
    expect(swapped.pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });

    // No partner yet: self-fusion is blocked without offering a role swap.
    const single = draftWithPairs([[AEGIS, null]]);
    const self = assignSeat(single, 0, 'partner', AEGIS, data);
    expect(self.blocked).toBe(true);
    expect(self.code).toBe('partner-collision');
    expect(self.canSwapRoles).toBe(false);
    expect(self.notice).toContain('cannot be fused with itself');
    expect(self.draft).toBe(single);
    expect(swapPairRoles(single, 0)).toBe(single);
  });

  it('blocks assigning a partner to an empty primary (no orphan partners)', () => {
    const draft = emptyDraft();
    const res = assignSeat(draft, 0, 'partner', AEGIS, data);
    expect(res.changed).toBe(false);
    expect(res.blocked).toBe(true);
    expect(res.code).toBe('empty-primary');
    expect(res.draft).toBe(draft);
    expect(res.draft.pairs[0]).toEqual({ primary: null, partner: null });
  });

  it('clears seats safely and rejects invalid pair indexes', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE]]);
    const clearPartner = assignSeat(draft, 0, 'partner', null, data);
    expect(clearPartner.changed).toBe(true);
    expect(clearPartner.draft.pairs[0]).toEqual({ primary: AEGIS, partner: null });

    const clearPrimary = assignSeat(draft, 0, 'primary', null, data);
    expect(clearPrimary.changed).toBe(true);
    expect(clearPrimary.draft.pairs[0]).toEqual({ primary: null, partner: null }); // no orphan partner

    const invalid = assignSeat(draft, 9, 'primary', AEGIS, data);
    expect(invalid.blocked).toBe(true);
    expect(invalid.code).toBe('invalid-pair');
    expect(invalid.draft).toBe(draft);
  });
});

describe('swapPairRoles, clearSeat and moveOrSwapSeat', () => {
  it('swaps pair roles, no-ops without a partner, and repairs an orphan raw partner', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE], [AEGIS, null], [null, SMOKE], [null, null]]);
    const swapped = swapPairRoles(draft, 0);
    expect(swapped.pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });
    expect(swapped.pairs[1]).toEqual({ primary: AEGIS, partner: null });
    expect(swapPairRoles(draft, 2).pairs[2]).toEqual({ primary: SMOKE, partner: null });
    expect(swapPairRoles(draft, 1)).toBe(draft);
    expect(swapPairRoles(draft, 3)).toBe(draft);
    expect(swapPairRoles(draft, 99)).toBe(draft);
  });

  it('clearSeat clears partner only, or whole pair/primary including partner', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE], [ASURA, DIAMOND]]);
    const clearPartner = clearSeat(draft, 0, 'partner');
    expect(clearPartner.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(clearPartner.pairs[1]).toEqual({ primary: ASURA, partner: DIAMOND });

    const clearPrimary = clearSeat(draft, 0, 'primary');
    expect(clearPrimary.pairs[0]).toEqual({ primary: null, partner: null });
    const clearPair = clearSeat(draft, 0);
    expect(clearPair.pairs[0]).toEqual({ primary: null, partner: null });
    expect(clearPair.pairs[1]).toEqual({ primary: ASURA, partner: DIAMOND });
    expect(clearSeat(draft, 2)).toBe(draft);
    expect(clearSeat(draft, 99)).toBe(draft);
    expect(clearSeat(emptyDraft(), 0)).toEqual(emptyDraft());
  });

  it('swaps or moves between seats while rejecting orphan partners and self-fusion collisions', () => {
    const draft = draftWithPairs([
      [AEGIS, SMOKE],
      [ASURA, DIAMOND],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
    ]);
    // Swap primaries between pair 0 and pair 1.
    const swappedPrimaries = moveOrSwapSeat(draft, { pairIndex: 0, role: 'primary' }, { pairIndex: 1, role: 'primary' });
    expect(swappedPrimaries.pairs[0]).toEqual({ primary: ASURA, partner: SMOKE });
    expect(swappedPrimaries.pairs[1]).toEqual({ primary: AEGIS, partner: DIAMOND });

    // Swap partners (using the 5-argument overload).
    const swappedPartners = moveOrSwapSeat(draft, 0, 'partner', 1, 'partner');
    expect(swappedPartners.pairs[0]).toEqual({ primary: AEGIS, partner: DIAMOND });
    expect(swappedPartners.pairs[1]).toEqual({ primary: ASURA, partner: SMOKE });

    // Moving a primary with a partner to an empty primary seat would orphan the source partner -> reject.
    expect(moveOrSwapSeat(draft, { pairIndex: 0, role: 'primary' }, { pairIndex: 2, role: 'primary' })).toBe(draft);

    // Moving a partner into an empty pair's partner seat would create an orphan partner -> reject.
    expect(moveOrSwapSeat(draft, { pairIndex: 0, role: 'partner' }, { pairIndex: 2, role: 'partner' })).toBe(draft);

    // Move a partner into an empty pair's primary seat: source keeps primary, destination gets primary.
    const partnerToEmptyPrimary = moveOrSwapSeat(draft, { pairIndex: 0, role: 'partner' }, { pairIndex: 2, role: 'primary' });
    expect(partnerToEmptyPrimary.pairs[0]).toEqual({ primary: AEGIS, partner: null });
    expect(partnerToEmptyPrimary.pairs[2]).toEqual({ primary: SMOKE, partner: null });

    // Self-fusion collision: moving Aegis (pair 3 primary) into pair 4 which has Aegis as partner.
    const collision = draftWithPairs([
      [AEGIS, null],
      [ASURA, null],
      [null, null],
      [AEGIS, null],
      [SMOKE, AEGIS],
      [null, null],
    ]);
    // Swapping primary pair 3 (AEGIS) with primary pair 4 (SMOKE) yields pair 4 AEGIS/AEGIS -> reject.
    expect(moveOrSwapSeat(collision, { pairIndex: 3, role: 'primary' }, { pairIndex: 4, role: 'primary' })).toBe(collision);

    // Same-pair primary -> partner swaps roles when both seats are filled.
    const samePairSwap = moveOrSwapSeat(draft, { pairIndex: 0, role: 'primary' }, { pairIndex: 0, role: 'partner' });
    expect(samePairSwap.pairs[0]).toEqual({ primary: SMOKE, partner: AEGIS });
    // Same-pair swap with no partner would create an orphan -> reject.
    const noPartner = draftWithPairs([[AEGIS, null]]);
    expect(moveOrSwapSeat(noPartner, { pairIndex: 0, role: 'primary' }, { pairIndex: 0, role: 'partner' })).toBe(noPartner);

    // Empty source and invalid indexes no-op.
    expect(moveOrSwapSeat(draft, { pairIndex: 2, role: 'primary' }, { pairIndex: 3, role: 'primary' })).toBe(draft);
    expect(moveOrSwapSeat(draft, { pairIndex: 0, role: 'primary' }, { pairIndex: 0, role: 'primary' })).toBe(draft);
    expect(moveOrSwapSeat(draft, { pairIndex: 9, role: 'primary' }, { pairIndex: 0, role: 'primary' })).toBe(draft);
  });
});

// ---------------------------------------------------------------------------
// Roster pairing
// ---------------------------------------------------------------------------
describe('pairInOrder', () => {
  const ids = [AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED, AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED, AEGIS, SMOKE];

  it('pairs primaries-first: first six primaries, next six partners', () => {
    const draft = { ...emptyDraft(), roster: [AEGIS, SMOKE] };
    const paired = pairInOrder(draft, ids, 'primaries-first');
    expect(paired.pairs[0]).toEqual({ primary: ids[0], partner: ids[6] });
    expect(paired.pairs[1]).toEqual({ primary: ids[1], partner: ids[7] });
    expect(paired.pairs[5]).toEqual({ primary: ids[5], partner: ids[11] });
    expect(paired.roster).toEqual([AEGIS, SMOKE]); // roster is left intact
  });

  it('pairs pair-by-pair and ignores extra ids beyond 12 while clearing old pairs', () => {
    const draft = draftWithPairs([[AEGIS, SMOKE]]);
    const paired = pairInOrder(draft, ids, 'pair-by-pair');
    for (let i = 0; i < 6; i += 1) {
      expect(paired.pairs[i]).toEqual({ primary: ids[i * 2], partner: ids[i * 2 + 1] });
    }
    const extra = pairInOrder(draft, [...ids, ASURA, SMOKE], 'pair-by-pair');
    expect(extra.pairs).toEqual(paired.pairs);

    const short = pairInOrder(draft, [AEGIS, SMOKE, DIAMOND, ASURA, BESIEGED], 'pair-by-pair');
    expect(short.pairs[0]).toEqual({ primary: AEGIS, partner: SMOKE });
    expect(short.pairs[1]).toEqual({ primary: DIAMOND, partner: ASURA });
    expect(short.pairs[2]).toEqual({ primary: BESIEGED, partner: null });
    expect(short.pairs[3]).toEqual({ primary: null, partner: null });
    expect(short.pairs[5]).toEqual({ primary: null, partner: null });
  });

  it('supports duplicates and short primaries-first lists without orphan partners', () => {
    const dupes = [AEGIS, AEGIS, AEGIS, AEGIS, AEGIS, AEGIS, AEGIS, AEGIS];
    const first = pairInOrder(emptyDraft(), dupes, 'primaries-first');
    expect(first.pairs.every((p) => p.primary === AEGIS)).toBe(true);
    expect(first.pairs[0].partner).toBe(AEGIS);
    expect(first.pairs[1].partner).toBe(AEGIS);
    expect(first.pairs.slice(2).every((p) => p.partner === null)).toBe(true);

    const four = pairInOrder(emptyDraft(), [AEGIS, SMOKE, DIAMOND, ASURA], 'primaries-first');
    expect(four.pairs.slice(0, 4).map((p) => p.primary)).toEqual([AEGIS, SMOKE, DIAMOND, ASURA]);
    expect(four.pairs.every((p) => p.partner === null)).toBe(true);
    expect(four.pairs.slice(4).every((p) => p.primary === null && p.partner === null)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Draft validation
// ---------------------------------------------------------------------------
describe('validateFusionDraft', () => {
  it('reports self-fusion and orphan-partner issues but allows duplicates', () => {
    const draft = draftWithPairs([
      [AEGIS, SMOKE],
      [AEGIS, AEGIS],
      [null, SMOKE],
      [null, null],
      [AEGIS, SMOKE],
      [DIAMOND, null],
    ]);
    const issues = validateFusionDraft(draft, data);
    expect(issues.map((i) => [i.code, i.pairIndex])).toEqual([
      ['self-fusion', 1],
      ['orphan-partner', 2],
    ]);
    const self = issues[0];
    expect(self.message).toContain('Pair 2');
    expect(self.message).toContain('Aegis Angel');
    expect(self.message).toContain('cannot be fused with itself');
    const orphan = issues[1];
    expect(orphan.seat).toBe('partner');
    expect(orphan.message).toContain('Pair 3');
    expect(orphan.message).toContain('Smoke Devil');

    expect(validateFusionDraft(emptyDraft(), data)).toEqual([]);
    expect(validateFusionDraft(draftWithPairs([[AEGIS, SMOKE], [AEGIS, SMOKE]]), data)).toEqual([]);
  });

  it('reports unknown creatures only when data is provided', () => {
    const draft = draftWithPairs([['creature:unknown-a', 'creature:unknown-b'], [AEGIS, null]]);
    const issues = validateFusionDraft(draft, data);
    expect(issues.map((i) => [i.code, i.pairIndex, i.seat])).toEqual([
      ['unknown-creature', 0, 'primary'],
      ['unknown-creature', 0, 'partner'],
    ]);
    expect(validateFusionDraft(draft)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------
describe('computeFusionApply', () => {
  function richBuild(): Build {
    const b = buildWith(AEGIS, null);
    const slot = b.party[0];
    slot.id = 'slot_fixed_0';
    slot.artifact = {
      typeId: 'shield', tier: 50, extraUpgrade: true,
      statSlots: [HEALTH_MOD, null, null], trickSlots: [SPELL_GEM_SLOTS_MOD, null], spellSlotId: HEALING,
    };
    slot.artifactTraitId = LORD_TRAIT;
    slot.nether = {
      enabled: true, rarity: 300, traitIds: ['trait:a', null, null], spellIds: [HEALING, null, null],
      extraGemSlots: 2, note: 'keep nether',
    };
    slot.gems = [
      gem({ spellId: HEALING, tier: 15, propertyIds: ['gemprop:increasedhealing', null, null] }),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
    ];
    slot.notes = 'keep slot notes';
    b.relics = [{ id: 'relic_plan', relicId: ARBITER, bearer: 0, rank: 40 }];
    return b;
  }

  it('updates only creatureId/fusionId on anchored slots, preserves gear, and warns about replaced primary/relic', () => {
    const b = richBuild();
    b.party[1].creatureId = ASURA;
    const before = structuredClone(b);
    const draft = draftWithPairs([[ASURA, SMOKE], [ASURA, null]]);
    const res = computeFusionApply(draft, b, data);

    expect(res.changedCount).toBe(1);
    expect(res.changes).toEqual([
      expect.objectContaining({
        slotIndex: 0,
        fromCreatureId: AEGIS,
        toCreatureId: ASURA,
        fromFusionId: null,
        toFusionId: SMOKE,
        primaryChanged: true,
        fusionChanged: true,
        relicNames: ['Arbiter'],
      }),
    ]);
    expect(b).toEqual(before); // input untouched
    expect(res.build).not.toBe(b);
    expect(res.build.name).toBe(b.name);
    expect(res.build.relics).toBe(b.relics);
    expect(res.build.party[1]).toBe(b.party[1]); // unchanged slot keeps its reference
    const nextSlot = res.build.party[0];
    expect(nextSlot.id).toBe('slot_fixed_0');
    expect(nextSlot.creatureId).toBe(ASURA);
    expect(nextSlot.fusionId).toBe(SMOKE);
    expect(nextSlot.artifact).toBe(b.party[0].artifact);
    expect(nextSlot.artifactTraitId).toBe(LORD_TRAIT);
    expect(nextSlot.nether).toBe(b.party[0].nether);
    expect(nextSlot.gems).toBe(b.party[0].gems);
    expect(nextSlot.notes).toBe('keep slot notes');

    const replaced = res.warnings.find((w) => w.code === 'primary-replaced' && w.slotIndex === 0);
    expect(replaced).toBeTruthy();
    expect(replaced!.message).toContain('Aegis Angel');
    expect(replaced!.message).toContain('Asura Blooddrinker');
    expect(replaced!.message).toContain('Arbiter');
    expect(replaced!.message).toContain('stay on this slot');
    expect(replaced!.relicNames).toEqual(['Arbiter']);

    // Applying the same draft again is a no-op.
    const again = computeFusionApply(draft, res.build, data);
    expect(again.changedCount).toBe(0);
    expect(again.changes).toEqual([]);
    expect(again.build).toBe(res.build);
  });

  it('warns without a bound relic that gear stays, and when an existing primary is cleared', () => {
    const b = buildWith(AEGIS, null);
    b.party[0].artifact = { ...b.party[0].artifact, typeId: 'shield', tier: 10 };
    b.party[0].notes = 'stays';
    const draft = draftWithPairs([[null, null]]);
    const res = computeFusionApply(draft, b, data);
    expect(res.changedCount).toBe(1);
    expect(res.build.party[0].creatureId).toBeNull();
    expect(res.build.party[0].fusionId).toBeNull();
    expect(res.build.party[0].artifact.typeId).toBe('shield');
    expect(res.build.party[0].notes).toBe('stays');
    const replaced = res.warnings.find((w) => w.code === 'primary-replaced');
    expect(replaced).toBeTruthy();
    expect(replaced!.message).toContain('removed');
    expect(replaced!.message).toContain('Any Relic bound to this slot loses its bearer.');
    expect(replaced!.message).toContain('Artifact, Spell Gems, Nether Stone, and notes stay on this slot.');
  });

  it('lists post-apply gem-class warnings anchored to the slot', () => {
    const b = buildWith(AEGIS, SMOKE); // fused with Chaos partner => effective Chaos
    b.party[0].gems = [
      gem({ spellId: CHAOS_BOLT, tier: 1 }), // Chaos matches while fused
      gem({ spellId: HEALING, tier: 1 }), // Life matches the Life primary only
      makeEmptyGem(),
    ];
    const withChaosClass = computeFusionApply(draftWithPairs([[AEGIS, SMOKE]]), b, data);
    const fusedWarnings = withChaosClass.warnings.filter((w) => w.code === 'gem-class');
    expect(fusedWarnings).toHaveLength(1);
    expect(fusedWarnings[0]).toMatchObject({ slotIndex: 0, gemIndex: 1 });
    expect(fusedWarnings[0].message).toContain('Healing is Life');
    expect(fusedWarnings[0].message).toContain("Smoke Devil's class (Chaos)");

    // Removing the Chaos partner changes effective class back to Life, so Chaos Bolt warns.
    const draftClearPartner = clearSeat(createFusionDraft(b, data), 0, 'partner');
    const res = computeFusionApply(draftClearPartner, b, data);
    expect(res.changedCount).toBe(1);
    const gemWarnings = res.warnings.filter((w) => w.code === 'gem-class');
    expect(gemWarnings).toHaveLength(1);
    expect(gemWarnings[0]).toMatchObject({ slotIndex: 0, gemIndex: 0, field: 'gems' });
    expect(gemWarnings[0].message).toContain('Chaos Bolt is Chaos');
    expect(gemWarnings[0].message).toContain('Aegis Angel is Life');

    // Fusing a Life primary with a Chaos partner warns about the existing Life gem instead.
    const bNoFusion = buildWith(AEGIS, null);
    bNoFusion.party[0].gems = [gem({ spellId: HEALING, tier: 1 }), gem({ spellId: CHAOS_BOLT, tier: 1 }), makeEmptyGem()];
    const chaosRes = computeFusionApply(draftWithPairs([[AEGIS, SMOKE]]), bNoFusion, data);
    expect(chaosRes.changes[0].slotIndex).toBe(0);
    const chaosWarnings = chaosRes.warnings.filter((w) => w.code === 'gem-class');
    expect(chaosWarnings).toHaveLength(1);
    expect(chaosWarnings[0]).toMatchObject({ slotIndex: 0, gemIndex: 0 });
    expect(chaosWarnings[0].message).toContain('Healing is Life');
    expect(chaosWarnings[0].message).toContain("Smoke Devil's class (Chaos)");

    // Class Swap property keeps the existing gem on-class.
    const swappedBuild = buildWith(AEGIS, null);
    swappedBuild.party[0].gems = [
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAPLIFE_PROP, null, null] }),
      makeEmptyGem(),
      makeEmptyGem(),
    ];
    expect(computeFusionApply(draftWithPairs([[AEGIS, null]]), swappedBuild, data).warnings.filter((w) => w.code === 'gem-class')).toEqual([]);
  });

  it('lists post-apply doesNotStack trait conflicts anchored to the slot', () => {
    const b = buildWith(AEGIS, null);
    b.party[0].artifact = { ...b.party[0].artifact, typeId: 'shield', tier: 15 };
    b.party[0].artifactTraitId = DIAMOND_TRAIT;
    const draft = draftWithPairs([[AEGIS, DIAMOND]]);
    const res = computeFusionApply(draft, b, data);
    expect(res.changedCount).toBe(1);
    const conflicts = res.warnings.filter((w) => w.code === 'trait-stack');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ slotIndex: 0, traitId: DIAMOND_TRAIT, field: 'traits' });
    expect(conflicts[0].message).toContain('Diamond Attunement');
    expect(conflicts[0].message).toContain('does not stack');
    expect(conflicts[0].message).toContain('Fused');
    expect(conflicts[0].message).toContain('Artifact Trait');
  });

  it('never writes an orphan partner or self-fusion partner from raw drafts', () => {
    const b = buildWith(AEGIS, null);
    const bBefore = structuredClone(b);
    const orphan = computeFusionApply(draftWithPairs([[null, AEGIS]]), b, data);
    expect(orphan.build.party[0].creatureId).toBeNull();
    expect(orphan.build.party[0].fusionId).toBeNull();
    expect(orphan.changedCount).toBe(1);
    expect(orphan.warnings.find((w) => w.code === 'orphan-partner')).toMatchObject({ slotIndex: 0, field: 'fusion' });
    expect(validateBuild(orphan.build, data, index).some((i) => i.id === 'slot-1-fusion-orphan')).toBe(false);

    const self = computeFusionApply(draftWithPairs([[ASURA, ASURA]]), b, data);
    expect(self.build.party[0].creatureId).toBe(ASURA);
    expect(self.build.party[0].fusionId).toBeNull();
    expect(self.warnings.find((w) => w.code === 'self-fusion')).toMatchObject({ slotIndex: 0, field: 'fusion' });
    expect(validateBuild(self.build, data, index).some((i) => i.id === 'slot-1-fusion-self')).toBe(false);
    expect(b).toEqual(bBefore);
  });

  it('creates pristine slots when the draft targets missing party slots in a partial build', () => {
    const partial = baseBuildPartial();
    partial.party[0].notes = 'kept';
    const draft = draftWithPairs([[AEGIS, null], [null, null], [null, null], [null, null], [ASURA, SMOKE], [null, null]]);
    const res = computeFusionApply(draft, partial, data);
    expect(res.changedCount).toBe(1);
    expect(res.changes[0].slotIndex).toBe(4);
    expect(res.build.party).toHaveLength(6);
    expect(res.build.party[0].notes).toBe('kept');
    expect(res.build.party[0].id).toBe(partial.party[0].id);
    const created = res.build.party[4];
    expect(created.id.startsWith('slot_')).toBe(true);
    expect(created.creatureId).toBe(ASURA);
    expect(created.fusionId).toBe(SMOKE);
    expect(created.artifact).toEqual(makeEmptyArtifact());
    expect(created.artifactTraitId).toBeNull();
    expect(created.nether).toEqual(makeEmptyNether());
    expect(created.gems).toHaveLength(data.rules.spellGemRules.defaultSlots);
    expect(created.gems.every((g) => g.spellId === null && g.tier === 1)).toBe(true);
    expect(created.notes).toBe('');
    for (const idx of [1, 2, 3, 5]) {
      expect(res.build.party[idx].creatureId).toBeNull();
      expect(res.build.party[idx].fusionId).toBeNull();
      expect(res.build.party[idx].artifact).toEqual(makeEmptyArtifact());
    }
  });

  it('no-ops with the same build reference when the draft matches the build', () => {
    const b = buildWith(AEGIS, SMOKE);
    const draft = createFusionDraft(b, data);
    const res = computeFusionApply(draft, b, data);
    expect(res.changedCount).toBe(0);
    expect(res.changes).toEqual([]);
    expect(res.build).toBe(b);
  });
});

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------
describe('fusionPreview', () => {
  const aegis = index.creatureById.get(AEGIS)!;
  const smoke = index.creatureById.get(SMOKE)!;
  const diamond = index.creatureById.get(DIAMOND)!;
  const aStats = aegis.baseStats!;
  const sStats = smoke.baseStats!;
  const dStats = diamond.baseStats!;
  const floorAvg = (a: number, b: number) => Math.floor((a + b) / 2);

  it('returns effective class, fused trait, averaged/floor stats and per-stat deltas from the primary', () => {
    const slot = createEmptySlot();
    const noPartner = fusionPreview(AEGIS, null, slot, index, data);
    expect(noPartner).toMatchObject({
      primaryId: AEGIS,
      partnerId: null,
      primaryName: 'Aegis Angel',
      partnerName: null,
      primaryClass: 'Life',
      effectiveClass: 'Life',
      classChanged: false,
      totalDelta: 0,
    });
    expect(noPartner.fusedTrait).toEqual({ traitId: null, name: null, text: null, doesNotStack: false });
    expect(noPartner.baseStats).toEqual({
      health: aStats.health, attack: aStats.attack, intelligence: aStats.intelligence,
      defense: aStats.defense, speed: aStats.speed,
      total: aStats.health + aStats.attack + aStats.intelligence + aStats.defense + aStats.speed,
    });
    expect(noPartner.primaryBaseStats).toEqual(noPartner.baseStats);
    expect(noPartner.statDeltas).toEqual({ health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 0 });
    expect(noPartner.gemClassWarnings).toEqual([]);
    expect(noPartner.traitConflicts).toEqual([]);

    // Same-class partner: Diamond Paragon (Life).
    const sameClass = fusionPreview(AEGIS, DIAMOND, slot, index, data);
    const diamondTrait = index.traitById.get(DIAMOND_TRAIT)!;
    expect(sameClass.effectiveClass).toBe('Life');
    expect(sameClass.classChanged).toBe(false);
    expect(sameClass.fusedTrait).toEqual({
      traitId: DIAMOND_TRAIT,
      name: diamondTrait.name,
      text: diamondTrait.text,
      doesNotStack: true,
    });
    expect(sameClass.baseStats).toEqual({
      health: floorAvg(aStats.health, dStats.health),
      attack: floorAvg(aStats.attack, dStats.attack),
      intelligence: floorAvg(aStats.intelligence, dStats.intelligence),
      defense: floorAvg(aStats.defense, dStats.defense),
      speed: floorAvg(aStats.speed, dStats.speed),
      total: floorAvg(aStats.health, dStats.health) + floorAvg(aStats.attack, dStats.attack)
        + floorAvg(aStats.intelligence, dStats.intelligence) + floorAvg(aStats.defense, dStats.defense)
        + floorAvg(aStats.speed, dStats.speed),
    });
    expect(sameClass.statDeltas).toEqual({
      health: sameClass.baseStats!.health - aStats.health,
      attack: sameClass.baseStats!.attack - aStats.attack,
      intelligence: sameClass.baseStats!.intelligence - aStats.intelligence,
      defense: sameClass.baseStats!.defense - aStats.defense,
      speed: sameClass.baseStats!.speed - aStats.speed,
      total: sameClass.baseStats!.total - (aStats.health + aStats.attack + aStats.intelligence + aStats.defense + aStats.speed),
    });
    expect(sameClass.totalDelta).toBe(sameClass.statDeltas!.total);

    // Off-class partner: Smoke Devil (Chaos) changes the effective class.
    const offClass = fusionPreview(AEGIS, SMOKE, slot, index, data);
    const smokeTrait = index.traitById.get(smoke.traitId)!;
    expect(offClass.primaryClass).toBe('Life');
    expect(offClass.effectiveClass).toBe('Chaos');
    expect(offClass.classChanged).toBe(true);
    expect(offClass.fusedTrait).toEqual({
      traitId: smoke.traitId,
      name: smokeTrait.name,
      text: smokeTrait.text,
      doesNotStack: smokeTrait.doesNotStack,
    });
    expect(offClass.baseStats).toEqual({
      health: floorAvg(aStats.health, sStats.health),
      attack: floorAvg(aStats.attack, sStats.attack),
      intelligence: floorAvg(aStats.intelligence, sStats.intelligence),
      defense: floorAvg(aStats.defense, sStats.defense),
      speed: floorAvg(aStats.speed, sStats.speed),
      total: floorAvg(aStats.health, sStats.health) + floorAvg(aStats.attack, sStats.attack)
        + floorAvg(aStats.intelligence, sStats.intelligence) + floorAvg(aStats.defense, sStats.defense)
        + floorAvg(aStats.speed, sStats.speed),
    });
    expect(offClass.statDeltas).toEqual({
      health: 0,
      attack: 1,
      intelligence: 3,
      defense: 0,
      speed: -5,
      total: -1,
    });
    expect(offClass.totalDelta).toBe(-1);
  });

  it('reports gem class warnings for existing gems, honouring class swap properties', () => {
    const slot = createEmptySlot();
    slot.gems = [
      gem({ spellId: CHAOS_BOLT, tier: 1 }),
      gem({ spellId: HEALING, tier: 1 }),
      makeEmptyGem(),
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAPLIFE_PROP, null, null] }),
      gem({ spellId: 'spell:nope', tier: 1 }),
    ];

    // No partner: Life class. Chaos Bolt warns; Healing and SWAPLIFE Chaos Bolt are fine; unknown skipped.
    const life = fusionPreview(AEGIS, null, slot, index, data);
    expect(life.gemClassWarnings).toHaveLength(1);
    expect(life.gemClassWarnings[0]).toMatchObject({
      gemIndex: 0, spellId: CHAOS_BOLT, spellName: 'Chaos Bolt', gemClass: 'Chaos', creatureClass: 'Life',
    });
    expect(life.gemClassWarnings[0].message).toContain('Aegis Angel is Life');

    // Fused with Chaos partner: Chaos Bolt matches Chaos; Healing and the SWAPLIFE gem are Life.
    const chaos = fusionPreview(AEGIS, SMOKE, slot, index, data);
    expect(chaos.gemClassWarnings.map((w) => w.gemIndex)).toEqual([1, 3]);
    expect(chaos.gemClassWarnings[0]).toMatchObject({
      gemIndex: 1, spellId: HEALING, spellName: 'Healing', gemClass: 'Life', creatureClass: 'Chaos',
    });
    expect(chaos.gemClassWarnings[0].message).toContain("Smoke Devil's class (Chaos)");
    expect(chaos.gemClassWarnings[1]).toMatchObject({ gemIndex: 3, spellId: CHAOS_BOLT, gemClass: 'Life', creatureClass: 'Chaos' });

    // SWAPCHAOS on a Life creature's Chaos Bolt does not satisfy the mismatch; SWAPLIFE does.
    const slot2 = createEmptySlot();
    slot2.gems = [
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAPCHAOS_PROP, null, null] }),
      gem({ spellId: CHAOS_BOLT, tier: 5, propertyIds: [SWAPLIFE_PROP, null, null] }),
      makeEmptyGem(),
    ];
    const swapped = fusionPreview(AEGIS, null, slot2, index, data);
    expect(swapped.gemClassWarnings.map((w) => w.gemIndex)).toEqual([0]);
  });

  it('reports doesNotStack trait conflicts within the prospective slot', () => {
    const slot = createEmptySlot();
    slot.artifactTraitId = DIAMOND_TRAIT;
    const conflict = fusionPreview(AEGIS, DIAMOND, slot, index, data);
    expect(conflict.traitConflicts).toHaveLength(1);
    expect(conflict.traitConflicts[0]).toMatchObject({
      traitId: DIAMOND_TRAIT,
      traitName: 'Diamond Attunement',
      count: 2,
      sources: ['Fused', 'Artifact Trait'],
    });
    expect(conflict.traitConflicts[0].message).toContain('does not stack');
    expect(conflict.traitConflicts[0].message).toContain('2 slots');

    // Innate + Artifact Trait with the same trait, but stacking allowed -> no conflict.
    const stackingSlot = createEmptySlot();
    stackingSlot.artifactTraitId = HAND_TRAIT; // Hand of Light doesNotStack false
    const stacking = fusionPreview(AEGIS, null, stackingSlot, index, data);
    expect(index.traitById.get(HAND_TRAIT)!.doesNotStack).toBe(false);
    expect(stacking.traitConflicts).toEqual([]);

    // Innate Lord of the Castle + Artifact Trait Lord of the Castle -> conflict.
    const lordSlot = createEmptySlot();
    lordSlot.artifactTraitId = LORD_TRAIT;
    const lord = fusionPreview(BESIEGED, null, lordSlot, index, data);
    expect(lord.traitConflicts).toHaveLength(1);
    expect(lord.traitConflicts[0]).toMatchObject({
      traitId: LORD_TRAIT, count: 2, sources: ['Innate', 'Artifact Trait'],
    });
  });

  it('reports optional draft/build usage counts and handles empty selections', () => {
    const b = buildWith(AEGIS, DIAMOND);
    b.party[2].creatureId = AEGIS;
    let draft = createFusionDraft(b, data);
    draft = addRosterCreature(draft, AEGIS);
    draft = addRosterCreature(draft, AEGIS);
    draft = addRosterCreature(draft, SMOKE);
    draft = assignSeat(draft, 1, 'primary', AEGIS, data).draft;

    const preview = fusionPreview(AEGIS, SMOKE, b.party[0], index, data, { draft, build: b });
    expect(preview.usage.primary).toEqual({ draftSeats: 3, draftRoster: 2, buildSeats: 2 });
    expect(preview.usage.partner).toEqual({ draftSeats: 0, draftRoster: 1, buildSeats: 0 });

    const noContext = fusionPreview(AEGIS, SMOKE, b.party[0], index, data);
    expect(noContext.usage.primary).toEqual({ draftSeats: 0, draftRoster: 0, buildSeats: 0 });
    expect(noContext.usage.partner).toEqual({ draftSeats: 0, draftRoster: 0, buildSeats: 0 });

    const empty = fusionPreview(null, null, null, index, data);
    expect(empty).toMatchObject({
      primaryId: null,
      partnerId: null,
      primaryName: null,
      partnerName: null,
      primaryClass: null,
      effectiveClass: null,
      classChanged: false,
      baseStats: null,
      primaryBaseStats: null,
      statDeltas: null,
      totalDelta: 0,
    });
    expect(empty.fusedTrait).toEqual({ traitId: null, name: null, text: null, doesNotStack: false });
    expect(empty.gemClassWarnings).toEqual([]);
    expect(empty.traitConflicts).toEqual([]);
    expect(empty.usage.primary).toEqual({ draftSeats: 0, draftRoster: 0, buildSeats: 0 });
  });
});

// ---------------------------------------------------------------------------
// Diff summary
// ---------------------------------------------------------------------------
describe('draftDiffSummary', () => {
  it('summarizes pair-by-pair changes from the build to the draft', () => {
    const b = buildWith(AEGIS, null);
    b.party[1].creatureId = ASURA;
    const draft = draftWithPairs([[AEGIS, DIAMOND], [ASURA, SMOKE], [AEGIS, null]]);
    const diff = draftDiffSummary(draft, b);
    expect(diff.changedCount).toBe(3);
    expect(diff.changes).toEqual([
      {
        pairIndex: 0,
        before: { primary: AEGIS, partner: null },
        after: { primary: AEGIS, partner: DIAMOND },
        primaryChanged: false,
        partnerChanged: true,
      },
      {
        pairIndex: 1,
        before: { primary: ASURA, partner: null },
        after: { primary: ASURA, partner: SMOKE },
        primaryChanged: false,
        partnerChanged: true,
      },
      {
        pairIndex: 2,
        before: { primary: null, partner: null },
        after: { primary: AEGIS, partner: null },
        primaryChanged: true,
        partnerChanged: false,
      },
    ]);

    const unchanged = draftDiffSummary(createFusionDraft(b, data), b);
    expect(unchanged).toEqual({ changedCount: 0, changes: [] });
  });
});
