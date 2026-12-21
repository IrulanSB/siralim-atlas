// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildAcquisitionGuide, creatureWhere, GUIDE_PHASES, phaseForRealmDepth, phaseForSharedStage, spellGatePhase,
  type BuildGuide,
} from './guide';
import { createEmptyBuild, createEmptySlot, makeEmptyGem, relicCostTotal, specPerks } from './build';
import { buildIndexes } from './data';
import type { AppData, AtlasGuideRecord, Build, SharedBuildRecord } from './types';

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

const phaseOrder = GUIDE_PHASES.map((p) => p.id);
const shopItems = (guide: BuildGuide) => guide.shopping.flatMap((g) => g.items);
const allSteps = (guide: BuildGuide) => guide.phases.flatMap((p) => p.steps);
const namesIn = (guide: BuildGuide, category: string) =>
  (guide.shopping.find((g) => g.category === category)?.items ?? []).map((i) => i.name);

function makeRecord(build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const slug = overrides.slug ?? 'synthetic-guide-build';
  return {
    id: overrides.id ?? `shared:${slug}`,
    slug,
    submissionId: null,
    name: overrides.name ?? 'Synthetic shared build',
    buildName: overrides.buildName ?? 'Evoker — Synthetic shared build',
    specId: overrides.specId !== undefined ? overrides.specId : build.specializationId,
    specName: overrides.specName !== undefined ? overrides.specName : 'Evoker',
    anySpec: overrides.anySpec ?? false,
    stage: overrides.stage ?? 'story',
    stageLabel: overrides.stageLabel ?? 'Story · RD 1–64',
    rd: overrides.rd ?? null,
    experimental: overrides.experimental ?? false,
    tags: overrides.tags ?? [],
    author: overrides.author ?? 'Submitter',
    credit: overrides.credit ?? 'Submitter Credit',
    description: overrides.description ?? 'A synthetic shared plan for guide tests.',
    reviewer: overrides.reviewer ?? 'Reviewer',
    reviewedAt: overrides.reviewedAt ?? '2026-12-01T00:00:00.000Z',
    approvedAt: overrides.approvedAt ?? '2026-12-02T00:00:00.000Z',
    publishedRevision: overrides.publishedRevision ?? 1,
    provenanceNote: overrides.provenanceNote ?? 'Synthetic provenance note',
    build,
    extras: overrides.extras ?? {
      fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [],
    },
    ...overrides,
  };
}

function dataWithShared(...records: SharedBuildRecord[]): AppData {
  return {
    ...data,
    sharedBuilds: {
      ...data.sharedBuilds,
      builds: records,
      meta: { ...data.sharedBuilds.meta, count: records.length },
    },
  };
}

function sampleBuild(specId = 'spec:evoker'): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Guide fixture build');
  build.specializationId = specId;
  return build;
}

function setPartyCreatures(build: Build, creatureIds: string[]): void {
  creatureIds.slice(0, 6).forEach((creatureId, i) => {
    build.party[i].creatureId = creatureId;
  });
}

describe('acquisition guide on synthetic shared builds', () => {
  it('maps every shared record field onto GuideOrigin and supports originSharedId lookup', () => {
    const build = sampleBuild();
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[0].fusionId = 'creature:diamond-paragon';
    build.relics = [{ id: 'r1', relicId: 'relic:arbiter', bearer: 0, rank: 10 }];
    build.anointments = ['perk:astrologer:ascendant'];
    build.cardTargets = { [data.cards[0].id]: 1 };
    build.guildTargets = { [data.reference.guilds[0].id]: 5 };

    const record = makeRecord(build, {
      id: 'shared:gate-evoker',
      slug: 'gate-evoker',
      name: 'Gate Evoker',
      buildName: 'Evoker — Gate Evoker',
      specId: 'spec:evoker',
      specName: 'Evoker',
      stage: 'guilds',
      stageLabel: 'Guilds · RD 415+',
      rd: 420,
      author: 'Author Name',
      credit: 'Credit Name',
      reviewer: 'Reviewer Name',
      reviewedAt: '2026-11-01T10:00:00.000Z',
      reviewerNote: 'Validated against snapshot.',
      approvedAt: '2026-11-02T11:00:00.000Z',
      description: 'Shared description.',
      mandatory: 'Mandatory setup text.',
      gate: 'Gate / acquisition notes.',
      weakness: 'Weakness notes.',
      setup: 'Setup notes.',
      whenToUse: 'When to use notes.',
      turnOrder: 'Turn order notes.',
      macros: 'Macro notes.',
      statPriorities: 'Stat priority notes.',
      matchups: 'Matchup notes.',
      changelog: 'Revision notes.',
      contentWarnings: ['Content warning one.', 'Content warning two.'],
      anointNotes: 'Anointment guidance.',
      relicNotes: 'Relic guidance.',
      sourceUrl: 'https://example.test/shared-post',
      plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=abc',
      provenanceNote: 'Owner-approved provenance.',
      tags: ['endgame', 'combo'],
      extras: {
        fusionCount: 1, anointmentCount: 1, relicCount: 1, netherTraitCount: 0,
        artifactTraitCount: 0, creatureCount: 1, missing: ['Cards', 'Spell Gems'],
      },
    });
    build.originSharedId = record.id;
    const sharedData = dataWithShared(record);

    const guide = buildAcquisitionGuide(build, sharedData, index);
    expect(guide.empty).toBe(false);
    expect(guide.origin.kind).toBe('shared');
    expect(guide.community).toBe(guide.origin);
    expect(guide.origin).toMatchObject({
      kind: 'shared',
      name: 'Gate Evoker',
      author: 'Author Name',
      credit: 'Credit Name',
      reviewer: 'Reviewer Name',
      reviewedAt: '2026-11-01T10:00:00.000Z',
      reviewerNote: 'Validated against snapshot.',
      approvedAt: '2026-11-02T11:00:00.000Z',
      sourceUrl: 'https://example.test/shared-post',
      plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=abc',
      stageLabel: 'Guilds · RD 415+',
      rd: 420,
      description: 'Shared description.',
      mandatory: 'Mandatory setup text.',
      gate: 'Gate / acquisition notes.',
      weakness: 'Weakness notes.',
      setup: 'Setup notes.',
      whenToUse: 'When to use notes.',
      turnOrder: 'Turn order notes.',
      macros: 'Macro notes.',
      statPriorities: 'Stat priority notes.',
      matchups: 'Matchup notes.',
      changelog: 'Revision notes.',
      contentWarnings: ['Content warning one.', 'Content warning two.'],
      anointNotes: 'Anointment guidance.',
      relicNotes: 'Relic guidance.',
      provenanceNote: 'Owner-approved provenance.',
      missing: ['Cards', 'Spell Gems'],
    });
    expect('directoryUrl' in guide.origin).toBe(false);
    expect('confidenceLabel' in guide.origin).toBe(false);
    expect('sourceLabel' in guide.origin).toBe(false);

    // Explicit opts are accepted as aliases of shared lookup.
    const explicit = buildAcquisitionGuide(build, data, index, { shared: record });
    expect(explicit.origin).toEqual(guide.origin);
    expect(buildAcquisitionGuide(build, data, index, { origin: record }).origin).toEqual(guide.origin);

    // Core guide output still aggregates the synthetic build pieces.
    expect(guide.phases.map((p) => p.meta.id)).toEqual(['unlock', 'story', 'campaign', 'poststory', 'guilds']);
    expect(guide.totals.relics).toBe(1);
    expect(guide.totals.piety).toBe(relicCostTotal(10, data).total);
    expect(guide.totals.anointments).toBe(1);
    expect(guide.totals.guildTargets).toBe(1);
    expect(guide.totals.creatures).toBe(2);
    expect(guide.totals.fusions).toBe(1);
    expect(guide.totals.cards).toBe(data.cards[0].tiers.find((t) => t.tier === 1)?.required ?? 0);
    expect(guide.totals.cards).toBeGreaterThan(0);
    expect(namesIn(guide, 'Relics')).toHaveLength(1);
    expect(namesIn(guide, 'Guild')).toHaveLength(1);
    const guildStep = allSteps(guide).find((s) => s.kind === 'guild');
    expect(guildStep?.claims[0]?.label).toBe('Siralim Ultimate Wiki — Guilds');
    expect(namesIn(guide, 'Cards')).toHaveLength(1);
    expect(namesIn(guide, 'Perks & Anointments')).toHaveLength(1);
    for (const l of guide.links) expect(l.url).toMatch(/^https:\/\//);
  });

  it('orders perk purchases and shopping rows by author pick order', () => {
    const build = sampleBuild('spec:evoker');
    build.party[0].creatureId = 'creature:aegis-angel';
    const perks = specPerks(build, data).filter((p) => !p.ascension).slice(0, 2);
    expect(perks).toHaveLength(2);
    build.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    build.perkOrder = [perks[1].id, perks[0].id];
    const guide = buildAcquisitionGuide(build, data, index);
    const step = allSteps(guide).find((s) => s.kind === 'perk');
    expect(step?.title).toContain('pick order');
    expect(step?.items?.map((item) => item.label)).toEqual([
      `#1 ${perks[1].name}`,
      `#2 ${perks[0].name} ×2`,
    ]);
    expect(step?.bullets?.some((b) => b.includes(`Recommended pick order: #1 ${perks[1].name} → #2 ${perks[0].name}`))).toBe(true);
    const shopPerks = guide.shopping.find((g) => g.category === 'Perks & Anointments')?.items ?? [];
    expect(shopPerks.map((item) => item.name)).toEqual([perks[1].name, perks[0].name]);
    expect(shopPerks[0].note).toContain('Pick order #1');
    expect(shopPerks[1].note).toContain('Pick order #2');
  });

  it('defaults optional strategy fields to empty strings on shared records', () => {
    const build = sampleBuild();
    build.party[0].creatureId = 'creature:aegis-angel';
    const record = makeRecord(build, {
      id: 'shared:bare-fields',
      slug: 'bare-fields',
      description: '',
      extras: { fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 1, missing: [] },
    });
    build.originSharedId = record.id;
    const guide = buildAcquisitionGuide(build, dataWithShared(record), index);
    expect(guide.origin.kind).toBe('shared');
    for (const field of [
      'description', 'mandatory', 'setup', 'gate', 'weakness', 'whenToUse', 'turnOrder', 'macros',
      'statPriorities', 'matchups', 'changelog', 'anointNotes', 'relicNotes', 'reviewerNote',
    ] as const) {
      expect(guide.origin[field], field).toBe('');
    }
    expect(guide.origin.contentWarnings).toEqual([]);
    expect(guide.origin.sourceUrl).toBeUndefined();
    expect(guide.origin.plannerUrl).toBeUndefined();
    expect(guide.origin.missing).toEqual([]);
  });

  it('uses custom origins for empty builds, custom builds and missing/legacy origins', () => {
    const empty = buildAcquisitionGuide(createEmptyBuild(data.meta.snapshot, 'Empty'), data, index);
    expect(empty.empty).toBe(true);
    expect(empty.phases).toEqual([]);
    expect(empty.shopping).toEqual([]);
    expect(empty.totals.brimstone).toBe(0);
    expect(empty.origin.kind).toBe('custom');
    expect(empty.origin.missing).toEqual([]);
    expect('directoryUrl' in empty.origin).toBe(false);
    expect(empty.community).toBe(empty.origin);
    expect(empty.origin.author).toBeUndefined();

    const custom = sampleBuild();
    custom.party[0].creatureId = 'creature:aegis-angel';
    const cg = buildAcquisitionGuide(custom, data, index);
    expect(cg.empty).toBe(false);
    expect(cg.origin.kind).toBe('custom');
    expect(cg.origin.author).toBeUndefined();
    expect(namesIn(cg, 'Creatures').length).toBeGreaterThanOrEqual(1);

    // Legacy saved copy: old originCommunityId is ignored; generated notes do not break the guide.
    const legacy = {
      ...custom,
      originCommunityId: 'community:legacy-copy',
      notes: 'Community build by Someone (Directory). Story · RD 1–64 · 2.0 era · high confidence. My note.',
    } as unknown as Build;
    const lg = buildAcquisitionGuide(legacy, data, index);
    expect(lg.origin.kind).toBe('custom');
    expect(lg.empty).toBe(false);

    // A dangling originSharedId falls back to a custom origin.
    const dangling: Build = { ...custom, originSharedId: 'shared:not-published' };
    expect(buildAcquisitionGuide(dangling, dataWithShared(makeRecord(sampleBuild())), index).origin.kind).toBe('custom');
  });

  it('walks a full synthetic shared build deterministically with phase ordering and shopping totals', () => {
    const build = sampleBuild('spec:animator');
    const creatures = data.creatures.filter((c) => c.acquisition.length > 0).slice(0, 12);
    for (let i = 0; i < 6; i += 1) {
      build.party[i].creatureId = creatures[i].id;
      build.party[i].fusionId = creatures[i + 6].id;
    }
    build.relics = [
      { id: 'rel_1', relicId: data.relics[0].id, bearer: 0, rank: 1 },
      { id: 'rel_2', relicId: data.relics[1].id, bearer: 1, rank: 5 },
    ];
    build.anointments = data.perks.filter((p) => p.anointmentEligible).slice(0, 2).map((p) => p.id);
    const record = makeRecord(build, {
      id: 'shared:full-synthetic',
      slug: 'full-synthetic',
      name: 'Full synthetic relay',
      specId: 'spec:animator',
      specName: 'Animator',
      stage: 'post-story',
      stageLabel: 'Post-story · RD 65+',
      rd: 90,
      extras: {
        fusionCount: 6, anointmentCount: 2, relicCount: 2, netherTraitCount: 0,
        artifactTraitCount: 0, creatureCount: 6, missing: ['Cards', 'Specialization perks'],
      },
    });
    const sharedData = dataWithShared(record);
    const guide = buildAcquisitionGuide(build, sharedData, index);
    const again = buildAcquisitionGuide(build, sharedData, index);
    expect(guide.origin).toEqual(again.origin);
    expect(guide.totals).toEqual(again.totals);
    expect(guide.empty).toBe(false);
    expect(guide.spec?.name).toBe('Animator');

    // Phases appear in fixed order and every step carries its own phase id.
    const order = guide.phases.map((ph) => phaseOrder.indexOf(ph.meta.id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const ph of guide.phases) {
      expect(ph.steps.length).toBeGreaterThan(0);
      for (const s of ph.steps) {
        expect(s.phase).toBe(ph.meta.id);
        expect(s.title.length).toBeGreaterThan(3);
        expect(Array.isArray(s.claims)).toBe(true);
      }
    }

    // Every creature (primaries + fusion partners) appears once in shopping with the right copy count.
    const expectedCounts = new Map<string, number>();
    for (const slot of build.party) {
      if (!slot.creatureId) continue;
      const primary = index.creatureById.get(slot.creatureId)!;
      expectedCounts.set(primary.name, (expectedCounts.get(primary.name) ?? 0) + 1);
      if (slot.fusionId) {
        const partner = index.creatureById.get(slot.fusionId)!;
        expectedCounts.set(partner.name, (expectedCounts.get(partner.name) ?? 0) + 1);
      }
    }
    const creatureItems = guide.shopping.find((g) => g.category === 'Creatures')?.items ?? [];
    expect(creatureItems).toHaveLength(expectedCounts.size);
    for (const item of creatureItems) {
      expect(item.qty).toBe(`×${expectedCounts.get(item.name)}`);
      expect(item.claims.length).toBeGreaterThan(0);
    }

    const piety = build.relics.reduce((sum, r) => sum + (r.relicId ? relicCostTotal(r.rank, data).total : 0), 0);
    expect(guide.totals).toMatchObject({
      brimstone: 0,
      piety,
      relics: 2,
      anointments: 2,
      fusions: 6,
      creatures: expectedCounts.size,
      creatureCopies: 12,
    });
    const perkPts = specPerks(build, data).reduce((sum, perk) => sum + (build.perkRanks[perk.id] ?? 0) * perk.costPerRank, 0);
    expect(guide.totals.perkPoints).toBe(perkPts);
    expect(allSteps(guide).some((s) => s.kind === 'artifact-craft')).toBe(false);
    expect(namesIn(guide, 'Relics')).toHaveLength(2);
    expect(namesIn(guide, 'Perks & Anointments')).toHaveLength(2);
    expect(guide.shopping.every((g) => g.items.length > 0)).toBe(true);
    const keys = shopItems(guide).map((i) => `${i.name}|${i.qty}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gates creatures, Spell Gems and gem properties by when they are actually obtainable', () => {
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
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[1].creatureId = 'creature:asura-blooddrinker';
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

    // Authored Artifact plan produces the craft + tier ladder, and shopping records its Brimstone total.
    expect(steps.some((s) => s.kind === 'artifact-craft')).toBe(true);
    const craftStep = steps.find((s) => s.kind === 'artifact-craft')!;
    const craftCopy = (craftStep.bullets ?? []).join(' ');
    expect(craftCopy).toContain('Innate artifact stat + 3 socketed Stat Slots (tiers 3, 10, 35)');
    expect(craftCopy).toContain("the Codex's 4 includes the innate stat");
    expect(craftCopy).toContain('Stat Slot I at 3');
    expect(craftStep.bullets?.join(' ')).not.toMatch(/verified|official|patch notes/i);
    expect(steps.find((s) => s.kind === 'artifact-tier' && s.title.includes('tier 50'))?.phase).toBe('gate');
    expect(guide.totals.brimstone).toBeGreaterThan(0);
    expect(guide.shopping.find((g) => g.category === 'Artifacts')?.items[0]?.name).toMatch(/^Brimstone/);

    // Creature source gates: starter -> unlock, Guild creature -> guilds, Gate creature -> gate.
    const starterCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'starter'));
    const guildCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'guild') && !c.acquisition.some((a) => a.kind === 'starter'));
    const gateCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'gotg'));
    expect(starterCreature).toBeTruthy();
    expect(guildCreature).toBeTruthy();
    expect(gateCreature).toBeTruthy();
    const creatureBuild = createEmptyBuild(data.meta.snapshot, 'Creature gates');
    creatureBuild.specializationId = 'spec:evoker';
    setPartyCreatures(creatureBuild, [starterCreature!.id, guildCreature!.id, gateCreature!.id]);
    const creatureSteps = allSteps(buildAcquisitionGuide(creatureBuild, data, index)).filter((s) => s.kind === 'creature');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${starterCreature!.name}`))?.phase).toBe('unlock');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${guildCreature!.name}`))?.phase).toBe('guilds');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${gateCreature!.name}`))?.phase).toBe('gate');
  });

  it('aggregates shopping entries by piece and keeps a single row per spell or trait material', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Aggregate test');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[1].creatureId = 'creature:asura-blooddrinker';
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

  it('shows both God Shop and Assassination Mission routes for trait materials and Favor Rank 4 for gem properties', () => {
    const trait = data.traits.find((t) => t.id === 'trait:disturbance')!;
    expect(trait.acquisition.some((c) => c.kind === 'godShop' && c.label === 'Aeolian God Shop')).toBe(true);
    expect(trait.acquisition.some((c) => c.kind === 'mission')).toBe(true);
    const prop = data.gemProps.find((g) => g.id === 'gemprop:cascading')!;
    const build = createEmptyBuild(data.meta.snapshot, 'Trait shop + gem favor');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:vortex-observer';
    build.party[0].artifact.typeId = 'sword';
    build.party[0].artifact.tier = 50;
    build.party[0].artifactTraitId = trait.id;
    build.party[0].gems = [{ ...makeEmptyGem(), spellId: data.spells[0].id, tier: 15, propertyIds: [prop.id, null, null] }];
    const guide = buildAcquisitionGuide(build, data, index);
    const trainStep = allSteps(guide).find((s) => s.kind === 'artifact-trait')!;
    expect(trainStep.where).toContain('Aeolian God Shop');
    expect(trainStep.where).toContain('Favor Rank 3 · 10 Emblems');
    expect(trainStep.where).toContain('Assassination Mission (Knowledge rank S)');
    const shopRow = shopItems(guide).find((i) => i.name.startsWith('Observer Wind'))!;
    expect(shopRow.where).toContain('Aeolian God Shop');
    expect(shopRow.where).toContain('Assassination Mission');
    const propStep = allSteps(guide).find((s) => s.kind === 'gem-prop')!;
    expect(propStep.where).toContain('Favor Rank 4');
    expect(propStep.where).toContain('Favor Rank 4 · 1 Emblem in 2.0');
    expect((propStep.bullets ?? []).join(' ')).toContain('Favor Rank 4 · 1 Emblem in 2.0');
    const propShop = shopItems(guide).find((i) => i.name.includes(prop.name))!;
    expect(propShop.where).toContain('Favor Rank 4 · 1 Emblem in 2.0');
  });

  it('uses neutral documented wording for missing sources and never prints verified/official labels', () => {
    expect(creatureWhere([{ kind: 'unknown', label: 'Unknown', evidence: 'none', confidence: 'unknown' }])).toBe('No documented source yet');
    expect(creatureWhere([])).toBe('Source not documented');

    const unknownTrait = data.traits.find((t) => {
      const kinds = new Set(t.acquisition.map((c) => c.kind));
      return !kinds.has('godShop') && !kinds.has('mission') && !kinds.has('special') && kinds.has('unknown');
    });
    expect(unknownTrait).toBeTruthy();
    const build = createEmptyBuild(data.meta.snapshot, 'Unknown trait material wording');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[0].artifactTraitId = unknownTrait!.id;
    const guide = buildAcquisitionGuide(build, data, index);
    const traitStep = allSteps(guide).find((s) => s.kind === 'artifact-trait')!;
    expect(traitStep.where).toContain('No documented material source');

    const visible = JSON.stringify({
      phases: guide.phases.map((p) => p.steps.map((s) => [s.title, s.where, s.cost, s.gate, s.bullets, s.items])),
      shopping: guide.shopping.map((g) => g.items.map((i) => [i.name, i.where, i.cost, i.note])),
    });
    expect(visible).not.toMatch(/verified|official|patch[- ]?(?:notes?|2\.0)|thylacinestudios/i);
  });
});

function atlasGuideFixture(stageBuild?: Build): AtlasGuideRecord {
  const build = stageBuild ?? sampleBuild('spec:evoker');
  if (!build.party[0].creatureId) build.party[0].creatureId = 'creature:aegis-angel';
  return {
    id: 'atlas:fixture-guide',
    slug: 'fixture-guide',
    name: 'Fixture Atlas Guide',
    specializationId: build.specializationId ?? 'spec:evoker',
    specName: 'Evoker',
    tags: ['beginner-friendly'],
    difficulty: 'beginner',
    summary: 'Fixture Atlas guide summary for origin mapping tests.',
    overview: 'Fixture Atlas guide overview that is long enough to satisfy schema rules in tests.',
    commentary: {
      turnOrder: 'Guide turn order.', macros: 'Guide macros.', statPriorities: 'Guide stat priorities.',
      matchups: 'Guide matchups.', weakness: 'Guide weakness.', whenToUse: 'Guide when to use.',
      gate: 'Guide gate.', mandatory: 'Guide mandatory.', anointNotes: 'Guide anoint notes.',
      relicNotes: 'Guide relic notes.', changelog: 'Guide changelog.',
    },
    stages: [
      {
        id: 'early',
        rdTarget: 10,
        headline: 'Early fixture headline',
        summary: 'Early fixture stage summary.',
        goals: ['Early goal.'],
        commentary: { turnOrder: 'Stage turn order override.' },
        build,
      },
      {
        id: 'endgame',
        rdTarget: 420,
        headline: 'Endgame fixture headline',
        summary: 'Endgame fixture stage summary.',
        goals: ['Endgame goal.'],
        build,
      },
    ],
    evidence: {
      verification: 'simulated',
      dataVersion: data.meta.snapshot,
      summary: 'Fixture evidence summary.',
      engineSupport: 'strong',
      knownModelGaps: ['Fixture gap one.'],
      rd: 420,
    },
    curator: 'Atlas Test',
    revision: 3,
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T12:00:00Z',
  };
}

function dataWithAtlasGuide(record: AtlasGuideRecord): AppData {
  return {
    ...data,
    atlasGuides: {
      meta: {
        schemaVersion: 1, generatedAt: '2026-12-20T12:00:00Z', count: 1,
        reviewPolicy: 'atlas-curated-build-guides', note: 'Fixture library.',
      },
      guides: [record],
    },
  };
}

describe('Atlas build guide origin integration', () => {
  it('maps an attributed Atlas guide stage onto GuideOrigin with stage commentary overrides', () => {
    const build = sampleBuild();
    build.party[0].creatureId = 'creature:aegis-angel';
    build.originGuideId = 'atlas:fixture-guide';
    build.originStageId = 'early';
    const guideRecord = atlasGuideFixture();
    const guide = buildAcquisitionGuide(build, dataWithAtlasGuide(guideRecord), index);
    expect(guide.origin.kind).toBe('atlas');
    expect(guide.community).toBe(guide.origin);
    expect(guide.origin).toMatchObject({
      kind: 'atlas',
      name: 'Fixture Atlas Guide',
      guideId: 'atlas:fixture-guide',
      guideSlug: 'fixture-guide',
      guideName: 'Fixture Atlas Guide',
      stageId: 'early',
      stageLabel: 'Early · RD 1–25',
      rd: 10,
      description: guideRecord.summary,
      setup: guideRecord.overview,
      turnOrder: 'Stage turn order override.',
      macros: 'Guide macros.',
      statPriorities: 'Guide stat priorities.',
      matchups: 'Guide matchups.',
      weakness: 'Guide weakness.',
      whenToUse: 'Guide when to use.',
      gate: 'Guide gate.',
      mandatory: 'Guide mandatory.',
      anointNotes: 'Guide anoint notes.',
      relicNotes: 'Guide relic notes.',
      changelog: 'Guide changelog.',
      curator: 'Atlas Test',
      guideRevision: 3,
      evidence: 'Simulated · Strong engine support',
      evidenceLabel: 'Simulated · Strong engine support',
      evidenceSummary: 'Fixture evidence summary.',
      knownModelGaps: ['Fixture gap one.'],
      missing: [],
    });
    expect(guide.origin.contentWarnings).toEqual([]);
    expect(guide.origin.provenanceNote).toContain('Atlas build guide');
    expect(guide.origin.provenanceNote).toContain('revision 3');
  });

  it('supports explicit atlas opts, exact-match detection and unknown origins falling back to custom', () => {
    const guideRecord = atlasGuideFixture();
    const guideData = dataWithAtlasGuide(guideRecord);
    const build = sampleBuild();
    build.party[0].creatureId = 'creature:aegis-angel';
    // Explicit opts.
    const explicit = buildAcquisitionGuide(build, data, index, {
      atlas: { guide: guideRecord, stage: guideRecord.stages[0] },
    });
    expect(explicit.origin.kind).toBe('atlas');
    expect(explicit.origin.guideId).toBe('atlas:fixture-guide');
    expect(explicit.origin.stageId).toBe('early');
    // opts.atlas null forces custom.
    expect(buildAcquisitionGuide(build, guideData, index, { atlas: null }).origin.kind).toBe('custom');
    // Unknown stored guide id falls back to custom when the loadout does not match any guide stage.
    build.party[0].artifact.tier = 2;
    build.originGuideId = 'atlas:does-not-exist';
    build.originStageId = 'early';
    expect(buildAcquisitionGuide(build, guideData, index).origin.kind).toBe('custom');
    // Unattributed build matching a stage exactly is detected as an Atlas origin.
    const exactBuild = createEmptyBuild(data.meta.snapshot, 'Exact copy');
    exactBuild.specializationId = 'spec:evoker';
    exactBuild.party[0].creatureId = 'creature:aegis-angel';
    const exactRecord = atlasGuideFixture(JSON.parse(JSON.stringify(exactBuild)) as Build);
    const detected = buildAcquisitionGuide(exactBuild, dataWithAtlasGuide(exactRecord), index);
    expect(detected.origin.kind).toBe('atlas');
    expect(detected.origin.guideId).toBe('atlas:fixture-guide');
    expect(detected.origin.stageId).toBe('early');
  });

  it('maps shared stage and realm-depth helpers to acquisition phases', () => {
    expect(phaseForSharedStage('story')).toBe('story');
    expect(phaseForSharedStage('post-story')).toBe('poststory');
    expect(phaseForSharedStage('gotg')).toBe('gate');
    expect(phaseForSharedStage('guilds')).toBe('guilds');
    expect(phaseForSharedStage('unknown')).toBeNull();
    expect(phaseForSharedStage(null)).toBeNull();
    expect(phaseForRealmDepth(25)).toBe('story');
    expect(phaseForRealmDepth(26)).toBe('campaign');
    expect(phaseForRealmDepth(65)).toBe('poststory');
    expect(phaseForRealmDepth(240)).toBe('gate');
    expect(phaseForRealmDepth(415)).toBe('guilds');
  });
});
