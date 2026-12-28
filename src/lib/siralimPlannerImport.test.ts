// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import { makeEmptyArtifact, makeEmptyGem, makeEmptyNether } from './build';
import {
  PLANNER_IMPORT_MISSING_NOTE,
  importFromSiralimPlanner,
  md5Hex,
  parseSiralimPlannerLink,
  plannerRelicUid,
  plannerTraitUid,
} from './siralimPlannerImport';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  rules: readShard<AppData['rules']>('rules'),
} as unknown as AppData;

const PLANNER_BASE = 'https://berated-bert.github.io/siralim-planner/';

function encodeTokens(tokens: readonly (string | null)[], width: number): string {
  return tokens.map((token) => (token === null ? '_' : token.padEnd(width, '_').slice(0, width))).join('');
}

function bTokens(tokens: readonly (string | null)[]): string {
  const full = Array.from({ length: 18 }, (_, i) => tokens[i] ?? null);
  return encodeTokens(full, 6);
}

function nTokens(tokens: readonly (string | null)[]): string {
  const full = Array.from({ length: 18 }, (_, i) => tokens[i] ?? null);
  return encodeTokens(full, 6);
}

function rTokens(tokens: readonly (string | null)[]): string {
  const full = Array.from({ length: 6 }, (_, i) => tokens[i] ?? null);
  return encodeTokens(full, 2);
}

function plannerLink(params: { b?: string; s?: string; a?: string; r?: string; n?: string }): string {
  const search = new URLSearchParams();
  for (const key of ['b', 's', 'a', 'r', 'n'] as const) {
    const value = params[key];
    if (value !== undefined) search.set(key, value);
  }
  return `${PLANNER_BASE}?${search.toString()}`;
}

function traitUidById(id: string): string {
  const trait = data.traits.find((item) => item.id === id);
  if (!trait) throw new Error(`missing trait ${id}`);
  return plannerTraitUid(trait.family, trait.creature, trait.name);
}

const CONSTRUCTED_B = `${plannerTraitUid('Abomination', 'Abomination Brute', 'Flesh Rot')}${plannerTraitUid('Abomination', 'Abomination Volatile', 'Quell')}${plannerTraitUid('Avatar', 'Azural', 'Wintermaul')}${'_'.repeat(15)}`;
const CONSTRUCTED_LINK = `${PLANNER_BASE}?b=${CONSTRUCTED_B}&s=DE&a=DEA&r=el______`;

describe('Siralim Planner import helpers', () => {
  it('computes MD5 trait UIDs and Relic UIDs exactly', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(plannerTraitUid('Abomination', 'Abomination Brute', 'Flesh Rot')).toBe('2788f5');
    expect(plannerTraitUid('Abomination', 'Abomination Volatile', 'Quell')).toBe('63ce50');
    expect(plannerTraitUid('Avatar', 'Azural', 'Wintermaul')).toBe('7b8ec7');
    expect(plannerTraitUid('Exotic', 'Phenominal Possum', "Don't Touch My Garbage")).toBe('c24a96');
    expect(plannerTraitUid('Mireling', 'Mireling Dart Frog', 'Scoundrel Strike')).toBe('bf6ae8');
    expect(plannerRelicUid('5740-NG, Impenetrable Plate of 4080')).toBe('el');
    const uids = data.relics.map((relic) => plannerRelicUid(relic.title || relic.name));
    expect(uids.every((uid) => uid !== null && /^[a-z]{2}$/.test(uid))).toBe(true);
    expect(new Set(uids).size).toBe(data.relics.length);
    expect(data.relics).toHaveLength(31);
    expect(plannerRelicUid('short')).toBeNull();
  });

  it('parses full Planner links and bare query strings, rejecting other links', () => {
    const parsed = parseSiralimPlannerLink(CONSTRUCTED_LINK);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.params.b).toBe(CONSTRUCTED_B);
    expect(parsed.params.s).toBe('DE');
    expect(parseSiralimPlannerLink(`?b=${CONSTRUCTED_B}&s=DE`).ok).toBe(true);
    expect(parseSiralimPlannerLink(`b=${CONSTRUCTED_B}`).ok).toBe(true);
    expect(parseSiralimPlannerLink('https://example.com/siralim-planner/?b=abc').ok).toBe(false);
    expect(parseSiralimPlannerLink('https://berated-bert.github.io/other/?b=abc').ok).toBe(false);
    expect(parseSiralimPlannerLink('not a link').ok).toBe(false);
  });
});

describe('Siralim Planner link import', () => {
  it('maps the constructed link into a Defiler draft with defaults left empty', () => {
    const result = importFromSiralimPlanner(CONSTRUCTED_LINK, data);
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.unresolved).toEqual([]);
    expect(result.notes).toEqual([PLANNER_IMPORT_MISSING_NOTE]);
    const draft = result.draft!;
    expect(draft).not.toBeNull();
    expect(draft.name).toBe('Siralim Planner import');
    expect(draft.notes).toBe(PLANNER_IMPORT_MISSING_NOTE);
    expect(draft.specializationId).toBe('spec:defiler');
    expect(draft.anointments).toEqual(['perk:defiler:anemia']);
    expect(draft.perkRanks).toEqual({});
    expect(draft.ascensionAllSpecs).toBe(false);
    expect(draft.cardTargets).toEqual({});
    expect(draft.guildTargets).toEqual({});
    expect(draft.relics).toEqual([
      { id: 'planner_relic_0_5740-ng', relicId: 'relic:5740-ng', bearer: 0, rank: 1 },
    ]);

    const slot = draft.party[0]!;
    expect(slot.creatureId).toBe('creature:abomination-brute');
    expect(slot.fusionId).toBe('creature:abomination-volatile');
    expect(slot.artifactTraitId).toBe('trait:wintermaul');
    expect(slot.artifact).toEqual(makeEmptyArtifact());
    expect(slot.nether).toEqual(makeEmptyNether());
    expect(slot.gems).toHaveLength(3);
    expect(slot.gems.every((gem) => gem.spellId === null && gem.tier === 1 && gem.propertyIds.every((p) => p === null))).toBe(true);
    expect(slot.gems[0]).toEqual(makeEmptyGem());
    expect(slot.personality).toBeUndefined();
    expect(slot.gemSlotBonus).toBeUndefined();
    for (const other of draft.party.slice(1)) {
      expect(other.creatureId).toBeNull();
      expect(other.fusionId).toBeNull();
      expect(other.artifactTraitId).toBeNull();
      expect(other.nether.enabled).toBe(false);
    }

    const member = result.members[0]!;
    expect(member.creatureId).toBe('creature:abomination-brute');
    expect(member.creatureName).toBe('Abomination Brute');
    expect(member.fusionId).toBe('creature:abomination-volatile');
    expect(member.fusionName).toBe('Abomination Volatile');
    expect(member.artifactTraitId).toBe('trait:wintermaul');
    expect(member.artifactTraitName).toBe('Wintermaul');
    expect(member.relicId).toBe('relic:5740-ng');
    expect(member.raw.innateUid).toBe('2788f5');
    expect(result.preview).toMatchObject({
      specializationId: 'spec:defiler',
      specializationName: 'Defiler',
      anointmentIds: ['perk:defiler:anemia'],
      anointmentNames: ['Anemia'],
    });
    expect(result.summary).toEqual({
      memberCount: 1,
      fusionCount: 1,
      artifactTraitCount: 1,
      netherTraitCount: 0,
      relicCount: 1,
      anointmentCount: 1,
      unresolvedCount: 0,
    });
  });

  it('accepts the Extra trailing empty r= underscores form and bare query strings', () => {
    const result = importFromSiralimPlanner(plannerLink({ b: CONSTRUCTED_B, s: 'DE', a: 'DEA', r: 'el______' }), data);
    expect(result.unresolved).toEqual([]);
    expect(result.members[0]!.relicId).toBe('relic:5740-ng');
    const bare = importFromSiralimPlanner(`?b=${CONSTRUCTED_B}&s=DE&a=DEA&r=el_____`, data);
    expect(bare.ok).toBe(true);
    expect(bare.unresolved).toEqual([]);
  });

  it('maps the Grovetender research example: 5 anointments, 17 trait slots, Pilgrimage nether, 0 unresolved', () => {
    const ownedTraits = data.creatures.slice(0, 17).map((creature) => data.traits.find((trait) => trait.id === creature.traitId)!);
    const tokens: (string | null)[] = ownedTraits.map((trait) => plannerTraitUid(trait.family, trait.creature, trait.name));
    tokens.push(null); // 17 of 18 trait slots
    const nether = Array.from({ length: 18 }, () => null as string | null);
    nether[5] = traitUidById('trait:pilgrimage'); // member 2, nether slot 3
    const link = plannerLink({
      b: bTokens(tokens),
      s: 'GR',
      a: 'CAKASASBAWRMSMG',
      n: nTokens(nether),
    });
    const result = importFromSiralimPlanner(link, data);
    expect(result.ok).toBe(true);
    expect(result.unresolved).toEqual([]);
    expect(result.draft!.specializationId).toBe('spec:grovetender');
    expect(result.draft!.anointments).toEqual([
      'perk:cabalist:shimmer',
      'perk:astrologer:ascendant',
      'perk:shadowbringer:arrogance-is-confidence',
      'perk:windrunner:singleton',
      'perk:siegemaster:lucidity',
    ]);
    expect(result.preview!.anointmentNames).toEqual(['Shimmer', 'Ascendant', 'Arrogance Is Confidence', 'Singleton', 'Lucidity']);
    expect(result.summary).toMatchObject({
      memberCount: 6,
      fusionCount: 6,
      artifactTraitCount: 5,
      netherTraitCount: 1,
      anointmentCount: 5,
      unresolvedCount: 0,
    });
    expect(result.draft!.party[1]!.nether.enabled).toBe(true);
    expect(result.draft!.party[1]!.nether.traitIds).toEqual([null, null, 'trait:pilgrimage']);
    expect(result.members[1]!.netherTraitNames).toEqual([null, null, 'Pilgrimage']);
  });

  it('lays out n= as 6 members × 3 Nether traits and accepts any trait in nether slots', () => {
    const nether = Array.from({ length: 18 }, () => null as string | null);
    nether[0] = traitUidById('trait:pilgrimage');
    nether[2 * 3 + 1] = traitUidById('trait:adept-wizarding'); // backer trait, valid in nether
    nether[5 * 3 + 2] = traitUidById('trait:quell');
    const result = importFromSiralimPlanner(plannerLink({ b: bTokens([]), n: nTokens(nether) }), data);
    expect(result.unresolved).toEqual([]);
    const draft = result.draft!;
    expect(draft.party[0]!.nether).toMatchObject({ enabled: true, traitIds: ['trait:pilgrimage', null, null] });
    expect(draft.party[2]!.nether).toMatchObject({ enabled: true, traitIds: [null, 'trait:adept-wizarding', null] });
    expect(draft.party[5]!.nether).toMatchObject({ enabled: true, traitIds: [null, null, 'trait:quell'] });
    expect(draft.party[1]!.nether.enabled).toBe(false);
    expect(result.summary.netherTraitCount).toBe(3);
    expect(result.members[2]!.netherTraitIds).toEqual([null, 'trait:adept-wizarding', null]);
  });

  it('resolves the two Planner spelling aliases through the curated alias list', () => {
    const b = bTokens([
      'bf6ae8', // Mireling_Mireling Dart Frog_Scoundrel Strike → Scoundrel's Strike
      'c24a96', // Exotic_Phenominal Possum_Don't Touch My Garbage → Phenomenal Possum
    ]);
    const result = importFromSiralimPlanner(plannerLink({ b }), data);
    expect(result.unresolved).toEqual([]);
    expect(result.draft!.party[0]!.creatureId).toBe('creature:mireling-dart-frog');
    expect(result.draft!.party[0]!.fusionId).toBe('creature:phenominal-possum');
    expect(result.members[0]!.raw.fusedUid).toBe('c24a96');
  });

  it('skips traits that are not creature-owned for innate/fused slots but keeps them as artifact traits', () => {
    const backerUid = traitUidById('trait:adept-wizarding');
    const tokens = Array.from({ length: 18 }, () => null as string | null);
    tokens[0] = backerUid; // member 1 innate → not owned by a creature
    tokens[5] = backerUid; // member 2 artifact trait → allowed
    const result = importFromSiralimPlanner(plannerLink({ b: bTokens(tokens) }), data);
    expect(result.ok).toBe(true);
    expect(result.unresolved).toHaveLength(1);
    expect(result.unresolved[0]).toMatchObject({
      kind: 'trait-not-owned',
      field: 'b',
      member: 0,
      slot: 'innate trait',
      raw: backerUid,
    });
    expect(result.unresolved[0]!.message).toContain('not an innate trait of any Atlas creature');
    expect(result.draft!.party[0]!.creatureId).toBeNull();
    expect(result.draft!.party[1]!.artifactTraitId).toBe('trait:adept-wizarding');
    expect(result.summary.artifactTraitCount).toBe(1);
    expect(result.summary.memberCount).toBe(0);
  });

  it('handles unknown trait UIDs and duplicate-owner ambiguity without guessing', () => {
    const unknown = importFromSiralimPlanner(plannerLink({ b: bTokens(['ffffff']) }), data);
    expect(unknown.ok).toBe(true);
    expect(unknown.unresolved[0]).toMatchObject({ kind: 'unknown-trait', field: 'b', member: 0, slot: 'innate trait', raw: 'ffffff' });
    expect(unknown.draft!.party[0]!.creatureId).toBeNull();
    expect(unknown.members[0]!.raw.innateUid).toBe('ffffff');

    const duplicateData = {
      ...data,
      creatures: [
        ...data.creatures,
        { ...data.creatures.find((c) => c.traitId === 'trait:flesh-rot')!, id: 'creature:abomination-brute-copy', name: 'Abomination Brute Copy' },
      ],
    } as unknown as AppData;
    const ambiguous = importFromSiralimPlanner(plannerLink({ b: bTokens(['2788f5', '63ce50']) }), duplicateData);
    expect(ambiguous.ok).toBe(true);
    expect(ambiguous.unresolved).toHaveLength(1);
    expect(ambiguous.unresolved[0]).toMatchObject({ kind: 'ambiguous-owner', member: 0, slot: 'innate trait', raw: '2788f5' });
    expect(ambiguous.unresolved[0]!.candidates).toEqual(['creature:abomination-brute', 'creature:abomination-brute-copy']);
    expect(ambiguous.draft!.party[0]!.creatureId).toBeNull();
    expect(ambiguous.draft!.party[0]!.fusionId).toBe('creature:abomination-volatile');
  });

  it('handles malformed, truncated and missing b= strings', () => {
    const missing = importFromSiralimPlanner(`${PLANNER_BASE}?s=DE`, data);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('missing the b=');
    expect(missing.draft).toBeNull();
    expect(missing.unresolved[0]!.kind).toBe('link');

    const truncated = importFromSiralimPlanner(plannerLink({ b: '2788f5', s: 'DE' }), data);
    expect(truncated.ok).toBe(true);
    expect(truncated.draft!.party[0]!.creatureId).toBe('creature:abomination-brute');
    expect(truncated.draft!.party[0]!.fusionId).toBeNull();
    expect(truncated.unresolved.some((issue) => issue.kind === 'truncated' && issue.field === 'b')).toBe(true);

    const malformed = importFromSiralimPlanner(plannerLink({ b: `${'2788f5'}${'ab_'}${'_'.repeat(16)}`, s: 'DE' }), data);
    expect(malformed.ok).toBe(true);
    expect(malformed.draft!.party[0]!.creatureId).toBe('creature:abomination-brute');
    expect(malformed.unresolved.some((issue) => issue.kind === 'malformed' && issue.field === 'b')).toBe(true);

    const badShape = importFromSiralimPlanner(plannerLink({ b: `${'zzzzzz'}${'_'.repeat(17)}` }), data);
    expect(badShape.unresolved.some((issue) => issue.kind === 'malformed')).toBe(true);
    expect(badShape.draft!.party[0]!.creatureId).toBeNull();

    const extraSlots = importFromSiralimPlanner(plannerLink({ b: `${bTokens(['2788f5'])}${'2788f5'}` }), data);
    expect(extraSlots.unresolved.some((issue) => issue.kind === 'extra-slot')).toBe(true);
  });

  it('handles malformed, unknown, duplicate and unresolved anointments, unknown specs and malformed r=', () => {
    const purge = importFromSiralimPlanner(plannerLink({ b: bTokens([]), s: 'SM', a: 'SMK' }), data);
    expect(purge.unresolved).toHaveLength(1);
    expect(purge.unresolved[0]).toMatchObject({ kind: 'anointment-unresolved', field: 'a', raw: 'SMK' });
    expect(purge.unresolved[0]!.message).toContain('Purge');
    expect(purge.unresolved[0]!.message).toContain('Siegemaster');
    expect(purge.draft!.anointments).toEqual([]);

    const mappedAliases = importFromSiralimPlanner(
      plannerLink({ b: bTokens([]), a: 'REHPANDRNANOBRL' }),
      data,
    );
    expect(mappedAliases.unresolved).toEqual([]);
    expect(mappedAliases.draft!.anointments).toEqual([
      'perk:reaver:red-eye-fight',
      'perk:paladin:divine-wrath',
      'perk:druid:sovereignty',
      'perk:animator:thrive-on-death',
      'perk:brewmaster:on-the-house',
    ]);

    const mixed = importFromSiralimPlanner(plannerLink({ b: bTokens([]), s: 'ZZ', a: 'DEADEA1ZZZ' }), data);
    expect(mixed.unresolved.map((issue) => issue.kind)).toEqual([
      'unknown-spec',
      'malformed',
      'duplicate-anointment',
      'unknown-anointment',
    ]);
    expect(mixed.draft!.specializationId).toBeNull();
    expect(mixed.draft!.anointments).toEqual(['perk:defiler:anemia']);

    const badRelics = importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: 'e1zz' }), data);
    expect(badRelics.unresolved.map((issue) => issue.kind)).toEqual(['malformed', 'unknown-relic']);
    expect(badRelics.draft!.relics).toEqual([]);

    const truncatedRelic = importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: 'e' }), data);
    expect(truncatedRelic.unresolved.some((issue) => issue.kind === 'truncated' && issue.field === 'r')).toBe(true);
    const partialRelic = importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: '__re__' }), data);
    expect(partialRelic.unresolved).toEqual([]);
    expect(partialRelic.draft!.relics[0]).toMatchObject({ relicId: 'relic:wintermaul', bearer: 2, rank: 1 });
  });

  it('treats anonymous or unsupported links gracefully', () => {
    for (const input of ['', '   ', 'https://example.com/', 'https://berated-bert.github.io/siralim-planner/']) {
      const result = importFromSiralimPlanner(input, data);
      expect(result.ok).toBe(false);
      expect(result.draft).toBeNull();
      expect(result.error).toBeTruthy();
      expect(result.members).toEqual([]);
    }
  });
});
