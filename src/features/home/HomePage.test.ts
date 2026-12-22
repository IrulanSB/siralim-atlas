import { describe, expect, it } from 'vitest';
import { savedOriginInfo, savedPartyTiles } from './HomePage';
import { dataWithGuides, makeGuideFixtureCore, guideTestIndex } from '../guides/guideTestFixtures';

describe('Home saved-build origin and party helpers', () => {
  it('derives Atlas origin chips and detects locally edited copies from semantic loadout', () => {
    const { guide, builds } = makeGuideFixtureCore();
    const data = dataWithGuides(guide);
    const endgame = builds.endgame;
    const attributed = { ...endgame, originGuideId: guide.id, originStageId: 'endgame' as const };
    const exact = savedOriginInfo(data, attributed);
    expect(exact.kind).toBe('atlas');
    expect(exact.chipLabel).toBe('Atlas · Endgame');
    expect(exact.edited).toBe(false);
    expect(exact.tooltip).toContain(guide.name);

    const edited = savedOriginInfo(data, { ...attributed, perkRanks: { ...attributed.perkRanks, 'perk:changed': 1 } });
    expect(edited.chipLabel).toBe('Atlas · Endgame');
    expect(edited.edited).toBe(true);
    expect(edited.tooltip).toContain('locally edited');

    const mid = savedOriginInfo(data, { ...builds.mid, originGuideId: guide.id, originStageId: 'mid' as const });
    expect(mid.chipLabel).toBe('Atlas · Mid');
    expect(mid.edited).toBe(false);

    const plain = savedOriginInfo(data, { ...endgame, originGuideId: undefined, originStageId: undefined });
    expect(plain).toMatchObject({ kind: null, chipLabel: null, edited: false });
  });

  it('builds six portrait tiles with real names and empty slots', () => {
    const { guide, builds } = makeGuideFixtureCore();
    const endgameTiles = savedPartyTiles(builds.endgame, guideTestIndex);
    expect(endgameTiles).toHaveLength(6);
    expect(endgameTiles.every((t) => !!t.name && !!t.sprite)).toBe(true);
    expect(endgameTiles[0].title).toContain('Slot 1');

    const earlyTiles = savedPartyTiles(builds.early, guideTestIndex);
    expect(earlyTiles.filter((t) => !!t.name)).toHaveLength(2);
    expect(earlyTiles.filter((t) => !t.name)).toHaveLength(4);
    expect(earlyTiles[5].title).toBe('Empty slot VI');
    // Ensure the fixture guide is wired through (unused variable guard).
    expect(guide.slug.length).toBeGreaterThan(0);
  });
});
