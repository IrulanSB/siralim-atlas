// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AppData, AtlasGuideLibrary, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, Build,
} from './types';
import {
  ATLAS_GUIDE_STAGES, ATLAS_GUIDE_TAGS, ATLAS_STAGE_META, ATLAS_STAGE_RD_BANDS, STAGE_ENVELOPES,
  atlasGuideById, atlasGuideStage, atlasGuidesOf, buildsShareLoadout, evidenceLabel, guideStagesIncludeRequired,
  isAtlasGuideStageId, loadoutFingerprint, resolveGuideOrigin, stageEnvelopeSummary, stageEnvelopeViolations,
  stageIdsInCanonicalOrder, stageRdTargetInBand,
} from './atlasGuides';
import { createEmptyBuild, validateBuild } from './build';
import { buildIndexes, loadAppData } from './sim/dataCore';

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
  atlasGuides: readShard<NonNullable<AppData['atlasGuides']>>('atlasGuides'),
};
const index = buildIndexes(data);

const creatureIds = data.creatures.filter((c) => !!c.baseStats).slice(0, 6).map((c) => c.id);
const specId = 'spec:cleric';
const ascPerkId = data.perks.find((p) => p.specId === specId && p.ascension)?.id ?? data.perks.find((p) => p.ascension)!.id;
const nonAscPerks = data.perks.filter((p) => p.specId === specId && !p.ascension && p.ranks >= 2).slice(0, 2);
const anointPerkId = data.perks.find((p) => p.anointmentEligible)!.id;
const relicId = data.relics[0].id;
const cardId = data.cards[0].id;
const guildId = data.reference.guilds[0].id;
const spellId = data.spells[0].id;
const gemPropId = data.gemProps[0].id;

function makeBuild(count = 6, name = 'Fixture build'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = specId;
  b.party = b.party.map((slot, i) => {
    if (i >= count) return slot;
    return { ...slot, creatureId: creatureIds[i] };
  });
  return b;
}

function makeStage(id: AtlasGuideStageId, rdTarget: number, build: Build): AtlasGuideStage {
  return {
    id,
    rdTarget,
    headline: `${id} stage headline`,
    summary: `A fixture summary for the ${id} guide stage snapshot.`,
    goals: ['Reach the fixture goal.'],
    build,
  };
}

function makeGuide(endgameBuild?: Build): AtlasGuideRecord {
  const earlyBuild = makeBuild(2, 'Early stage');
  earlyBuild.originGuideId = 'atlas:should-be-stripped';
  const endgame = endgameBuild ?? makeBuild(6, 'Endgame stage');
  endgame.perkRanks = { [nonAscPerks[0].id]: 1 };
  return {
    id: 'atlas:fixture-guide',
    slug: 'fixture-guide',
    name: 'Fixture Guide',
    specializationId: specId,
    specName: data.specs.find((s) => s.id === specId)!.name,
    tags: ['beginner-friendly'],
    difficulty: 'beginner',
    summary: 'A fixture Atlas guide used only by unit tests for origin and envelope checks.',
    overview: 'This fixture overview is long enough for schema validation and exists only in unit tests.',
    commentary: {
      turnOrder: 'Open with the fixture.', macros: 'Fixture macro.', statPriorities: 'Fixture stats.',
      matchups: 'Fixture matchups.', weakness: 'Fixture weakness.', whenToUse: 'Fixture when.',
      gate: 'Fixture gate.', mandatory: 'Fixture mandatory.', anointNotes: 'Fixture anoints.',
      relicNotes: 'Fixture relics.', changelog: 'Fixture revision.',
    },
    stages: [makeStage('early', 10, earlyBuild), makeStage('endgame', 420, endgame)],
    evidence: {
      verification: 'simulated',
      dataVersion: data.meta.snapshot,
      summary: 'Fixture simulated evidence summary for the guide.',
      engineSupport: 'moderate',
      knownModelGaps: ['Fixture gap.'],
    },
    curator: 'Atlas Test',
    revision: 1,
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T12:00:00Z',
  };
}

function libraryWith(...guides: AtlasGuideRecord[]): AtlasGuideLibrary {
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '2026-12-20T12:00:00Z',
      count: guides.length,
      reviewPolicy: 'atlas-curated-build-guides',
      note: 'Fixture library.',
    },
    guides,
  };
}

function dataWithGuide(guide: AtlasGuideRecord): AppData {
  return { ...data, atlasGuides: libraryWith(guide) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Atlas stage vocabulary and planning envelopes', () => {
  it('defines canonical stage order, RD bands and advisory envelopes', () => {
    expect([...ATLAS_GUIDE_STAGES]).toEqual(['early', 'mid', 'late', 'gate', 'endgame']);
    expect(Object.keys(STAGE_ENVELOPES)).toEqual([...ATLAS_GUIDE_STAGES]);
    expect(Object.keys(ATLAS_STAGE_META)).toEqual([...ATLAS_GUIDE_STAGES]);
    expect(STAGE_ENVELOPES.early).toMatchObject({
      maxArtifactTier: 5, maxGemTier: 5, maxRelicRank: 0, maxCardTier: 0, allowNether: false,
      allowGuilds: false, allowAnointments: false, allowAscension: false, allowExtraUpgrade: false,
      maxCreatureRd: 25, allowExotics: false,
    });
    expect(STAGE_ENVELOPES.mid).toMatchObject({ maxArtifactTier: 15, maxGemTier: 10, maxRelicRank: 0, maxCardTier: 0 });
    expect(STAGE_ENVELOPES.late).toMatchObject({ maxArtifactTier: 35, maxGemTier: 15, maxRelicRank: 100, maxCardTier: 1, allowNether: false });
    expect(STAGE_ENVELOPES.gate).toMatchObject({
      maxArtifactTier: 50, allowExtraUpgrade: true, maxGemTier: 15, maxRelicRank: 100, maxCardTier: 2,
      allowNether: true, allowGuilds: false, allowAnointments: false, allowAscension: false,
    });
    expect(STAGE_ENVELOPES.endgame).toMatchObject({
      maxArtifactTier: 50, allowExtraUpgrade: true, maxGemTier: 15, maxRelicRank: 100, maxCardTier: 3,
      allowNether: true, allowGuilds: true, allowAnointments: true, allowAscension: true,
      maxCreatureRd: null, allowExotics: true,
    });
    for (const id of ATLAS_GUIDE_STAGES) {
      expect(ATLAS_STAGE_META[id].planningNote).toMatch(/not game restrictions/i);
      expect(stageEnvelopeSummary(id)).toMatch(/not game restrictions/i);
    }
    expect(ATLAS_GUIDE_TAGS.length).toBe(15);
    expect(isAtlasGuideStageId('early')).toBe(true);
    expect(isAtlasGuideStageId('endgame')).toBe(true);
    expect(isAtlasGuideStageId('story')).toBe(false);
  });

  it('checks RD bands, canonical order and required stages', () => {
    expect(ATLAS_STAGE_RD_BANDS.early).toEqual({ min: 1, max: 25 });
    expect(stageRdTargetInBand('early', 1)).toBe(true);
    expect(stageRdTargetInBand('early', 25)).toBe(true);
    expect(stageRdTargetInBand('early', 26)).toBe(false);
    expect(stageRdTargetInBand('mid', 26)).toBe(true);
    expect(stageRdTargetInBand('mid', 64)).toBe(true);
    expect(stageRdTargetInBand('late', 65)).toBe(true);
    expect(stageRdTargetInBand('gate', 414)).toBe(true);
    expect(stageRdTargetInBand('endgame', 415)).toBe(true);
    expect(stageRdTargetInBand('endgame', 600)).toBe(true);
    expect(stageRdTargetInBand('endgame', 601)).toBe(false);
    expect(stageRdTargetInBand('endgame', 414.5)).toBe(false);

    expect(stageIdsInCanonicalOrder(['early', 'mid', 'late', 'gate', 'endgame'])).toBe(true);
    expect(stageIdsInCanonicalOrder(['early', 'endgame'])).toBe(true);
    expect(stageIdsInCanonicalOrder(['endgame', 'early'])).toBe(false);
    expect(stageIdsInCanonicalOrder(['early', 'early', 'endgame'])).toBe(false);
    expect(stageIdsInCanonicalOrder(['early', 'mid', 'early', 'endgame'])).toBe(false);
    expect(guideStagesIncludeRequired(['early', 'endgame'])).toBe(true);
    expect(guideStagesIncludeRequired(['mid', 'endgame'])).toBe(false);
    expect(guideStagesIncludeRequired(['early', 'late'])).toBe(false);
  });

  it('flags stage planning-envelope violations without confusing them for legality', () => {
    const early = makeBuild(2);
    expect(stageEnvelopeViolations(early, 'early', data, index)).toEqual([]);
    expect(validateBuild(early, data, index).filter((i) => i.severity === 'error')).toEqual([]);

    early.party[0].artifact.tier = 6;
    early.party[0].gems[0].tier = 6;
    early.party[0].nether.enabled = true;
    early.party[0].artifactTraitId = null;
    early.relics = [{ id: 'r1', relicId, bearer: 0, rank: 1 }];
    early.cardTargets = { [cardId]: 1 };
    early.guildTargets = { [guildId]: 1 };
    early.anointments = [anointPerkId];
    early.ascensionAllSpecs = true;
    early.perkRanks = { [ascPerkId]: 1 };
    const issues = stageEnvelopeViolations(early, 'early', data, index);
    expect(issues.some((i) => /Artifact tier T6/.test(i))).toBe(true);
    expect(issues.some((i) => /tier 6/.test(i))).toBe(true);
    expect(issues.some((i) => /Nether Stone content/.test(i))).toBe(true);
    expect(issues.some((i) => /Relic/.test(i))).toBe(true);
    expect(issues.some((i) => /Cards/.test(i))).toBe(true);
    expect(issues.some((i) => /Guild targets/.test(i))).toBe(true);
    expect(issues.some((i) => /Anointments/.test(i))).toBe(true);
    expect(issues.some((i) => /Ascension/.test(i))).toBe(true);

    const mid = makeBuild(6);
    mid.party[0].artifact.tier = 16;
    mid.party[0].gems[0].tier = 11;
    mid.relics = [{ id: 'r', relicId, bearer: 0, rank: 1 }];
    mid.cardTargets = { [cardId]: 1 };
    const midIssues = stageEnvelopeViolations(mid, 'mid', data, index);
    expect(midIssues.some((i) => /T16/.test(i))).toBe(true);
    expect(midIssues.some((i) => /tier 11/.test(i))).toBe(true);
    expect(midIssues.some((i) => /Relic/.test(i))).toBe(true);
    expect(midIssues.some((i) => /Cards/.test(i))).toBe(true);

    const late = makeBuild(6);
    late.party[0].artifact.tier = 35;
    late.relics = [{ id: 'r', relicId, bearer: 0, rank: 100 }];
    late.cardTargets = { [cardId]: 1 };
    expect(stageEnvelopeViolations(late, 'late', data, index)).toEqual([]);
    late.cardTargets = { [cardId]: 2 };
    expect(stageEnvelopeViolations(late, 'late', data, index).some((i) => /max tier 1/.test(i))).toBe(true);

    const gate = makeBuild(6);
    gate.party[0].artifact.tier = 50;
    gate.party[0].artifact.extraUpgrade = true;
    gate.party[0].nether.enabled = true;
    gate.relics = [{ id: 'r', relicId, bearer: 0, rank: 100 }];
    gate.cardTargets = { [cardId]: 2 };
    expect(stageEnvelopeViolations(gate, 'gate', data, index)).toEqual([]);
    gate.guildTargets = { [guildId]: 1 };
    gate.anointments = [anointPerkId];
    gate.ascensionAllSpecs = true;
    const gateIssues = stageEnvelopeViolations(gate, 'gate', data, index);
    expect(gateIssues.some((i) => /Guild targets/.test(i))).toBe(true);
    expect(gateIssues.some((i) => /Anointments/.test(i))).toBe(true);
    expect(gateIssues.some((i) => /Ascension/.test(i))).toBe(true);

    const endgame = makeBuild(6);
    endgame.party[0].artifact.tier = 50;
    endgame.party[0].artifact.extraUpgrade = true;
    endgame.party[0].nether.enabled = true;
    endgame.relics = [{ id: 'r', relicId, bearer: 0, rank: 100 }];
    endgame.cardTargets = { [cardId]: 3 };
    endgame.guildTargets = { [guildId]: 50 };
    endgame.anointments = [anointPerkId];
    endgame.ascensionAllSpecs = true;
    expect(stageEnvelopeViolations(endgame, 'endgame', data, index)).toEqual([]);
  });
});

describe('Atlas guide accessors and loadout equality', () => {
  it('reads the guide library robustly and finds guides/stages by id or slug', () => {
    const guide = makeGuide();
    const d = dataWithGuide(guide);
    expect(atlasGuidesOf(d)).toHaveLength(1);
    expect(atlasGuidesOf({ ...data, atlasGuides: undefined })).toEqual([]);
    expect(atlasGuideById(d, 'atlas:fixture-guide')?.slug).toBe('fixture-guide');
    expect(atlasGuideById(d, 'fixture-guide')?.id).toBe('atlas:fixture-guide');
    expect(atlasGuideById(d, 'nope')).toBeNull();
    expect(atlasGuideStage(guide, 'early')?.rdTarget).toBe(10);
    expect(atlasGuideStage(guide, 'gate')).toBeNull();
    expect(evidenceLabel(guide.evidence)).toBe('Simulated · Moderate engine support');
    expect(evidenceLabel(null)).toBe('Evidence not stated');
  });

  it('loadout equality ignores name/notes/ids/timestamps/origins and normalizes perk order', () => {
    const a = makeBuild(6, 'Alpha');
    a.party[0].artifact.tier = 5;
    a.party[0].gems[0] = { spellId, tier: 5, propertyIds: [gemPropId, null, null] };
    a.perkRanks = { [nonAscPerks[0].id]: 2, [nonAscPerks[1].id]: 1 };
    a.perkOrder = [nonAscPerks[1].id, nonAscPerks[0].id];
    a.relics = [
      { id: 'plan_a', relicId, bearer: 0, rank: 10 },
      { id: 'plan_b', relicId: data.relics[1].id, bearer: 1, rank: 5 },
    ];
    a.anointments = [anointPerkId];
    a.cardTargets = { [cardId]: 1, [data.cards[1].id]: 0 };
    a.guildTargets = { [guildId]: 5 };
    const b: Build = JSON.parse(JSON.stringify(a)) as Build;
    b.id = 'different-build-id';
    b.name = 'Beta';
    b.createdAt = '2020-01-01T00:00:00Z';
    b.updatedAt = '2021-01-01T00:00:00Z';
    b.dataVersion = 'other';
    b.isSample = true;
    b.originSharedId = 'shared:whatever';
    b.originGuideId = 'atlas:fixture-guide';
    b.originStageId = 'endgame';
    b.notes = 'Different build notes.';
    b.party = b.party.map((slot, i) => ({
      ...slot,
      id: `different_slot_${i}`,
      notes: i === 0 ? 'Different slot note.' : '',
      nether: { ...slot.nether, note: 'Different nether note.' },
    }));
    b.relics = [
      { id: 'different_plan_id_b', relicId: data.relics[1].id, bearer: 1, rank: 5 },
      { id: 'different_plan_id_a', relicId, bearer: 0, rank: 10 },
    ];
    b.anointments = [anointPerkId];
    b.perkRanks = { ...b.perkRanks, [nonAscPerks[0].id]: 2, 'perk:unknown:zero': 0 };
    expect(buildsShareLoadout(a, b, data)).toBe(true);
    expect(loadoutFingerprint(a, data)).toBe(loadoutFingerprint(b, data));

    // Normalized perk order: explicit order differing from the stored one changes the loadout fingerprint.
    const c: Build = JSON.parse(JSON.stringify(a)) as Build;
    c.perkOrder = [nonAscPerks[0].id, nonAscPerks[1].id];
    expect(buildsShareLoadout(a, c, data)).toBe(false);
    // Missing perkOrder is normalized to the data order, so it equals an explicit matching order.
    const explicitDataOrder: Build = JSON.parse(JSON.stringify(a)) as Build;
    explicitDataOrder.perkOrder = [nonAscPerks[0].id, nonAscPerks[1].id];
    const noOrder: Build = JSON.parse(JSON.stringify(a)) as Build;
    delete noOrder.perkOrder;
    expect(buildsShareLoadout(explicitDataOrder, noOrder, data)).toBe(true);

    // Semantic changes are detected.
    for (const mutate of [
      (x: Build) => { x.party[0].artifact.tier = 6; },
      (x: Build) => { x.party[0].gems[0].propertyIds[0] = null; },
      (x: Build) => { x.party[1].creatureId = null; },
      (x: Build) => { x.perkRanks[nonAscPerks[0].id] = 1; },
      (x: Build) => { x.relics[0].rank = 11; },
      (x: Build) => { x.cardTargets[cardId] = 2; },
      (x: Build) => { x.guildTargets[guildId] = 6; },
      (x: Build) => { x.ascensionAllSpecs = true; },
      (x: Build) => { x.specializationId = 'spec:evoker'; },
      (x: Build) => { x.anointments = []; },
    ]) {
      const changed: Build = JSON.parse(JSON.stringify(a)) as Build;
      mutate(changed);
      expect(buildsShareLoadout(a, changed, data)).toBe(false);
    }
  });
});

describe('resolveGuideOrigin', () => {
  it('detects exact matches, preserves attribution and reports local edits', () => {
    const guide = makeGuide();
    const d = dataWithGuide(guide);
    const endgame = guide.stages.find((s) => s.id === 'endgame')!.build;
    const copied: Build = JSON.parse(JSON.stringify(endgame)) as Build;
    copied.id = 'build_mine';
    copied.name = 'My saved copy';
    copied.notes = 'User notes should not affect exactness.';
    copied.party = copied.party.map((slot, i) => ({ ...slot, id: `my_slot_${i}`, notes: 'My note.' }));

    // Unattributed exact match.
    let res = resolveGuideOrigin(copied, d);
    expect(res).toMatchObject({
      guideId: 'atlas:fixture-guide', guideSlug: 'fixture-guide', stageId: 'endgame',
      exact: true, attributed: false, stageLabel: 'Endgame · RD 415+',
    });
    expect(resolveGuideOrigin(copied, d, { detectUnattributed: false })).toBeNull();

    // Stored origin + exact match.
    copied.originGuideId = 'atlas:fixture-guide';
    copied.originStageId = 'endgame';
    res = resolveGuideOrigin(copied, d);
    expect(res).toMatchObject({ stageId: 'endgame', exact: true, attributed: true });

    // Stored origin + locally edited loadout is still attributed but not exact.
    copied.party[0].artifact.tier = 7;
    res = resolveGuideOrigin(copied, d);
    expect(res).toMatchObject({ stageId: 'endgame', exact: false, attributed: true });
    // Notes-only edit still counts as exact.
    const notesEdit: Build = JSON.parse(JSON.stringify(endgame)) as Build;
    notesEdit.originGuideId = 'atlas:fixture-guide';
    notesEdit.originStageId = 'endgame';
    notesEdit.notes = 'Changed note only.';
    expect(resolveGuideOrigin(notesEdit, d)?.exact).toBe(true);

    // Invalid stored stage id resolves by exact match when possible.
    const invalidStage: Build = JSON.parse(JSON.stringify(endgame)) as Build;
    invalidStage.originGuideId = 'atlas:fixture-guide';
    invalidStage.originStageId = 'mid';
    res = resolveGuideOrigin(invalidStage, d);
    expect(res).toMatchObject({ stageId: 'endgame', exact: true, attributed: true });

    // Unknown guide id + no exact match -> null (unless another guide matches exactly, none here).
    const other = makeBuild(6, 'Other');
    other.originGuideId = 'atlas:unknown-guide';
    other.originStageId = 'early';
    expect(resolveGuideOrigin(other, d)).toBeNull();
    expect(resolveGuideOrigin(null, d)).toBeNull();
    expect(resolveGuideOrigin(copied, { ...data, atlasGuides: undefined })).toBeNull();
  });
});

describe('Atlas build guide shard', () => {
  it('loads authored guides (if any) and validates every stage snapshot and envelope', () => {
    const guides = atlasGuidesOf(data);
    expect(guides.length).toBe(data.atlasGuides?.meta.count ?? 0);
    expect(guides.length).toBe(data.meta.counts.atlasGuides);
    for (const guide of guides) {
      expect(guide.id).toBe(`atlas:${guide.slug}`);
      expect(guide.specName).toBe(index.specById.get(guide.specializationId)?.name);
      expect(guide.tags.length).toBeLessThanOrEqual(4);
      const ids = guide.stages.map((s) => s.id);
      expect(stageIdsInCanonicalOrder(ids), `${guide.id} stage order`).toBe(true);
      expect(guideStagesIncludeRequired(ids), `${guide.id} required stages`).toBe(true);
      for (const stage of guide.stages) {
        expect(stageRdTargetInBand(stage.id, stage.rdTarget), `${guide.id}:${stage.id} rdTarget`).toBe(true);
        expect(stage.build.specializationId, `${guide.id}:${stage.id}`).toBe(guide.specializationId);
        expect(stage.build.dataVersion, `${guide.id}:${stage.id}`).toBe(data.meta.snapshot);
        expect(stageEnvelopeViolations(stage.build, stage.id, data, index), `${guide.id}:${stage.id} envelope`).toEqual([]);
        const errors = validateBuild(stage.build, data, index).filter((i) => i.severity === 'error');
        expect(errors, `${guide.id}:${stage.id} validation errors`).toEqual([]);
        if (stage.id === 'endgame') {
          expect(stage.build.party.filter((s) => !!s.creatureId).length, `${guide.id} endgame 6/6`).toBe(6);
        }
      }
    }
  });

  it('loads atlasGuides.json optionally through loadAppData, falling back to an empty library', async () => {
    const guide = makeGuide();
    const fixtureLib = libraryWith(guide);
    const stubFetch = (mode: 'missing' | 'fixture') => {
      vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
        const url = String(input);
        const match = /data\/([A-Za-z0-9]+)\.json$/.exec(url);
        if (!match) return { ok: false, status: 404, json: async () => ({}) };
        const name = match[1];
        if (name === 'atlasGuides') {
          if (mode === 'missing') return { ok: false, status: 404, json: async () => ({}) };
          return { ok: true, status: 200, json: async () => fixtureLib };
        }
        const text = fs.readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), 'utf8');
        return { ok: true, status: 200, json: async () => JSON.parse(text) };
      }));
    };

    stubFetch('missing');
    const missing = await loadAppData('http://localhost/');
    expect(missing.atlasGuides?.guides).toEqual([]);
    expect(missing.atlasGuides?.meta.schemaVersion).toBe(1);
    expect(missing.atlasGuides?.meta.count).toBe(0);
    expect(buildIndexes(missing).atlasGuideById?.size).toBe(0);

    stubFetch('fixture');
    const loaded = await loadAppData('http://localhost/');
    expect(loaded.atlasGuides?.guides).toHaveLength(1);
    expect(atlasGuideById(loaded, 'fixture-guide')?.id).toBe('atlas:fixture-guide');
    expect(buildIndexes(loaded).atlasGuideById?.get('atlas:fixture-guide')?.name).toBe('Fixture Guide');
  });
});
