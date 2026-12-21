// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAcquisitionGuide, GUIDE_PHASES, spellGatePhase, type BuildGuide } from './guide';
import { createEmptyBuild, createEmptySlot, makeEmptyGem, relicCostTotal, specPerks } from './build';
import { buildIndexes } from './data';
import type { AppData, CommunityBuildRecord } from './types';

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
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);
const library = data.communityBuilds.builds;
const named = (name: string): CommunityBuildRecord => {
  const found = library.find((b) => b.name === name);
  if (!found) throw new Error(`Community build not found: ${name}`);
  return found;
};
const guideFor = (b: CommunityBuildRecord) => buildAcquisitionGuide(b.build, data, index, { community: b });

const phaseOrder = GUIDE_PHASES.map((p) => p.id);
const shopItems = (guide: BuildGuide) => guide.shopping.flatMap((g) => g.items);
const allSteps = (guide: BuildGuide) => guide.phases.flatMap((p) => p.steps);
const namesIn = (guide: BuildGuide, category: string) =>
  (guide.shopping.find((g) => g.category === category)?.items ?? []).map((i) => i.name);

describe('acquisition guide on the community library', () => {
  it('builds a non-empty, well-ordered route and shopping list for all 334 community builds', () => {
    expect(library.length).toBe(334);
    for (const cb of library) {
      const guide = guideFor(cb);
      expect(guide.empty, cb.name).toBe(false);
      expect(guide.spec?.name ?? null, cb.name).toBe(cb.specName);
      // Community origin keeps the author, links and the "not encoded" list intact.
      expect(guide.community.kind, cb.name).toBe('community');
      expect(guide.community.author, cb.name).toBe(cb.author);
      expect(guide.community.stageLabel, cb.name).toBe(cb.stageLabel);
      expect(guide.community.sourceUrl, cb.name).toBe(cb.sourceUrl);
      expect(guide.community.plannerUrl, cb.name).toBe(cb.plannerUrl);
      expect(guide.community.missing, cb.name).toEqual(cb.extras.missing);
      expect(guide.community.directoryUrl).toMatch(/^https:\/\//);
      // Phases appear in fixed order and every step carries its own phase id.
      const order = guide.phases.map((ph) => phaseOrder.indexOf(ph.meta.id));
      expect(order, cb.name).toEqual([...order].sort((a, b) => a - b));
      for (const ph of guide.phases) {
        expect(ph.steps.length, `${cb.name} · ${ph.meta.title}`).toBeGreaterThan(0);
        for (const s of ph.steps) {
          expect(s.phase, `${cb.name} · ${s.title}`).toBe(ph.meta.id);
          expect(s.title.length, cb.name).toBeGreaterThan(3);
          expect(Array.isArray(s.claims), `${cb.name} · ${s.title}`).toBe(true);
        }
      }
      // Every creature (primaries + fusion partners) is in the shopping list with the right copy count.
      const creatureItems = guide.shopping.find((g) => g.category === 'Creatures')?.items ?? [];
      const expectedCounts = new Map<string, number>();
      const add = (name: string | undefined) => { if (name) expectedCounts.set(name, (expectedCounts.get(name) ?? 0) + 1); };
      for (const slot of cb.build.party) {
        if (!slot.creatureId) continue;
        add(index.creatureById.get(slot.creatureId)?.name);
        add(slot.fusionId ? index.creatureById.get(slot.fusionId)?.name : undefined);
      }
      expect(creatureItems.length, cb.name).toBe(expectedCounts.size);
      for (const item of creatureItems) {
        expect(item.qty, `${cb.name} · ${item.name}`).toBe(`×${expectedCounts.get(item.name)}`);
        expect(item.claims.length, `${cb.name} · ${item.name} claims`).toBeGreaterThan(0);
      }
      // Totals agree with the build rules.
      const piety = cb.build.relics.reduce((sum, r) => sum + (r.relicId ? relicCostTotal(r.rank, data).total : 0), 0);
      expect(guide.totals.piety, cb.name).toBe(piety);
      const perkPts = specPerks(cb.build, data).reduce((sum, perk) => sum + (cb.build.perkRanks[perk.id] ?? 0) * perk.costPerRank, 0);
      expect(guide.totals.perkPoints, cb.name).toBe(perkPts);
      expect(guide.totals.fusions, cb.name).toBe(cb.build.party.filter((s) => s.creatureId && s.fusionId).length);
      expect(guide.totals.anointments, cb.name).toBe(cb.build.anointments.length);
      expect(guide.totals.relics, cb.name).toBe(cb.build.relics.filter((r) => r.relicId && index.relicById.has(r.relicId)).length);
      // Planner links never encode Artifact types or mods, so community builds carry no invented Artifact crafting cost.
      expect(guide.totals.brimstone, cb.name).toBe(0);
      expect(allSteps(guide).some((s) => s.kind === 'artifact-craft'), cb.name).toBe(false);
      // Reference links are wiki pages or evidence URLs carried by claims.
      for (const l of guide.links) expect(l.url).toMatch(/^https:\/\//);
    }
  });

  it('walks Evoker — Chain Lightning Evoker (Guilds era, five Anointments, Artifact traits only)', () => {
    const cb = named('Chain Lightning Evoker');
    const guide = guideFor(cb);
    expect(cb.stage).toBe('guilds');
    const steps = allSteps(guide);
    expect(guide.totals).toMatchObject({
      brimstone: 0, piety: 0, relics: 0, anointments: 5, fusions: 6, creatures: 12, creatureCopies: 12,
    });
    // Spec unlock first, then artifact-trait material steps from the encoded Artifact traits.
    expect(steps[0].kind).toBe('spec');
    expect(steps[0].title).toBe('Unlock the Evoker specialization');
    const traitSteps = steps.filter((s) => s.kind === 'artifact-trait');
    expect(traitSteps).toHaveLength(6);
    expect(traitSteps.every((s) => s.phase === 'campaign')).toBe(true);
    expect(traitSteps.every((s) => s.title.startsWith('Socket trait material'))).toBe(true);
    // Every slot is fused, and no Artifact craft/tier steps are invented from the synthetic planner tiers.
    expect(steps.filter((s) => s.kind === 'fusion')).toHaveLength(6);
    expect(steps.some((s) => s.kind === 'artifact-tier')).toBe(false);
    // All five Anointments are Guilds-phase False God bounties.
    const anoints = steps.filter((s) => s.kind === 'anointment');
    expect(anoints).toHaveLength(5);
    expect(anoints.every((s) => s.phase === 'guilds')).toBe(true);
    expect(namesIn(guide, 'Traits & materials')).toHaveLength(6);
    expect(guide.shopping.find((g) => g.category === 'Perks & Anointments')?.items ?? []).toHaveLength(5);
    // No Relics/Cards/Guild targets encoded in this link.
    expect(namesIn(guide, 'Relics')).toEqual([]);
    expect(namesIn(guide, 'Cards')).toEqual([]);
    expect(namesIn(guide, 'Guild')).toEqual([]);
    expect(guide.phases.some((p) => p.meta.id === 'ascension')).toBe(false);
  });

  it('walks Evoker — Never Battle, Never Lose (Gate of the Gods era, six Relics at rank 1)', () => {
    const cb = named('Never Battle, Never Lose (Occultist Evoker)');
    const guide = guideFor(cb);
    expect(cb.stage).toBe('gotg');
    const steps = allSteps(guide);
    expect(guide.totals.relics).toBe(6);
    expect(guide.totals.piety).toBe(6 * relicCostTotal(1, data).total);
    const relicSteps = steps.filter((s) => s.kind === 'relic');
    expect(relicSteps).toHaveLength(6);
    expect(relicSteps.every((s) => s.title.startsWith('Unlock Relic '))).toBe(true);
    expect(relicSteps.every((s) => s.phase === 'poststory')).toBe(true);
    expect(steps.some((s) => s.title.startsWith('Rank '))).toBe(false);
    // Avatar creatures in the party land in the Gate phase with a Gate chip.
    const shallan = steps.find((s) => s.title === 'Get Shallan');
    expect(shallan).toBeTruthy();
    expect(shallan!.phase).toBe('gate');
    expect(shallan!.gate).toBe('Gate of the Gods');
    // Creature totalling: 6 primaries + 4 distinct fusion partners (Skyward Vulpes and Akara each appear twice).
    expect(guide.totals.creatures).toBe(10);
    expect(guide.totals.creatureCopies).toBe(12);
    expect(namesIn(guide, 'Relics')).toHaveLength(6);
  });

  it('walks Animator — Animator: Provoke Stack (Post-story era, partial Artifact traits, no Anointments or Relics)', () => {
    const cb = named('Animator: Provoke Stack');
    const guide = guideFor(cb);
    expect(cb.stage).toBe('post-story');
    const steps = allSteps(guide);
    expect(guide.totals).toMatchObject({ brimstone: 0, piety: 0, relics: 0, anointments: 0, fusions: 5, creatures: 11 });
    expect(steps.filter((s) => s.kind === 'artifact-trait')).toHaveLength(2);
    expect(steps.filter((s) => s.kind === 'gem')).toHaveLength(0);
    expect(namesIn(guide, 'Relics')).toEqual([]);
    expect(namesIn(guide, 'Spell Gems')).toEqual([]);
  });

  it('honours phase gates for creatures and spells across every community build', () => {
    for (const cb of library) {
      const guide = guideFor(cb);
      for (const ph of guide.phases) {
        for (const s of ph.steps) {
          if (s.kind === 'creature') {
            const name = s.title.replace(/^Get /, '').replace(/ ×\d+$/, '').toLowerCase();
            const c = index.creatureByName.get(name);
            if (!c) continue;
            const kinds = new Set(c.acquisition.map((a) => a.kind));
            if (kinds.has('starter')) expect(s.phase, `${cb.name} · ${s.title}`).toBe('unlock');
            if (kinds.has('guild') && !kinds.has('starter')) expect(s.phase, `${cb.name} · ${s.title}`).toBe('guilds');
            if (kinds.has('gotg')) expect(s.phase, `${cb.name} · ${s.title}`).toBe('gate');
            // RD chips never contradict the phase band.
            const m = s.gate?.match(/^RD (\d+)\+$/);
            if (m) {
              const rd = Number(m[1]);
              if (s.phase === 'story') expect(rd, `${cb.name} · ${s.title}`).toBeLessThanOrEqual(25);
              if (s.phase === 'campaign') expect(rd, `${cb.name} · ${s.title}`).toBeLessThanOrEqual(64);
              if (s.phase === 'poststory') expect(rd, `${cb.name} · ${s.title}`).toBeLessThanOrEqual(239);
              if (s.phase === 'gate') expect(rd, `${cb.name} · ${s.title}`).toBeLessThanOrEqual(414);
              if (s.phase === 'guilds') expect(rd, `${cb.name} · ${s.title}`).toBeGreaterThanOrEqual(415);
            }
          }
        }
      }
      // Creatures whose source is a Guild or the Gate never appear before that phase.
      const earlyCreatureSteps = guide.phases
        .filter((ph) => phaseOrder.indexOf(ph.meta.id) < phaseOrder.indexOf('guilds'))
        .flatMap((ph) => ph.steps.filter((s) => s.kind === 'creature'));
      for (const s of earlyCreatureSteps) {
        const c = index.creatureByName.get(s.title.replace(/^Get /, '').replace(/ ×\d+$/, '').toLowerCase());
        if (!c) continue;
        expect(c.acquisition.some((cl) => cl.kind === 'guild'), `${cb.name} · ${s.title}`).toBe(false);
      }
    }
  });

  it('gates Spell Gems and gem properties by when the spell is actually obtainable', () => {
    const guildSpell = data.spells.find((s) => s.acquisition.length > 0 && s.acquisition.every((c) => c.kind === 'guild' || c.kind === 'falseGod'));
    const avatarSpell = data.spells.find((s) => s.acquisition.length > 0 && s.acquisition.every((c) => c.kind === 'special' && /^Avatar of\b/i.test(c.label)));
    const storySpell = data.spells.find((s) => spellGatePhase(s) === 'story' && s.acquisition.length > 0);
    expect(guildSpell, 'guild spell').toBeTruthy();
    expect(avatarSpell, 'Avatar Ultimate spell').toBeTruthy();
    expect(storySpell, 'story spell').toBeTruthy();
    expect(spellGatePhase(guildSpell!)).toBe('guilds');
    expect(spellGatePhase(avatarSpell!)).toBe('gate');

    const props = data.gemProps.slice(0, 3).map((p) => p.id);
    const build = createEmptyBuild(data.meta.snapshot, 'Gem gate test');
    const source = named('Chain Lightning Evoker').build;
    build.specializationId = 'spec:evoker';
    build.party = source.party.map((slot, i) => ({ ...slot }));
    build.party[0].gems = [
      { ...makeEmptyGem(), spellId: guildSpell!.id, tier: 15, propertyIds: [props[0], props[1], props[2]] },
      { ...makeEmptyGem(), spellId: avatarSpell!.id, tier: 10, propertyIds: [props[0], props[1], null] },
      { ...makeEmptyGem(), spellId: storySpell!.id, tier: 5, propertyIds: [props[0], null, null] },
    ];
    build.party[1].artifact.typeId = 'sword';
    build.party[1].artifact.tier = 50;
    build.party[1].artifact.spellSlotId = avatarSpell!.id;

    const guide = buildAcquisitionGuide(build, data, index);
    const steps = allSteps(guide);
    const stepsOf = (kind: string, needle: string) => steps.filter((s) => s.kind === kind && s.title.includes(needle));

    // Guild-only spell: craft and every gem property bucket land in the Guilds phase, never earlier.
    expect(stepsOf('gem', `${guildSpell!.name} Spell Gem`).map((s) => s.phase)).toEqual(['guilds']);
    expect(stepsOf('gem-tier', 'to tier 15').map((s) => s.phase)).toEqual(['guilds']);
    const guildProp = data.gemProps.find((p) => p.id === props[2])!;
    expect(stepsOf('gem-prop', guildProp.name).map((s) => s.phase)).toEqual(['guilds']);
    // Avatar Ultimate spell: gem craft and Artifact Spell Slot both land in the Gate phase.
    expect(stepsOf('gem', `${avatarSpell!.name} Spell Gem`).map((s) => s.phase)).toEqual(['gate']);
    expect(stepsOf('artifact-spell', avatarSpell!.name).map((s) => s.phase)).toEqual(['gate']);
    // Story spell: craft and its first property stay in the story phase.
    expect(stepsOf('gem', `${storySpell!.name} Spell Gem`).map((s) => s.phase)).toEqual(['story']);

    // Authored Artifact plan produces the craft + tier ladder, and the shopping list records its Brimstone total.
    expect(steps.some((s) => s.kind === 'artifact-craft')).toBe(true);
    expect(steps.find((s) => s.kind === 'artifact-tier' && s.title.includes('tier 50'))?.phase).toBe('gate');
    expect(guide.totals.brimstone).toBeGreaterThan(0);
    expect(guide.shopping.find((g) => g.category === 'Artifacts')?.items[0]?.name).toMatch(/^Brimstone/);
  });

  it('handles empty, Any-spec and custom builds without inventing a specialization or source', () => {
    const empty = buildAcquisitionGuide(createEmptyBuild(data.meta.snapshot, 'Empty'), data, index);
    expect(empty.empty).toBe(true);
    expect(empty.phases).toEqual([]);
    expect(empty.shopping).toEqual([]);
    expect(empty.totals.brimstone).toBe(0);
    expect(empty.community.kind).toBe('custom');
    expect(empty.community.missing).toEqual([]);
    expect(empty.community.directoryUrl).toMatch(/^https:\/\//);

    // Any-spec community builds have no specialization and therefore no Unlock step.
    const anySpec = library.filter((b) => b.anySpec);
    expect(anySpec.length).toBeGreaterThan(0);
    for (const cb of anySpec) {
      const guide = guideFor(cb);
      expect(guide.spec, cb.name).toBeNull();
      expect(allSteps(guide).some((s) => s.kind === 'spec'), cb.name).toBe(false);
      expect(guide.community.author).toBe(cb.author);
    }

    // A custom copy that drops originCommunityId is treated as the user's own build.
    const source = named('Chain Lightning Evoker');
    const custom = {
      ...source.build,
      name: 'Custom half build',
      originCommunityId: undefined,
      party: source.build.party.map((s, i) => (i === 0 ? s : { ...createEmptySlot(), id: s.id })),
      relics: [],
      anointments: [],
    };
    const cg = buildAcquisitionGuide(custom, data, index);
    expect(cg.empty).toBe(false);
    expect(cg.community.kind).toBe('custom');
    expect(cg.community.author).toBeUndefined();
    expect(namesIn(cg, 'Creatures').length).toBeGreaterThanOrEqual(1);
    expect(namesIn(cg, 'Creatures').length).toBeLessThanOrEqual(2);
  });

  it('aggregates shopping entries by piece and keeps a single row per spell or trait material', () => {
    for (const cb of library) {
      const guide = guideFor(cb);
      const items = shopItems(guide);
      const keys = items.map((i) => `${i.name}|${i.qty}`);
      expect(new Set(keys).size, cb.name).toBe(items.length);
      const creatureItems = guide.shopping.find((g) => g.category === 'Creatures')?.items ?? [];
      for (const item of creatureItems) expect(item.qty, `${cb.name} · ${item.name}`).toMatch(/^×\d+$/);
    }
    // A spell present in two slots' Nether Stones and one Artifact Spell Slot still gets one aggregated row.
    const build = createEmptyBuild(data.meta.snapshot, 'Aggregate test');
    build.specializationId = 'spec:evoker';
    build.party = named('Chain Lightning Evoker').build.party.map((slot) => ({ ...slot }));
    const guildSpell = data.spells.find((s) => spellGatePhase(s) === 'guilds')!;
    build.party[0].artifact.typeId = 'sword';
    build.party[0].artifact.tier = 50;
    build.party[0].artifact.spellSlotId = guildSpell.id;
    build.party[0].nether = { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [guildSpell.id, null, null], extraGemSlots: 0, note: '' };
    build.party[1].nether = { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [guildSpell.id, null, null], extraGemSlots: 0, note: '' };
    const guide = buildAcquisitionGuide(build, data, index);
    const rows = shopItems(guide).filter((i) => i.name === guildSpell.name);
    expect(rows).toHaveLength(1);
    expect(rows[0].qty).toMatch(/1 Artifact Spell Slot \+ 2 Nether targets/);
  });
});
