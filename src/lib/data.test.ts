// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, SourceClaim } from './types';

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
  communityBuilds: readShard<AppData['communityBuilds']>('communityBuilds'),
};

const { meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules } = data;

type EntityWithClaims = { id: string; acquisition?: SourceClaim[]; unlock?: SourceClaim[] };
const ENTITY_LISTS: Array<[string, EntityWithClaims[]]> = [
  ['creatures', creatures],
  ['traits', traits],
  ['materials', materials],
  ['spells', spells],
  ['specs', specs], // specs store their claims under `unlock`
  ['perks', perks],
  ['relics', relics],
  ['cards', cards],
  ['artifactMods', artifactMods],
  ['gemProps', gemProps],
];

function claimsOf(entity: EntityWithClaims): SourceClaim[] {
  return entity.acquisition ?? entity.unlock ?? [];
}

// ===========================================================================
// Shards and meta counts
// ===========================================================================
describe('shard loading and meta counts', () => {
  it('loads all 14 shards with the expected shapes', () => {
    expect(meta.name).toBe('Siralim Atlas');
    expect(meta.ruleset).toBe('Siralim Ultimate 2.0');
    expect(meta.snapshot).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(meta.gaps)).toBe(true);
    expect(data.communityBuilds.builds.length).toBe(meta.counts.communityBuilds);
    for (const [name, list] of ENTITY_LISTS) {
      expect(Array.isArray(list), name).toBe(true);
      expect(list.length, name).toBeGreaterThan(0);
    }
    for (const key of ['guilds', 'falseGods', 'godsAndRealms', 'avatars', 'realmProperties', 'nemesisModifiers', 'statuses', 'minions', 'favorRanks'] as const) {
      expect(Array.isArray(reference[key]), `reference.${key}`).toBe(true);
    }
    expect(rules.artifactTypes.length).toBeGreaterThan(0);
    expect(rules.artifactSlots.length).toBeGreaterThan(0);
    expect(rules.meta.snapshot).toBe(meta.snapshot);
  });

  it('meta.counts matches the actual shard lengths and derived counts', () => {
    const actual: Record<string, number> = {
      creatures: creatures.length,
      creaturesWithStats: creatures.filter((c) => c.hasStats).length,
      creaturesNew2_0: creatures.filter((c) => c.isNew2_0).length,
      traits: traits.length,
      materials: materials.length,
      spells: spells.length,
      spellsNew2_0: spells.filter((s) => s.isNew2_0).length,
      specs: specs.length,
      perks: perks.length,
      relics: relics.length,
      relicRankRows: relics.reduce((n, r) => n + r.ranks.length, 0),
      cards: cards.length,
      cardEffects: cards.reduce((n, c) => n + c.tiers.length, 0),
      artifactMods: artifactMods.length,
      gemProps: gemProps.length,
      gods: reference.godsAndRealms.length,
      avatars: reference.avatars.length,
      statuses: reference.statuses.length,
      minions: reference.minions.length,
      communityBuilds: data.communityBuilds.builds.length,
    };
    expect(Object.keys(actual).sort()).toEqual(Object.keys(meta.counts).sort());
    for (const [key, count] of Object.entries(actual)) {
      expect(meta.counts[key], key).toBe(count);
    }
  });

  it('core collection sizes match the published snapshot', () => {
    expect({
      creatures: creatures.length,
      traits: traits.length,
      spells: spells.length,
      specs: specs.length,
      perks: perks.length,
      relics: relics.length,
      cards: cards.length,
      artifactMods: artifactMods.length,
      gemProps: gemProps.length,
    }).toEqual({
      creatures: 1362,
      traits: 1780,
      spells: 747,
      specs: 43,
      perks: 661,
      relics: 31,
      cards: 155,
      artifactMods: 64,
      gemProps: 28,
    });
    expect(meta.counts.spellsNew2_0).toBe(82);
  });

  it('coverage numbers in meta.coverage match the actual acquisition claims', () => {
    const coverageKeys = Object.keys(meta.coverage).sort();
    expect(coverageKeys).toEqual(ENTITY_LISTS.map(([name]) => name).sort());
    for (const [name, list] of ENTITY_LISTS) {
      let total = 0;
      let sourced = 0;
      let unknownOnly = 0;
      // For materials, "traitSlot" records how the material is used, not how it is obtained.
      const usageKinds = name === 'materials' ? new Set(['traitSlot']) : new Set<string>();
      for (const entity of list) {
        total += 1;
        const claims = claimsOf(entity);
        const hasKnownSource = claims.some((c) => c.confidence !== 'unknown' && !usageKinds.has(c.kind));
        if (hasKnownSource) sourced += 1;
        else unknownOnly += 1;
      }
      expect(meta.coverage[name], name).toEqual({ total, sourced, unknownOnly });
    }
    // Derived coverage totals should add up to the shard sizes.
    expect(meta.coverage.spells.total).toBe(spells.length);
    expect(meta.coverage.creatures.total).toBe(creatures.length);
    // Rodian Mastery / Backer / special boss traits and trait materials without a documented standard wiki source stay Unknown.
    expect(meta.coverage.materials).toEqual({ total: materials.length, sourced: materials.length - 417, unknownOnly: 417 });
  });

  it('contains no duplicate rows from historical name typos or placeholder materials', () => {
    const names = new Set(creatures.map((c) => c.name));
    // Alternate spellings resolve to the canonical creature names.
    for (const alias of ['Abacus Mimic', 'Avarita Sin', 'Bashloack']) expect(names.has(alias), alias).toBe(false);
    for (const canonical of ['Abacus', 'Avaritia Sin', 'Bashcloak']) expect(names.has(canonical), canonical).toBe(true);
    // "Scoundrel Strike" resolves to the canonical trait with its tags intact.
    const scoundrel = traits.filter((t) => /^scoundrel/i.test(t.name));
    expect(scoundrel.map((t) => t.name)).toEqual(["Scoundrel's Strike"]);
    expect(scoundrel[0].textConfidence).toBe('verified');
    expect(Object.keys(scoundrel[0].tags).length).toBeGreaterThan(0);
    // "No Material Exists" is a UI placeholder, never a real trait material.
    expect(materials.some((m) => /^no material exists$/i.test(m.name))).toBe(false);
    // Materials use the canonical in-game 2.0 names.
    const materialNames = new Set(materials.map((m) => m.name));
    for (const bad of ['Tetsu-Oyakodon', 'Opalscent Eye', 'Berseker Sweat', 'Gloopidator Gel', 'Voltatic Pelt', 'Faded Garnet']) {
      expect(materialNames.has(bad), bad).toBe(false);
    }
    for (const good of ['Armored Eggshell', 'Opalescent Eye', 'Berserker Sweat', 'Gloopdiator Gel', 'Voltaic Pelt', 'Fading Garnet', "Unlucky Rabbit's Foot", "Kraynaks's Tooth"]) {
      expect(materialNames.has(good), good).toBe(true);
    }
  });

  it('meta.textConfidence matches the trait and spell textConfidence flags', () => {
    const cardTierCount = cards.reduce((n, c) => n + c.tiers.length, 0);
    const relicRankCount = relics.reduce((n, r) => n + r.ranks.length, 0);
    expect(meta.textConfidence).toEqual({
      traitsVerified: traits.filter((t) => t.textConfidence === 'verified').length,
      traitsTotal: traits.length,
      spellsVerified: spells.filter((s) => s.textConfidence === 'verified').length,
      spellsTotal: spells.length,
      perksVerified: perks.filter((p) => p.textConfidence === 'verified').length,
      perksTotal: perks.length,
      cardEffectsVerified: cardTierCount,
      cardEffectsTotal: cardTierCount,
      relicRanksVerified: relicRankCount,
      relicRanksTotal: relicRankCount,
      artifactModsVerified: artifactMods.length,
      artifactModsTotal: artifactMods.length,
      gemPropsVerified: gemProps.length,
      gemPropsTotal: gemProps.length,
    });
    expect(['verified', 'community']).toContain(traits.find((t) => t.textConfidence !== 'verified')?.textConfidence ?? 'community');
    expect(spells.every((s) => s.textConfidence === 'verified' || s.textConfidence === 'community')).toBe(true);
    expect(perks.every((p) => p.textConfidence === 'verified' || p.textConfidence === 'community')).toBe(true);

    // Every planner text catalog is fully matched to the installed 2.0 game strings.
    expect(meta.textConfidence).toEqual({
      traitsVerified: 1780, traitsTotal: 1780,
      spellsVerified: 747, spellsTotal: 747,
      perksVerified: 661, perksTotal: 661,
      cardEffectsVerified: 465, cardEffectsTotal: 465,
      relicRanksVerified: 310, relicRanksTotal: 310,
      artifactModsVerified: 64, artifactModsTotal: 64,
      gemPropsVerified: 28, gemPropsTotal: 28,
    });
    expect(perks.every((p) => p.textConfidence === 'verified')).toBe(true);
    // Game text is canonical: perks whose old community text described an older patch now use the build string.
    const perkByName = new Map(perks.map((p) => [p.name, p]));
    expect(perkByName.get('Empowerment')?.text).toBe('Your creatures cast their Rune spells 1 additional time(s).');
    expect(perkByName.get('Even the Odds')?.text).not.toMatch(/normal battles/);
    expect(perkByName.get('Anguish Through Awareness')?.text).toContain('per rank');
  });
});

// ===========================================================================
// Referential integrity
// ===========================================================================
describe('referential integrity', () => {
  it('every creature traitId and materialId resolves when non-empty', () => {
    const traitIds = new Set(traits.map((t) => t.id));
    const materialIds = new Set(materials.map((m) => m.id));
    const missingTraits = creatures.filter((c) => c.traitId && !traitIds.has(c.traitId));
    const missingMaterials = creatures.filter((c) => c.materialId && !materialIds.has(c.materialId));
    expect(missingTraits.map((c) => `${c.id} -> ${c.traitId}`)).toEqual([]);
    expect(missingMaterials.map((c) => `${c.id} -> ${c.materialId}`)).toEqual([]);
    // Sanity: the checks above are not vacuous.
    expect(creatures.some((c) => c.traitId)).toBe(true);
    expect(creatures.some((c) => c.materialId)).toBe(true);
  });

  it('every trait materialId resolves when non-empty', () => {
    const materialIds = new Set(materials.map((m) => m.id));
    const missing = traits.filter((t) => t.materialId && !materialIds.has(t.materialId));
    expect(missing.map((t) => `${t.id} -> ${t.materialId}`)).toEqual([]);
    expect(traits.some((t) => t.materialId)).toBe(true);
  });

  it('every material has at least one acquisition claim', () => {
    expect(materials.filter((m) => m.acquisition.length === 0).map((m) => m.id)).toEqual([]);
    expect(materials.every((m) => Array.isArray(m.acquisition))).toBe(true);
  });

  it('every entity has at least one well-formed acquisition/unlock claim', () => {
    const validConfidence = new Set(['verified', 'official', 'community', 'unknown']);
    for (const [name, list] of ENTITY_LISTS) {
      const missing: string[] = [];
      const malformed: string[] = [];
      for (const entity of list) {
        const claims = claimsOf(entity);
        if (claims.length === 0) {
          missing.push(entity.id);
          continue;
        }
        if (claims.some((c) => !c || typeof c.label !== 'string' || !c.label.trim() || typeof c.evidence !== 'string' || !c.evidence.trim() || !validConfidence.has(c.confidence))) {
          malformed.push(entity.id);
        }
      }
      expect(missing, `${name} without claims`).toEqual([]);
      expect(malformed, `${name} with malformed claims`).toEqual([]);
    }
  });

  it('spec.perkIds and perk.specId are consistent with each other', () => {
    const perkById = new Map(perks.map((p) => [p.id, p]));
    const specById = new Map(specs.map((s) => [s.id, s]));
    for (const spec of specs) {
      expect(spec.perkIds.length, `${spec.id} perk count`).toBeGreaterThanOrEqual(1);
      expect(new Set(spec.perkIds).size, `${spec.id} duplicate perk ids`).toBe(spec.perkIds.length);
      for (const id of spec.perkIds) {
        const perk = perkById.get(id);
        expect(perk, `${spec.id} -> ${id}`).toBeTruthy();
        expect(perk!.specId, id).toBe(spec.id);
        expect(perk!.specName, id).toBe(spec.name);
      }
    }
    for (const perk of perks) {
      const spec = specById.get(perk.specId);
      expect(spec, `${perk.id} -> ${perk.specId}`).toBeTruthy();
      expect(spec!.perkIds, perk.id).toContain(perk.id);
    }
  });

  it('all 43 specs own at least one perk and every formerly unassigned perk is mapped', () => {
    expect(specs).toHaveLength(43);
    expect(specs.every((s) => s.perkIds.length >= 1)).toBe(true);

    const specById = new Map(specs.map((s) => [s.id, s]));
    const unassigned = perks.filter((p) => p.id.startsWith('perk:unassigned:'));
    expect(unassigned).toHaveLength(48);
    for (const p of unassigned) {
      const spec = specById.get(p.specId);
      expect(spec, `${p.id} -> ${p.specId}`).toBeTruthy();
      expect(spec!.perkIds, p.id).toContain(p.id);
    }
    // The three formerly unassigned specs now carry their full 16-perk trees.
    for (const id of ['spec:antiquarian', 'spec:mermaid', 'spec:mesmerist']) {
      expect(specById.get(id)?.perkIds.length, id).toBeGreaterThanOrEqual(16);
    }
    // Every perk in the shard is reachable from exactly one specialization (total counts match).
    const listed = specs.reduce((n, s) => n + s.perkIds.length, 0);
    expect(listed).toBe(perks.length);
  });

  it('perks have valid rank and cost values', () => {
    for (const p of perks) {
      expect(Number.isInteger(p.ranks), `${p.id} ranks`).toBe(true);
      expect(p.ranks, p.id).toBeGreaterThan(0);
      expect(Number.isFinite(p.costPerRank), `${p.id} cost`).toBe(true);
      expect(p.costPerRank, p.id).toBeGreaterThanOrEqual(0);
    }
    // Only the legacy unassigned IDs may carry a zero cost (their 2.0 cost is not documented yet).
    const freePerks = perks.filter((p) => p.costPerRank === 0);
    expect(freePerks.every((p) => p.id.startsWith('perk:unassigned:'))).toBe(true);
  });

  it('Anointment eligibility agrees with rules.json (excluded perks are ineligible)', () => {
    const rulesExcluded = [...rules.anointmentRules.excludedPerks].sort();
    expect(rulesExcluded).toHaveLength(12);

    // Every excluded name identifies a real, ineligible perk.
    const perksByName = new Map(perks.map((p) => [p.name, p]));
    for (const name of rulesExcluded) {
      const p = perksByName.get(name);
      expect(p, name).toBeTruthy();
      expect(p!.anointmentEligible, name).toBe(false);
    }

    // The 2.0 exclusion flag is exactly the rules list.
    const flaggedExcluded = perks.filter((p) => p.anointmentExcludedBy2_0).map((p) => p.name).sort();
    expect(flaggedExcluded).toEqual(rulesExcluded);

    // Every perk flagged eligible is a real entry that is not excluded, and none are ascension perks.
    const eligible = perks.filter((p) => p.anointmentEligible);
    expect(eligible.length).toBeGreaterThan(0);
    for (const p of eligible) {
      expect(perksByName.get(p.name), p.id).toBeTruthy();
      expect(p.anointmentExcludedBy2_0, p.id).toBe(false);
      expect(rules.anointmentRules.excludedPerks, p.id).not.toContain(p.name);
    }
    expect(perks.filter((p) => p.ascension && p.anointmentEligible)).toEqual([]);

    // 2.0.36 rule: every standard perk is eligible except the 12 exclusions and Royal's Master of All.
    const notEligibleStandard = perks
      .filter((p) => !p.ascension && !p.anointmentEligible)
      .map((p) => p.name)
      .sort();
    expect(notEligibleStandard).toEqual([...rulesExcluded, ...rules.anointmentRules.nonAnointmentPerks].sort());
    expect(eligible).toHaveLength(605);
    // Formerly stale flags are fixed: Animator/Grovetender/new-spec perks are now eligible.
    for (const spec of ['Animator', 'Grovetender', 'Spellweaver', 'Antiquarian', 'Mermaid', 'Mesmerist']) {
      const standard = perks.filter((p) => p.specName === spec && !p.ascension);
      expect(standard.length, spec).toBeGreaterThan(10);
      for (const p of standard) {
        const excludedName = rulesExcluded.includes(p.name);
        expect(p.anointmentEligible, `${spec}: ${p.name}`).toBe(!excludedName);
        if (!excludedName) {
          expect(p.acquisition.some((c) => c.kind === 'falseGod'), `${spec}: ${p.name} False God pool`).toBe(true);
        }
      }
    }
    expect(perksByName.get('Master of All')).toMatchObject({ anointmentEligible: false, anointmentExcludedBy2_0: false, ascension: false });
    expect(perksByName.get('Highborn')).toMatchObject({ anointmentEligible: false, ascension: true });
  });

  it('every Relic has exactly 10 sequential rank rows with text', () => {
    // Relic rank rows correspond to the documented perk-rank milestones 10, 20, ... 100.
    const expectedRanks = rules.relicRules.perkRanks;
    expect(expectedRanks).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(relics).toHaveLength(31);
    for (const relic of relics) {
      expect(relic.ranks, relic.name).toHaveLength(10);
      expect(relic.ranks.map((r) => r.rank), relic.name).toEqual(expectedRanks);
      expect(relic.ranks.every((r) => r.text.trim().length > 0), relic.name).toBe(true);
      expect(relic.name.trim().length, relic.id).toBeGreaterThan(0);
    }
    expect(meta.counts.relicRankRows).toBe(310);
  });

  it('every card set has exactly 3 sequential tiers with positive, strictly increasing requirements and text', () => {
    expect(cards).toHaveLength(155);
    for (const card of cards) {
      expect(card.tiers, card.family).toHaveLength(3);
      expect(card.tiers.map((t) => t.tier), card.family).toEqual([1, 2, 3]);
      expect(card.family.trim().length, card.id).toBeGreaterThan(0);
      for (const tier of card.tiers) {
        expect(Number.isFinite(tier.required), `${card.family} tier ${tier.tier}`).toBe(true);
        expect(tier.required, `${card.family} tier ${tier.tier}`).toBeGreaterThan(0);
        expect(tier.text.trim().length, `${card.family} tier ${tier.tier}`).toBeGreaterThan(0);
      }
      expect(card.tiers[0].required, `${card.family} increasing`).toBeLessThan(card.tiers[1].required);
      expect(card.tiers[1].required, `${card.family} increasing`).toBeLessThan(card.tiers[2].required);
    }
    expect(meta.counts.cardEffects).toBe(155 * 3);
    // 2.0 wiki counts for all 155 sets.
    const req = (family: string) => cards.find((c) => c.family === family)?.tiers.map((t) => t.required);
    expect(req('Abomination')).toEqual([2, 5, 8]);
    expect(req('Alemental')).toEqual([3, 7, 10]);
    expect(req('Golem')).toEqual([3, 7, 11]);
    expect(req('Sin')).toEqual([2, 5, 8]);
  });

  it('artifact on-damage trick modifiers map to real 2.0 Slate/Curio item names', () => {
    const byKey = new Map(artifactMods.map((m) => [m.key, m]));
    expect(byKey.get('SAVAGEONDAMAGE')?.materialName).toBe('Slate of Savagery');
    expect(byKey.get('BERSERKONDAMAGE')?.materialName).toBe('Slate of Berserking');
    expect(byKey.get('WARDEDONDAMAGE')?.materialName).toBe('Slate of Warding');
    expect(byKey.get('SHELLEDONDAMAGE')?.materialName).toBe('Slate of Sheltering');
    expect(byKey.get('BLINDONDAMAGE')?.materialName).toBe('Curio of Blindness');
    expect(byKey.get('CURSEDONDAMAGE')?.materialName).toBe('Curio of Cursing');
    expect(byKey.get('SLEEPONDAMAGE')?.materialName).toBe('Curio of Slumbering');
    expect(byKey.get('VULNERABLEONDAMAGE')?.materialName).toBe('Curio of Vulnerability');
    const onDamage = artifactMods.filter((m) => m.key.endsWith('ONDAMAGE'));
    expect(onDamage).toHaveLength(36);
    for (const mod of onDamage) {
      expect(mod.materialName, mod.key).toMatch(/^(Slate|Curio) of /);
    }
  });

  it('artifact mods (64) and gem properties (28) cover the documented catalogs', () => {
    expect(artifactMods).toHaveLength(64);
    expect(gemProps).toHaveLength(28);
    expect(new Set(artifactMods.map((m) => m.id)).size).toBe(64);
    expect(new Set(artifactMods.map((m) => m.key)).size).toBe(64);
    expect(new Set(gemProps.map((g) => g.id)).size).toBe(28);
    expect(new Set(gemProps.map((g) => g.key)).size).toBe(28);

    for (const mod of artifactMods) {
      expect(['stat', 'trick', 'trait', 'spell'], mod.id).toContain(mod.category);
      expect(mod.slotType, mod.id).toBe(mod.category);
      expect(mod.name.trim().length, mod.id).toBeGreaterThan(0);
      expect(typeof mod.text, mod.id).toBe('string');
    }
    const byCategory = artifactMods.reduce<Record<string, number>>((acc, mod) => {
      acc[mod.category] = (acc[mod.category] ?? 0) + 1;
      return acc;
    }, {});
    expect(byCategory).toEqual({ trick: 47, stat: 15, trait: 1, spell: 1 });

    // The materials the planner tests rely on exist with the expected keys.
    expect(artifactMods.find((m) => m.key === 'SPELLGEMSLOTS')).toMatchObject({ id: 'artmod:spellgemslots', category: 'trick' });
    expect(artifactMods.find((m) => m.key === 'TRAIT')).toMatchObject({ id: 'artmod:trait', category: 'trait' });
    expect(artifactMods.find((m) => m.key === 'CASTSPELL')).toMatchObject({ id: 'artmod:castspell', category: 'spell' });

    for (const prop of gemProps) {
      expect(prop.name.trim().length, prop.id).toBeGreaterThan(0);
      expect(prop.key.length, prop.id).toBeGreaterThan(0);
      expect(typeof prop.text, prop.id).toBe('string');
      expect(prop.god.trim().length, prop.id).toBeGreaterThan(0);
    }
    // Class-swap properties exist for every playable class.
    for (const key of ['SWAPCHAOS', 'SWAPDEATH', 'SWAPLIFE', 'SWAPNATURE', 'SWAPSORCERY']) {
      expect(gemProps.some((g) => g.key === key), key).toBe(true);
    }
  });
});

// ===========================================================================
// Uniqueness, text quality, rules integrity
// ===========================================================================
describe('uniqueness and text quality', () => {
  it('has no duplicate IDs within any shard', () => {
    for (const [name, list] of ENTITY_LISTS) {
      const dups = list.map((x) => x.id).filter((id, i, ids) => ids.indexOf(id) !== i);
      expect(dups, name).toEqual([]);
    }
  });

  it('has no duplicate names within any named catalog', () => {
    const named: Array<[string, string[]]> = [
      ['creatures', creatures.map((c) => c.name)],
      ['traits', traits.map((t) => t.name)],
      ['materials', materials.map((m) => m.name)],
      ['spells', spells.map((s) => s.name)],
      ['specs', specs.map((s) => s.name)],
      ['perks', perks.map((p) => p.name)],
      ['relics', relics.map((r) => r.name)],
      ['cards', cards.map((c) => c.family)],
      ['gemProps', gemProps.map((g) => g.name)],
    ];
    for (const [name, names] of named) {
      const seen = new Set<string>();
      const dups: string[] = [];
      for (const n of names) {
        const key = n.trim().toLowerCase();
        if (seen.has(key)) dups.push(n);
        seen.add(key);
      }
      expect(dups, name).toEqual([]);
    }
  });

  it('has no duplicate spec.perkIds entries and no duplicate artifact mod / gem prop keys', () => {
    expect(specs.filter((s) => new Set(s.perkIds).size !== s.perkIds.length).map((s) => s.id)).toEqual([]);
    expect(new Set(artifactMods.map((m) => m.key)).size).toBe(artifactMods.length);
    expect(new Set(gemProps.map((g) => g.key)).size).toBe(gemProps.length);
  });

  it('contains no replacement-character (mojibake) text in any shard', () => {
    const shards: Record<string, unknown> = {
      meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules,
    };
    const hits: string[] = [];
    const scan = (value: unknown, path: string, root: string) => {
      if (typeof value === 'string') {
        if (value.includes('\uFFFD')) hits.push(`${root}${path}`);
      } else if (Array.isArray(value)) {
        value.forEach((item, i) => scan(item, `${path}[${i}]`, root));
      } else if (value && typeof value === 'object') {
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) scan(item, `${path}.${key}`, root);
      }
    };
    for (const [name, shard] of Object.entries(shards)) scan(shard, '', name);
    expect(hits.slice(0, 20)).toEqual([]);
  });

  it('has no empty trait or spell text or names, and other catalog text is populated', () => {
    expect(traits.filter((t) => !t.text.trim()).map((t) => t.id)).toEqual([]);
    expect(traits.filter((t) => !t.name.trim()).map((t) => t.id)).toEqual([]);
    expect(spells.filter((s) => !s.text.trim()).map((s) => s.id)).toEqual([]);
    expect(spells.filter((s) => !s.name.trim()).map((s) => s.id)).toEqual([]);
    expect(creatures.filter((c) => !c.name.trim()).map((c) => c.id)).toEqual([]);
    expect(materials.filter((m) => !m.name.trim()).map((m) => m.id)).toEqual([]);
    expect(specs.filter((s) => !s.name.trim() || !s.description.trim()).map((s) => s.id)).toEqual([]);
    expect(perks.filter((p) => !p.name.trim() || !p.text.trim()).map((p) => p.id)).toEqual([]);
    expect(cards.filter((c) => c.tiers.some((t) => !t.text.trim())).map((c) => c.id)).toEqual([]);
    expect(relics.filter((r) => r.ranks.some((t) => !t.text.trim())).map((r) => r.id)).toEqual([]);
    expect(gemProps.filter((g) => !g.name.trim()).map((g) => g.id)).toEqual([]);
  });

  it('spell classes and names are well-formed (the Colorwave variants are distinct)', () => {
    const validClasses = new Set(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
    expect(spells.filter((s) => !validClasses.has(s.klass)).map((s) => s.id)).toEqual([]);
    const colorwave = spells.filter((s) => /^colorwave\b/i.test(s.name));
    if (colorwave.length > 0) {
      expect(new Set(colorwave.map((s) => s.id)).size).toBe(colorwave.length);
      expect(new Set(colorwave.map((s) => s.name)).size).toBe(colorwave.length);
    }
  });
});

describe('rules.json integrity', () => {
  it('artifact costs and slot schedule are internally consistent', () => {
    const costs = rules.artifactCosts;
    expect(costs.craft).toBe(1000);
    expect(costs.extraUpgrade).toBe(25000);
    expect(costs.tierUpgrade).toHaveLength(49);
    expect(costs.tierUpgrade.map((r) => r.from)).toEqual(Array.from({ length: 49 }, (_, i) => i + 1));
    expect(costs.tierUpgrade.map((r) => r.to)).toEqual(Array.from({ length: 49 }, (_, i) => i + 2));
    expect(costs.tierUpgrade.every((r) => r.to === r.from + 1 && r.cost > 0)).toBe(true);

    const upgradeSum = costs.tierUpgrade.reduce((sum, r) => sum + r.cost, 0);
    expect(upgradeSum).toBe(74750);
    expect(costs.craft + upgradeSum).toBe(costs.cumulativeTo50);
    expect(costs.cumulativeTo50).toBe(75750);
    expect(costs.craft + upgradeSum + costs.extraUpgrade).toBe(costs.cumulativeAll);
    expect(costs.cumulativeAll).toBe(100750);

    expect(rules.artifactRules.maxTier).toBe(50);
    expect(rules.artifactSlots.map((s) => [s.type, s.tier])).toEqual([
      ['stat', 3], ['trick', 5], ['stat', 10], ['trait', 15], ['trick', 25], ['stat', 35], ['spell', 50], ['nether', 50],
    ]);
    expect(rules.artifactSlots.filter((s) => s.requiresExtraUpgrade).map((s) => s.id)).toEqual(['nether']);
    expect(rules.artifactSlots.every((s) => s.tier <= rules.artifactRules.maxTier)).toBe(true);
    expect([rules.artifactRules.trickSlots, rules.artifactRules.traitSlots, rules.artifactRules.spellSlots, rules.artifactRules.netherSlots]).toEqual([2, 1, 1, 1]);
  });

  it('spell gem, Nether Stone, Relic, and Anointment rules match the planner constants', () => {
    expect(rules.spellGemRules.defaultSlots).toBe(3);
    expect(rules.spellGemRules.maxTier).toBe(15);
    expect(rules.spellGemRules.propertyTiers).toEqual([5, 10, 15]);

    expect(rules.netherStoneRules.maxTraits).toBe(3);
    expect(rules.netherStoneRules.maxSpells).toBe(3);
    expect(rules.netherStoneRules.estimatedMaxSpellSlots).toBe(8);

    expect(rules.relicRules.unlockCostPiety).toBe(25000);
    expect(rules.relicRules.maxPerkRank).toBe(100);
    // The Relic upgrade formula: rank r-1 -> r costs r * 100. Summing 2..100 gives 504,900 upgrades,
    // 529,900 total including the 25,000 unlock. (upgradeNote labels 529,900 as "total upgrades";
    // the number is consistent with the total including unlock, not the upgrades alone.)
    const upgradesTo100 = Array.from({ length: 99 }, (_, i) => (i + 2) * 100).reduce((a, b) => a + b, 0);
    expect(upgradesTo100).toBe(504900);
    expect(rules.relicRules.unlockCostPiety + upgradesTo100).toBe(529900);
    expect(rules.relicRules.upgradeNote).toContain('529,900');

    expect(rules.anointmentRules.baseCap).toBe(5);
    expect(rules.anointmentRules.royal).toEqual({ highbornExtra: 3, highbornAscensionExtra: 5, masterOfAllExtra: 10 });
    expect(rules.anointmentRules.excludedPerks).toHaveLength(12);
  });

  it('reference guilds cover the five classes used by the build planner', () => {
    expect(reference.guilds.map((g) => g.id)).toEqual(['chaos', 'death', 'life', 'nature', 'sorcery']);
    expect(reference.guilds.every((g) => g.name.trim().length > 0)).toBe(true);
  });

  it('reference Avatars and god realms are normalized (numeric IDs, realm typos, Anneltha present)', () => {
    const avatarNames = reference.avatars.map((a) => a.avatar);
    expect(avatarNames).toContain('4080');
    expect(avatarNames).toContain('Anneltha');
    expect(avatarNames.some((n) => n.endsWith('.0'))).toBe(false);
    const byAvatar = new Map(reference.avatars.map((a) => [a.avatar, a]));
    expect(byAvatar.get('4080')).toMatchObject({ godspawn: '8004', realm: 'Forgotten Lab' });
    expect(byAvatar.get('Anneltha')).toMatchObject({ realm: 'Forbidden Depths', ultimateSpell: 'Tectonic Upheaval' });
    expect(byAvatar.get('Caliban')?.realm).toBe('');
    const realms = reference.godsAndRealms.map((g) => g.realm);
    expect(realms).toContain('Frostbite Caverns');
    expect(realms).toContain('Sanctum Umbra');
    expect(realms).toContain('Land of Breath and Balance');
    expect(realms).not.toContain('Frostbite Cavern');
    expect(realms).not.toContain('Sanctum Imbra');
    expect(reference.avatars.every((a) => a.ultimateSpell.trim().length > 0)).toBe(true);
  });

  it('Gate of the Gods creatures are not mislabeled as wild realm encounters', () => {
    const gotg = creatures.filter((c) => c.acquisition.some((a) => a.kind === 'gotg'));
    for (const c of gotg) {
      expect(c.acquisition.some((a) => a.kind === 'realm' && /Gate of the Gods/.test(a.label)), c.name).toBe(false);
      if (c.race === 'Avatar') {
        expect(c.acquisition.some((a) => a.kind === 'gotg' && a.confidence === 'verified'), c.name).toBe(true);
      } else {
        // Godspawn (Colg) come from Godspawn projects instead of a God challenge.
        expect(c.race, c.name).toBe('Godspawn');
        expect(c.acquisition.some((a) => /Godspawn project/i.test(a.label)), c.name).toBe(true);
      }
    }
    expect(gotg.length).toBe(32);
    expect(gotg.filter((c) => c.race === 'Avatar').length).toBe(31);
    expect(gotg.filter((c) => c.race === 'Godspawn').length).toBe(1);
    const benthic = creatures.find((c) => c.name === 'Benthic Guardian');
    expect(benthic?.acquisition.some((a) => a.kind === 'starter' && a.confidence !== 'unknown')).toBe(true);
  });

  it('spec project claims separate verified game text from wiki/patch-note requirements', () => {
    const bySpec = new Map(specs.map((s) => [s.name, s]));
    for (const s of specs) {
      const project = s.unlock.find((c) => c.kind === 'project');
      expect(project?.confidence, s.name).toBe('verified');
      expect(project?.evidence, s.name).toBe('game-files');
      // No wiki/patch-note-only text is smuggled into the game-files claim.
      expect(project?.detail ?? '', s.name).not.toMatch(/\(wiki|patch notes|compendium specialization description/i);
    }
    expect(bySpec.get('Antiquarian')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'wiki')).toBe(true);
    expect(bySpec.get('Fanatic')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'wiki' && /Avatar/i.test(c.detail ?? ''))).toBe(true);
    expect(bySpec.get('Royal')?.unlock.some((c) => c.kind === 'starter' && /Royal Mode/i.test(c.label))).toBe(true);
    expect(bySpec.get('Royal')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'patch-2.0')).toBe(true);
    expect(bySpec.get('Gladiator')?.unlock.find((c) => c.kind === 'project')?.detail).toMatch(/Arena Shop/);
  });

  it('spell claims follow wiki wording and keep genuine wiki gaps Unknown', () => {
    const colorwaves = spells.filter((s) => /^Colorwave /.test(s.name));
    expect(colorwaves.length).toBe(5);
    for (const spell of colorwaves) {
      expect(spell.acquisition.every((a) => a.confidence === 'unknown'), spell.name).toBe(true);
      expect(spell.acquisition[0]?.detail, spell.name).toMatch(/No spell page or source/i);
    }
    const knives = spells.find((s) => s.name === 'Ethereal Knives');
    expect(knives?.acquisition[0]?.detail).toMatch(/Standard spell/i);
    expect(knives?.acquisition[0]?.detail).not.toMatch(/starting recipe/i);
    const rune = spells.find((s) => s.name === 'Rune of Cor');
    expect(rune?.acquisition.some((a) => a.kind === 'special' && /Rune Knight/i.test(a.detail ?? ''))).toBe(true);
  });

  it('source registries are consistent between meta.json and rules.json', () => {
    expect(rules.meta.sources.map((s) => s.id)).toEqual(meta.sourceRegistry.map((s) => s.id));
    expect(rules.sourceRegistry.map((s) => s.id)).toEqual(meta.sourceRegistry.map((s) => s.id));
    expect(meta.sourceRegistry.every((s) => s.id && s.label && s.kind)).toBe(true);
    expect(meta.sourceRegistry.map((s) => s.id).sort()).toEqual(['game-files', 'patch-2.0', 'wiki']);
  });

  it('only game-files, patch-2.0 and wiki evidence remain in any shard', () => {
    const allowed = new Set(['game-files', 'patch-2.0', 'wiki', 'none']);
    const hits: string[] = [];
    for (const [name, list] of ENTITY_LISTS) {
      for (const entity of list) {
        for (const claim of claimsOf(entity)) {
          if (!allowed.has(claim.evidence)) hits.push(`${name}:${entity.id}:${claim.evidence}`);
          if (claim.confidence === 'unknown' && claim.evidence !== 'none') hits.push(`${name}:${entity.id}:unknown-with-${claim.evidence}`);
          if (claim.confidence !== 'unknown' && claim.evidence === 'none') hits.push(`${name}:${entity.id}:known-with-none`);
        }
      }
    }
    expect(hits.slice(0, 20)).toEqual([]);
    // No gameplay shard mentions the removed community data providers (builds are kept separately in communityBuilds).
    const forbidden = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
    const shards = {
      meta: { counts: meta.counts, coverage: meta.coverage, gaps: meta.gaps, snapshotNotes: meta.snapshotNotes, sourceRegistry: meta.sourceRegistry },
      creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules,
    };
    for (const [name, shard] of Object.entries(shards)) {
      const match = JSON.stringify(shard).match(forbidden);
      expect(match?.[0] ?? null, name).toBeNull();
    }
  });
});
