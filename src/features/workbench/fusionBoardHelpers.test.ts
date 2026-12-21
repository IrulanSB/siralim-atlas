import { describe, expect, it } from 'vitest';
import type { AppData, Creature, DataIndexes } from '../../lib/types';
import type { FusionApplyChange, FusionDraft, FusionPreview } from '../../lib/fusionPlan';
import { FUSION_PAIR_COUNT } from '../../lib/fusionPlan';
import {
  FUSION_LIBRARY_INITIAL_LIMIT, applyOverwriteSummary, buildCreatureLibrary, creatureFamilyOptions, deltaClass,
  draftUsage, filterCreatureLibrary, formatApplyToastSummary, formatDelta, formatDraftSummary, groupRoster,
  nextEmptySeat, orderedSeats, pairLabel, pairPreviewSummary, parseSeatKey, previewWarningCount, sameSeat, seatAriaLabel,
  seatKey, seatLabel, seatRoleLabel, seatValue, slotLabel,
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
