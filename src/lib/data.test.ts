// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, ScenarioDef, SourceClaim } from './types';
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
};

const { meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios } = data;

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
  it('loads all 15 shards with the expected shapes', () => {
    expect(meta.name).toBe('Siralim Atlas');
    expect(meta.ruleset).toBe('Siralim Ultimate 2.0');
    expect(meta.snapshot).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(meta.gaps)).toBe(true);
    expect(sharedBuilds.builds.length).toBe(meta.counts.sharedBuilds);
    expect(Array.isArray(scenarios.scenarios)).toBe(true);
    expect(scenarios.scenarios.length).toBe(meta.counts.scenarios);
    expect(scenarios.meta.snapshot).toBe(meta.snapshot);
    expect(scenarios.meta.ruleset).toBe(meta.ruleset);
    expect(scenarios.meta.gameBuildId).toBe(meta.steamBuildId);
    expect(scenarios.scenarios.length).toBeGreaterThan(0);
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
      sharedBuilds: sharedBuilds.builds.length,
      scenarios: scenarios.scenarios.length,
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
    expect(coverageKeys).toEqual([...ENTITY_LISTS.map(([name]) => name), 'scenarios'].sort());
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
    const scenarioSourced = scenarios.scenarios.filter((s) =>
      (s.provenance ?? []).some((c) => c.confidence !== 'unknown' && c.evidence !== 'none' && c.evidence.trim().length > 0),
    ).length;
    expect(meta.coverage.scenarios).toEqual({
      total: scenarios.scenarios.length,
      sourced: scenarioSourced,
      unknownOnly: scenarios.scenarios.length - scenarioSourced,
    });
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
// Scenario library
// ===========================================================================
describe('scenario library', () => {
  const list = scenarios.scenarios;
  const byCat = (cat: ScenarioDef['category']) => list.filter((s) => s.category === cat);
  const creatureById = new Map(creatures.map((c) => [c.id, c]));
  const traitIds = new Set(traits.map((t) => t.id));
  const spellIds = new Set(spells.map((s) => s.id));
  const gemPropIds = new Set(gemProps.map((g) => g.id));
  const realmNames = new Set(reference.godsAndRealms.map((g) => g.realm));
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  it('scenario meta and category counts match the approved scope', () => {
    expect(scenarios.meta.snapshot).toBe(meta.snapshot);
    expect(scenarios.meta.ruleset).toBe(meta.ruleset);
    expect(scenarios.meta.gameBuildId).toBe(meta.steamBuildId);
    expect(scenarios.meta.counts).toEqual({
      total: 708, realm: 116, story: 21, nether: 105, gate: 300, master: 156, falsegod: 10,
    });
    expect(list).toHaveLength(708);
    for (const cat of ['realm', 'story', 'nether', 'gate', 'master', 'falsegod'] as const) {
      expect(byCat(cat).length, cat).toBe(scenarios.meta.counts[cat]);
    }
    expect(meta.counts.scenarios).toBe(708);
    expect(meta.coverage.scenarios.total).toBe(708);
    expect(meta.snapshotNotes.scenarios).toBeTruthy();
    expect(meta.gaps.some((g) => g.startsWith('Scenarios:'))).toBe(true);
    expect(scenarios.notes && scenarios.notes.length).toBeGreaterThan(0);
  });

  it('has unique ids, valid contract fields, resolved enemy references and well-formed provenance', () => {
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
    const categories = new Set(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    const confidences = new Set(['verified', 'template', 'profile', 'derived', 'proxy']);
    const policies = new Set(['data-backed', 'mixed', 'proxy', 'profile-only']);
    const evidenceSet = new Set(['game-files', 'patch-2.0', 'wiki', 'derived']);
    const provConfidences = new Set(['verified', 'official', 'community', 'profile', 'template', 'derived', 'proxy']);
    for (const s of list) {
      expect(s.id.trim(), s.id).not.toBe('');
      expect(s.name.trim(), s.id).not.toBe('');
      expect(s.description.trim(), s.id).not.toBe('');
      expect(categories.has(s.category), s.id).toBe(true);
      expect(confidences.has(s.confidence), s.id).toBe(true);
      expect(policies.has(s.statsPolicy), s.id).toBe(true);
      expect(s.objective, s.id).toBe('clear');
      expect(Array.isArray(s.waves), s.id).toBe(true);
      expect(s.waves.length, s.id).toBeLessThanOrEqual(10);
      if (s.statsPolicy === 'profile-only') expect(s.waves, s.id).toEqual([]);
      expect(s.provenance?.length, s.id).toBeGreaterThan(0);
      for (const c of s.provenance ?? []) {
        expect(c.kind.trim(), s.id).not.toBe('');
        expect(c.label.trim(), s.id).not.toBe('');
        expect(evidenceSet.has(c.evidence), `${s.id}: evidence ${c.evidence}`).toBe(true);
        expect(provConfidences.has(c.confidence), `${s.id}: confidence ${c.confidence}`).toBe(true);
        if (c.sourceUrl) {
          expect(c.sourceUrl, s.id).toMatch(/^https:\/\//);
          const host = new URL(c.sourceUrl).hostname;
          expect(['siralimultimate.wiki.gg', 'wikiwiki.jp'], `${s.id}: ${host}`).toContain(host);
        }
      }
      for (const wave of s.waves) {
        expect(wave.enemies.length, s.id).toBeLessThanOrEqual(6);
        for (const [idx, e] of wave.enemies.entries()) {
          if (e.creatureId === null) {
            expect(s.category, s.id).toBe('gate');
            expect(idx, s.id).toBe(0);
            expect(e.label, s.id).toBe('Gate god proxy (stats assumed)');
            expect(e.isBoss, s.id).toBe(true);
            expect(e.proxyClass, s.id).toBe('Chaos');
            expect(e.proxyStats, s.id).toBeTruthy();
            continue;
          }
          const c = creatureById.get(e.creatureId);
          expect(c, `${s.id} enemy ${idx}: ${e.creatureId}`).toBeTruthy();
          expect(c?.hasStats, `${s.id}: ${e.creatureId}`).toBe(true);
          expect(c?.baseStats, `${s.id}: ${e.creatureId}`).toBeTruthy();
          if (e.fusionId) expect(creatureById.has(e.fusionId), `${s.id}: fusion ${e.fusionId}`).toBe(true);
          for (const tid of e.traitIds ?? []) expect(traitIds.has(tid), `${s.id}: trait ${tid}`).toBe(true);
          for (const g of e.gems ?? []) {
            expect(spellIds.has(g.spellId), `${s.id}: spell ${g.spellId}`).toBe(true);
            expect(Number.isInteger(g.tier), s.id).toBe(true);
            expect(g.tier, s.id).toBeGreaterThanOrEqual(1);
            expect(g.tier, s.id).toBeLessThanOrEqual(15);
            for (const pid of g.propertyIds ?? []) expect(gemPropIds.has(pid), `${s.id}: prop ${pid}`).toBe(true);
          }
        }
      }
    }
    const blob = JSON.stringify(scenarios);
    expect(blob).not.toMatch(/rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i);
    expect(blob.includes('\uFFFD')).toBe(false);
  });

  it('profile-only story, Nether and False God entries carry no invented enemy waves', () => {
    const story = byCat('story');
    expect(story).toHaveLength(21);
    for (const s of story) {
      expect(s.confidence, s.id).toBe('profile');
      expect(s.statsPolicy, s.id).toBe('profile-only');
      expect(s.waves, s.id).toEqual([]);
      expect(s.unmodeled?.length, s.id).toBeGreaterThan(0);
      expect(realmNames.has(s.realm ?? ''), s.id).toBe(true);
      expect(s.realmDepth, s.id).toBeGreaterThanOrEqual(3);
      expect(s.realmDepth, s.id).toBeLessThanOrEqual(64);
    }
    expect(story.map((s) => s.realmDepth).sort((a, b) => a! - b!)).toContain(3);
    expect(story.map((s) => s.realmDepth).sort((a, b) => a! - b!)).toContain(64);
    const storyById = new Map(story.map((s) => [s.id, s]));
    expect(storyById.get('story:meraxis-trial')?.realmDepth).toBe(18);
    expect(storyById.get('story:caliban-final')?.realmDepth).toBe(64);
    expect(storyById.get('story:vitja-gemlings')?.name).toMatch(/Vitja/);

    const nether = byCat('nether');
    expect(nether).toHaveLength(105);
    const netherBases = new Map<string, ScenarioDef[]>();
    for (const s of nether) {
      expect(s.confidence, s.id).toBe('profile');
      expect(s.statsPolicy, s.id).toBe('profile-only');
      expect(s.waves, s.id).toEqual([]);
      expect(s.unmodeled?.length, s.id).toBeGreaterThan(0);
      const m = /^nether:([a-z0-9-]+):t([123])$/.exec(s.id);
      expect(m, s.id).toBeTruthy();
      expect(s.tier, s.id).toBe(Number(m![2]));
      const entries = netherBases.get(m![1]) ?? [];
      entries.push(s);
      netherBases.set(m![1], entries);
    }
    expect(netherBases.size).toBe(35);
    let bossIndex = 0;
    for (const [key, entries] of netherBases) {
      const sorted = [...entries].sort((a, b) => a.tier! - b.tier!);
      expect(sorted.map((s) => s.tier), key).toEqual([1, 2, 3]);
      expect(sorted.map((s) => s.realmDepth), key).toEqual([70 + 5 * bossIndex, 245 + 5 * bossIndex, 420 + 5 * bossIndex]);
      for (const s of sorted) expect(s.description, s.id).toMatch(/trait:/i);
      bossIndex += 1;
    }
    expect(nether[0].id).toBe('nether:kiichi:t1');
    expect(nether[0].realmDepth).toBe(70);
    expect(nether[nether.length - 1].id).toBe('nether:inner-darkness:t3');
    expect(nether[nether.length - 1].realmDepth).toBe(590);

    const falsegods = byCat('falsegod');
    expect(falsegods).toHaveLength(10);
    expect(new Set(falsegods.map((s) => s.name))).toEqual(new Set(reference.falseGods.map((f) => f.name)));
    for (const s of falsegods) {
      expect(s.confidence, s.id).toBe('profile');
      expect(s.statsPolicy, s.id).toBe('profile-only');
      expect(s.waves, s.id).toEqual([]);
      expect(s.notes?.toLowerCase(), s.id).toContain('six-part');
      expect(s.unmodeled?.some((u) => /six-part/i.test(u)), s.id).toBe(true);
    }
  });

  it('Rodian Creature Masters cover 156 fixed six-creature templates of real creatures', () => {
    const masters = byCat('master');
    expect(masters).toHaveLength(156);
    expect(new Set(masters.map((m) => m.name)).size).toBe(156);
    for (const s of masters) {
      expect(s.name.startsWith('Master of '), s.id).toBe(true);
      expect(s.group, s.id).toBe(s.name);
      expect(s.confidence, s.id).toBe('template');
      expect(s.statsPolicy, s.id).toBe('data-backed');
      expect(s.waves, s.id).toHaveLength(1);
      expect(s.waves[0].enemies, s.id).toHaveLength(6);
      for (const e of s.waves[0].enemies) {
        expect(typeof e.creatureId, s.id).toBe('string');
        const c = creatureById.get(e.creatureId!);
        expect(c?.hasStats, `${s.id}: ${e.creatureId}`).toBe(true);
        expect(c?.baseStats, `${s.id}: ${e.creatureId}`).toBeTruthy();
      }
      expect(s.notes ?? '', s.id).toMatch(/resolved to real creature IDs/i);
      expect(s.provenance?.some((c) => c.kind === 'wiki-team' && c.confidence === 'community')).toBe(true);
    }
    const concoction = masters.find((m) => m.id === 'master:concoction');
    expect(concoction?.name).toBe('Master of Concoctions');
    expect(concoction?.waves[0].enemies[0].creatureId).toBe('creature:gloopdiator');
    expect(concoction?.notes).toMatch(/Gloopidator.*Gloopdiator/);
    const manticore = masters.find((m) => m.id === 'master:manticore');
    expect(manticore?.waves[0].enemies[1].creatureId).toBe('creature:manticore-conqueror');
    expect(manticore?.notes).toMatch(/Conquerer.*Conqueror/);
    // Intentional duplicate creature IDs in the wiki team table are allowed for Masters (33 teams).
    const duplicateTeams = masters.filter((m) => {
      const ids = m.waves[0].enemies.map((e) => e.creatureId);
      return new Set(ids).size < ids.length;
    });
    expect(duplicateTeams).toHaveLength(33);
    for (const s of duplicateTeams) {
      expect(s.notes?.toLowerCase(), s.id).toContain('intentional duplicate');
      expect(s.statsPolicy, s.id).toBe('data-backed');
      expect(s.confidence, s.id).toBe('template');
    }
    expect(scenarios.notes?.some((n) => /intentional duplicate/i.test(n))).toBe(true);
  });

  it('Gate of the Gods covers 30 gods x 10 difficulties with exact levels and labelled proxy gods', () => {
    const gate = byCat('gate');
    expect(gate).toHaveLength(300);
    const levels = [100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500];
    const statted = creatures.filter((c) => c.baseStats);
    const keys = ['health', 'attack', 'intelligence', 'defense', 'speed'] as const;
    const avg = Object.fromEntries(keys.map((k) => [k, statted.reduce((n, c) => n + (c.baseStats?.[k] ?? 0), 0) / statted.length])) as Record<(typeof keys)[number], number>;
    const seen = new Set<string>();
    for (const s of gate) {
      const godRealm = reference.godsAndRealms.find((g) => s.group === `${g.god} — ${g.realm}`);
      expect(godRealm, s.id).toBeTruthy();
      expect(s.realm, s.id).toBe(godRealm!.realm);
      expect(s.realmDepth, s.id).toBe(240);
      expect(s.confidence, s.id).toBe('template');
      expect(s.statsPolicy, s.id).toBe('proxy');
      expect(s.allyLevel, s.id).toBe(100);
      const d = s.difficulty!;
      expect(d, s.id).toBeGreaterThanOrEqual(1);
      expect(d, s.id).toBeLessThanOrEqual(10);
      expect(s.enemyLevel, s.id).toBe(levels[d - 1]);
      expect(s.id, s.id).toBe(`gate:${slug(godRealm!.god)}:d${d}`);
      seen.add(`${godRealm!.god}|${d}`);
      expect(s.tags, s.id).toContain('gate');
      expect(s.tags, s.id).toContain('gotg');
      expect(s.waves, s.id).toHaveLength(1);
      expect(s.waves[0].enemies, s.id).toHaveLength(6);
      const [proxy, ...rest] = s.waves[0].enemies;
      expect(proxy.creatureId, s.id).toBeNull();
      expect(proxy.isBoss, s.id).toBe(true);
      expect(proxy.label, s.id).toBe('Gate god proxy (stats assumed)');
      expect(proxy.proxyClass, s.id).toBe('Chaos');
      for (const k of keys) {
        expect(Math.abs((proxy.proxyStats?.[k] ?? 0) - avg[k]), `${s.id}:${k}`).toBeLessThan(1e-4);
      }
      const companionIds = rest.map((e) => e.creatureId!);
      expect(new Set(companionIds).size, s.id).toBe(5);
      for (const cid of companionIds) {
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c?.realmDepth, `${s.id}:${cid}`).not.toBeNull();
        expect(c!.realmDepth!, `${s.id}:${cid}`).toBeLessThanOrEqual(240);
        expect(c!.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
      }
      expect(s.unmodeled?.some((u) => /not simulated/i.test(u)), s.id).toBe(true);
      expect(s.provenance?.some((c) => c.kind === 'wiki-gate-god' && c.sourceUrl?.includes('Gate_of_the_Gods')), s.id).toBe(true);
      const disclosure = [
        s.description, s.notes ?? '', ...(s.unmodeled ?? []),
        ...(s.provenance ?? []).map((c) => `${c.label} ${c.detail ?? ''}`),
      ].join(' ').toLowerCase();
      expect(disclosure, s.id).toContain('benchmark boss multipliers');
      expect(disclosure, s.id).toContain('health x25');
      expect(disclosure, s.id).toContain('attack x1.25');
      expect(disclosure, s.id).toContain('intelligence x1.25');
      expect(disclosure, s.id).toContain('defense x1.15');
      expect(disclosure, s.id).toContain('speed x0.9');
      expect(disclosure, s.id).toContain('nether orbs');
      expect(disclosure, s.id).toContain('unmodeled');
      const proxyProv = s.provenance?.find((c) => c.kind === 'proxy-stats');
      expect(proxyProv?.detail?.toLowerCase(), s.id).toContain('benchmark boss multipliers');
      expect(s.unmodeled?.join(' ').toLowerCase(), s.id).toContain('average base stats');
    }
    expect(seen.size).toBe(300);
  });

  it('realm family six-stacks and representative packs use legal data-backed real creatures', () => {
    const realm = byCat('realm');
    expect(realm).toHaveLength(116);
    const families = realm.filter((s) => s.id.startsWith('realm:family:'));
    expect(new Set(families.map((s) => s.id))).toEqual(new Set([
      'realm:family:luckmantria', 'realm:family:unicorn', 'realm:family:wyvern',
      'realm:family:pit-wraith', 'realm:family:arachnalisk',
    ]));
    for (const s of families) {
      expect(['verified', 'derived']).toContain(s.confidence);
      expect(s.statsPolicy, s.id).toBe('data-backed');
      expect(s.waves, s.id).toHaveLength(1);
      const ids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(ids, s.id).toHaveLength(6);
      expect(new Set(ids).size, s.id).toBe(6);
      for (const cid of ids) {
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c?.baseStats, `${s.id}:${cid}`).toBeTruthy();
      }
    }
    const packs = realm.filter((s) => s.id.startsWith('realm:pack:'));
    expect(packs).toHaveLength(111);
    const packsByRealm = new Map<string, number>();
    for (const s of packs) {
      expect(s.confidence, s.id).toBe('derived');
      expect(s.statsPolicy, s.id).toBe('data-backed');
      expect(s.name.toLowerCase(), s.id).toContain('representative pack');
      expect(realmNames.has(s.realm ?? ''), s.id).toBe(true);
      expect(s.id, s.id).toBe(`realm:pack:${slug(s.realm!)}:rd${s.realmDepth}`);
      expect(s.tags, s.id).toContain(`realm:${slug(s.realm!)}`);
      expect(s.tags, s.id).toContain(`depth:${s.realmDepth}`);
      expect(s.waves, s.id).toHaveLength(1);
      const ids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(ids, s.id).toHaveLength(6);
      expect(new Set(ids).size, s.id).toBe(6);
      for (const cid of ids) {
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c?.baseStats, `${s.id}:${cid}`).toBeTruthy();
        expect(c?.realmDepth, `${s.id}:${cid}`).not.toBeNull();
        expect(c!.realmDepth!, `${s.id}:${cid}`).toBeLessThanOrEqual(s.realmDepth!);
        expect(c!.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
      }
      packsByRealm.set(s.realm!, (packsByRealm.get(s.realm!) ?? 0) + 1);
    }
    expect(packsByRealm.size).toBe(30);
    for (const r of realmNames) {
      const n = packsByRealm.get(r) ?? 0;
      expect(n, r).toBeGreaterThanOrEqual(3);
      expect(n, r).toBeLessThanOrEqual(4);
    }
  });

  it('buildIndexes exposes every scenario by id', () => {
    const indexes = buildIndexes(data);
    expect(indexes.scenarioById.size).toBe(list.length);
    for (const s of list) expect(indexes.scenarioById.get(s.id)).toBe(s);
  });
});

// ===========================================================================
// Shared builds library (owner-approved public records only)
// ===========================================================================
describe('shared builds library', () => {
  const RECORD_KEYS = new Set([
    'id', 'slug', 'submissionId', 'name', 'buildName', 'specId', 'specName', 'anySpec', 'stage',
    'stageLabel', 'rd', 'experimental', 'tags', 'author', 'credit', 'description', 'whenToUse',
    'mandatory', 'gate', 'weakness', 'setup', 'anointNotes', 'relicNotes', 'contentWarnings',
    'license', 'reviewer', 'reviewerNote', 'reviewedAt', 'approvedAt', 'publishedRevision',
    'sourceUrl', 'plannerUrl', 'provenanceNote', 'build', 'extras',
  ]);
  const STRATEGY_KEYS = ['whenToUse', 'mandatory', 'gate', 'weakness', 'setup', 'anointNotes', 'relicNotes'] as const;
  const TAGS = new Set([
    'beginner-friendly', 'budget', 'no-relics', 'endgame', 'boss-killer', 'speed-farm',
    'auto-battler', 'tanky', 'glass-cannon', 'combo', 'low-apm', 'high-apm', 'realm-push',
    'experimental', 'thematic',
  ]);
  const TEXT_SAFETY = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|<\s*\/?\s*[a-zA-Z!?][^>]*>|(?:javascript|vbscript)\s*:|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

  it('starts empty with the approved-build shard schema and matching meta ledger', () => {
    expect(Object.keys(sharedBuilds).sort()).toEqual(['builds', 'meta']);
    expect(Object.keys(sharedBuilds.meta).sort()).toEqual(['count', 'generatedAt', 'note', 'reviewPolicy', 'schemaVersion']);
    expect(sharedBuilds.meta.schemaVersion).toBe(1);
    expect(sharedBuilds.meta.reviewPolicy).toBe('owner-approved-shared-builds');
    expect(sharedBuilds.meta.note.trim().length).toBeGreaterThan(0);
    expect(sharedBuilds.meta.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(sharedBuilds.builds).toEqual([]);
    expect(sharedBuilds.meta.count).toBe(0);
    expect(sharedBuilds.builds.length).toBe(meta.counts.sharedBuilds);
    expect(meta.counts.sharedBuilds).toBe(0);
    expect(meta.snapshotNotes.sharedBuilds).toBeTruthy();
    expect(meta.gaps.some((g) => g.startsWith('Shared builds: '))).toBe(true);

    // No legacy community-build keys, data files or gaps remain in the ledger.
    expect('communityBuilds' in meta.counts).toBe(false);
    expect('communityBuilds' in meta.snapshotNotes).toBe(false);
    expect(meta.gaps.some((g) => /community build library|planner share links used for the community/i.test(g))).toBe(false);
    const root = new URL('../../', import.meta.url);
    expect(fs.existsSync(new URL('public/data/communityBuilds.json', root))).toBe(false);
    expect(fs.existsSync(new URL('data/community', root))).toBe(false);
  });

  it('only contains approved public record shapes with unique ids/slugs', () => {
    const ids = new Set<string>();
    const slugs = new Set<string>();
    const allowedStages = new Set(['story', 'post-story', 'gotg', 'guilds', 'unknown']);
    const forbidden = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
    const legacy = /originCommunityId|communityBuilds|build_community_library|data\/community|community:/;
    expect(JSON.stringify(sharedBuilds)).not.toMatch(forbidden);
    expect(JSON.stringify(sharedBuilds)).not.toMatch(legacy);
    expect(JSON.stringify(sharedBuilds)).not.toMatch(TEXT_SAFETY);
    for (const b of sharedBuilds.builds) {
      expect(Object.keys(b).filter((k) => !RECORD_KEYS.has(k)), b.id).toEqual([]);
      expect(ids.has(b.id), b.id).toBe(false);
      expect(slugs.has(b.slug), b.slug).toBe(false);
      ids.add(b.id);
      slugs.add(b.slug);
      expect(b.id).toBe(`shared:${b.slug}`);
      expect(b.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(b.slug.length).toBeLessThanOrEqual(80);
      expect(b.name.trim().length, b.id).toBeGreaterThanOrEqual(3);
      expect(b.name.length, b.id).toBeLessThanOrEqual(70);
      expect(b.description.trim().length, b.id).toBeGreaterThanOrEqual(20);
      expect(b.description.length, b.id).toBeLessThanOrEqual(160);
      expect(b.author.trim().length, b.id).toBeGreaterThanOrEqual(2);
      expect(b.author.length, b.id).toBeLessThanOrEqual(60);
      expect(b.credit).toBe(b.author);
      expect(b.license).toBe('cc-by-4.0');
      expect(b.reviewer.trim().length, b.id).toBeGreaterThanOrEqual(1);
      expect(b.reviewer.length, b.id).toBeLessThanOrEqual(60);
      expect(b.provenanceNote.length, b.id).toBeLessThanOrEqual(500);
      expect(b.tags.length, b.id).toBeLessThanOrEqual(4);
      expect(new Set(b.tags).size, b.id).toBe(b.tags.length);
      for (const tag of b.tags) expect(TAGS.has(tag), `${b.id}: tag ${tag}`).toBe(true);
      if ('reviewerNote' in b) expect(b.reviewerNote!.length, b.id).toBeLessThanOrEqual(1000);
      if ('submissionId' in b && b.submissionId != null) expect(b.submissionId.length, b.id).toBeLessThanOrEqual(120);
      if ('contentWarnings' in b) {
        expect(b.contentWarnings!.length, b.id).toBeGreaterThanOrEqual(1);
        expect(b.contentWarnings!.length, b.id).toBeLessThanOrEqual(10);
        for (const w of b.contentWarnings!) expect(w.length, b.id).toBeLessThanOrEqual(200);
      }
      expect(b.publishedRevision).toBeGreaterThanOrEqual(1);
      expect(Number.isNaN(Date.parse(b.reviewedAt)), b.id).toBe(false);
      expect(Number.isNaN(Date.parse(b.approvedAt)), b.id).toBe(false);
      expect(Date.parse(b.approvedAt), b.id).toBeGreaterThanOrEqual(Date.parse(b.reviewedAt));
      expect(b.provenanceNote.trim().length).toBeGreaterThan(0);
      expect(allowedStages.has(b.stage), b.id).toBe(true);
      expect(b.anySpec, b.id).toBe(b.specId === null);
      expect(b.buildName, b.id).toBe(`${b.specName ?? 'Any spec'} — ${b.name}`);
      expect(b.build.id, b.id).toBe(`shared-${b.slug}`);
      expect(b.build.name, b.id).toBe(b.buildName);
      expect(b.build.dataVersion, b.id).toBe(meta.snapshot);
      expect(b.build.party, b.id).toHaveLength(6);
      expect(b.build.notes, b.id).toMatch(/Approved shared build/);
      expect(b.build.notes, b.id).toMatch(/Reviewed & approved by/);
      expect(b.build.notes.length, b.id).toBeLessThanOrEqual(2000);
      for (const [i, slot] of b.build.party.entries()) {
        expect(slot.id, b.id).toBe(`ssl-${b.slug}-${i + 1}`);
        expect(typeof slot.creatureId, `${b.id} slot ${i + 1}`).toBe('string');
        expect(slot.notes.length, `${b.id} slot ${i + 1}`).toBeLessThanOrEqual(500);
        expect(slot.nether.note.length, `${b.id} slot ${i + 1}`).toBeLessThanOrEqual(500);
      }
      for (const [i, relic] of b.build.relics.entries()) expect(relic.id, b.id).toBe(`srl-${b.slug}-${i + 1}`);
      for (const key of STRATEGY_KEYS) {
        if (key in b) {
          expect(typeof b[key], `${b.id}:${key}`).toBe('string');
          expect(b[key]!.length, `${b.id}:${key}`).toBeLessThanOrEqual(4000);
          if (key === 'setup') expect(b[key]!.length, `${b.id}:setup`).toBeGreaterThanOrEqual(80);
        }
      }
      if (b.sourceUrl) expect(b.sourceUrl, b.id).toMatch(/^https:\/\//);
      if (b.plannerUrl) expect(b.plannerUrl, b.id).toMatch(/^https:\/\/berated-bert\.github\.io\/siralim-planner\//);
      const e = b.extras;
      expect(e.creatureCount, b.id).toBe(6);
      expect(e.fusionCount, b.id).toBe(b.build.party.filter((s) => s.fusionId).length);
      expect(e.anointmentCount, b.id).toBe(b.build.anointments.length);
      expect(e.relicCount, b.id).toBe(b.build.relics.filter((r) => r.relicId).length);
      expect(e.netherTraitCount, b.id).toBe(b.build.party.reduce((n, s) => n + s.nether.traitIds.filter(Boolean).length, 0));
      expect(e.artifactTraitCount, b.id).toBe(b.build.party.filter((s) => s.artifactTraitId).length);
      expect(Array.isArray(e.missing), b.id).toBe(true);
    }
  });

  it('buildIndexes exposes every shared build by id', () => {
    const indexes = buildIndexes(data);
    expect(indexes.sharedBuildById?.size).toBe(sharedBuilds.builds.length);
    for (const b of sharedBuilds.builds) expect(indexes.sharedBuildById?.get(b.id)).toBe(b);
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
      meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios,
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
    const netherNotes = rules.netherStoneRules.notes.join(' ');
    expect(netherNotes).toContain('Trait and spell rarity costs are estimates, not guarantees.');
    expect(netherNotes).not.toMatch(/community/i);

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
    expect(meta.sourceRegistry.find((s) => s.id === 'wiki')?.kind).toBe('wiki');
    expect(rules.sourceRegistry.find((s) => s.id === 'wiki')?.kind).toBe('wiki');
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
    // No shard mentions the removed community data providers (approved shared builds live in sharedBuilds).
    const forbidden = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
    const shards = {
      meta: { counts: meta.counts, coverage: meta.coverage, gaps: meta.gaps, snapshotNotes: meta.snapshotNotes, sourceRegistry: meta.sourceRegistry },
      creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios,
    };
    for (const [name, shard] of Object.entries(shards)) {
      const match = JSON.stringify(shard).match(forbidden);
      expect(match?.[0] ?? null, name).toBeNull();
    }
  });
});
