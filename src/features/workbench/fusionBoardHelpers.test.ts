import { describe, expect, it } from 'vitest';
import type { AppData, Build, Creature, DataIndexes } from '../../lib/types';
import type { FusionApplyChange, FusionDraft, FusionPreview } from '../../lib/fusionPlan';
import { FUSION_PAIR_COUNT } from '../../lib/fusionPlan';
import {
  FUSION_LIBRARY_INITIAL_LIMIT, applyClearPartner, applyOverwriteSummary, applyPartnerAssignment, applyPartnerSwap,
  buildCreatureLibrary, countFusionPairs, creatureFamilyOptions, deltaClass, draftUsage, filterCreatureLibrary,
  formatApplyToastSummary, formatDelta, formatDraftSummary, groupRoster, nextEmptySeat, orderedSeats, pairLabel,
  pairPreviewSummary, parseSeatKey, parseSlotParam, partyCreatureUsage, partyTraitIds, previewWarningCount,
  recommendPartners, sameSeat, seatAriaLabel, seatKey, seatLabel, seatRoleLabel, seatValue, slotLabel, slotParamValue,
  traitSourceLabel,
} from './fusionBoardHelpers';
import type { CreatureLibraryEntry, FusionLibraryFilters } from './fusionBoardHelpers';

const A = 'creature:a';
const B = 'creature:b';
const C = 'creature:c';

function creature(partial: Partial<Creature> & { id: string; name: string }): Creature {
  return {
    family: 'Family',
    race: 'Race',
    klass: 'Chaos',
    baseStats: { health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10, total: 60 },
    traitName: 'Trait',
    traitId: 'trait:x',
    materialName: '',
    materialId: '',
    sprite: null,
    isNew2_0: false,
    masteryTrait: '',
    realmDepth: 1,
    acquisition: [],
    hasStats: true,
    ...partial,
  };
}

function filters(patch: Partial<FusionLibraryFilters> = {}): FusionLibraryFilters {
  return { query: '', klass: '', family: '', theme: '', usage: 'all', sort: 'name', ...patch };
}

function draftWith(pairs: Array<[string | null, string | null]>, roster: string[] = []): FusionDraft {
  return {
    pairs: Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => ({
      primary: pairs[i]?.[0] ?? null,
      partner: pairs[i]?.[1] ?? null,
    })),
    roster,
  };
}

describe('seat labels and keys', () => {
  it('formats pair/slot/seat labels', () => {
    expect(pairLabel(0)).toBe('Pair 01');
    expect(pairLabel(9)).toBe('Pair 10');
    expect(slotLabel(2)).toBe('Slot 03');
    expect(seatRoleLabel('primary')).toBe('Primary');
    expect(seatRoleLabel('partner')).toBe('Fusion partner');
    expect(seatLabel({ pairIndex: 0, role: 'primary' })).toBe('Pair 01 · Primary');
    expect(seatLabel({ pairIndex: 5, role: 'partner' })).toBe('Pair 06 · Fusion partner');
    expect(seatAriaLabel({ pairIndex: 1, role: 'partner' })).toBe('Pair 02 fusion partner');
  });

  it('round-trips seat keys and rejects malformed ones', () => {
    for (const ref of [{ pairIndex: 0, role: 'primary' as const }, { pairIndex: 5, role: 'partner' as const }]) {
      expect(parseSeatKey(seatKey(ref))).toEqual(ref);
    }
    expect(parseSeatKey('6:primary')).toBeNull();
    expect(parseSeatKey('-1:primary')).toBeNull();
    expect(parseSeatKey('1:other')).toBeNull();
    expect(parseSeatKey('x:partner')).toBeNull();
  });

  it('compares and reads seats safely', () => {
    const draft = draftWith([[A, B], [C, null]]);
    expect(sameSeat({ pairIndex: 0, role: 'primary' }, { pairIndex: 0, role: 'primary' })).toBe(true);
    expect(sameSeat({ pairIndex: 0, role: 'primary' }, { pairIndex: 0, role: 'partner' })).toBe(false);
    expect(sameSeat(null, { pairIndex: 0, role: 'primary' })).toBe(false);
    expect(seatValue(draft, { pairIndex: 0, role: 'primary' })).toBe(A);
    expect(seatValue(draft, { pairIndex: 0, role: 'partner' })).toBe(B);
    expect(seatValue(draft, { pairIndex: 1, role: 'partner' })).toBeNull();
    expect(seatValue(draft, { pairIndex: 99, role: 'primary' })).toBeNull();
  });
});

describe('orderedSeats + nextEmptySeat', () => {
  it('orders seats primaries-first or pair-by-pair', () => {
    const primariesFirst = orderedSeats('primaries-first');
    expect(primariesFirst).toHaveLength(12);
    expect(primariesFirst.slice(0, 6).every((s) => s.role === 'primary')).toBe(true);
    expect(primariesFirst[0]).toEqual({ pairIndex: 0, role: 'primary' });
    expect(primariesFirst[6]).toEqual({ pairIndex: 0, role: 'partner' });
    expect(primariesFirst[11]).toEqual({ pairIndex: 5, role: 'partner' });

    const pairByPair = orderedSeats('pair-by-pair');
    expect(pairByPair[0]).toEqual({ pairIndex: 0, role: 'primary' });
    expect(pairByPair[1]).toEqual({ pairIndex: 0, role: 'partner' });
    expect(pairByPair[2]).toEqual({ pairIndex: 1, role: 'primary' });
    expect(pairByPair[11]).toEqual({ pairIndex: 5, role: 'partner' });
  });

  it('auto-advances primaries first and wraps into partner seats once primaries exist', () => {
    const empty = draftWith([]);
    expect(nextEmptySeat(empty, 'primaries-first', { pairIndex: 0, role: 'primary' }))
      .toEqual({ pairIndex: 1, role: 'primary' });
    expect(nextEmptySeat(empty, 'primaries-first', null)).toEqual({ pairIndex: 0, role: 'primary' });

    // First primary filled only: partner 0 is not fillable yet, so continue to the next primary.
    const firstOnly = draftWith([[A, null]]);
    expect(nextEmptySeat(firstOnly, 'primaries-first', { pairIndex: 0, role: 'primary' }))
      .toEqual({ pairIndex: 1, role: 'primary' });

    // All primaries filled: wrap to partner 0.
    const primaries = draftWith([[A, null], [B, null], [C, null], [A, null], [B, null], [C, null]]);
    expect(nextEmptySeat(primaries, 'primaries-first', { pairIndex: 5, role: 'primary' }))
      .toEqual({ pairIndex: 0, role: 'partner' });

    // Partner seats fill in order, skipping any pair whose partner is already present.
    const somePartners = draftWith([[A, B], [B, null], [C, null], [A, null], [B, null], [C, null]]);
    expect(nextEmptySeat(somePartners, 'primaries-first', { pairIndex: 0, role: 'partner' }))
      .toEqual({ pairIndex: 1, role: 'partner' });

    // All 12 seats filled -> null.
    const full = draftWith([[A, B], [B, C], [C, A], [A, B], [B, C], [C, A]]);
    expect(nextEmptySeat(full, 'primaries-first', { pairIndex: 0, role: 'primary' })).toBeNull();
  });

  it('auto-advances pair by pair and skips partners whose primary is empty', () => {
    const empty = draftWith([]);
    expect(nextEmptySeat(empty, 'pair-by-pair', null)).toEqual({ pairIndex: 0, role: 'primary' });
    const firstPrimary = draftWith([[A, null]]);
    expect(nextEmptySeat(firstPrimary, 'pair-by-pair', { pairIndex: 0, role: 'primary' }))
      .toEqual({ pairIndex: 0, role: 'partner' });
    const firstPair = draftWith([[A, B]]);
    expect(nextEmptySeat(firstPair, 'pair-by-pair', { pairIndex: 0, role: 'partner' }))
      .toEqual({ pairIndex: 1, role: 'primary' });
    const skipped = draftWith([[A, B], [B, null], [C, null], [A, null], [B, null], [C, null]]);
    expect(nextEmptySeat(skipped, 'pair-by-pair', { pairIndex: 0, role: 'partner' }))
      .toEqual({ pairIndex: 1, role: 'partner' });
  });
});

describe('draftUsage + groupRoster', () => {
  it('counts duplicates across seats and roster with a combined total', () => {
    const draft = draftWith([[A, B], [A, A], [C, null]], [A, B, B, '']);
    const usage = draftUsage(draft);
    expect(usage.seats).toEqual({ [A]: 3, [B]: 1, [C]: 1 });
    expect(usage.roster).toEqual({ [A]: 1, [B]: 2 });
    expect(usage.total).toEqual({ [A]: 4, [B]: 3, [C]: 1 });
    expect(draftUsage(draftWith([]))).toEqual({ seats: {}, roster: {}, total: {} });
  });

  it('groups roster tokens in first-seen order with multiplicity', () => {
    expect(groupRoster([A, B, A, C, B, A, ''])).toEqual([
      { id: A, count: 3 },
      { id: B, count: 2 },
      { id: C, count: 1 },
    ]);
    expect(groupRoster([])).toEqual([]);
    expect(groupRoster(null)).toEqual([]);
  });
});

describe('filterCreatureLibrary', () => {
  const data = {
    creatures: [
      creature({
        id: 'c:zephyr', name: 'Zephyr Wisp', klass: 'Sorcery', family: 'Spirit', race: 'Wisp',
        traitName: 'Burning Spark', baseStats: { health: 30, attack: 12, intelligence: 22, defense: 8, speed: 20, total: 92 },
        realmDepth: 40,
      }),
      creature({
        id: 'c:alpha', name: 'Alpha Golem', klass: 'Life', family: 'Golem', race: 'Construct',
        traitName: 'Poison Cloud', baseStats: { health: 50, attack: 5, intelligence: 5, defense: 30, speed: 5, total: 95 },
        realmDepth: 5,
      }),
      creature({
        id: 'c:mid', name: 'Mid Wisp', klass: 'Death', family: 'Spirit', race: 'Wisp',
        traitName: 'Bleed Out', baseStats: { health: 25, attack: 20, intelligence: 10, defense: 10, speed: 15, total: 80 },
        realmDepth: null,
      }),
    ],
  } as unknown as AppData;
  const index = {
    traitById: new Map([
      ['trait:x', { id: 'trait:x', name: 'Trait', text: 'Deals barrier and minion damage.' }],
    ]),
  } as unknown as DataIndexes;
  const entries = buildCreatureLibrary(data, index);
  const ids = (list: CreatureLibraryEntry[]) => list.map((e) => e.creature.id);

  it('sorts by name (default), total stats, health and realm depth', () => {
    expect(ids(filterCreatureLibrary(entries, filters(), new Set()))).toEqual(['c:alpha', 'c:mid', 'c:zephyr']);
    expect(ids(filterCreatureLibrary(entries, filters({ sort: 'total' }), new Set()))).toEqual(['c:alpha', 'c:zephyr', 'c:mid']);
    expect(ids(filterCreatureLibrary(entries, filters({ sort: 'health' }), new Set()))).toEqual(['c:alpha', 'c:zephyr', 'c:mid']);
    // Realm depth ascending with nulls last.
    expect(ids(filterCreatureLibrary(entries, filters({ sort: 'realm' }), new Set()))).toEqual(['c:alpha', 'c:zephyr', 'c:mid']);
  });

  it('searches name, trait, class, family and race with all terms required', () => {
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'wisp' }), new Set()))).toEqual(['c:mid', 'c:zephyr']);
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'poison golem' }), new Set()))).toEqual(['c:alpha']);
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'sorcery spirit wisp' }), new Set()))).toEqual(['c:zephyr']);
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'bleed death' }), new Set()))).toEqual(['c:mid']);
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'construct' }), new Set()))).toEqual(['c:alpha']);
    expect(ids(filterCreatureLibrary(entries, filters({ query: 'nothing here' }), new Set()))).toEqual([]);
  });

  it('filters by class, family, theme and draft usage', () => {
    expect(ids(filterCreatureLibrary(entries, filters({ klass: 'Life' }), new Set()))).toEqual(['c:alpha']);
    expect(ids(filterCreatureLibrary(entries, filters({ family: 'Spirit' }), new Set()))).toEqual(['c:mid', 'c:zephyr']);
    // Zephyr's trait name contains "Burning" and creature text is empty -> burning theme.
    expect(ids(filterCreatureLibrary(entries, filters({ theme: 'burning' }), new Set()))).toEqual(['c:zephyr']);
    // Poison Cloud -> poison theme.
    expect(ids(filterCreatureLibrary(entries, filters({ theme: 'poison' }), new Set()))).toEqual(['c:alpha']);
    // Trait text contains "barrier" and "minion" for every creature using trait:x.
    expect(ids(filterCreatureLibrary(entries, filters({ theme: 'barrier' }), new Set()))).toEqual(['c:alpha', 'c:mid', 'c:zephyr']);

    const inPlan = new Set(['c:mid']);
    expect(ids(filterCreatureLibrary(entries, filters({ usage: 'in-plan' }), inPlan))).toEqual(['c:mid']);
    expect(ids(filterCreatureLibrary(entries, filters({ usage: 'unused' }), inPlan))).toEqual(['c:alpha', 'c:zephyr']);
  });

  it('exposes family options sorted and the initial render limit constant', () => {
    expect(creatureFamilyOptions(data)).toEqual(['Golem', 'Spirit']);
    expect(FUSION_LIBRARY_INITIAL_LIMIT).toBeGreaterThan(0);
  });
});

describe('formatting helpers', () => {
  it('formats signed deltas with tone classes', () => {
    expect(formatDelta(12)).toBe('+12');
    expect(formatDelta(1234)).toBe('+1,234');
    expect(formatDelta(-4)).toBe('-4');
    expect(formatDelta(0)).toBe('0');
    expect(formatDelta(null)).toBe('—');
    expect(deltaClass(5)).toBe('is-pos');
    expect(deltaClass(-2)).toBe('is-neg');
    expect(deltaClass(0)).toBe('is-zero');
    expect(deltaClass(null)).toBe('is-zero');
  });

  it('formats footer and toast summaries with singular/plural grammar', () => {
    expect(formatDraftSummary(0, 0)).toBe('0 changes · 0 warnings');
    expect(formatDraftSummary(1, 1)).toBe('1 change · 1 warning');
    expect(formatDraftSummary(3, 2)).toBe('3 changes · 2 warnings');
    expect(formatApplyToastSummary(2, 0)).toBe('Updated 2 slots from the Fusion Board.');
    expect(formatApplyToastSummary(1, 1)).toBe('Updated 1 slot from the Fusion Board (1 warning).');
  });

  it('identifies existing primary overwrites and clearances', () => {
    const base: Omit<FusionApplyChange, 'slotIndex'> = {
      fromCreatureId: null, toCreatureId: null, fromFusionId: null, toFusionId: null,
      primaryChanged: false, fusionChanged: false, relicNames: [],
    };
    const changes: FusionApplyChange[] = [
      // Existing primary replaced with another creature.
      { ...base, slotIndex: 0, fromCreatureId: A, toCreatureId: B, primaryChanged: true, fusionChanged: true, relicNames: ['Arbiter'] },
      // Empty slot filled: no existing primary overwritten.
      { ...base, slotIndex: 1, fromCreatureId: null, toCreatureId: C, primaryChanged: true, fusionChanged: false },
      // Partner-only change: primary untouched.
      { ...base, slotIndex: 2, fromCreatureId: B, toCreatureId: B, fromFusionId: null, toFusionId: C, fusionChanged: true },
      // Existing primary cleared to empty.
      { ...base, slotIndex: 3, fromCreatureId: C, toCreatureId: null, fromFusionId: B, toFusionId: null, primaryChanged: true, fusionChanged: true },
    ];
    const summary = applyOverwriteSummary({ changes });
    expect(summary.hasPrimaryOverwrite).toBe(true);
    expect(summary.primaryReplacements.map((c) => c.slotIndex)).toEqual([0]);
    expect(summary.primaryClearances.map((c) => c.slotIndex)).toEqual([3]);
    expect(applyOverwriteSummary({ changes: [changes[1], changes[2]] }).hasPrimaryOverwrite).toBe(false);
  });

  it('builds one-line preview summaries and counts warnings', () => {
    const preview = {
      primaryId: A, partnerId: B, primaryName: 'Alpha', partnerName: 'Beta',
      primaryClass: 'Life', effectiveClass: 'Chaos', classChanged: true,
      fusedTrait: { traitId: null, name: null, text: null, doesNotStack: false },
      baseStats: { health: 25, attack: 10, intelligence: 10, defense: 10, speed: 10, total: 65 },
      primaryBaseStats: { health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10, total: 60 },
      statDeltas: { health: 5, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 5 },
      totalDelta: 5,
      gemClassWarnings: [{ gemIndex: 0, spellId: 's', spellName: 'Heal', gemClass: 'Life', creatureClass: 'Chaos', message: 'x' }],
      traitConflicts: [],
      usage: {
        primary: { draftSeats: 1, draftRoster: 0, buildSeats: 1 },
        partner: { draftSeats: 1, draftRoster: 0, buildSeats: 0 },
      },
    } satisfies FusionPreview;
    expect(previewWarningCount(preview)).toBe(1);
    const line = pairPreviewSummary(preview);
    expect(line).toContain('Alpha fused with Beta');
    expect(line).toContain('Chaos class (was Life)');
    expect(line).toContain('total stats +5');
    expect(line).toContain('1 preview warning.');
    expect(pairPreviewSummary({ ...preview, partnerId: null, partnerName: null, effectiveClass: 'Life', classChanged: false, gemClassWarnings: [], traitConflicts: [] }))
      .toContain('no fusion partner yet');
    expect(pairPreviewSummary({ ...preview, primaryId: null, partnerId: null, primaryName: null })).toBe('Empty pair.');
  });
});

describe('Fusion Board route helpers', () => {
  it('parses and clamps the 1-based slot query parameter', () => {
    expect(parseSlotParam(null)).toBe(0);
    expect(parseSlotParam('')).toBe(0);
    expect(parseSlotParam('abc')).toBe(0);
    expect(parseSlotParam('1')).toBe(0);
    expect(parseSlotParam('4')).toBe(3);
    expect(parseSlotParam('6')).toBe(5);
    expect(parseSlotParam('0')).toBe(0);
    expect(parseSlotParam('-3')).toBe(0);
    expect(parseSlotParam('99')).toBe(5);
    expect(parseSlotParam('2.9')).toBe(1);
    expect(slotParamValue(0)).toBe('1');
    expect(slotParamValue(5)).toBe('6');
    expect(slotParamValue(-2)).toBe('1');
    expect(slotParamValue(42)).toBe('6');
  });

  it('derives visible trait source labels from acquisition evidence only', () => {
    expect(traitSourceLabel(null)).toBe('Unknown');
    expect(traitSourceLabel({ acquisition: [] })).toBe('Unknown');
    expect(traitSourceLabel({ acquisition: [{ evidence: 'game-files' } as never] })).toBe('Game');
    expect(traitSourceLabel({ acquisition: [{ evidence: 'wiki' } as never] })).toBe('Wiki');
    expect(traitSourceLabel({
      acquisition: [{ evidence: 'game-files' } as never, { evidence: 'wiki' } as never],
    })).toBe('Game + Wiki');
    expect(traitSourceLabel({
      acquisition: [{ evidence: 'wiki' } as never, { evidence: 'game-files' } as never],
    })).toBe('Game + Wiki');
    expect(traitSourceLabel({ acquisition: [{ evidence: 'unknown' } as never] })).toBe('Unknown');
  });

  it('searches full innate trait text and ranks name/trait-name matches over trait-text matches', () => {
    const fixtureData = {
      creatures: [
        creature({ id: 'c:text', name: 'Alpha Text', traitName: 'Plain Rule', traitId: 'trait:burn-text' }),
        creature({ id: 'c:name', name: 'Burning', traitName: 'Plain Rule', traitId: 'trait:plain' }),
        creature({ id: 'c:trait', name: 'Mid Trait', traitName: 'Burning Aura', traitId: 'trait:burn-name' }),
        creature({ id: 'c:other', name: 'Other One', klass: 'Life', family: 'Golem', traitName: 'Burning Touch', traitId: 'trait:burn-name' }),
      ],
      traits: [
        { id: 'trait:burn-text', name: 'Ember Rule', text: 'At the start of battle, this creature applies Burning to all enemies.' },
        { id: 'trait:plain', name: 'Plain Rule', text: 'No special effect.' },
        { id: 'trait:burn-name', name: 'Burning Aura', text: 'Enemies take more damage from Burning.' },
      ],
    } as unknown as AppData;
    const fixtureIndex = {
      traitById: new Map(fixtureData.traits.map((t) => [t.id, t])),
    } as unknown as DataIndexes;
    const fixtureEntries = buildCreatureLibrary(fixtureData, fixtureIndex);
    // Full innate trait text is part of the searchable haystack.
    const textEntry = fixtureEntries.find((e) => e.creature.id === 'c:text')!;
    expect(textEntry.traitText).toContain('applies Burning');
    expect(textEntry.traitName).toBe('Plain Rule');
    expect(textEntry.trait?.id).toBe('trait:burn-text');
    const matches = filterCreatureLibrary(fixtureEntries, filters({ query: 'burning' }), new Set());
    expect(matches.map((e) => e.creature.id)).toEqual(['c:text', 'c:name', 'c:trait', 'c:other']);
    // Relevance puts the exact name match first and trait-name matches above trait-text-only matches.
    const ranked = filterCreatureLibrary(fixtureEntries, filters({ query: 'burning', sort: 'relevance' }), new Set());
    expect(ranked[0].creature.id).toBe('c:name');
    expect(ranked[ranked.length - 1].creature.id).toBe('c:text');
    expect(ranked.findIndex((e) => e.creature.id === 'c:trait')).toBeLessThan(ranked.findIndex((e) => e.creature.id === 'c:text'));
    // Empty query with relevance sort falls back to Name A–Z.
    expect(filterCreatureLibrary(fixtureEntries, filters({ sort: 'relevance' }), new Set()).map((e) => e.creature.id))
      .toEqual(['c:text', 'c:name', 'c:trait', 'c:other']);
  });

  it('recommends partners excluding party creatures and existing traits, scored by fit and stats', () => {
    const entries: CreatureLibraryEntry[] = [
      // In party already -> excluded.
      { creature: creature({ id: 'c:used', name: 'Used One', klass: 'Chaos', family: 'Asura', traitId: 'trait:used' }), trait: null, traitName: 'Used', traitText: '', themeIds: [], haystack: '', total: 130, health: 30, realmDepth: 1 },
      // Shares primary's trait -> excluded.
      { creature: creature({ id: 'c:same-trait', name: 'Same Trait', klass: 'Chaos', family: 'Asura', traitId: 'trait:primary' }), trait: null, traitName: 'P', traitText: '', themeIds: [], haystack: '', total: 120, health: 30, realmDepth: 1 },
      // Best fit: same class + family as primary and partner.
      { creature: creature({ id: 'c:best', name: 'Best Fit', klass: 'Chaos', family: 'Asura', race: 'Asura', traitId: 'trait:best', baseStats: { health: 20, attack: 25, intelligence: 25, defense: 25, speed: 25, total: 120 } }), trait: null, traitName: 'Best', traitText: '', themeIds: [], haystack: '', total: 120, health: 20, realmDepth: 1 },
      // Same class but lower stats.
      { creature: creature({ id: 'c:class', name: 'Class Peer', klass: 'Chaos', family: 'Devil', race: 'Devil', traitId: 'trait:class', baseStats: { health: 20, attack: 15, intelligence: 15, defense: 15, speed: 15, total: 80 } }), trait: null, traitName: 'Class', traitText: '', themeIds: [], haystack: '', total: 80, health: 20, realmDepth: 1 },
      // Unrelated low-stat creature still qualifies as a new-trait option.
      { creature: creature({ id: 'c:low', name: 'Low Roll', klass: 'Life', family: 'Angel', race: 'Angel', traitId: 'trait:low', baseStats: { health: 15, attack: 10, intelligence: 10, defense: 10, speed: 10, total: 55 } }), trait: null, traitName: 'Low', traitText: '', themeIds: [], haystack: '', total: 55, health: 15, realmDepth: 1 },
    ];
    const primary = creature({ id: 'c:primary', name: 'Primary', klass: 'Chaos', family: 'Asura', race: 'Asura', traitId: 'trait:primary' });
    const partner = creature({ id: 'c:partner', name: 'Partner', klass: 'Chaos', family: 'Asura', race: 'Asura', traitId: 'trait:partner' });
    const usedCreatureIds = new Set(['c:primary', 'c:partner', 'c:used']);
    const usedTraitIds = new Set(['trait:primary', 'trait:partner', 'trait:used']);
    const recs = recommendPartners(entries, { primary, partner, usedCreatureIds, usedTraitIds, limit: 3 });
    expect(recs.map((r) => r.entry.creature.id)).toEqual(['c:best', 'c:class', 'c:low']);
    expect(recs[0].reasons).toContain('New trait');
    expect(recs[0].reasons).toContain('Same class as primary');
    expect(recs[0].reasons).toContain('Same family as partner');
    expect(recs[0].score).toBeGreaterThan(recs[1].score);
    expect(recs[1].score).toBeGreaterThan(recs[2].score);
    expect(recommendPartners(entries, { primary: null, partner, usedCreatureIds, usedTraitIds })).toEqual([]);
    // Without a partner the shelf still suggests based on the primary alone.
    expect(recommendPartners(entries, { primary, partner: null, usedCreatureIds, usedTraitIds }).length).toBeGreaterThan(0);
  });

  it('assigns, clears and swaps partners while preserving build origin metadata', () => {
    const base = createEmptyBuildForTest();
    base.originSharedId = 'shared:origin';
    base.originGuideId = 'atlas:guide';
    base.originStageId = 'endgame';
    base.party[0].creatureId = 'c:one';
    base.party[0].fusionId = 'c:two';
    base.party[1].creatureId = 'c:three';
    base.party[1].fusionId = 'c:four';
    base.party[2].creatureId = null;
    base.party[2].fusionId = null;
    base.party[3].creatureId = 'c:five';
    base.party[3].fusionId = null;

    const assigned = applyPartnerAssignment(base, 3, 'c:six');
    expect(assigned.changed).toBe(true);
    expect(assigned.build.party[3].fusionId).toBe('c:six');
    expect(assigned.build.party[3].creatureId).toBe('c:five');
    expect(assigned.build.party[0]).toBe(base.party[0]);
    expect(assigned.build.originSharedId).toBe('shared:origin');
    expect(assigned.build.originGuideId).toBe('atlas:guide');
    expect(assigned.build.originStageId).toBe('endgame');
    expect(assigned.build.id).toBe(base.id);
    expect(base.party[3].fusionId).toBeNull(); // pure

    // Blocked: no primary, self-fusion, invalid slot; same partner is a no-op.
    expect(applyPartnerAssignment(base, 2, 'c:six')).toMatchObject({ changed: false });
    expect(applyPartnerAssignment(base, 2, 'c:six').error).toContain('no primary creature');
    expect(applyPartnerAssignment(base, 0, 'c:one').error).toContain('cannot be fused with itself');
    expect(applyPartnerAssignment(base, 9, 'c:six').error).toContain('Invalid');
    expect(applyPartnerAssignment(base, 0, 'c:two')).toMatchObject({ changed: false });
    expect(applyPartnerAssignment(base, 0, 'c:two').error).toBeUndefined();

    // Clear partner keeps primary and origin; clearing empty partner is a no-op.
    const cleared = applyClearPartner(base, 0);
    expect(cleared.changed).toBe(true);
    expect(cleared.build.party[0].fusionId).toBeNull();
    expect(cleared.build.party[0].creatureId).toBe('c:one');
    expect(cleared.build.originGuideId).toBe('atlas:guide');
    expect(applyClearPartner(base, 3).changed).toBe(false);

    // Swap exchanges only the two fusion ids.
    const swapped = applyPartnerSwap(base, 0, 1);
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].fusionId).toBe('c:four');
    expect(swapped.build.party[1].fusionId).toBe('c:two');
    expect(swapped.build.party[0].creatureId).toBe('c:one');
    expect(swapped.build.party[1].creatureId).toBe('c:three');
    expect(swapped.build.originSharedId).toBe('shared:origin');
    // Swap into an empty partner slot moves the partner there.
    const moved = applyPartnerSwap(base, 0, 3);
    expect(moved.build.party[0].fusionId).toBeNull();
    expect(moved.build.party[3].fusionId).toBe('c:two');
    // Blocked swaps.
    expect(applyPartnerSwap(base, 0, 2).error).toContain('no primary creature');
    expect(applyPartnerSwap(base, 3, 0).changed).toBe(false); // slot 3 has no partner to drag
    expect(applyPartnerSwap(base, 0, 0).changed).toBe(false);
    const selfBlock: Build = { ...base, party: base.party.map((slot, i) => (i === 1 ? { ...slot, fusionId: 'c:one' } : slot)) };
    expect(applyPartnerSwap(selfBlock, 0, 1).error).toContain('cannot be fused with itself');
  });

  it('tracks party usage, trait ids and filled pair counts', () => {
    const b = createEmptyBuildForTest();
    b.party[0].creatureId = 'c:one';
    b.party[0].fusionId = 'c:two';
    b.party[1].creatureId = 'c:one';
    b.party[2].fusionId = 'c:orphan';
    b.party[3].artifactTraitId = 'trait:artifact';
    b.party[3].nether = { ...b.party[3].nether, enabled: true, traitIds: ['trait:nether', null, null] };
    expect(partyCreatureUsage(b)).toEqual({ 'c:one': 2, 'c:two': 1, 'c:orphan': 1 });
    expect(countFusionPairs(b)).toBe(3);
    const index = {
      creatureById: new Map([
        ['c:one', creature({ id: 'c:one', name: 'One', traitId: 'trait:innate-one' })],
        ['c:two', creature({ id: 'c:two', name: 'Two', traitId: 'trait:fused-two' })],
      ]),
    } as unknown as DataIndexes;
    expect([...partyTraitIds(b, index)].sort()).toEqual([
      'trait:artifact', 'trait:fused-two', 'trait:innate-one', 'trait:nether',
    ]);
  });
});

function createEmptyBuildForTest(): Build {
  const slot = () => ({
    id: 'slot',
    creatureId: null,
    fusionId: null,
    artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    artifactTraitId: null,
    nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: [],
    notes: '',
  });
  return {
    id: 'build_test',
    name: 'Test',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    dataVersion: 'test',
    notes: '',
    specializationId: null,
    party: Array.from({ length: 6 }, slot),
    perkRanks: {},
    anointments: [],
    ascensionAllSpecs: false,
    relics: [],
    cardTargets: {},
    guildTargets: {},
  };
}
