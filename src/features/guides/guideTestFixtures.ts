// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import type { AppData, AtlasGuideLibrary, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, Build } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';

export function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

export const guideTestData: AppData = {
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
  atlasGuides: {
    meta: {
      schemaVersion: 1, generatedAt: '', count: 0, reviewPolicy: 'atlas-curated-build-guides', note: 'Test fixture library.',
    },
    guides: [],
  },
};

export const guideTestIndex = buildIndexes(guideTestData);

export function emptyGuideLibrary(): AtlasGuideLibrary {
  return {
    meta: {
      schemaVersion: 1, generatedAt: '2026-12-20T12:00:00Z', count: 0,
      reviewPolicy: 'atlas-curated-build-guides', note: 'Test fixture library.',
    },
    guides: [],
  };
}

export function dataWithGuides(...guides: AtlasGuideRecord[]): AppData {
  return {
    ...guideTestData,
    atlasGuides: {
      meta: {
        schemaVersion: 1, generatedAt: '2026-12-20T12:00:00Z', count: guides.length,
        reviewPolicy: 'atlas-curated-build-guides', note: 'Test fixture library.',
      },
      guides,
    },
  };
}

export function guideFixtureCore() {
  const data = guideTestData;
  const spec = data.specs.find((s) => s.id === 'spec:cleric') ?? data.specs.find((s) => s.id !== 'spec:antiquarian')!;
  const creatures = data.creatures.filter((c) => !!c.baseStats);
  const perks = data.perks.filter((p) => p.specId === spec.id && !p.ascension && p.ranks >= 2).slice(0, 2);
  const anoint = data.perks.find((p) => p.anointmentEligible && !p.ascension)!;
  const relic = data.relics[0];
  const card = data.cards[0];
  const guild = data.reference.guilds[0];
  const statMod = data.artifactMods.find((m) => m.category === 'stat')!;
  const trickMod = data.artifactMods.find((m) => m.category === 'trick' && m.key !== 'SPELLGEMSLOTS')!;
  const trait = data.traits[0];
  const artifactType = data.rules.artifactTypes[0];
  return { data, spec, creatures, perks, anoint, relic, card, guild, statMod, trickMod, trait, artifactType };
}

function buildWithCreatures(data: AppData, creatureIds: string[], name: string, count: number): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.party = b.party.map((slot, i) => {
    if (i >= count) return slot;
    return { ...slot, creatureId: creatureIds[i % creatureIds.length] };
  });
  return b;
}

export function makeGuideFixtureCore(opts: {
  slug?: string;
  name?: string;
  specId?: string;
  stageIds?: AtlasGuideStageId[];
  revision?: number;
  difficulty?: AtlasGuideRecord['difficulty'];
  tags?: string[];
} = {}): { guide: AtlasGuideRecord; builds: Record<string, Build> } {
  const core = guideFixtureCore();
  const data = core.data;
  const spec = opts.specId ? data.specs.find((s) => s.id === opts.specId) ?? core.spec : core.spec;
  const perks = data.perks.filter((p) => p.specId === spec.id && !p.ascension && p.ranks >= 2).slice(0, 2);
  const creatureIds = core.creatures.slice(0, 6).map((c) => c.id);
  const stageIds = opts.stageIds ?? ['early', 'mid', 'endgame'];
  const slug = opts.slug ?? 'fixture-cleric-guide';
  const name = opts.name ?? 'Fixture Cleric Guide';
  const builds: Record<string, Build> = {};

  const buildFor = (id: AtlasGuideStageId): Build => {
    const count = id === 'early' ? 2 : id === 'mid' ? 4 : id === 'late' ? 5 : 6;
    const stageName = `${spec.name} — ${name} · ${id}`;
    const b = buildWithCreatures(data, creatureIds, stageName, count);
    b.specializationId = spec.id;
    b.perkRanks = { [perks[0].id]: 1 };
    b.perkOrder = [perks[0].id];
    if (id === 'endgame') {
      b.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
      b.perkOrder = [perks[1].id, perks[0].id];
      b.anointments = [core.anoint.id];
      b.relics = [{ id: `fixture_relic_${id}`, relicId: core.relic.id, bearer: 0, rank: 10 }];
      b.cardTargets = { [core.card.id]: 1 };
      b.guildTargets = { [core.guild.id]: 5 };
      const firstCreature = data.creatures.find((c) => c.id === creatureIds[0])!;
      const spell = data.spells.find((s) => s.klass === firstCreature.klass) ?? data.spells[0];
      b.party[0] = {
        ...b.party[0],
        id: `fixture_slot_${id}_0`,
        artifact: {
          typeId: core.artifactType.id,
          tier: 15,
          extraUpgrade: false,
          statSlots: [core.statMod.id, null, null],
          trickSlots: [core.trickMod.id, null],
          spellSlotId: null,
        },
        artifactTraitId: core.trait.id,
        gems: [
          { spellId: spell.id, tier: 5, propertyIds: [data.gemProps[0].id, null, null] },
          makeEmptyGem(),
          makeEmptyGem(),
        ],
        notes: 'Slot one fixture commentary.',
      };
      b.notes = 'Fixture build notes.';
    }
    return b;
  };

  const stageMeta: Record<AtlasGuideStageId, { rd: number; headline: string }> = {
    early: { rd: 10, headline: 'Early fixture headline' },
    mid: { rd: 45, headline: 'Mid fixture headline' },
    late: { rd: 120, headline: 'Late fixture headline' },
    gate: { rd: 300, headline: 'Gate fixture headline' },
    endgame: { rd: 430, headline: 'Endgame fixture headline' },
  };

  const stages: AtlasGuideStage[] = stageIds.map((id) => {
    const build = buildFor(id);
    builds[id] = build;
    return {
      id,
      rdTarget: stageMeta[id].rd,
      headline: stageMeta[id].headline,
      summary: `A fixture summary for the ${id} stage snapshot of the guide.`,
      goals: [`Reach the ${id} fixture goal.`, 'Keep the fixture team legal.'],
      changes: id === 'early' ? undefined : [`Changes for the ${id} fixture stage.`],
      tips: [`Tip for the ${id} fixture stage.`],
      upgradePriority: id === 'early' ? undefined : [`Upgrade priority for ${id}.`],
      commentary: id === 'early' ? { turnOrder: 'STAGE_TURN_ORDER_UNIQUE' } : undefined,
      build,
    };
  });

  const guide: AtlasGuideRecord = {
    id: `atlas:${slug}`,
    slug,
    name,
    specializationId: spec.id,
    specName: spec.name,
    tags: opts.tags ?? ['beginner-friendly', 'budget'],
    difficulty: opts.difficulty ?? 'beginner',
    summary: 'A fixture Atlas build guide summary for UI and model tests.',
    overview: 'FIXTURE_GUIDE_OVERVIEW_UNIQUE — play the fixture team carefully and follow the stage snapshots.',
    commentary: {
      turnOrder: 'GUIDE_TURN_ORDER',
      macros: 'GUIDE_MACROS',
      statPriorities: 'GUIDE_STAT_PRIORITIES',
      matchups: 'GUIDE_MATCHUPS',
      weakness: 'GUIDE_WEAKNESS',
      whenToUse: 'GUIDE_WHEN_TO_USE',
      gate: 'GUIDE_GATE',
      mandatory: 'GUIDE_MANDATORY',
      anointNotes: 'GUIDE_ANOINT_NOTES',
      relicNotes: 'GUIDE_RELIC_NOTES',
      changelog: 'GUIDE_CHANGELOG',
    },
    stages,
    evidence: {
      verification: 'simulated',
      dataVersion: data.meta.snapshot,
      summary: 'FIXTURE_EVIDENCE_SUMMARY — simulated evidence summary for the fixture guide.',
      engineSupport: 'strong',
      knownModelGaps: ['FIXTURE_GAP_ONE', 'FIXTURE_GAP_TWO'],
      optimizer: { dummyDamage: 12345, enemySurvivabilityPct: 77, coveragePct: 64, objectives: ['clear'], notes: ['Fixture optimizer note.'] },
      sim: { horizonTurns: 12, clearedScenarios: ['fixture-clear-1'], failedScenarios: ['fixture-fail-1'], notes: ['Fixture sim note.'] },
    },
    curator: 'Atlas Test',
    revision: opts.revision ?? 2,
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T12:00:00Z',
  };
  return { guide, builds };
}
