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

  it('core collection sizes are populated and stay consistent with meta counts', () => {
    for (const [name, list] of ENTITY_LISTS) {
      expect(list.length, name).toBeGreaterThan(0);
      expect(meta.counts[name], name).toBe(list.length);
    }
    expect(meta.counts.spellsNew2_0).toBe(spells.filter((s) => s.isNew2_0).length);
  });

  it('coverage numbers in meta.coverage match the actual acquisition claims', () => {
    const rawMeta = meta as any;
    const coverageKeys = Object.keys(rawMeta.coverage).sort();
    expect(coverageKeys).toEqual([...ENTITY_LISTS.map(([name]) => name), 'scenarios'].sort());
    const bucketFor = (claims: SourceClaim[], usageKinds: Set<string>): string => {
      const evidences = new Set<string>();
      for (const c of claims) {
        if (usageKinds.has(c.kind)) continue;
        if (c.confidence === 'unknown') continue;
        if (!c.evidence || c.evidence === 'none') continue;
        evidences.add(c.evidence);
      }
      if (evidences.has('game-files') && evidences.has('wiki')) return 'gameAndWiki';
      if (evidences.has('game-files')) return 'gameOnly';
      if (evidences.has('wiki')) return 'wikiOnly';
      return 'unknownOnly';
    };
    for (const [name, list] of ENTITY_LISTS) {
      let total = 0;
      let sourced = 0;
      let unknownOnly = 0;
      const bySource = { gameOnly: 0, wikiOnly: 0, gameAndWiki: 0, unknownOnly: 0 };
      // Usage claims are not sources: materials use traitSlot; traits use fusion/traitSlot/nether.
      const usageKinds = name === 'materials'
        ? new Set(['traitSlot'])
        : name === 'traits'
          ? new Set(['fusion', 'traitSlot', 'nether'])
          : new Set<string>();
      for (const entity of list) {
        total += 1;
        const bucket = bucketFor(claimsOf(entity), usageKinds) as keyof typeof bySource;
        bySource[bucket] += 1;
        if (bucket === 'unknownOnly') unknownOnly += 1;
        else sourced += 1;
      }
      const expected: Record<string, unknown> = { total, sourced, unknownOnly, bySource };
      if (name === 'creatures') {
        expected.withStats = creatures.filter((c) => c.hasStats || !!c.baseStats).length;
      }
      expect(rawMeta.coverage[name], name).toEqual(expected);
      expect(Object.values(bySource).reduce((a, b) => a + b, 0), name).toBe(total);
    }
    // Derived coverage totals should add up to the shard sizes.
    expect(rawMeta.coverage.spells.total).toBe(spells.length);
    expect(rawMeta.coverage.creatures.total).toBe(creatures.length);
    expect(rawMeta.coverage.creatures.withStats).toBe(creatures.filter((c) => c.hasStats || !!c.baseStats).length);
    const scenarioSourced = scenarios.scenarios.filter((s) =>
      (s.provenance ?? []).some((c) => c.confidence !== 'unknown' && c.evidence !== 'none' && c.evidence.trim().length > 0),
    ).length;
    const scenarioBySource = { gameOnly: 0, wikiOnly: 0, gameAndWiki: 0, unknownOnly: 0 };
    for (const s of scenarios.scenarios) {
      const ev = new Set((s.provenance ?? [])
        .filter((c) => c.confidence !== 'unknown' && !!c.evidence && c.evidence !== 'none')
        .map((c) => c.evidence));
      if (ev.has('game-files') && ev.has('wiki')) scenarioBySource.gameAndWiki += 1;
      else if (ev.has('game-files')) scenarioBySource.gameOnly += 1;
      else if (ev.has('wiki')) scenarioBySource.wikiOnly += 1;
      else scenarioBySource.unknownOnly += 1;
    }
    expect(rawMeta.coverage.scenarios).toEqual({
      total: scenarios.scenarios.length,
      sourced: scenarioSourced,
      unknownOnly: scenarios.scenarios.length - scenarioSourced,
      bySource: scenarioBySource,
      readiness: {
        dataBacked: scenarios.scenarios.filter((s) => s.statsPolicy === 'data-backed').length,
        proxy: scenarios.scenarios.filter((s) => s.statsPolicy === 'proxy').length,
        profileOnly: scenarios.scenarios.filter((s) => s.statsPolicy === 'profile-only').length,
      },
    });
    // 400 trait materials were resolved from the wiki; 17 undocumented Backer materials stay Unknown.
    expect(rawMeta.coverage.materials).toMatchObject({ total: materials.length, sourced: materials.length - 17, unknownOnly: 17 });
    expect(rawMeta.coverage.traits).toMatchObject({ total: traits.length, sourced: traits.length - 17, unknownOnly: 17 });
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

  it('every spec owns at least one perk and every formerly unassigned perk is mapped', () => {
    expect(specs.length).toBe(meta.counts.specs);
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

  it('three specializations declare their guaranteed unique party creature', () => {
    const creatureById = new Map(creatures.map((c) => [c.id, c]));
    const expected: Array<[string, string, string]> = [
      ['spec:animator', 'creature:animatus', 'Animatus'],
      ['spec:grovetender', 'creature:herbling', 'Herbling'],
      ['spec:mermaid', 'creature:benthic-guardian', 'Benthic Guardian'],
    ];
    const withSignature = specs.filter((s) => s.signatureCreatureId);
    expect(withSignature.map((s) => s.id).sort()).toEqual(expected.map(([id]) => id).sort());
    for (const [specId, creatureId, creatureName] of expected) {
      const spec = specs.find((s) => s.id === specId);
      expect(spec?.signatureCreatureId, specId).toBe(creatureId);
      expect(creatureById.get(creatureId)?.name, creatureId).toBe(creatureName);
    }
    // Every signature creature id resolves to a real creature and is unique to one spec.
    const ids = withSignature.map((s) => s.signatureCreatureId!);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => creatureById.has(id))).toBe(true);
    // Engineer's Minibot is a battle minion, not a guaranteed party creature.
    expect(specs.find((s) => s.id === 'spec:engineer')?.signatureCreatureId).toBeUndefined();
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

  it('resolves the Artifact 4th Stat Slot as innate stat + 3 socketed slots', () => {
    const ar = rules.artifactRules as any;
    expect(ar.innateStatSlot).toBe(1);
    expect(ar.statSlotsSocketable).toBe(3);
    expect(ar.statSlotsTotal).toBe(4);
    expect(ar.statSlotsDocumented).toBe(3);
    expect(ar.statSlotExplanation).toBe("Innate artifact stat + 3 socketed Stat Slots (tiers 3, 10, 35); Codex's 4 includes the innate stat.");
    expect(ar.statSlotDiscrepancy).toMatch(/Resolved/);
    expect(ar.statSlotDiscrepancy.toLowerCase()).not.toContain('unresolved');
    expect(rules.artifactSlots.filter((s) => s.type === 'stat').map((s) => s.tier).sort((a, b) => a - b)).toEqual([3, 10, 35]);
    expect(meta.gaps.join(' ')).not.toContain('Artifact fourth Stat Slot');
  });

  it('God Shop claims cover 205/207 regular creature materials on both materials and traits', () => {
    const shopClaims = (x: EntityWithClaims) => claimsOf(x).filter((c) => c.kind === 'godShop');
    const matsWith = materials.filter((m) => shopClaims(m).length > 0);
    const traitsWith = traits.filter((t) => shopClaims(t).length > 0);
    expect(matsWith).toHaveLength(205);
    expect(traitsWith).toHaveLength(205);
    const claims = matsWith.flatMap((m) => shopClaims(m));
    expect(claims).toHaveLength(205);
    for (const c of claims) {
      expect(c.label).toMatch(/^.+ God Shop$/);
      const god = c.label!.slice(0, -' God Shop'.length);
      expect(c.location, c.label).toBe(c.label);
      expect(c.cost, c.label).toMatch(/^Favor Rank \d+ · 10 Emblems$/);
      const rank = /^Favor Rank (\d+)/.exec(c.cost!)![1];
      expect(c.prerequisites, c.label).toBe(`Reach Favor Rank ${rank} with ${god}`);
      expect(c.evidence, c.label).toBe('wiki');
      expect(c.evidenceUrl, c.label).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\//);
      expect(c.evidenceUrl, c.label).not.toContain('Spell_Gems');
      expect(c.detail, c.label).toContain(`Favor Rank ${rank}`);
    }
    const byMat = new Map(materials.map((m) => [m.name, m]));
    const byTrait = new Map(traits.map((t) => [t.materialId, t]));
    const observer = byMat.get('Observer Wind')!;
    const observerClaim = shopClaims(observer)[0];
    expect(observerClaim).toMatchObject({
      label: 'Aeolian God Shop', location: 'Aeolian God Shop', cost: 'Favor Rank 3 · 10 Emblems',
      prerequisites: 'Reach Favor Rank 3 with Aeolian', evidence: 'wiki',
      evidenceUrl: 'https://siralimultimate.wiki.gg/wiki/Aeolian',
    });
    expect(shopClaims(byTrait.get(observer.id)!).some((c) => c.label === 'Aeolian God Shop')).toBe(true);
    // Legacy wiki item aliases preserve the raw legacy label in detail.
    const aliases: Array<[string, string]> = [
      ['Baleful Tusk', 'Accursed Tusk'], ['Bladed Tusk', 'Barbed Tusk'], ['Gold Tusk', 'Dire Tusk'],
      ['Runic Tusk', 'Mystic Tusk'], ['Corroded Tusk', 'Oozing Tusk'], ['Armored Tusk', 'Plated Tusk'],
      ['Merciful Stardust', 'Judge Stardust'], ['Demolisher Stardust', 'Desecrator Stardust'],
      ['Dimensional Stardust', 'Agnostic Stardust'], ['Errant Stardust', 'Heathen Stardust'],
    ];
    for (const [name, legacy] of aliases) {
      const claim = shopClaims(byMat.get(name)!)[0];
      expect(claim?.detail, name).toContain(legacy);
      expect(claim?.detail, name).toContain(name);
    }
    // Impedance display-name fix and Cerebral Wind resolution.
    expect(byMat.has('Impedance')).toBe(false);
    expect(byMat.get('Cerebral Wind')?.id).toBe('material:impedance');
    expect(creatures.find((c) => c.name === 'Cerebral Vortex')?.materialId).toBe('material:impedance');
    expect(shopClaims(byMat.get('Cerebral Wind')!)[0]).toMatchObject({
      label: 'Aeolian God Shop', cost: 'Favor Rank 10 · 10 Emblems',
      evidenceUrl: 'https://siralimultimate.wiki.gg/wiki/Aeolian',
    });
    expect(shopClaims(byMat.get('Cerebral Wind')!)[0].detail).toContain('L_MAT_CEREBRALWIND');
    // JP progression fills and unresolved Azural ranks.
    expect(claims.filter((c) => (c.detail ?? '').includes('JP Wiki progression research'))).toHaveLength(14);
    expect(claims.filter((c) => c.label === 'Azural God Shop')).toHaveLength(8);
    for (const name of ['Death Axe', 'War Axe']) {
      const m = byMat.get(name)!;
      expect(shopClaims(m), name).toEqual([]);
      expect(m.acquisition.some((c) => c.kind === 'mission'), name).toBe(true);
    }
    // Traits with God Shop claims are the linked trait records.
    expect(byTrait.get('material:impedance')?.acquisition.some((c) => c.kind === 'godShop' && c.label === 'Aeolian God Shop')).toBe(true);
  });

  it('Spell Gem property jewels unlock at Favor Rank 4 across 21 unique jewel/god pairs', () => {
    expect(gemProps).toHaveLength(28);
    expect(new Set(gemProps.map((g) => `${g.materialName}|${g.god}`)).size).toBe(21);
    for (const g of gemProps) {
      expect((g as any).favorRank, g.id).toBe(4);
      const gm = g.acquisition.find((c) => c.kind === 'gemMaterial')!;
      expect(gm.location, g.id).toBe(`${g.god} God Shop`);
      expect(gm.cost, g.id).toBe('Favor Rank 4 · 1 Emblem in 2.0');
      expect(gm.prerequisites, g.id).toBe(`Reach Favor Rank 4 with ${g.god}`);
      expect(gm.evidenceUrl, g.id).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\//);
      expect(gm.evidenceUrl, g.id).not.toContain('Spell_Gems');
      expect(gm.detail, g.id).toMatch(/Favor Rank 4.*1 Emblem/);
      expect(g.acquisition.some((c) => c.evidenceUrl?.endsWith('/Spell_Gems')), g.id).toBe(true);
    }
  });

  it('reference realm metadata and installed 2.0 realm properties are populated', () => {
    const realms = (reference as any).realms as any[];
    expect(realms).toHaveLength(30);
    for (const r of realms) {
      expect(r.god, r.name).toBeTruthy();
      expect(Array.isArray(r.roamingRaces) && r.roamingRaces.length > 0, r.name).toBe(true);
      expect(Array.isArray(r.objectEncounters), r.name).toBe(true);
      expect(r.sourceUrl, r.name).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\//);
    }
    expect(realms.find((r) => r.name === 'Torture Chamber')?.roamingRaces).toContain('Underdweller');
    expect(realms.find((r) => r.name === "Gambler's Hive")?.objectEncounters).toEqual([{ race: 'Luckmantria', object: 'House of Cards' }]);
    expect((reference as any).realmsNote).toMatch(/Roaming races/);
    const aeolianEntry = reference.godsAndRealms.find((g) => g.god === 'Aeolian') as any;
    expect(aeolianEntry.roamingRaces).toContain('Bard');
    expect(Array.isArray(aeolianEntry.objectEncounters)).toBe(true);
    const props = (reference as any).realmProperties as any[];
    expect(props).toHaveLength(67);
    expect(new Set(props.map((p) => p.tag)).size).toBe(64);
    expect(props.filter((p) => String(p.tag).startsWith('realmprop_'))).toHaveLength(63);
    expect(props.filter((p) => p.tag === 'property_realm')).toHaveLength(4);
    for (const p of props) {
      expect(['Enemy', 'Player', 'Realm'], p.name).toContain(p.target);
      expect(typeof p.hidden, p.name).toBe('boolean');
      expect(p.name.trim().length, p.tag).toBeGreaterThan(0);
      expect(p.text.trim().length, p.tag).toBeGreaterThan(0);
    }
    expect(props.find((p) => p.tag === 'realmprop_e_alwayscrit')).toMatchObject({ target: 'Enemy', name: 'Always Critical Damage', hidden: true });
    expect(props.find((p) => p.tag === 'property_realm' && p.name === 'Dumpling Party!')).toBeTruthy();
    expect((reference as any).realmPropertiesNote).toContain('Installed 2.0 UI');
  });

  it('meta gaps remove resolved items and keep honest residual gaps', () => {
    const gaps = meta.gaps.join('\n');
    for (const removed of [
      'Artifact fourth Stat Slot',
      'Trait materials sold in God Shops are no longer',
      'Spell Gem property Favor tiers are not listed',
      'Shared builds:',
      'Card-set collection counts use the wiki',
    ]) {
      expect(gaps, removed).not.toContain(removed);
    }
    expect(gaps).toMatch(/17 Backer-family trait materials/);
    expect(gaps).toMatch(/40 creatures have no trait material/);
    expect(gaps).toMatch(/11 creatures have no Realm Depth documented/);
    expect(gaps).toMatch(/God Shops: 2 of the 207 regular god-shop creature materials \(Death Axe and War Axe, Azural\)/);
    expect(gaps).toMatch(/Story bosses, Nether Bosses and False Gods have no documented base stats/);
    expect(gaps).toMatch(/Gate of the Gods has no separately published Gate-god stat block/);
    expect(gaps).toMatch(/65% global indirect damage reduction are attached\/applied in simulation/);
    expect(gaps).toMatch(/Realm representative packs and family stacks are deterministic roster-derived samples/);
    expect(gaps).toMatch(/Simulator: Story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/);
    expect(gaps).not.toMatch(/not yet consumed|not yet simulated/);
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
    const expectedCounts = {
      total: list.length,
      realm: byCat('realm').length,
      story: byCat('story').length,
      nether: byCat('nether').length,
      gate: byCat('gate').length,
      master: byCat('master').length,
      falsegod: byCat('falsegod').length,
    };
    expect(expectedCounts.total).toBeGreaterThan(0);
    expect(scenarios.meta.counts).toEqual(expectedCounts);
    for (const cat of ['realm', 'story', 'nether', 'gate', 'master', 'falsegod'] as const) {
      expect(byCat(cat).length, cat).toBe(scenarios.meta.counts[cat]);
    }
    expect(meta.counts.scenarios).toBe(expectedCounts.total);
    expect(meta.coverage.scenarios.total).toBe(expectedCounts.total);
    expect(meta.snapshotNotes.scenarios).toBeTruthy();
    expect(meta.gaps.some((g) => g.startsWith('Scenarios:'))).toBe(true);
    expect(scenarios.notes && scenarios.notes.length).toBeGreaterThan(0);
  });

  it('has unique ids, valid contract fields, resolved enemy references and well-formed provenance', () => {
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
    const categories = new Set(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    const confidences = new Set(['verified', 'template', 'profile', 'derived', 'proxy']);
    const policies = new Set(['data-backed', 'mixed', 'proxy', 'profile-only']);
    const evidenceSet = new Set(['game-files', 'wiki', 'derived']);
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
            expect(e.label, s.id).toBe('Gate god — Avatar-backed template');
            expect(e.isBoss, s.id).toBe(true);
            expect(e.proxyClass, s.id).toMatch(/^(Chaos|Death|Life|Nature|Sorcery)$/);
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
    expect(story.map((s) => s.realmDepth).sort((a, b) => a! - b!)).toContain(63);
    const storyById = new Map(story.map((s) => [s.id, s]));
    expect(storyById.get('story:meraxis-trial')?.realmDepth).toBe(18);
    expect(storyById.get('story:caliban-final')?.realmDepth).toBe(63);
    expect(storyById.get('story:caliban-final')?.tags).toContain('rd:63');
    expect(storyById.get('story:caliban-final')?.provenance?.some((c) => c.kind === 'achievement-realm-depth' && c.evidence === 'game-files')).toBe(true);
    expect(storyById.get('story:vitja-gemlings')?.name).toMatch(/Vitja/);
    const storyMechanics: Record<string, RegExp> = {
      'story:kiichi': /bleeding/i,
      'story:loid': /scorned[\s\S]*silenced/i,
      'story:meraxis-trial': /six aspect/i,
      'story:qila': /barrier[\s\S]*life/i,
      'story:vitja-gemlings': /gemling[\s\S]*immune[\s\S]*cast/i,
      'story:tartarith': /tenebris[\s\S]*indirect/i,
      'story:caliban-final': /phase 1[\s\S]*phase 2[\s\S]*revive[\s\S]*charges/i,
    };
    for (const [sid, pattern] of Object.entries(storyMechanics)) {
      const mech = (storyById.get(sid) as any)?.mechanics;
      expect(Array.isArray(mech), sid).toBe(true);
      expect(mech.length, sid).toBeGreaterThan(0);
      expect(mech.join(' '), sid).toMatch(pattern);
      expect(storyById.get(sid)?.provenance?.some((c) => c.kind === 'jp-wiki-mechanics' && c.sourceUrl?.includes('wikiwiki.jp')), sid).toBe(true);
    }

    const netherAll = byCat('nether');
    expect(netherAll).toHaveLength(210);
    const netherProxies = netherAll.filter((s) => s.proxy === true);
    expect(netherProxies).toHaveLength(105);
    for (const s of netherProxies) {
      expect(s.statsPolicy, s.id).toBe('proxy');
      expect(s.confidence, s.id).toBe('proxy');
      expect(s.waves, s.id).toHaveLength(1);
      expect(s.waves[0].enemies, s.id).toHaveLength(6);
      expect(s.sourceProfileId, s.id).toMatch(/^nether:.*:t[123]$/);
    }
    const nether = netherAll.filter((s) => !s.proxy);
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
    // Nether Bosses record class/race for all 35, three trait tiers, 3 materials, strategy and fixed-team notes.
    const expectedCr: Record<string, [string, string]> = {
      kiichi: ['Nature', 'Eft'], 'blacksmith-ianne': ['Sorcery', 'Smith'], 'ceaseless-gladiator': ['Death', 'Pit Worm'],
      myrtle: ['Sorcery', 'Cruncher'], nerlyx: ['Life', 'Ophan'], 'king-andrick': ['Death', 'Lich'],
      loid: ['Chaos', 'Maniac'], zenpang: ['Nature', 'Pilwiz'], phobos: ['Sorcery', 'Masochist'],
      giran: ['Death', 'Ossein'], chroma: ['Life', 'Paragon'], flubris: ['Sorcery', 'Slime'],
      vlora: ['Death', 'Banshee'], sarea: ['Sorcery', 'Occultist'], shackler: ['Death', 'Shade'],
      furness: ['Nature', 'Wolpertinger'], 'aspect-of-meraxis': ['Nature', 'Aspect'], vext: ['Sorcery', 'Yeti'],
      xyrxzys: ['Sorcery', 'Soulflayer'], katarina: ['Life', 'Siren'], medierra: ['Sorcery', 'Watcher'],
      spoonor: ['Chaos', 'Toxdweller'], deathwalker: ['Death', 'Forsaken'], qila: ['Life', 'Unicorn'],
      'scylla-charybdis': ['Death / Chaos', 'Revenant / Apocalypse'], vitja: ['Sorcery', 'Carbuncle'],
      'imp-impington': ['Nature', 'Imp'], 'judgment-and-mercy': ['Life', 'Angel'], etta: ['Nature', 'Dryad'],
      tellur: ['Sorcery', 'Dragon'], noetherian: ['Life', 'Demigod'], ramses: ['Life', 'Sphinx'],
      kraynaks: ['Chaos', 'Mimic'], cyhra: ['Life', 'Vulpes'], 'inner-darkness': ['Death', 'Shadow'],
    };
    for (const s of nether) {
      const key = /^nether:([a-z0-9-]+):t/.exec(s.id)![1];
      expect([(s as any).klass, (s as any).race], s.id).toEqual(expectedCr[key]);
      expect((s as any).traitTiers, s.id).toHaveLength(3);
      expect((s as any).traitMaterials, s.id).toHaveLength(3);
      expect((s as any).tierMaterial?.tier, s.id).toBe(s.tier);
      expect((s as any).strategy.length, s.id).toBeGreaterThan(20);
      expect(s.provenance?.some((c) => c.kind === 'jp-wiki-nether-boss' && c.sourceUrl?.includes('wikiwiki.jp')), s.id).toBe(true);
    }
    const netherById = new Map(nether.map((s) => [s.id, s as any]));
    expect(netherById.get('nether:phobos:t1')?.mechanics.join(' ')).toMatch(/all six enemies are Phobos/i);
    expect(netherById.get('nether:flubris:t3')?.mechanics.join(' ')).toMatch(/all six enemies are Flubris/i);
    expect(netherById.get('nether:vitja:t1')?.mechanics.join(' ')).toMatch(/Gemling.*immune to damage while any Gemling.*5 random spells/i);
    expect(netherById.get('nether:vitja:t2')?.mechanics.join(' ')).toMatch(/5 powerful spells/i);
    expect(netherById.get('nether:vitja:t3')?.mechanics.join(' ')).toMatch(/10 powerful spells/i);
    expect(netherById.get('nether:aspect-of-meraxis:t1')?.mechanics.join(' ')).toMatch(/six Aspect-race enemies/i);
    expect(netherById.get('nether:scylla-charybdis:t1')?.mechanics.join(' ')).toMatch(/two named bosses/i);
    expect(netherById.get('nether:judgment-and-mercy:t1')?.members).toHaveLength(2);
    expect(netherById.get('nether:kraynaks:t3')?.mechanics.join(' ')).toMatch(/all six enemies are Kraynaks/i);

    const falsegodsAll = byCat('falsegod');
    expect(falsegodsAll).toHaveLength(20);
    const falsegodProxies = falsegodsAll.filter((s) => s.proxy === true);
    expect(falsegodProxies).toHaveLength(10);
    for (const s of falsegodProxies) {
      expect(s.statsPolicy, s.id).toBe('proxy');
      expect(s.confidence, s.id).toBe('proxy');
      expect(s.waves, s.id).toHaveLength(1);
      expect(s.waves[0].enemies, s.id).toHaveLength(6);
      expect(s.sourceProfileId, s.id).toMatch(/^falsegod:/);
    }
    const falsegods = falsegodsAll.filter((s) => !s.proxy);
    expect(falsegods).toHaveLength(10);
    expect(new Set(falsegods.map((s) => s.name))).toEqual(new Set(reference.falseGods.map((f) => f.name)));
    for (const s of falsegods) {
      expect(s.confidence, s.id).toBe('profile');
      expect(s.statsPolicy, s.id).toBe('profile-only');
      expect(s.waves, s.id).toEqual([]);
      expect(s.notes?.toLowerCase(), s.id).toContain('six-part');
      expect(s.unmodeled?.some((u) => /six documented body parts/i.test(u)), s.id).toBe(true);
      const fg = s as any;
      expect(fg.parts, s.id).toHaveLength(6);
      expect(fg.bodyPartCount, s.id).toBe(6);
      for (const part of fg.parts) {
        expect(part.name.trim().length, s.id).toBeGreaterThan(0);
        expect(part.behavior.trim().length, s.id).toBeGreaterThan(0);
      }
      expect(Array.isArray(fg.mechanics) && fg.mechanics.length > 0, s.id).toBe(true);
      expect(fg.strategy.trim().length, s.id).toBeGreaterThan(10);
      expect(s.provenance?.some((c) => c.kind === 'wiki-falsegod-page' && c.sourceUrl?.includes('siralimultimate.wiki.gg/wiki/')), s.id).toBe(true);
      const all = `${s.notes} ${(fg.mechanics ?? []).join(' ')} ${(s.unmodeled ?? []).join(' ')}`.toLowerCase();
      expect(all, s.id).not.toContain('torso can revive up to two times');
      expect(all, s.id).not.toContain('torso only takes damage after the other parts are destroyed');
    }
    const fgByName = new Map(falsegods.map((s) => [s.name, s as any]));
    expect(fgByName.get('Caliban the Unredeemed')?.mechanics.join(' ')).toMatch(/Heart \(torso\).*revives twice/i);
    expect(fgByName.get('Jotun')?.mechanics.join(' ')).toMatch(/immune to damage/i);
    expect(fgByName.get('Jotun')?.mechanics.join(' ')).toMatch(/Timewalk/i);
    expect(fgByName.get('Loid Prime')?.mechanics.join(' ')).toMatch(/Head heals and resurrects Loid's body parts/i);
    expect(fgByName.get('Nebodar')?.mechanics.join(' ')).toMatch(/Burning/i);
    expect(fgByName.get('Saint Althea')?.mechanics.join(' ')).toMatch(/Blighted/i);
    expect(fgByName.get('The Ancestor')?.mechanics.join(' ')).toMatch(/Defending/i);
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
    // Canonical master personal names come from the installed 2.0 masters strings; wiki author kept as secondary credit.
    const canonicalMasters: Record<string, [string, string | undefined]> = {
      'master:asura': ['Apok', 'Jin'],
      'master:construct': ['Monos', 'Construct Master, Monos'],
      'master:devil': ['Ashton', 'Aston'],
      'master:diabolic-horde': ['Woovie', 'Darrius'],
      'master:djinn': ['Connor', 'Gowsin'],
      'master:familiar': ['Bayaz', undefined],
      'master:ghoul': ['Glokta', undefined],
      'master:golem': ['Orvus, Best Golemancer', 'Labonte'],
      'master:leper': ['Big Ed', 'Bid Ed'],
      'master:shapeshifter': ['Rensole', 'Daemn'],
      'master:voidlord': ['Shuulmoth', 'Harro'],
      'master:wight': ['Jawack', 'Shad'],
    };
    for (const [mid, [canon, wiki]] of Object.entries(canonicalMasters)) {
      const m = masters.find((x) => x.id === mid) as any;
      expect(m?.masterName, mid).toBe(canon);
      expect(m?.wikiAuthor, mid).toBe(wiki);
      expect(m?.description, mid).toContain(canon);
      expect(JSON.stringify(m), mid).not.toContain('<!--');
      if (wiki) expect(m?.wikiAuthor, mid).toBe(wiki);
    }
    expect(masters.find((m) => m.id === 'master:asura')).toMatchObject({ masteryTraitId: 'trait:master-of-asuras', masteryTraitName: 'Master of Asuras' });
    expect(masters.find((m) => m.id === 'master:abomination')).toMatchObject({ masteryTraitName: 'Master of Abominations' });
    const traitIdSet = new Set(traits.map((t) => t.id));
    for (const s of masters) {
      const m = s as any;
      expect(typeof m.masterName, s.id).toBe('string');
      expect(traitIdSet.has(m.masteryTraitId), s.id).toBe(true);
      expect(Array.isArray(m.duplicateCreatureIds), s.id).toBe(true);
      expect(Array.isArray(m.duplicateGroups), s.id).toBe(true);
      expect(typeof m.duplicateCount, s.id).toBe('number');
      expect(Array.isArray(m.offRaceGuests), s.id).toBe(true);
      expect(typeof m.guestCount, s.id).toBe('number');
      expect(Array.isArray(m.raceChangeTraitIds), s.id).toBe(true);
      expect(s.provenance?.some((c) => c.kind === 'game-files-master-name' && c.evidence === 'game-files' && c.sourceRef === 'masters.json'), s.id).toBe(true);
    }
    const asuraMaster = masters.find((m) => m.id === 'master:asura') as any;
    expect(asuraMaster.offRaceGuests.length).toBeGreaterThan(0);
    expect(asuraMaster.guestCount).toBe(3);
    expect((masters.find((m) => m.id === 'master:abomination') as any).duplicateCount).toBe(2);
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

  it('Gate of the Gods covers 30 gods x 10 difficulties with Avatar-backed templates, traits, modifier and pool', () => {
    const gate = byCat('gate');
    expect(gate).toHaveLength(300);
    const levels = [100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500];
    const keys = ['health', 'attack', 'intelligence', 'defense', 'speed'] as const;
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const realmMeta = new Map<string, any>(((reference as any).realms as any[]).map((r) => [r.name, r]));
    expect(realmMeta.size).toBe(30);
    const expectedPool = (realm: string): string[] => {
      const roaming = new Set<string>(((realmMeta.get(realm)?.roamingRaces ?? []) as string[]).map(norm));
      const inRoaming = (v: string) => roaming.has(norm(v));
      return creatures
        .filter((c) => c.hasStats && c.baseStats
          && (inRoaming(c.family) || inRoaming(c.race))
          && !['dumpling', 'exotic'].includes(norm(c.family))
          && !['dumpling', 'exotic'].includes(norm(c.race))
          && c.acquisition.some((a) => a.kind === 'realm' && a.location === realm))
        .map((c) => c.id)
        .sort();
    };
    const seen = new Set<string>();
    const traitGodById = new Map<string, string>();
    for (const s of gate) {
      const godRealm = reference.godsAndRealms.find((g) => s.group === `${g.god} — ${g.realm}`);
      expect(godRealm, s.id).toBeTruthy();
      const god = godRealm!.god;
      const avatarRef = (reference.avatars as any[]).find((a) => norm(a.avatar) === norm(god));
      const avatarCreature = creatures.find((c) => norm(c.name) === norm(god));
      expect(avatarRef, s.id).toBeTruthy();
      expect(avatarCreature?.baseStats, s.id).toBeTruthy();
      expect(s.realm, s.id).toBe(godRealm!.realm);
      expect(s.realmDepth, s.id).toBe(240);
      expect(s.confidence, s.id).toBe('template');
      expect(s.statsPolicy, s.id).toBe('proxy');
      expect(s.allyLevel, s.id).toBe(100);
      const d = s.difficulty!;
      expect(d, s.id).toBeGreaterThanOrEqual(1);
      expect(d, s.id).toBeLessThanOrEqual(10);
      expect(s.enemyLevel, s.id).toBe(levels[d - 1]);
      expect(s.id, s.id).toBe(`gate:${slug(god)}:d${d}`);
      seen.add(`${god}|${d}`);
      expect(s.tags, s.id).toContain('gate');
      expect(s.tags, s.id).toContain('gotg');
      expect(s.tags, s.id).toContain('avatar-backed');
      const sAny = s as any;
      expect(sAny.avatarBacked, s.id).toBe(true);
      expect(sAny.avatarCreatureId, s.id).toBe(avatarCreature!.id);
      expect(sAny.avatarClass, s.id).toBe(avatarCreature!.klass);
      expect(sAny.ultimateSpell, s.id).toBe(avatarRef.ultimateSpell);
      expect(spellIds.has(sAny.ultimateSpellId), s.id).toBe(true);
      expect(sAny.traitId, s.id).toMatch(/^gotg:/);
      expect(sAny.traitId, s.id).toBe(traitGodById.get(god) ?? sAny.traitId);
      traitGodById.set(god, sAny.traitId);
      expect(sAny.traitName?.length, s.id).toBeGreaterThan(0);
      expect(sAny.traitText?.length, s.id).toBeGreaterThan(10);
      expect(sAny.gateModifiers, s.id).toEqual({ indirectDamageReductionPct: 65 });
      expect(s.waves, s.id).toHaveLength(1);
      expect(s.waves[0].enemies, s.id).toHaveLength(6);
      const [proxy, ...rest] = s.waves[0].enemies;
      expect(proxy.creatureId, s.id).toBeNull();
      expect(proxy.isBoss, s.id).toBe(true);
      expect(proxy.label, s.id).toBe('Gate god — Avatar-backed template');
      expect(proxy.proxyClass, s.id).toBe(avatarCreature!.klass);
      for (const k of keys) {
        expect(proxy.proxyStats?.[k], `${s.id}:${k}`).toBe(avatarCreature!.baseStats![k]);
        expect(sAny.avatarBaseStats?.[k], `${s.id}:avatar:${k}`).toBe(avatarCreature!.baseStats![k]);
      }
      const expected = expectedPool(s.realm!);
      expect(sAny.companionPool, s.id).toEqual(expected);
      expect(sAny.companionPoolSize, s.id).toBe(expected.length);
      expect(sAny.companionPoolSize, s.id).toBeGreaterThanOrEqual(32);
      const companionIds = rest.map((e) => e.creatureId!);
      expect(new Set(companionIds).size, s.id).toBe(5);
      expect(sAny.companionSample, s.id).toEqual(companionIds);
      for (const cid of companionIds) {
        expect(expected, `${s.id}:${cid}`).toContain(cid);
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c!.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
      }
      expect(s.unmodeled?.some((u) => /representative draw from pool/i.test(u)), s.id).toBe(true);
      expect(s.unmodeled?.some((u) => /ultimate spell/i.test(u)), s.id).toBe(true);
      expect(s.provenance?.some((c) => c.kind === 'wiki-gate-god' && c.sourceUrl?.includes('Gate_of_the_Gods')), s.id).toBe(true);
      expect(s.provenance?.some((c) => c.kind === 'gate-modifier' && /65%/.test(c.detail ?? '')), s.id).toBe(true);
      const disclosure = [
        s.description, s.notes ?? '', ...(s.unmodeled ?? []),
        ...(s.provenance ?? []).map((c) => `${c.label} ${c.detail ?? ''}`),
      ].join(' ').toLowerCase();
      expect(disclosure, s.id).toContain('avatar-backed');
      expect(disclosure, s.id).toContain('benchmark boss multipliers');
      expect(disclosure, s.id).toContain('representative draw from pool');
      expect(disclosure, s.id).toContain('health x25');
      expect(disclosure, s.id).toContain('attack x1.25');
      expect(disclosure, s.id).toContain('intelligence x1.25');
      expect(disclosure, s.id).toContain('defense x1.15');
      expect(disclosure, s.id).toContain('speed x0.9');
      expect(disclosure, s.id).toContain('65%');
      expect(disclosure, s.id).not.toContain('nether orbs');
      expect(disclosure, s.id).not.toContain('average base stats');
      const proxyProv = s.provenance?.find((c) => c.kind === 'proxy-stats');
      expect(proxyProv?.detail?.toLowerCase(), s.id).toContain('avatar-backed');
      expect(proxyProv?.detail?.toLowerCase(), s.id).toContain('benchmark boss multipliers');
      const companionsProv = s.provenance?.find((c) => c.kind === 'realm-companions');
      expect(companionsProv?.label?.toLowerCase(), s.id).toContain('representative draw from pool');
    }
    expect(seen.size).toBe(300);
    expect(new Set(traitGodById.values()).size).toBe(30);
    // Torture Chamber pool includes the six realm-claimed Underdwellers with unknown Realm Depth.
    const tortureGate = gate.find((s) => s.realm === 'Torture Chamber') as any;
    expect(tortureGate.companionPool).toContain('creature:underdweller-rot-thief');
    const unknownUnderdwellers = creatures.filter((c) => c.family === 'Underdweller' && c.realmDepth == null);
    expect(unknownUnderdwellers).toHaveLength(6);
    for (const c of unknownUnderdwellers) expect(tortureGate.companionPool).toContain(c.id);
    // Object-only races are excluded from roaming pools (Satyr in Blood Grove, Wyvern in Faraway Enclave).
    const bloodGroveGate = gate.find((s) => s.realm === 'Blood Grove') as any;
    expect(bloodGroveGate.companionPool).not.toContain('creature:exiled-satyr');
    expect(scenarios.meta).toMatchObject({ gateModifiers: { indirectDamageReductionPct: 65 } });
    const specialFoes = (scenarios.meta as any).gateSpecialFoes as any[];
    expect(specialFoes.find((f) => f.name === 'Caliban')).toMatchObject({ traitId: 'gotg:total-nightmare', traitName: 'Total Nightmare' });
    expect(specialFoes[0].note).toMatch(/swapped his Nether Orbs for a team of random creatures/i);
    expect(specialFoes[0].note).toMatch(/not one of the 30 Realm gods/i);
  });

  it('realm family six-stacks and representative packs use legal data-backed real creatures', () => {
    const realmAll = byCat('realm');
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
    expect(realmAll).toHaveLength(296);
    const realmProxies = realmAll.filter((s) => s.id.startsWith('realm:proxy:'));
    expect(realmProxies).toHaveLength(180);
    for (const s of realmProxies) {
      expect(s.statsPolicy, s.id).toBe('proxy');
      expect(s.confidence, s.id).toBe('proxy');
      expect(s.proxy, s.id).toBe(true);
      expect(s.proxyKind, s.id).toBe('realm-rd-band-pack');
      expect(s.realmDepth!, s.id).toBeGreaterThanOrEqual(100);
      expect(s.realmDepth!, s.id).toBeLessThanOrEqual(239);
      expect(s.waves, s.id).toHaveLength(1);
      const cids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(cids, s.id).toHaveLength(6);
      expect(new Set(cids).size, s.id).toBe(6);
      for (const cid of cids) {
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c?.baseStats, `${s.id}:${cid}`).toBeTruthy();
        expect(c!.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
      }
    }
    const realm = realmAll.filter((s) => !s.id.startsWith('realm:proxy:'));
    expect(realm).toHaveLength(116);
    const families = realm.filter((s) => s.id.startsWith('realm:family:'));
    expect(new Set(families.map((s) => s.id))).toEqual(new Set([
      'realm:family:luckmantria', 'realm:family:unicorn', 'realm:family:wyvern',
      'realm:family:pit-wraith', 'realm:family:arachnalisk',
    ]));
    for (const s of families) {
      const f = s as any;
      expect(s.confidence).toBe('derived');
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
      expect(s.description.toLowerCase(), s.id).toContain('derived');
      expect(s.description.toLowerCase(), s.id).not.toContain('exact six-variant');
      expect(f.encounterSource, s.id).toMatchObject({ kind: 'realm-object', count: 6 });
      expect(s.provenance?.some((c) => c.kind === 'realm-object-encounter' && c.sourceUrl?.includes('siralimultimate.wiki.gg/wiki/')), s.id).toBe(true);
    }
    const famMap = new Map(families.map((s) => [s.id, s as any]));
    expect(famMap.get('realm:family:luckmantria')?.encounterSource).toMatchObject({ realm: "Gambler's Hive", object: 'House of Cards', race: 'Luckmantria' });
    expect(famMap.get('realm:family:unicorn')?.encounterSource).toMatchObject({ realm: 'Azure Dream', object: 'Wishing Stars (Glory)', race: 'Unicorn' });
    expect(famMap.get('realm:family:unicorn')?.description.toLowerCase()).toContain('pegasus');
    expect(famMap.get('realm:family:wyvern')?.encounterSource).toMatchObject({ realm: 'Faraway Enclave', object: 'Drake Eggs', race: 'Wyvern' });
    expect(famMap.get('realm:family:pit-wraith')?.encounterSource).toMatchObject({ realm: 'Where the Dead Ships Dwell', object: 'Masks', race: 'Pit Wraith' });
    expect(famMap.get('realm:family:arachnalisk')?.encounterSource).toMatchObject({ realm: 'Arachnid Nest', object: 'Spider Eggs', race: 'Arachnalisk' });
    const packs = realm.filter((s) => s.id.startsWith('realm:pack:'));
    expect(packs).toHaveLength(111);
    const packsByRealm = new Map<string, number>();
    const fallbackIds: string[] = [];
    const torturePackCreatures = new Set<string>();
    const realmMetaMap = new Map<string, any>((((reference as any).realms ?? []) as any[]).map((r) => [r.name, r]));
    for (const s of packs) {
      expect(s.confidence, s.id).toBe('derived');
      expect(s.statsPolicy, s.id).toBe('data-backed');
      expect(s.name.toLowerCase(), s.id).toContain('representative pack');
      expect(realmNames.has(s.realm ?? ''), s.id).toBe(true);
      expect(s.id, s.id).toBe(`realm:pack:${slug(s.realm!)}:rd${s.realmDepth}`);
      expect(s.tags, s.id).toContain(`realm:${slug(s.realm!)}`);
      expect(s.tags, s.id).toContain(`depth:${s.realmDepth}`);
      expect(s.waves, s.id).toHaveLength(1);
      const pany = s as any;
      expect(['roaming', 'realm-claims-fallback'], s.id).toContain(pany.packPoolKind);
      if (pany.packPoolKind === 'realm-claims-fallback') fallbackIds.push(s.id);
      const ids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(ids, s.id).toHaveLength(6);
      expect(new Set(ids).size, s.id).toBe(6);
      for (const cid of ids) {
        const c = creatureById.get(cid);
        expect(c?.hasStats, `${s.id}:${cid}`).toBe(true);
        expect(c?.baseStats, `${s.id}:${cid}`).toBeTruthy();
        if (c!.realmDepth != null) {
          expect(c!.realmDepth, `${s.id}:${cid}`).toBeLessThanOrEqual(s.realmDepth!);
        }
        expect(c!.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
        if (s.realm === 'Torture Chamber') torturePackCreatures.add(cid);
        if (pany.packPoolKind === 'roaming') {
          const roaming = new Set<string>(((realmMetaMap.get(s.realm!)?.roamingRaces ?? []) as string[]).map(norm));
          expect(roaming.has(norm(c!.family)) || roaming.has(norm(c!.race)), `${s.id}:${cid} roaming`).toBe(true);
        }
      }
      packsByRealm.set(s.realm!, (packsByRealm.get(s.realm!) ?? 0) + 1);
    }
    expect(fallbackIds.sort()).toEqual([
      'realm:pack:blood-grove:rd1', 'realm:pack:caustic-reactor:rd7', 'realm:pack:frostbite-caverns:rd4',
      'realm:pack:path-of-the-damned:rd13', 'realm:pack:titan-s-wound:rd10',
    ]);
    const unknownUnderdwellers = creatures.filter((c) => c.family === 'Underdweller' && c.realmDepth == null);
    expect(unknownUnderdwellers).toHaveLength(6);
    expect(unknownUnderdwellers.some((c) => torturePackCreatures.has(c.id))).toBe(true);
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
    'mandatory', 'gate', 'weakness', 'setup', 'anointNotes', 'relicNotes', 'turnOrder', 'macros',
    'statPriorities', 'matchups', 'changelog', 'contentWarnings',
    'reviewer', 'reviewerNote', 'reviewedAt', 'approvedAt', 'publishedRevision',
    'sourceUrl', 'plannerUrl', 'provenanceNote', 'build', 'extras',
  ]);
  const STRATEGY_KEYS = [
    'whenToUse', 'mandatory', 'gate', 'weakness', 'setup', 'anointNotes', 'relicNotes',
    'turnOrder', 'macros', 'statPriorities', 'matchups', 'changelog',
  ] as const;
  const COMMENTARY_MAX: Record<string, number> = {
    setup: 4000, turnOrder: 1200, macros: 1200, statPriorities: 800, matchups: 800,
    weakness: 600, whenToUse: 500, gate: 800, mandatory: 800, anointNotes: 800,
    relicNotes: 800, changelog: 400,
  };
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
    expect(meta.gaps.some((g) => g.startsWith('Shared builds: '))).toBe(false);

    // No legacy community-build keys, data files or gaps remain in the ledger.
    expect('communityBuilds' in meta.counts).toBe(false);
    expect('communityBuilds' in meta.snapshotNotes).toBe(false);
    expect(meta.gaps.some((g) => /community build library|planner share links used for the community/i.test(g))).toBe(false);
    const root = new URL('../../', import.meta.url);
    expect(fs.existsSync(new URL('public/data/communityBuilds.json', root))).toBe(false);
    expect(fs.existsSync(new URL('data/community', root))).toBe(false);
  });

  it('the Atlas guides shard, sources and ledger entries are removed', () => {
    const root = new URL('../../', import.meta.url);
    expect(fs.existsSync(new URL('public/data/atlasGuides.json', root))).toBe(false);
    expect(fs.existsSync(new URL('data/guides', root))).toBe(false);
    expect('atlasGuides' in meta.counts).toBe(false);
    expect('atlasGuides' in meta.snapshotNotes).toBe(false);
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
      expect('license' in b, b.id).toBe(false);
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
        if (slot.creatureId === null) {
          // Empty party slots are allowed only when pristine.
          expect(slot.fusionId, `${b.id} slot ${i + 1}`).toBeNull();
          expect(slot.artifactTraitId, `${b.id} slot ${i + 1}`).toBeNull();
          expect(slot.notes, `${b.id} slot ${i + 1}`).toBe('');
          expect(slot.artifact.typeId, `${b.id} slot ${i + 1}`).toBeNull();
          expect(slot.artifact.tier, `${b.id} slot ${i + 1}`).toBe(1);
          expect(slot.artifact.extraUpgrade, `${b.id} slot ${i + 1}`).toBe(false);
          expect(slot.artifact.statSlots.every((x) => x === null), `${b.id} slot ${i + 1}`).toBe(true);
          expect(slot.artifact.trickSlots.every((x) => x === null), `${b.id} slot ${i + 1}`).toBe(true);
          expect(slot.artifact.spellSlotId, `${b.id} slot ${i + 1}`).toBeNull();
          expect(slot.nether.enabled, `${b.id} slot ${i + 1}`).toBe(false);
          expect(slot.nether.rarity, `${b.id} slot ${i + 1}`).toBe(0);
          expect(slot.nether.traitIds.every((x) => x === null), `${b.id} slot ${i + 1}`).toBe(true);
          expect(slot.nether.spellIds.every((x) => x === null), `${b.id} slot ${i + 1}`).toBe(true);
          expect(slot.nether.extraGemSlots, `${b.id} slot ${i + 1}`).toBe(0);
          expect(slot.nether.note, `${b.id} slot ${i + 1}`).toBe('');
          for (const gem of slot.gems) {
            expect(gem.spellId, `${b.id} slot ${i + 1}`).toBeNull();
            expect(gem.tier, `${b.id} slot ${i + 1}`).toBe(1);
            expect(gem.propertyIds.every((x) => x === null), `${b.id} slot ${i + 1}`).toBe(true);
          }
        } else {
          expect(typeof slot.creatureId, `${b.id} slot ${i + 1}`).toBe('string');
        }
        expect(slot.notes.length, `${b.id} slot ${i + 1}`).toBeLessThanOrEqual(500);
        expect(slot.nether.note.length, `${b.id} slot ${i + 1}`).toBeLessThanOrEqual(500);
      }
      for (const [i, relic] of b.build.relics.entries()) expect(relic.id, b.id).toBe(`srl-${b.slug}-${i + 1}`);
      let commentaryTotal = 0;
      for (const key of STRATEGY_KEYS) {
        if (key in b) {
          expect(typeof b[key], `${b.id}:${key}`).toBe('string');
          expect(b[key]!.length, `${b.id}:${key}`).toBeLessThanOrEqual(COMMENTARY_MAX[key]);
          expect(b[key]!.length, `${b.id}:${key}`).toBeGreaterThanOrEqual(1);
          if (key === 'setup') expect(b[key]!.length, `${b.id}:setup`).toBeGreaterThanOrEqual(80);
          commentaryTotal += b[key]!.trim().length;
        }
      }
      if ('contentWarnings' in b) commentaryTotal += b.contentWarnings!.reduce((n, w) => n + w.trim().length, 0);
      expect(commentaryTotal, b.id).toBeLessThanOrEqual(12000);
      if (b.sourceUrl) expect(b.sourceUrl, b.id).toMatch(/^https:\/\//);
      if (b.plannerUrl) expect(b.plannerUrl, b.id).toMatch(/^https:\/\/berated-bert\.github\.io\/siralim-planner\//);
      const e = b.extras;
      const resolvedCreatures = b.build.party.filter((s) => typeof s.creatureId === 'string' && s.creatureId.length > 0).length;
      expect(e.creatureCount, b.id).toBe(resolvedCreatures);
      expect(e.creatureCount, b.id).toBeGreaterThanOrEqual(1);
      expect(e.creatureCount, b.id).toBeLessThanOrEqual(6);
      expect(e.fusionCount, b.id).toBe(b.build.party.filter((s) => s.fusionId).length);
      expect(e.anointmentCount, b.id).toBe(b.build.anointments.length);
      expect(e.relicCount, b.id).toBe(b.build.relics.filter((r) => r.relicId).length);
      expect(e.netherTraitCount, b.id).toBe(b.build.party.reduce((n, s) => n + s.nether.traitIds.filter(Boolean).length, 0));
      expect(e.artifactTraitCount, b.id).toBe(b.build.party.filter((s) => s.artifactTraitId).length);
      expect(Array.isArray(e.missing), b.id).toBe(true);
      for (const relic of b.build.relics) {
        if (relic.bearer !== null) {
          expect(typeof b.build.party[relic.bearer]?.creatureId, `${b.id}:relic bearer`).toBe('string');
        }
      }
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

describe('wiki coverage rebuild (creatures, Colorwave, trait materials)', () => {
  it('all creatures have base stats, families are populated and special creatures resolve via /Avatar and aliases', () => {
    expect(creatures.length).toBe(meta.counts.creatures);
    expect(creatures.filter((c) => !c.hasStats || !c.baseStats)).toEqual([]);
    expect(meta.counts.creaturesWithStats).toBe(creatures.length);
    expect(new Set(creatures.map((c) => c.family)).size).toBeGreaterThan(1);
    expect(new Set(creatures.map((c) => c.family)).has('Avatar')).toBe(true);
    const avatars = creatures.filter((c) => c.family === 'Avatar');
    expect(avatars.length).toBeGreaterThan(0);
    expect(avatars.every((c) => c.hasStats && !!c.baseStats && c.realmDepth != null)).toBe(true);
    const caliban = creatures.find((c) => c.name === 'Caliban');
    expect(caliban?.realmDepth).toBe(591);
    expect(avatars.find((c) => c.name === '4080')?.baseStats).toMatchObject({ health: 38, attack: 18, intelligence: 18, defense: 18, speed: 18 });
    for (const c of avatars) {
      const gotg = c.acquisition.find((a) => a.kind === 'gotg');
      expect(gotg, c.name).toBeTruthy();
      expect(gotg?.confidence, c.name).toBe('verified');
      expect(gotg?.evidenceUrl, c.name).toMatch(/\/wiki\/.+\/Avatar$/);
    }
    const nightmare = creatures.find((c) => c.name === 'Nightmare');
    expect(nightmare?.baseStats).toMatchObject({ health: 35, attack: 25, intelligence: 20, defense: 20, speed: 20 });
    expect(nightmare?.realmDepth).toBe(20);
    expect(nightmare?.acquisition.some((a) => a.kind === 'exotic')).toBe(true);
    expect(nightmare?.acquisition.some((a) => a.kind === 'stardust')).toBe(true);
    const possum = creatures.find((c) => c.id === 'creature:phenominal-possum');
    expect(possum?.name).toBe('Phenomenal Possum');
    expect(possum?.baseStats).toMatchObject({ health: 30, attack: 15, intelligence: 28, defense: 15, speed: 22 });
    expect(possum?.realmDepth).toBe(20);
    expect(possum?.traitName).toBe("Don't Touch My Garbage");
    expect(possum?.materialName).toBe('Filthy Gem');
    expect(possum?.acquisition.some((a) => a.kind === 'stardust')).toBe(true);
    expect(creatures.some((c) => c.name === 'Phenominal Possum')).toBe(false);
    const muse = creatures.find((c) => c.name === 'Muse');
    expect(muse?.traitName).toBe('Better, Faster, Stronger');
    expect(muse?.traitId).toBe('trait:better-faster-stronger');
    const possumTrait = traits.find((t) => t.id === 'trait:don-t-touch-my-garbage');
    expect(possumTrait?.creature).toBe('Phenomenal Possum');
    const filthyGem = materials.find((m) => m.id === 'material:filthy-gem');
    expect(filthyGem?.owners).toContain('Phenomenal Possum');
    expect(filthyGem?.searchBlob ?? '').toContain('Phenomenal Possum');
  });

  it('trait materials resolve 1,721 of 1,738 and keep 17 explicit Unknown Backer cards', () => {
    expect(meta.snapshotNotes.wikiTraitMaterials).toMatch(/Category:Trait_Materials/);
    expect(meta.snapshotNotes.wikiCreatures).toMatch(/Avatar/);
    expect(meta.snapshotNotes.wikiSpells).toMatch(/Colorwave/);
    expect(meta.gaps.some((g) => /17 Backer-family trait materials/.test(g))).toBe(true);
    expect(meta.gaps.some((g) => /no wiki infobox|unknown rather than guessed/i.test(g))).toBe(false);
    expect(materials.length).toBe(meta.counts.materials);
    const unknownExpected = [
      '!@#$ing Magnets', "Adept's Tool Bag", 'Burnt Spoon', 'Counterclockwise Clock', 'Die Fragments',
      'Ethereal Lens', 'Forbidden Relic Shard', 'Gemspike Shield Fragment', 'Horse Head in a Bed',
      'Manual Kinetic Splitter', 'Nightmare Eyes', 'Rigged Die', 'Ruby Dagger', "Sickly Toad's Stool",
      'The Abraxas', 'Twin Gems', 'Venomous Stinger',
    ].sort();
    const unresolved = materials.filter((m) =>
      !m.acquisition.some((c) => c.confidence !== 'unknown' && c.kind !== 'traitSlot'),
    );
    expect(unresolved.map((m) => m.name).sort()).toEqual(unknownExpected);
    for (const m of unresolved) {
      expect(m.acquisition.some((c) => c.kind === 'unknown' && c.evidence === 'none' && c.confidence === 'unknown'), m.name).toBe(true);
      expect(m.acquisition.some((c) => c.kind === 'traitSlot'), m.name).toBe(true);
    }
    // No material is counted as sourced solely by its traitSlot usage claim.
    for (const m of materials) {
      if (m.acquisition.every((c) => c.kind === 'traitSlot' || c.confidence === 'unknown')) {
        expect(unknownExpected, m.name).toContain(m.name);
      }
    }
    const unknownCount = unknownExpected.length;
    expect((meta as any).coverage.materials).toMatchObject({
      total: materials.length, sourced: materials.length - unknownCount, unknownOnly: unknownCount,
    });
    expect((meta as any).coverage.traits).toMatchObject({
      total: traits.length, sourced: traits.length - unknownCount, unknownOnly: unknownCount,
    });
    const unknownMat = materials.find((m) => m.name === 'Nightmare Eyes');
    const unknownTrait = traits.find((t) => t.name === 'Vivid Nightmares');
    expect(unknownMat?.acquisition.some((c) => c.kind === 'unknown')).toBe(true);
    expect(unknownTrait?.acquisition.some((c) => c.kind === 'unknown')).toBe(true);
    // Aura Boost shares the sourced Mathematics Textbook material and inherits its sources.
    const auraBoost = traits.find((t) => t.name === 'Aura Boost');
    expect(auraBoost?.materialId).toBe('material:mathematics-textbook');
    expect(auraBoost?.acquisition.some((c) => c.kind === 'mission' || c.kind === 'treasure')).toBe(true);
    expect((meta as any).coverage.traits.unknownOnly).toBe(unknownCount);
  });

  it('material source categories and naming fixes are represented in the data', () => {
    const byName = new Map(materials.map((m) => [m.name, m]));
    expect(byName.has('Maste of Marionettes')).toBe(false);
    expect(byName.has('Faded Garnet')).toBe(false);
    expect(byName.has('Sigil of the Leeche')).toBe(false);
    expect(byName.has('Sigil of the Sphinxe')).toBe(false);
    expect(byName.has("Cyhra's Adamance")).toBe(false);
    expect(byName.has("Ramses's Conspiracy")).toBe(false);
    const marionette = byName.get('Sigil of the Marionette');
    expect(marionette?.id).toBe('material:maste-of-marionettes');
    expect(marionette?.traits).toContain('Master of Marionettes');
    expect(marionette?.acquisition.some((c) => c.kind === 'mastery' && /Rodian Creature Master/i.test(c.label) && c.evidenceUrl?.includes('Sigil_of_the_Marionette'))).toBe(true);
    expect(marionette?.acquisition.some((c) => c.evidence === 'game-files' && c.kind === 'mastery')).toBe(true);
    expect(marionette?.acquisition.some((c) => c.evidenceUrl?.includes('Rodian_Creature_Masters'))).toBe(true);
    const cyhra = byName.get("Cyhra's Tattered Ear");
    expect(cyhra?.id).toBe('material:cyhras-adamance');
    expect(cyhra?.traits).toContain("Cyhra's Adamance");
    expect(cyhra?.acquisition.some((c) => c.kind === 'netherBoss' && c.evidenceUrl?.includes('Cyhra'))).toBe(true);
    expect(cyhra?.acquisition.some((c) => c.kind === 'nethermancer' && /50,000 Brimstone/.test(c.detail ?? '') && c.evidenceUrl?.includes('Nethermancer'))).toBe(true);
    const ramses = [
      ["Ramses's Mane", 'material:ramsess-conspiracy', "Ramses's Conspiracy"],
      ["Ramses's Crest", 'material:ramsess-deception', "Ramses's Deception"],
      ["Ramses's Eye", 'material:ramsess-plot', "Ramses's Plot"],
    ] as const;
    for (const [matName, id, traitName] of ramses) {
      const mat = byName.get(matName);
      expect(mat?.id, matName).toBe(id);
      expect(mat?.traits, matName).toContain(traitName);
      expect(mat?.acquisition.some((c) => c.kind === 'netherBoss' && /Ramses/.test(c.label)), matName).toBe(true);
    }
    expect(byName.get('Sigil of the Leech')?.acquisition.some((c) => c.kind === 'mastery' && c.evidenceUrl?.includes('Sigil_of_the_Leeche'))).toBe(true);
    expect(byName.get('Sigil of the Sphinx')?.acquisition.some((c) => c.kind === 'mastery' && c.evidenceUrl?.includes('Sigil_of_the_Sphinxe'))).toBe(true);
    expect(byName.get('Fading Garnet')?.acquisition.some((c) => c.kind === 'treasure' && c.evidenceUrl?.includes('Faded_Garnet'))).toBe(true);
    expect(byName.get('Xyrxzy Flesh')?.acquisition.some((c) => c.kind === 'netherBoss')).toBe(true);
    expect(byName.get('Jewel of Zantai (Blue)')?.acquisition.some((c) => c.kind === 'boss' && c.evidenceUrl?.includes('Lord_Zantai'))).toBe(true);
    expect(byName.get('Jewel of Zantai (Blue)')?.acquisition.some((c) => c.evidenceUrl?.includes('Mega_Magic'))).toBe(true);
    expect(byName.get('Pandemonium Bead')?.acquisition.some((c) => c.kind === 'boss' && /Pandemonium/.test(c.label))).toBe(true);
    expect(byName.get("Treasure Golem's Core")?.acquisition.some((c) => c.kind === 'boss' && /Treasure Golem 2.0/i.test(c.label))).toBe(true);
    expect(byName.get('Mathematics Textbook')?.acquisition.some((c) => c.kind === 'treasure')).toBe(true);
    // Traits resolved via materials show wiki sources; the 17 unknown Backer traits do not.
    const masterTrait = traits.find((t) => t.name === 'Master of Marionettes');
    expect(masterTrait?.materialName).toBe('Sigil of the Marionette');
    expect(masterTrait?.acquisition.some((c) => c.kind === 'mastery' && c.evidence === 'wiki')).toBe(true);
    expect(traits.filter((t) => !t.acquisition.some((c) => c.confidence !== 'unknown' && !['fusion', 'traitSlot', 'nether'].includes(c.kind))).length).toBe(17);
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

  it('spec project claims separate verified game text from wiki requirements', () => {
    const bySpec = new Map(specs.map((s) => [s.name, s]));
    for (const s of specs) {
      const project = s.unlock.find((c) => c.kind === 'project');
      expect(project?.confidence, s.name).toBe('verified');
      expect(project?.evidence, s.name).toBe('game-files');
      // No wiki-only text is smuggled into the game-files claim.
      expect(project?.detail ?? '', s.name).not.toMatch(/\(wiki|patch notes|compendium specialization description/i);
      expect(s.unlock.every((c) => c.evidence === 'game-files' || c.evidence === 'wiki'), s.name).toBe(true);
      expect(s.unlock.some((c) => c.evidence === 'patch-2.0'), s.name).toBe(false);
    }
    expect(bySpec.get('Antiquarian')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'wiki')).toBe(true);
    expect(bySpec.get('Fanatic')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'wiki' && /Avatar/i.test(c.detail ?? ''))).toBe(true);
    expect(bySpec.get('Royal')?.unlock.some((c) => c.kind === 'starter' && /Royal Mode/i.test(c.label))).toBe(true);
    expect(bySpec.get('Royal')?.unlock.some((c) => c.kind === 'requirement' && c.evidence === 'wiki' && /Anointment/i.test(c.detail ?? ''))).toBe(true);
    expect(bySpec.get('Gladiator')?.unlock.find((c) => c.kind === 'project')?.detail).toMatch(/Arena Shop/);
  });

  it('spell claims follow wiki wording and keep genuine wiki gaps Unknown', () => {
    const colorwaves = spells.filter((s) => /^Colorwave /.test(s.name));
    expect(colorwaves.length).toBe(5);
    for (const spell of colorwaves) {
      expect(spell.charges, spell.name).toBe(1);
      expect(spell.acquisition.some((a) => a.kind === 'special' && /Spellweaver signature spell/i.test(a.label) && a.evidence === 'wiki'), spell.name).toBe(true);
      const claim = spell.acquisition.find((a) => /Spellweaver signature spell/i.test(a.label));
      expect(claim?.evidenceUrl, spell.name).toBe('https://siralimultimate.wiki.gg/wiki/Colorwave');
      expect(claim?.detail, spell.name).toMatch(/no craftable inscription/i);
      expect(claim?.detail, spell.name).toMatch(/Ethereal Spell Gem/i);
      expect(claim?.detail, spell.name).toMatch(/Ultimate Manifestation/i);
      expect(spell.acquisition.every((a) => a.confidence !== 'unknown'), spell.name).toBe(true);
    }
    expect(spells.filter((s) => s.acquisition.every((a) => a.confidence === 'unknown'))).toEqual([]);
    const knives = spells.find((s) => s.name === 'Ethereal Knives');
    expect(knives?.acquisition[0]?.detail).toMatch(/Standard spell/i);
    expect(knives?.acquisition[0]?.detail).not.toMatch(/starting recipe/i);
    const rune = spells.find((s) => s.name === 'Rune of Cor');
    expect(rune?.acquisition.some((a) => a.kind === 'special' && /Rune Knight/i.test(a.detail ?? ''))).toBe(true);
    const ignis = spells.find((s) => s.name === 'Ignis Fatuus');
    expect(ignis?.acquisition[0]?.kind).toBe('inscription');
    expect(ignis?.acquisition[0]?.evidence).toBe('wiki');
    expect(ignis?.acquisition[0]?.label).toMatch(/Standard inscription/i);
    expect(ignis?.acquisition[0]?.detail).toMatch(/treasure chests/i);
  });

  it('source registries only contain game-files and wiki and no patch-note references remain', () => {
    expect(rules.meta.sources.map((s) => s.id)).toEqual(meta.sourceRegistry.map((s) => s.id));
    expect(rules.sourceRegistry.map((s) => s.id)).toEqual(meta.sourceRegistry.map((s) => s.id));
    expect(meta.sourceRegistry.every((s) => s.id && s.label && s.kind)).toBe(true);
    expect(meta.sourceRegistry.map((s) => s.id).sort()).toEqual(['game-files', 'wiki']);
    expect(meta.sourceRegistry.find((s) => s.id === 'wiki')?.kind).toBe('wiki');
    expect(rules.sourceRegistry.find((s) => s.id === 'wiki')?.kind).toBe('wiki');
    expect(meta.sourceRegistry.some((s) => s.id === 'patch-2.0')).toBe(false);
    const shardBlobs = {
      meta, rules, reference, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps,
    };
    for (const [name, shard] of Object.entries(shardBlobs)) {
      const blob = JSON.stringify(shard);
      expect(blob).not.toMatch(/patch-2\.0|patch[- ]notes?|thylacinestudios/i);
      expect(reference.falseGodNotes.join(' '), name).not.toMatch(/patch notes/i);
    }
    for (const g of gemProps) {
      expect(g.acquisition.some((c) => c.evidence === 'patch-2.0')).toBe(false);
      expect(g.acquisition.every((c) => c.evidence === 'wiki')).toBe(true);
      expect(g.acquisition[0].detail).toMatch(/1 Emblem/);
      expect(g.acquisition[0].detail).not.toMatch(/patch notes/i);
    }
  });

  it('only game-files and wiki evidence remain in any shard', () => {
    const allowed = new Set(['game-files', 'wiki', 'none']);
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
