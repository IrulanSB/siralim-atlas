import { describe, expect, it } from 'vitest';
import {
  atlasGuideDifficultyOptions, atlasGuideSpecOptions, atlasGuideStageOptions, atlasGuideTagOptions, atlasTagLabel,
  countActiveAtlasGuideFilters, difficultyLabel, EMPTY_ATLAS_GUIDE_FILTERS, filterAtlasGuides, GUIDE_PITCHES,
  guideEvidenceMeta, guidePitch, guidePitchDerived, guideSpecAccent, guideSpecKey, guideStageRangeLabel,
  guideStageSteps, guideStagesOf, guideUpdatedLabel, nextGuideStage, orderGuidesForShowcase,
  prepareAtlasStageBuildForSave, previousGuideStage, resolveGuideStage, saveNameForStage, stageEnvelopePills,
  stageShortLabel, uniqueBuildName, validateStageForSave,
  type AtlasGuideFilters,
} from './guideModel';
import { dataWithGuides, guideFixtureCore, guideTestData, makeGuideFixtureCore, readShard } from './guideTestFixtures';
import type { AtlasGuideLibrary } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { validateBuild } from '../../lib/build';

describe('Atlas guide stage resolution and stepper state', () => {
  it('resolves default stage, explicit stage and falls back gracefully for missing stages', () => {
    const { guide } = makeGuideFixtureCore({ stageIds: ['early', 'endgame'] });
    expect(resolveGuideStage(guide, null)).toMatchObject({ stageId: 'early', fallback: false, requested: null });
    expect(resolveGuideStage(guide, '')).toMatchObject({ stageId: 'early', fallback: false, requested: null });
    const late = resolveGuideStage(guide, 'endgame');
    expect(late.stage?.id).toBe('endgame');
    expect(late.fallback).toBe(false);
    const missing = resolveGuideStage(guide, 'mid');
    expect(missing.stage?.id).toBe('early');
    expect(missing.requested).toBe('mid');
    expect(missing.fallback).toBe(true);
    expect(resolveGuideStage(null, 'early').stage).toBeNull();
    expect(resolveGuideStage({ ...guide, stages: [] }, 'early').stage).toBeNull();
  });

  it('describes present stages in canonical order and previous/next navigation', () => {
    const { guide } = makeGuideFixtureCore({ stageIds: ['early', 'mid', 'endgame'] });
    expect(guideStagesOf(guide).map((s) => s.id)).toEqual(['early', 'mid', 'endgame']);
    expect(previousGuideStage(guide, 'early')).toBeNull();
    expect(previousGuideStage(guide, 'mid')?.id).toBe('early');
    expect(nextGuideStage(guide, 'early')?.id).toBe('mid');
    expect(nextGuideStage(guide, 'mid')?.id).toBe('endgame');
    expect(nextGuideStage(guide, 'endgame')).toBeNull();
    expect(guideStageRangeLabel(guide)).toBe('3 stages · Early → Endgame');
    expect(guideStageRangeLabel({ ...guide, stages: guide.stages.filter((s) => s.id !== 'mid') })).toBe('2 stages · Early → Endgame');
    expect(guideStageRangeLabel({ ...guide, stages: [] })).toBe('No stages');
  });

  it('marks completed, active, available and unavailable stages in the full 5-stage stepper', () => {
    const { guide } = makeGuideFixtureCore({ stageIds: ['early', 'endgame'] });
    const atEndgame = guideStageSteps(guide, 'endgame');
    expect(atEndgame.map((s) => [s.id, s.status, s.present])).toEqual([
      ['early', 'completed', true],
      ['mid', 'unavailable', false],
      ['late', 'unavailable', false],
      ['gate', 'unavailable', false],
      ['endgame', 'active', true],
    ]);
    const atEarly = guideStageSteps(guide, 'early');
    expect(atEarly.find((s) => s.id === 'early')?.status).toBe('active');
    expect(atEarly.find((s) => s.id === 'endgame')?.status).toBe('available');
    expect(atEarly.find((s) => s.id === 'gate')?.status).toBe('unavailable');
  });
});

describe('Atlas guide list filters, search and options', () => {
  const { guide: beginner } = makeGuideFixtureCore({ slug: 'beginner-cleric', name: 'Beginner Cleric', difficulty: 'beginner', tags: ['beginner-friendly', 'budget'] });
  const { guide: advanced } = makeGuideFixtureCore({
    slug: 'advanced-evoker', name: 'Advanced Evoker', specId: 'spec:evoker', difficulty: 'advanced',
    tags: ['boss-killer', 'endgame'], stageIds: ['early', 'endgame'], revision: 1,
  });
  const guides = [beginner, advanced];
  const index = buildIndexes(guideTestData);

  const filters = (overrides: Partial<AtlasGuideFilters>): AtlasGuideFilters => ({ ...EMPTY_ATLAS_GUIDE_FILTERS, ...overrides });

  it('filters by specialization, stage availability, difficulty, tag and search (including creature names)', () => {
    expect(filterAtlasGuides(guides, EMPTY_ATLAS_GUIDE_FILTERS, index).map((g) => g.slug)).toEqual(['beginner-cleric', 'advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ specId: 'spec:evoker' }), index).map((g) => g.slug)).toEqual(['advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ stageId: 'mid' }), index).map((g) => g.slug)).toEqual(['beginner-cleric']);
    expect(filterAtlasGuides(guides, filters({ difficulty: 'advanced' }), index).map((g) => g.slug)).toEqual(['advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ tag: 'boss-killer' }), index).map((g) => g.slug)).toEqual(['advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ query: 'ADVANCED EVOKER' }), index).map((g) => g.slug)).toEqual(['advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ query: 'boss killer' }), index).map((g) => g.slug)).toEqual(['advanced-evoker']);
    expect(filterAtlasGuides(guides, filters({ query: 'beginner cleric' }), index).map((g) => g.slug)).toEqual(['beginner-cleric']);
    const creatureName = guideFixtureCore().creatures[0].name;
    expect(filterAtlasGuides(guides, filters({ query: creatureName.toLowerCase() }), index)).toHaveLength(2);
    expect(filterAtlasGuides(guides, filters({ query: 'no-such-guide-xyz' }), index)).toEqual([]);
    expect(countActiveAtlasGuideFilters(EMPTY_ATLAS_GUIDE_FILTERS)).toBe(0);
    expect(countActiveAtlasGuideFilters(filters({ specId: 'spec:evoker', tag: 'budget', query: 'ignored' }))).toBe(2);
  });

  it('builds filter options with counts and labels', () => {
    const specOptions = atlasGuideSpecOptions(guides, index);
    expect(specOptions.map((o) => [o.id, o.count])).toEqual([['spec:cleric', 1], ['spec:evoker', 1]]);
    const stageOptions = atlasGuideStageOptions(guides);
    expect(stageOptions.map((o) => [o.id, o.count])).toEqual([['early', 2], ['mid', 1], ['endgame', 2]]);
    expect(atlasGuideDifficultyOptions(guides).map((o) => [o.id, o.count])).toEqual([['beginner', 1], ['advanced', 1]]);
    expect(atlasGuideTagOptions(guides).map((o) => [o.id, o.count])).toEqual([['beginner-friendly', 1], ['budget', 1], ['endgame', 1], ['boss-killer', 1]]);
    expect(difficultyLabel('beginner')).toBe('Beginner');
    expect(atlasTagLabel('boss-killer')).toBe('Boss killer');
    expect(guideUpdatedLabel(beginner)).toBe('Updated Dec 20, 2026');
  });
});

describe('Atlas showcase presentation helpers', () => {
  const library = readShard<AtlasGuideLibrary>('atlasGuides');
  const guides = library.guides;

  it('uses short stage labels and exposes spec keys/accents', () => {
    expect(stageShortLabel('gate')).toBe('Gate');
    expect(stageShortLabel('endgame')).toBe('Endgame');
    expect(stageShortLabel('early')).toBe('Early');
    expect(guideSpecKey({ specializationId: 'spec:hell-knight' })).toBe('hell-knight');
    expect(guideSpecKey(null)).toBe('');
    expect(guideSpecAccent({ specializationId: 'spec:hell-knight' }).rgb).toBe('240,138,75');
    expect(guideSpecAccent({ specializationId: 'spec:unknown' }).rgb).toBe('217,181,106');
  });

  it('provides an original one-liner for every real guide without clamping or inventing facts', () => {
    expect(guides).toHaveLength(12);
    for (const guide of guides) {
      const pitch = guidePitch(guide);
      expect(pitch.length).toBeGreaterThan(20);
      expect(pitch.endsWith('.') || pitch.endsWith('…')).toBe(true);
    }
    expect(guidePitch(guides.find((g) => g.slug === 'hell-knight-infernal-vanguard')))
      .toBe('Crit-Savage sword line that snowballs extra attacks into a late-battle execution engine.');
    expect(guidePitch(guides.find((g) => g.slug === 'warden-endless-boon'))).toBe(GUIDE_PITCHES['warden-endless-boon']);
    expect(guidePitchDerived('Short real summary.')).toBe('Short real summary.');
    const long = guidePitchDerived(`${'word '.repeat(40)}end.`);
    expect(long.length).toBeLessThanOrEqual(151);
    expect(long.endsWith('…')).toBe(true);
  });

  it('orders the six featured showcase guides first while preserving the rest', () => {
    const ordered = orderGuidesForShowcase(guides);
    expect(ordered).toHaveLength(guides.length);
    expect(ordered.slice(0, 6).map((g) => g.slug)).toEqual([
      'hell-knight-infernal-vanguard', 'hell-knight-pyre-charge', 'animator-gilded-animatus',
      'pyromancer-efreet-living-flame', 'sorcerer-timeline-lockdown', 'warden-endless-boon',
    ]);
    expect(new Set(ordered.map((g) => g.slug)).size).toBe(guides.length);
  });

  it('derives honest card meta and separated envelope pills from real evidence', () => {
    const hk = guides.find((g) => g.slug === 'hell-knight-infernal-vanguard')!;
    expect(guideEvidenceMeta(hk)).toBe('Simulated · Optimizer-tested');
    expect(guideEvidenceMeta(null)).toBe('Evidence not stated');
    const endgame = stageEnvelopePills('endgame');
    expect(endgame.map((p) => p.label)).toEqual(['Artifacts', 'Gems', 'Relics', 'Cards', 'Nether', 'Guilds', 'Anointments', 'Ascension']);
    expect(endgame[0]).toMatchObject({ kind: 'cap', value: '≤ T50+' });
    expect(endgame.find((p) => p.key === 'nether')).toMatchObject({ kind: 'flag', on: true });
    const early = stageEnvelopePills('early');
    expect(early.find((p) => p.key === 'relics')).toMatchObject({ kind: 'cap', value: 'None' });
    expect(early.find((p) => p.key === 'guilds')).toMatchObject({ kind: 'flag', on: false });
  });
});

describe('saving a guide stage snapshot safely', () => {
  it('prepares a deep-cloned legal build copy with origin, fresh relic ids and padded slots', () => {
    const { guide, builds } = makeGuideFixtureCore();
    const endgame = guide.stages.find((s) => s.id === 'endgame')!;
    const data = dataWithGuides(guide);
    const index = buildIndexes(data);
    expect(validateStageForSave(endgame, data, index).ok).toBe(true);

    const prepared = prepareAtlasStageBuildForSave(endgame, guide, {
      name: 'Saved Stage', now: '2026-12-21T00:00:00.000Z', relicIdFactory: (i) => `fresh_relic_${i}`,
    });
    expect(prepared.name).toBe('Saved Stage');
    expect(prepared.originGuideId).toBe(guide.id);
    expect(prepared.originStageId).toBe('endgame');
    expect(prepared.originSharedId).toBeUndefined();
    expect(prepared.createdAt).toBe('2026-12-21T00:00:00.000Z');
    expect(prepared.updatedAt).toBe('2026-12-21T00:00:00.000Z');
    expect(prepared.relics.map((r) => r.id)).toEqual(['fresh_relic_0']);
    expect(prepared.party).toHaveLength(6);
    expect(prepared.party[0].notes).toBe('Slot one fixture commentary.');
    expect(prepared.notes).toBe('Fixture build notes.');
    // Source snapshot is untouched.
    expect(endgame.build.relics[0].id).toBe('fixture_relic_endgame');
    expect(builds.endgame.relics[0].id).toBe('fixture_relic_endgame');
    expect(validateBuild(prepared, data, index).filter((i) => i.severity === 'error')).toEqual([]);

    // Partial-party stages are padded to six complete slots.
    const early = guide.stages.find((s) => s.id === 'early')!;
    const earlyPrepared = prepareAtlasStageBuildForSave(early, guide);
    expect(earlyPrepared.party).toHaveLength(6);
    expect(earlyPrepared.party.filter((s) => !!s.creatureId)).toHaveLength(2);
    expect(validateBuild(earlyPrepared, data, index).filter((i) => i.severity === 'error')).toEqual([]);

    // Unique naming helper.
    expect(uniqueBuildName(['Alpha'], 'Alpha')).toBe('Alpha (2)');
    expect(uniqueBuildName(['alpha', 'alpha (2)'], 'Alpha')).toBe('Alpha (3)');
    expect(uniqueBuildName([], '  ')).toBe('Untitled build');
    expect(saveNameForStage(guide, endgame)).toBe(endgame.build.name);
  });

  it('reports validation errors instead of throwing for a broken snapshot', () => {
    const { guide } = makeGuideFixtureCore();
    const endgame = guide.stages.find((s) => s.id === 'endgame')!;
    const broken = JSON.parse(JSON.stringify(endgame)) as typeof endgame;
    broken.build.specializationId = 'spec:does-not-exist';
    const data = dataWithGuides(guide);
    const index = buildIndexes(data);
    const res = validateStageForSave(broken, data, index);
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });
});
