// @ts-ignore -- @types/node is not installed in this project; Vitest runs tests in Node.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLASS_ICONS, EMBLEM_ICONS, GAME_ICON_ALIASES, GAME_ICON_COUNTS, GAME_ICON_TOTAL, GAME_ICONS, MATERIAL_ICONS,
  MINION_ICONS, RELIC_ICONS, RESOURCE_ICONS, SPEC_ICONS, STAT_ICONS, STATUS_ICONS, gameIconUrl, hasGameIcon,
  resolveGameIcon, resolveGameIconKey,
} from './gameIcons';
import { buildIndexes, loadCoreAppData, loadDeferredShard, mergeDeferredShard, CORE_SHARDS, DEFERRED_SHARDS } from './sim/dataCore';
import type { ScenarioDef, SourceClaim } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();
const { meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios } = data;
type EntityWithClaims = { id: string; acquisition?: SourceClaim[]; unlock?: SourceClaim[] };
const ENTITY_LISTS: Array<[string, EntityWithClaims[]]> = [
  ['creatures', creatures], ['traits', traits], ['materials', materials], ['spells', spells],
  ['specs', specs], ['perks', perks], ['relics', relics], ['cards', cards],
  ['artifactMods', artifactMods], ['gemProps', gemProps],
];
const claimsOf = (entity: EntityWithClaims): SourceClaim[] => entity.acquisition ?? entity.unlock ?? [];

describe('shard loading and meta counts', () => {
  it('loads all 15 shards with meta counts and coverage matching the data', () => {
    expect(meta).toMatchObject({ name: 'Siralim Atlas', ruleset: 'Siralim Ultimate 2.0' });
    expect(meta.snapshot).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(meta.gaps)).toBe(true);
    expect(scenarios.meta).toMatchObject({ snapshot: meta.snapshot, ruleset: meta.ruleset, gameBuildId: meta.steamBuildId });
    expect(scenarios.scenarios).toHaveLength(meta.counts.scenarios);
    expect(sharedBuilds.builds).toHaveLength(meta.counts.sharedBuilds);
    const actual: Record<string, number> = {
      creatures: creatures.length, creaturesWithStats: creatures.filter((c) => c.hasStats).length,
      creaturesNew2_0: creatures.filter((c) => c.isNew2_0).length, traits: traits.length, materials: materials.length,
      spells: spells.length, spellsNew2_0: spells.filter((s) => s.isNew2_0).length, specs: specs.length, perks: perks.length,
      relics: relics.length, relicRankRows: relics.reduce((n, r) => n + r.ranks.length, 0), cards: cards.length,
      cardEffects: cards.reduce((n, c) => n + c.tiers.length, 0), artifactMods: artifactMods.length, gemProps: gemProps.length,
      gods: reference.godsAndRealms.length, avatars: reference.avatars.length, statuses: reference.statuses.length,
      minions: reference.minions.length, sharedBuilds: sharedBuilds.builds.length, scenarios: scenarios.scenarios.length,
    };
    expect(Object.keys(actual).sort()).toEqual(Object.keys(meta.counts).sort());
    for (const [key, count] of Object.entries(actual)) expect(meta.counts[key], key).toBe(count);
    for (const [name, list] of ENTITY_LISTS) expect(list.length, name).toBeGreaterThan(0);

    const rawMeta = meta as any;
    expect(Object.keys(rawMeta.coverage).sort()).toEqual([...ENTITY_LISTS.map(([name]) => name), 'scenarios'].sort());
    const bucketFor = (claims: SourceClaim[], usageKinds: Set<string>): string => {
      const evidences = new Set<string>();
      for (const c of claims) {
        if (usageKinds.has(c.kind)) continue;
        if (c.confidence === 'unknown' || !c.evidence || c.evidence === 'none') continue;
        evidences.add(c.evidence);
      }
      if (evidences.has('game-files') && evidences.has('wiki')) return 'gameAndWiki';
      if (evidences.has('game-files')) return 'gameOnly';
      if (evidences.has('wiki')) return 'wikiOnly';
      return 'unknownOnly';
    };
    for (const [name, list] of ENTITY_LISTS) {
      const bySource = { gameOnly: 0, wikiOnly: 0, gameAndWiki: 0, unknownOnly: 0 };
      const usageKinds = name === 'materials' ? new Set(['traitSlot']) : name === 'traits' ? new Set(['fusion', 'traitSlot', 'nether']) : new Set<string>();
      for (const entity of list) bySource[bucketFor(claimsOf(entity), usageKinds) as keyof typeof bySource] += 1;
      const unknownOnly = bySource.unknownOnly;
      const expected: Record<string, unknown> = { total: list.length, sourced: list.length - unknownOnly, unknownOnly, bySource };
      if (name === 'creatures') expected.withStats = creatures.filter((c) => c.hasStats || !!c.baseStats).length;
      expect(rawMeta.coverage[name], name).toEqual(expected);
    }
    const scenarioSourced = scenarios.scenarios.filter((s) => (s.provenance ?? []).some((c) => c.confidence !== 'unknown' && c.evidence !== 'none' && c.evidence.trim().length > 0)).length;
    expect(rawMeta.coverage.scenarios).toMatchObject({
      total: scenarios.scenarios.length, sourced: scenarioSourced, unknownOnly: scenarios.scenarios.length - scenarioSourced,
      readiness: {
        dataBacked: scenarios.scenarios.filter((s) => s.statsPolicy === 'data-backed').length,
        proxy: scenarios.scenarios.filter((s) => s.statsPolicy === 'proxy').length,
        profileOnly: scenarios.scenarios.filter((s) => s.statsPolicy === 'profile-only').length,
      },
    });
    expect(rawMeta.coverage.materials).toMatchObject({ total: materials.length, sourced: materials.length - 17, unknownOnly: 17 });
    expect(rawMeta.coverage.traits).toMatchObject({ total: traits.length, sourced: traits.length - 17, unknownOnly: 17 });
  });

  it('matches verified text confidence and canonical names without typo duplicates', () => {
    const cardTierCount = cards.reduce((n, c) => n + c.tiers.length, 0);
    const relicRankCount = relics.reduce((n, r) => n + r.ranks.length, 0);
    expect(meta.textConfidence).toEqual({
      traitsVerified: traits.filter((t) => t.textConfidence === 'verified').length, traitsTotal: traits.length,
      spellsVerified: spells.filter((s) => s.textConfidence === 'verified').length, spellsTotal: spells.length,
      perksVerified: perks.filter((p) => p.textConfidence === 'verified').length, perksTotal: perks.length,
      cardEffectsVerified: cardTierCount, cardEffectsTotal: cardTierCount,
      relicRanksVerified: relicRankCount, relicRanksTotal: relicRankCount,
      artifactModsVerified: artifactMods.length, artifactModsTotal: artifactMods.length,
      gemPropsVerified: gemProps.length, gemPropsTotal: gemProps.length,
    });
    expect(meta.textConfidence).toEqual({
      traitsVerified: 1780, traitsTotal: 1780, spellsVerified: 747, spellsTotal: 747, perksVerified: 661, perksTotal: 661,
      cardEffectsVerified: 465, cardEffectsTotal: 465, relicRanksVerified: 310, relicRanksTotal: 310,
      artifactModsVerified: 64, artifactModsTotal: 64, gemPropsVerified: 28, gemPropsTotal: 28,
    });
    expect(perks.every((p) => p.textConfidence === 'verified')).toBe(true);

    const names = new Set(creatures.map((c) => c.name));
    for (const alias of ['Abacus Mimic', 'Avarita Sin', 'Bashloack']) expect(names.has(alias)).toBe(false);
    for (const canonical of ['Abacus', 'Avaritia Sin', 'Bashcloak']) expect(names.has(canonical)).toBe(true);
    const scoundrel = traits.filter((t) => /^scoundrel/i.test(t.name));
    expect(scoundrel.map((t) => t.name)).toEqual(["Scoundrel's Strike"]);
    expect(Object.keys(scoundrel[0].tags).length).toBeGreaterThan(0);
    expect(materials.some((m) => /^no material exists$/i.test(m.name))).toBe(false);
    const materialNames = new Set(materials.map((m) => m.name));
    for (const bad of ['Tetsu-Oyakodon', 'Opalscent Eye', 'Berseker Sweat', 'Gloopidator Gel', 'Voltatic Pelt', 'Faded Garnet']) {
      expect(materialNames.has(bad)).toBe(false);
    }
    for (const good of ['Armored Eggshell', 'Opalescent Eye', 'Berserker Sweat', 'Gloopdiator Gel', 'Voltaic Pelt', 'Fading Garnet']) {
      expect(materialNames.has(good), good).toBe(true);
    }
    const perkByName = new Map(perks.map((p) => [p.name, p]));
    expect(perkByName.get('Empowerment')?.text).toBe('Your creatures cast their Rune spells 1 additional time(s).');
    expect(perkByName.get('Anguish Through Awareness')?.text).toContain('per rank');
  });
});

describe('referential integrity', () => {
  it('resolves entity references, claims, perk trees, signature creatures and anointment rules', () => {
    const traitIds = new Set(traits.map((t) => t.id));
    const materialIds = new Set(materials.map((m) => m.id));
    expect(creatures.filter((c) => c.traitId && !traitIds.has(c.traitId)).map((c) => c.id)).toEqual([]);
    expect(creatures.filter((c) => c.materialId && !materialIds.has(c.materialId)).map((c) => c.id)).toEqual([]);
    expect(traits.filter((t) => t.materialId && !materialIds.has(t.materialId)).map((t) => t.id)).toEqual([]);
    expect(materials.filter((m) => m.acquisition.length === 0).map((m) => m.id)).toEqual([]);

    const validConfidence = new Set(['verified', 'official', 'community', 'unknown']);
    for (const [name, list] of ENTITY_LISTS) {
      for (const entity of list) {
        const claims = claimsOf(entity);
        expect(claims.length, `${name}:${entity.id}`).toBeGreaterThan(0);
        for (const c of claims) {
          expect(typeof c.label === 'string' && !!c.label.trim() && typeof c.evidence === 'string' && !!c.evidence.trim(), `${name}:${entity.id}`).toBe(true);
          expect(validConfidence.has(c.confidence), `${name}:${entity.id}`).toBe(true);
        }
      }
    }

    const perkById = new Map(perks.map((p) => [p.id, p]));
    const specById = new Map(specs.map((s) => [s.id, s]));
    for (const spec of specs) {
      expect(spec.perkIds.length, spec.id).toBeGreaterThanOrEqual(1);
      expect(new Set(spec.perkIds).size, spec.id).toBe(spec.perkIds.length);
      for (const id of spec.perkIds) {
        expect(perkById.get(id), `${spec.id} -> ${id}`).toMatchObject({ specId: spec.id, specName: spec.name });
      }
    }
    for (const perk of perks) {
      expect(specById.get(perk.specId)?.perkIds, perk.id).toContain(perk.id);
      expect(Number.isInteger(perk.ranks) && perk.ranks > 0, perk.id).toBe(true);
      expect(Number.isFinite(perk.costPerRank) && perk.costPerRank >= 0, perk.id).toBe(true);
    }
    expect(perks.filter((p) => p.costPerRank === 0).every((p) => p.id.startsWith('perk:unassigned:'))).toBe(true);
    expect(specs.reduce((n, s) => n + s.perkIds.length, 0)).toBe(perks.length);
    expect(perks.filter((p) => p.id.startsWith('perk:unassigned:')).length).toBeGreaterThan(0);

    const creatureById = new Map(creatures.map((c) => [c.id, c]));
    const signature = specs.filter((s) => s.signatureCreatureId);
    expect(signature.map((s) => s.id).sort()).toEqual(['spec:animator', 'spec:grovetender', 'spec:mermaid']);
    expect(signature.map((s) => [s.id, s.signatureCreatureId, creatureById.get(s.signatureCreatureId!)?.name])).toEqual([
      ['spec:animator', 'creature:animatus', 'Animatus'],
      ['spec:grovetender', 'creature:herbling', 'Herbling'],
      ['spec:mermaid', 'creature:benthic-guardian', 'Benthic Guardian'],
    ]);
    expect(specs.find((s) => s.id === 'spec:engineer')?.signatureCreatureId).toBeUndefined();

    const excluded = [...rules.anointmentRules.excludedPerks].sort();
    expect(excluded.length).toBeGreaterThan(0);
    const byName = new Map(perks.map((p) => [p.name, p]));
    for (const name of excluded) expect(byName.get(name)?.anointmentEligible, name).toBe(false);
    expect(perks.filter((p) => p.anointmentExcludedBy2_0).map((p) => p.name).sort()).toEqual(excluded);
    expect(perks.filter((p) => p.ascension && p.anointmentEligible)).toEqual([]);
    expect(perks.filter((p) => !p.ascension && !p.anointmentEligible).map((p) => p.name).sort())
      .toEqual([...excluded, ...rules.anointmentRules.nonAnointmentPerks].sort());
    expect(perks.filter((p) => p.anointmentEligible).length).toBeGreaterThan(0);
  });

  it('validates relics, cards, artifact catalogs, God Shop/gem sources, reference data and gaps', () => {
    expect(rules.relicRules.perkRanks).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(relics).toHaveLength(meta.counts.relics);
    for (const relic of relics) {
      expect(relic.ranks.map((r) => r.rank), relic.name).toEqual(rules.relicRules.perkRanks);
      expect(relic.ranks.every((r) => r.text.trim().length > 0), relic.name).toBe(true);
    }
    expect(cards).toHaveLength(meta.counts.cards);
    for (const card of cards) {
      expect(card.tiers.map((t) => t.tier), card.family).toEqual([1, 2, 3]);
      expect(card.tiers.every((t) => Number.isFinite(t.required) && t.required > 0 && t.text.trim().length > 0), card.family).toBe(true);
      expect(card.tiers[0].required, card.family).toBeLessThan(card.tiers[1].required);
      expect(card.tiers[1].required, card.family).toBeLessThan(card.tiers[2].required);
    }
    const req = (family: string) => cards.find((c) => c.family === family)?.tiers.map((t) => t.required);
    expect(req('Abomination')).toEqual([2, 5, 8]);
    expect(req('Golem')).toEqual([3, 7, 11]);

    expect(artifactMods).toHaveLength(meta.counts.artifactMods);
    expect(gemProps).toHaveLength(meta.counts.gemProps);
    expect(new Set(artifactMods.map((m) => m.key)).size).toBe(artifactMods.length);
    expect(new Set(gemProps.map((g) => g.key)).size).toBe(gemProps.length);
    const byKey = new Map(artifactMods.map((m) => [m.key, m]));
    expect(byKey.get('SAVAGEONDAMAGE')?.materialName).toBe('Slate of Savagery');
    expect(byKey.get('SLEEPONDAMAGE')?.materialName).toBe('Curio of Slumbering');
    const onDamage = artifactMods.filter((m) => m.key.endsWith('ONDAMAGE'));
    expect(onDamage.length).toBeGreaterThan(0);
    for (const mod of onDamage) expect(mod.materialName, mod.key).toMatch(/^(Slate|Curio) of /);
    const byCategory = artifactMods.reduce<Record<string, number>>((acc, mod) => {
      acc[mod.category] = (acc[mod.category] ?? 0) + 1;
      return acc;
    }, {});
    expect(Object.values(byCategory).reduce((a, b) => a + b, 0)).toBe(artifactMods.length);
    for (const category of Object.keys(byCategory)) expect(artifactMods.some((m) => m.category === category), category).toBe(true);
    for (const key of ['SWAPCHAOS', 'SWAPDEATH', 'SWAPLIFE', 'SWAPNATURE', 'SWAPSORCERY']) {
      expect(gemProps.some((g) => g.key === key), key).toBe(true);
    }
    const ar = rules.artifactRules as any;
    expect(ar).toMatchObject({
      innateStatSlot: 1, statSlotsSocketable: 3, statSlotsTotal: 4, statSlotsDocumented: 3,
      statSlotExplanation: "Innate artifact stat + 3 socketed Stat Slots (tiers 3, 10, 35); Codex's 4 includes the innate stat.",
    });
    expect(ar.statSlotDiscrepancy).toMatch(/Resolved/);

    const shopClaims = (x: EntityWithClaims) => claimsOf(x).filter((c) => c.kind === 'godShop');
    const matsWith = materials.filter((m) => shopClaims(m).length > 0);
    expect(matsWith.length).toBeGreaterThan(0);
    expect(traits.filter((t) => shopClaims(t).length > 0)).toHaveLength(matsWith.length);
    for (const c of matsWith.flatMap(shopClaims)) {
      const god = c.label!.slice(0, -' God Shop'.length);
      const rank = /^Favor Rank (\d+)/.exec(c.cost!)![1];
      expect(c).toMatchObject({
        location: c.label, prerequisites: `Reach Favor Rank ${rank} with ${god}`, evidence: 'wiki',
      });
      expect(c.evidenceUrl).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\//);
      expect(c.evidenceUrl).not.toContain('Spell_Gems');
    }
    const byMat = new Map(materials.map((m) => [m.name, m]));
    expect(shopClaims(byMat.get('Observer Wind')!)[0]).toMatchObject({
      label: 'Aeolian God Shop', cost: 'Favor Rank 3 · 10 Emblems', evidenceUrl: 'https://siralimultimate.wiki.gg/wiki/Aeolian',
    });
    expect(byMat.get('Cerebral Wind')?.id).toBe('material:impedance');
    expect(byMat.has('Impedance')).toBe(false);
    for (const name of ['Death Axe', 'War Axe']) expect(shopClaims(byMat.get(name)!), name).toEqual([]);
    expect(matsWith.flatMap(shopClaims).some((c) => c.label === 'Azural God Shop')).toBe(true);

    expect(new Set(gemProps.map((g) => `${g.materialName}|${g.god}`)).size).toBeGreaterThan(0);
    for (const g of gemProps) {
      expect((g as any).favorRank, g.id).toBe(4);
      expect(g.acquisition.find((c) => c.kind === 'gemMaterial'), g.id).toMatchObject({
        location: `${g.god} God Shop`, cost: 'Favor Rank 4 · 1 Emblem in 2.0', prerequisites: `Reach Favor Rank 4 with ${g.god}`,
      });
    }

    const realms = (reference as any).realms as any[];
    expect(realms.length).toBeGreaterThan(0);
    for (const r of realms) {
      expect(r.god && Array.isArray(r.roamingRaces) && r.roamingRaces.length > 0, r.name).toBe(true);
      expect(r.sourceUrl, r.name).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\//);
    }
    expect(realms.find((r) => r.name === "Gambler's Hive")?.objectEncounters).toEqual([{ race: 'Luckmantria', object: 'House of Cards' }]);
    const props = (reference as any).realmProperties as any[];
    expect(props.length).toBeGreaterThan(0);
    expect(new Set(props.map((p) => p.tag)).size).toBeGreaterThan(0);
    for (const p of props) {
      expect(['Enemy', 'Player', 'Realm'], p.name).toContain(p.target);
      expect(p.name.trim().length && p.text.trim().length, p.tag).toBeGreaterThan(0);
    }
    expect(props.find((p) => p.tag === 'realmprop_e_alwayscrit')).toMatchObject({ target: 'Enemy', name: 'Always Critical Damage', hidden: true });

    const gaps = meta.gaps.join('\n');
    for (const removed of ['Artifact fourth Stat Slot', 'Shared builds:', 'Card-set collection counts use the wiki']) {
      expect(gaps).not.toContain(removed);
    }
    expect(gaps).toMatch(/17 Backer-family trait materials/);
    expect(gaps).toMatch(/God Shops: 2 of the 207 regular god-shop creature materials \(Death Axe and War Axe, Azural\)/);
    expect(gaps).not.toMatch(/not yet consumed|not yet simulated/);
  });
});

describe('scenario library', () => {
  const list = scenarios.scenarios;
  const byCat = (cat: ScenarioDef['category']) => list.filter((s) => s.category === cat);
  const creatureById = new Map(creatures.map((c) => [c.id, c]));
  const traitIds = new Set(traits.map((t) => t.id));
  const spellIds = new Set(spells.map((s) => s.id));
  const gemPropIds = new Set(gemProps.map((g) => g.id));
  const realmNames = new Set(reference.godsAndRealms.map((g) => g.realm));
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  it('matches category counts and validates unique ids, contracts, enemies and provenance', () => {
    expect(scenarios.meta).toMatchObject({ snapshot: meta.snapshot, ruleset: meta.ruleset, gameBuildId: meta.steamBuildId });
    const expectedCounts = {
      total: list.length, realm: byCat('realm').length, story: byCat('story').length, nether: byCat('nether').length,
      gate: byCat('gate').length, master: byCat('master').length, falsegod: byCat('falsegod').length,
    };
    expect(scenarios.meta.counts).toEqual(expectedCounts);
    expect(meta.counts.scenarios).toBe(expectedCounts.total);
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
    const categories = new Set(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    const confidences = new Set(['verified', 'template', 'profile', 'derived', 'proxy']);
    const policies = new Set(['data-backed', 'mixed', 'proxy', 'profile-only']);
    const evidenceSet = new Set(['game-files', 'wiki', 'derived']);
    const provConfidences = new Set(['verified', 'official', 'community', 'profile', 'template', 'derived', 'proxy']);
    for (const s of list) {
      expect(s.id.trim() && s.name.trim() && s.description.trim(), s.id).toBeTruthy();
      expect(categories.has(s.category) && confidences.has(s.confidence) && policies.has(s.statsPolicy), s.id).toBe(true);
      expect(s.objective, s.id).toBe('clear');
      expect(s.waves.length, s.id).toBeLessThanOrEqual(10);
      if (s.statsPolicy === 'profile-only') expect(s.waves, s.id).toEqual([]);
      expect(s.provenance?.length, s.id).toBeGreaterThan(0);
      for (const c of s.provenance ?? []) {
        expect(c.kind.trim() && c.label.trim(), s.id).toBeTruthy();
        expect(evidenceSet.has(c.evidence), `${s.id}: ${c.evidence}`).toBe(true);
        expect(provConfidences.has(c.confidence), `${s.id}: ${c.confidence}`).toBe(true);
        if (c.sourceUrl) {
          expect(c.sourceUrl).toMatch(/^https:\/\//);
          expect(['siralimultimate.wiki.gg', 'wikiwiki.jp']).toContain(new URL(c.sourceUrl).hostname);
        }
      }
      for (const wave of s.waves) {
        expect(wave.enemies.length, s.id).toBeLessThanOrEqual(6);
        for (const [idx, e] of wave.enemies.entries()) {
          if (e.creatureId === null) {
            expect(s.category, s.id).toBe('gate');
            expect(e).toMatchObject({ isBoss: true, label: 'Gate god — Avatar-backed template' });
            expect(e.proxyClass).toMatch(/^(Chaos|Death|Life|Nature|Sorcery)$/);
            expect(e.proxyStats).toBeTruthy();
            continue;
          }
          const c = creatureById.get(e.creatureId);
          expect(c?.hasStats && !!c?.baseStats, `${s.id}: ${idx}: ${e.creatureId}`).toBe(true);
          if (e.fusionId) expect(creatureById.has(e.fusionId)).toBe(true);
          for (const tid of e.traitIds ?? []) expect(traitIds.has(tid), tid).toBe(true);
          for (const g of e.gems ?? []) {
            expect(spellIds.has(g.spellId), g.spellId).toBe(true);
            expect(Number.isInteger(g.tier) && g.tier >= 1 && g.tier <= 15).toBe(true);
            for (const pid of g.propertyIds ?? []) expect(gemPropIds.has(pid), pid).toBe(true);
          }
        }
      }
    }
    const blob = JSON.stringify(scenarios);
    expect(blob).not.toMatch(/rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i);
    expect(blob.includes('\uFFFD')).toBe(false);
    expect(index.scenarioById.size).toBe(list.length);
    for (const s of list) expect(index.scenarioById.get(s.id)).toBe(s);
  });

  it('covers masters, Gate gods and realm packs with data-backed creatures', () => {
    const creatureById = new Map(creatures.map((c) => [c.id, c]));
    const masters = byCat('master');
    expect(masters).toHaveLength(156);
    expect(new Set(masters.map((m) => m.name)).size).toBe(156);
    for (const s of masters) {
      expect(s.name.startsWith('Master of '), s.id).toBe(true);
      expect(s).toMatchObject({ confidence: 'template', statsPolicy: 'data-backed' });
      expect(s.waves).toHaveLength(1);
      expect(s.waves[0].enemies).toHaveLength(6);
      for (const e of s.waves[0].enemies) expect(creatureById.get(e.creatureId!)?.baseStats, `${s.id}: ${e.creatureId}`).toBeTruthy();
      expect(s.provenance?.some((c) => c.kind === 'wiki-team' && c.confidence === 'community')).toBe(true);
    }
    expect(masters.filter((m) => {
      const ids = m.waves[0].enemies.map((e) => e.creatureId);
      return new Set(ids).size < ids.length;
    })).toHaveLength(33);
    expect((masters.find((m) => m.id === 'master:asura') as any)?.masterName).toBe('Apok');
    expect(masters.find((m) => m.id === 'master:asura')).toMatchObject({ masteryTraitId: 'trait:master-of-asuras' });

    const gate = byCat('gate');
    expect(gate).toHaveLength(300);
    const levels = [100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500];
    const keys = ['health', 'attack', 'intelligence', 'defense', 'speed'] as const;
    const seen = new Set<string>();
    const traitGodById = new Map<string, string>();
    for (const s of gate) {
      const godRealm = reference.godsAndRealms.find((g) => s.group === `${g.god} — ${g.realm}`)!;
      const god = godRealm.god;
      const avatarRef = (reference.avatars as any[]).find((a) => a.avatar.toLowerCase().replace(/[^a-z0-9]+/g, '') === god.toLowerCase().replace(/[^a-z0-9]+/g, ''))!;
      const avatarCreature = creatures.find((c) => c.name.toLowerCase().replace(/[^a-z0-9]+/g, '') === god.toLowerCase().replace(/[^a-z0-9]+/g, ''))!;
      expect(avatarRef && avatarCreature?.baseStats, s.id).toBeTruthy();
      expect(s).toMatchObject({ realm: godRealm.realm, realmDepth: 240, confidence: 'template', statsPolicy: 'proxy', allyLevel: 100 });
      const d = s.difficulty!;
      expect(s.enemyLevel, s.id).toBe(levels[d - 1]);
      expect(s.id, s.id).toBe(`gate:${slug(god)}:d${d}`);
      seen.add(`${god}|${d}`);
      for (const tag of ['gate', 'gotg', 'avatar-backed']) expect(s.tags).toContain(tag);
      expect((s as any).avatarCreatureId).toBe(avatarCreature.id);
      expect((s as any).ultimateSpellId && spellIds.has((s as any).ultimateSpellId), s.id).toBe(true);
      expect((s as any).traitId, s.id).toMatch(/^gotg:/);
      traitGodById.set(god, (s as any).traitId);
      expect((s as any).gateModifiers, s.id).toEqual({ indirectDamageReductionPct: 65 });
      expect(s.waves).toHaveLength(1);
      expect(s.waves[0].enemies).toHaveLength(6);
      const [proxy, ...rest] = s.waves[0].enemies;
      expect(proxy).toMatchObject({ creatureId: null, isBoss: true, label: 'Gate god — Avatar-backed template', proxyClass: avatarCreature.klass });
      for (const k of keys) expect(proxy.proxyStats?.[k], `${s.id}:${k}`).toBe(avatarCreature.baseStats![k]);
      const companionIds = rest.map((e) => e.creatureId!);
      expect(new Set(companionIds).size, s.id).toBe(5);
      for (const cid of companionIds) expect(creatureById.get(cid)?.hasStats, `${s.id}:${cid}`).toBe(true);
      expect(s.unmodeled?.some((u) => /representative draw from pool/i.test(u)), s.id).toBe(true);
      expect(s.unmodeled?.some((u) => /ultimate spell/i.test(u)), s.id).toBe(true);
      expect(s.provenance?.some((c) => c.kind === 'wiki-gate-god' && c.sourceUrl?.includes('Gate_of_the_Gods')), s.id).toBe(true);
    }
    expect(seen.size).toBe(300);
    expect(new Set(traitGodById.values()).size).toBe(30);
    expect(scenarios.meta).toMatchObject({ gateModifiers: { indirectDamageReductionPct: 65 } });

    const realmAll = byCat('realm');
    expect(realmAll).toHaveLength(296);
    const realmProxies = realmAll.filter((s) => s.id.startsWith('realm:proxy:'));
    expect(realmProxies).toHaveLength(180);
    for (const s of realmProxies) {
      expect(s, s.id).toMatchObject({ statsPolicy: 'proxy', confidence: 'proxy', proxy: true, proxyKind: 'realm-rd-band-pack' });
      expect(s.realmDepth, s.id).toBeGreaterThanOrEqual(100);
      expect(s.realmDepth, s.id).toBeLessThanOrEqual(239);
      expect(s.waves).toHaveLength(1);
      const cids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(cids).toHaveLength(6);
      expect(new Set(cids).size).toBe(6);
      for (const cid of cids) expect(creatureById.get(cid)?.hasStats, `${s.id}:${cid}`).toBe(true);
    }
    const realm = realmAll.filter((s) => !s.id.startsWith('realm:proxy:'));
    expect(realm).toHaveLength(116);
    const families = realm.filter((s) => s.id.startsWith('realm:family:'));
    expect(new Set(families.map((s) => s.id))).toEqual(new Set([
      'realm:family:luckmantria', 'realm:family:unicorn', 'realm:family:wyvern', 'realm:family:pit-wraith', 'realm:family:arachnalisk',
    ]));
    for (const s of families) {
      expect(s).toMatchObject({ confidence: 'derived', statsPolicy: 'data-backed' });
      expect((s as any).encounterSource, s.id).toMatchObject({ kind: 'realm-object', count: 6 });
    }
    const packs = realm.filter((s) => s.id.startsWith('realm:pack:'));
    expect(packs).toHaveLength(111);
    for (const s of packs) {
      expect(s, s.id).toMatchObject({ confidence: 'derived', statsPolicy: 'data-backed' });
      expect(s.realm, s.id).toMatch(/./);
      expect(s.waves).toHaveLength(1);
      const ids = s.waves[0].enemies.map((e) => e.creatureId!);
      expect(ids, s.id).toHaveLength(6);
      expect(new Set(ids).size, s.id).toBe(6);
      for (const cid of ids) {
        const c = creatureById.get(cid)!;
        expect(c.hasStats && !!c.baseStats, `${s.id}:${cid}`).toBe(true);
        if (c.realmDepth != null) expect(c.realmDepth, `${s.id}:${cid}`).toBeLessThanOrEqual(s.realmDepth!);
        expect(c.acquisition.some((a) => a.kind === 'realm' && a.location === s.realm), `${s.id}:${cid}`).toBe(true);
      }
    }
  });
});

describe('shared builds library', () => {
  it('starts empty with the approved shard schema and removed legacy/guide artifacts', () => {
    expect(Object.keys(sharedBuilds).sort()).toEqual(['builds', 'meta']);
    expect(Object.keys(sharedBuilds.meta).sort()).toEqual(['count', 'generatedAt', 'note', 'reviewPolicy', 'schemaVersion']);
    expect(sharedBuilds.meta).toMatchObject({ schemaVersion: 1, reviewPolicy: 'owner-approved-shared-builds', count: 0 });
    expect(sharedBuilds.builds).toEqual([]);
    expect(meta.counts.sharedBuilds).toBe(0);
    expect(meta.snapshotNotes.sharedBuilds).toBeTruthy();
    expect(meta.gaps.some((g) => g.startsWith('Shared builds: '))).toBe(false);
    expect('communityBuilds' in meta.counts).toBe(false);
    expect('atlasGuides' in meta.counts).toBe(false);
    const root = new URL('../../', import.meta.url);
    for (const gone of ['public/data/communityBuilds.json', 'data/community', 'public/data/atlasGuides.json', 'data/guides']) {
      expect(fs.existsSync(new URL(gone, root)), gone).toBe(false);
    }
  });

});

describe('uniqueness and text quality', () => {
  it('has no duplicate ids/names/keys and no empty required text', () => {
    for (const [name, list] of ENTITY_LISTS) {
      const dups = list.map((x) => x.id).filter((id, i, ids) => ids.indexOf(id) !== i);
      expect(dups, name).toEqual([]);
    }
    const named: Array<[string, string[]]> = [
      ['creatures', creatures.map((c) => c.name)], ['traits', traits.map((t) => t.name)],
      ['materials', materials.map((m) => m.name)], ['spells', spells.map((s) => s.name)],
      ['specs', specs.map((s) => s.name)], ['perks', perks.map((p) => p.name)],
      ['relics', relics.map((r) => r.name)], ['cards', cards.map((c) => c.family)],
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
    expect(specs.filter((s) => new Set(s.perkIds).size !== s.perkIds.length).map((s) => s.id)).toEqual([]);
    expect(traits.filter((t) => !t.text.trim() || !t.name.trim()).map((t) => t.id)).toEqual([]);
    expect(spells.filter((s) => !s.text.trim() || !s.name.trim()).map((s) => s.id)).toEqual([]);
    expect(perks.filter((p) => !p.name.trim() || !p.text.trim()).map((p) => p.id)).toEqual([]);
    expect(cards.filter((c) => c.tiers.some((t) => !t.text.trim())).map((c) => c.id)).toEqual([]);
    expect(relics.filter((r) => r.ranks.some((t) => !t.text.trim())).map((r) => r.id)).toEqual([]);
  });

  it('has no mojibake and well-formed spell classes and names', () => {
    const shards: Record<string, unknown> = { meta, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios };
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
    const validClasses = new Set(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
    expect(spells.filter((s) => !validClasses.has(s.klass)).map((s) => s.id)).toEqual([]);
    const colorwave = spells.filter((s) => /^colorwave\b/i.test(s.name));
    if (colorwave.length > 0) {
      expect(new Set(colorwave.map((s) => s.id)).size).toBe(colorwave.length);
      expect(new Set(colorwave.map((s) => s.name)).size).toBe(colorwave.length);
    }
  });
});

describe('wiki coverage rebuild', () => {
  it('gives every creature base stats, Avatar sources and canonical aliases', () => {
    expect(creatures.length).toBe(meta.counts.creatures);
    expect(creatures.filter((c) => !c.hasStats || !c.baseStats)).toEqual([]);
    expect(meta.counts.creaturesWithStats).toBe(creatures.length);
    const avatars = creatures.filter((c) => c.family === 'Avatar');
    expect(avatars.length).toBeGreaterThan(0);
    expect(avatars.every((c) => c.hasStats && !!c.baseStats && c.realmDepth != null)).toBe(true);
    expect(creatures.find((c) => c.name === 'Caliban')?.realmDepth).toBe(591);
    expect(avatars.find((c) => c.name === '4080')?.baseStats).toMatchObject({ health: 38, attack: 18, intelligence: 18, defense: 18, speed: 18 });
    for (const c of avatars) {
      const gotg = c.acquisition.find((a) => a.kind === 'gotg');
      expect(gotg, c.name).toMatchObject({ confidence: 'verified' });
      expect(gotg?.evidenceUrl, c.name).toMatch(/\/wiki\/.+\/Avatar$/);
    }
    const nightmare = creatures.find((c) => c.name === 'Nightmare')!;
    expect(nightmare.baseStats).toMatchObject({ health: 35, attack: 25, intelligence: 20, defense: 20, speed: 20 });
    expect(nightmare.realmDepth).toBe(20);
    expect(nightmare.acquisition.some((a) => a.kind === 'exotic')).toBe(true);
    const possum = creatures.find((c) => c.id === 'creature:phenominal-possum')!;
    expect(possum).toMatchObject({ name: 'Phenomenal Possum', traitName: "Don't Touch My Garbage", materialName: 'Filthy Gem', realmDepth: 20 });
    expect(creatures.some((c) => c.name === 'Phenominal Possum')).toBe(false);
    expect(traits.find((t) => t.id === 'trait:don-t-touch-my-garbage')?.creature).toBe('Phenomenal Possum');
    expect(materials.find((m) => m.id === 'material:filthy-gem')?.owners).toContain('Phenomenal Possum');
  });

});

describe('rules.json integrity', () => {

  it('keeps Gate of the Gods, spec/spell claims and source evidence clean', () => {
    const gotg = creatures.filter((c) => c.acquisition.some((a) => a.kind === 'gotg'));
    expect(gotg).toHaveLength(32);
    expect(gotg.filter((c) => c.race === 'Avatar')).toHaveLength(31);
    expect(gotg.filter((c) => c.race === 'Godspawn')).toHaveLength(1);
    for (const c of gotg) {
      expect(c.acquisition.some((a) => a.kind === 'realm' && /Gate of the Gods/.test(a.label)), c.name).toBe(false);
      if (c.race === 'Avatar') expect(c.acquisition.some((a) => a.kind === 'gotg' && a.confidence === 'verified'), c.name).toBe(true);
      else expect(c.acquisition.some((a) => /Godspawn project/i.test(a.label)), c.name).toBe(true);
    }
    expect(creatures.find((c) => c.name === 'Benthic Guardian')?.acquisition.some((a) => a.kind === 'starter' && a.confidence !== 'unknown')).toBe(true);

    for (const s of specs) {
      const project = s.unlock.find((c) => c.kind === 'project');
      expect(project, s.name).toMatchObject({ confidence: 'verified', evidence: 'game-files' });
      expect(project?.detail ?? '').not.toMatch(/\(wiki|patch notes|compendium specialization description/i);
      expect(s.unlock.every((c) => c.evidence === 'game-files' || c.evidence === 'wiki'), s.name).toBe(true);
      expect(s.unlock.some((c) => (c.evidence as string) === 'patch-2.0'), s.name).toBe(false);
    }
    const colorwaves = spells.filter((s) => /^Colorwave /.test(s.name));
    expect(colorwaves).toHaveLength(5);
    for (const spell of colorwaves) {
      expect(spell.charges, spell.name).toBe(1);
      const claim = spell.acquisition.find((a) => /Spellweaver signature spell/i.test(a.label));
      expect(claim, spell.name).toMatchObject({ kind: 'special', evidence: 'wiki' });
      expect(claim?.evidenceUrl).toBe('https://siralimultimate.wiki.gg/wiki/Colorwave');
      expect(claim?.detail).toMatch(/no craftable inscription/i);
    }
    expect(spells.filter((s) => s.acquisition.every((a) => a.confidence === 'unknown'))).toEqual([]);

    expect(meta.sourceRegistry.map((s) => s.id).sort()).toEqual(['game-files', 'wiki']);
    expect(rules.sourceRegistry.map((s) => s.id)).toEqual(meta.sourceRegistry.map((s) => s.id));
    for (const [name, shard] of Object.entries({ meta, rules, reference, creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps })) {
      expect(JSON.stringify(shard), name).not.toMatch(/patch-2\.0|patch[- ]notes?|thylacinestudios/i);
    }
    const allowed = new Set(['game-files', 'wiki', 'none']);
    for (const [name, list] of ENTITY_LISTS) {
      for (const entity of list) {
        for (const claim of claimsOf(entity)) {
          expect(allowed.has(claim.evidence), `${name}:${entity.id}:${claim.evidence}`).toBe(true);
          if (claim.confidence === 'unknown') expect(claim.evidence, `${name}:${entity.id}`).toBe('none');
          else expect(claim.evidence, `${name}:${entity.id}`).not.toBe('none');
        }
      }
    }
    const forbidden = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
    for (const [name, shard] of Object.entries({ creatures, traits, materials, spells, specs, perks, relics, cards, artifactMods, gemProps, reference, rules, sharedBuilds, scenarios })) {
      expect(JSON.stringify(shard).match(forbidden)?.[0] ?? null, name).toBeNull();
    }
  });
});

describe('lazy data shards', () => {
  function stubFetchFromPublic(requested: string[]) {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      requested.push(url);
      const match = /data\/([A-Za-z0-9]+)\.json$/.exec(url);
      if (!match) return { ok: false, status: 404, json: async () => ({}) };
      const text = fs.readFileSync(new URL(`../../public/data/${match[1]}.json`, import.meta.url), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    }));
  }
  afterEach(() => vi.unstubAllGlobals());

  it('fills deferred shards in place without reindexing the core data', async () => {
    const requested: string[] = [];
    stubFetchFromPublic(requested);
    const core = await loadCoreAppData('http://localhost/');
    const idx = buildIndexes(core);
    const [deferredMaterials, deferredScenarios] = await Promise.all([
      loadDeferredShard('materials', 'http://localhost/'),
      loadDeferredShard('scenarios', 'http://localhost/'),
    ]);
    mergeDeferredShard(core, idx, { materials: deferredMaterials, scenarios: deferredScenarios });
    expect(core.materials).toHaveLength(deferredMaterials.length);
    expect(core.scenarios.scenarios).toHaveLength(deferredScenarios.scenarios.length);
    expect(idx.materialById.size).toBe(deferredMaterials.length);
    expect(idx.scenarioById.size).toBe(deferredScenarios.scenarios.length);
    for (const m of deferredMaterials) expect(idx.materialById.get(m.id)).toBe(m);
    for (const s of deferredScenarios.scenarios) expect(idx.scenarioById.get(s.id)).toBe(s);
  });
});
