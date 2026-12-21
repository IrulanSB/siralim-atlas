import { describe, expect, it } from 'vitest';
import metaJson from '../../public/data/meta.json';
import rulesJson from '../../public/data/rules.json';
import {
  confidenceLabel,
  coveragePartition,
  evidenceKind,
  formatSourceRegistry,
  neutralizeWording,
  sourceLabel,
  sourceTone,
  type CoverageLike,
} from './sourceLabels';

const BANNED = /verified|official|patch[-_ ]?(?:notes?|2\.0)|thylacinestudios/i;

describe('source label helpers', () => {
  it('maps evidence aliases to Game, Wiki, Game + Wiki or Unknown', () => {
    for (const value of ['game-files', 'game', 'parser', 'GAME-FILES', 'Game Files', 'verified']) {
      expect(sourceLabel(value), String(value)).toBe('Game');
    }
    for (const value of ['wiki', 'community', 'siralimultimate.wiki.gg', 'Wiki']) {
      expect(sourceLabel(value), String(value)).toBe('Wiki');
    }
    for (const value of ['game+wiki', 'game-files+wiki', 'game-files+wiki+extra', 'game & wiki']) {
      expect(sourceLabel(value), String(value)).toBe('Game + Wiki');
    }
    for (const value of ['none', 'unknown', 'derived', 'proxy', '', null, undefined]) {
      expect(sourceLabel(value), String(value)).toBe('Unknown');
    }
  });

  it('maps claim-shaped objects from explicit evidence, falling back to confidence', () => {
    expect(sourceLabel({ evidence: 'game-files', confidence: 'verified' })).toBe('Game');
    expect(sourceLabel({ evidence: 'wiki', confidence: 'community' })).toBe('Wiki');
    expect(sourceLabel({ evidence: 'game+wiki', confidence: 'community' })).toBe('Game + Wiki');
    expect(sourceLabel({ evidence: 'none', confidence: 'unknown' })).toBe('Unknown');
    expect(sourceLabel({ evidence: 'none', confidence: 'verified' })).toBe('Unknown');
    expect(sourceLabel({ confidence: 'verified' })).toBe('Game');
    expect(sourceLabel({ confidence: 'community' })).toBe('Wiki');
  });

  it('never returns Verified or Official from source labels or tones', () => {
    const values = ['game-files', 'wiki', 'game+wiki', 'none', 'unknown', 'verified', 'official', 'community', 'derived', 'proxy', 'template', null, undefined];
    for (const value of values) {
      expect(sourceLabel(value)).not.toMatch(BANNED);
      expect(sourceTone(value)).not.toMatch(BANNED);
      expect(evidenceKind(value)).not.toMatch(BANNED);
    }
    expect(evidenceKind('game-files')).toBe('game');
    expect(sourceTone('game+wiki')).toBe('both');
    expect(sourceTone('wiki')).toBe('wiki');
    expect(sourceTone('none')).toBe('unknown');
  });

  it('maps confidence to neutral wording without banned terms', () => {
    expect(confidenceLabel('verified')).toBe('Game files');
    expect(confidenceLabel('verified', 'game-files')).toBe('Game files');
    expect(confidenceLabel('verified', 'wiki')).toBe('Wiki');
    expect(confidenceLabel('community')).toBe('Wiki');
    expect(confidenceLabel('derived')).toBe('Derived');
    expect(confidenceLabel('proxy')).toBe('Proxy estimate');
    expect(confidenceLabel('template')).toMatch(/template/i);
    expect(confidenceLabel('official')).toBeNull();
    expect(confidenceLabel('unknown')).toBeNull();
    expect(confidenceLabel('')).toBeNull();
    expect(confidenceLabel(undefined)).toBeNull();
    for (const c of ['verified', 'official', 'community', 'derived', 'proxy', 'template', 'unknown', 'Verified', 'Official', 'patch-notes']) {
      const label = confidenceLabel(c);
      if (label !== null) expect(label).not.toMatch(BANNED);
    }
  });
});

describe('coveragePartition', () => {
  const sample: CoverageLike = {
    total: 100,
    sourced: 90,
    unknownOnly: 10,
    bySource: { gameOnly: 20, wikiOnly: 60, gameAndWiki: 10, unknownOnly: 10 },
  };

  it('normalizes bySource counts and percentages', () => {
    const p = coveragePartition(sample);
    expect(p).toMatchObject({
      total: 100, sourced: 90, unknownOnly: 10,
      gameOnly: 20, wikiOnly: 60, gameAndWiki: 10,
      unclassified: 0, hasBreakdown: true,
      sourcedPct: 90, unknownPct: 10,
    });
    expect(p.pct).toEqual({ gameOnly: 20, wikiOnly: 60, gameAndWiki: 10, unknownOnly: 10 });
  });

  it('handles partial/zero bySource values without inventing data', () => {
    const p = coveragePartition({ total: 10, sourced: 8, unknownOnly: 2, bySource: { gameOnly: 3, wikiOnly: 5, gameAndWiki: 0, unknownOnly: 2 } });
    expect(p.gameOnly + p.wikiOnly + p.gameAndWiki + p.unknownOnly + p.unclassified).toBe(10);
    expect(p.pct.unknownOnly).toBe(20);
    expect(coveragePartition({ total: 0, sourced: 0, unknownOnly: 0 }).sourcedPct).toBe(0);
    expect(coveragePartition(null)).toMatchObject({ total: 0, hasBreakdown: false });
  });

  it('falls back honestly for legacy coverage without bySource', () => {
    const p = coveragePartition({ total: 50, sourced: 40, unknownOnly: 10 });
    expect(p.hasBreakdown).toBe(false);
    expect(p.gameOnly).toBe(0);
    expect(p.wikiOnly).toBe(0);
    expect(p.gameAndWiki).toBe(0);
    expect(p.unknownOnly).toBe(10);
    expect(p.unclassified).toBe(40);
    expect(p.sourcedPct).toBe(80);
  });

  it('partitions every current snapshot coverage row consistently', () => {
    const coverage = metaJson.coverage as Record<string, CoverageLike>;
    for (const [key, row] of Object.entries(coverage)) {
      const p = coveragePartition(row);
      expect(p.hasBreakdown, key).toBe(true);
      expect(p.gameOnly + p.wikiOnly + p.gameAndWiki + p.unknownOnly, key).toBe(p.total);
      expect(p.unclassified, key).toBe(0);
      expect(p.sourced, key).toBe(p.gameOnly + p.wikiOnly + p.gameAndWiki);
      expect(p.sourced + p.unknownOnly, key).toBe(p.total);
    }
    expect(coveragePartition(coverage.materials).unknownOnly).toBe(17);
    expect(coveragePartition(coverage.spells).unknownOnly).toBe(0);
  });
});

describe('formatSourceRegistry', () => {
  it('keeps game-files and wiki with neutral visible kinds', () => {
    const entries = formatSourceRegistry(metaJson.sourceRegistry);
    expect(entries.map((e) => e.id)).toEqual(['game-files', 'wiki']);
    expect(entries.map((e) => e.kindLabel)).toEqual(['Game files', 'Wiki']);
    expect(entries.every((e) => !BANNED.test(`${e.label} ${e.kindLabel}`))).toBe(true);
    expect(entries[1].url).toBe('https://siralimultimate.wiki.gg/');
  });

  it('drops patch-notes and official legacy entries', () => {
    const entries = formatSourceRegistry([
      { id: 'game-files', label: 'Installed 2.0 game files', kind: 'verified' },
      { id: 'patch-2.0', label: 'Official 2.0 patch notes', kind: 'official', url: 'https://store.steampowered.com/news/patch-notes' },
      { id: 'legacy', label: 'Developer patch notes archive', kind: 'official', url: 'https://thylacinestudios.com/patch-notes' },
      { id: 'wiki', label: 'Siralim Wiki', kind: 'wiki', url: 'https://siralimultimate.wiki.gg/' },
    ]);
    expect(entries.map((e) => e.id)).toEqual(['game-files', 'wiki']);
    for (const entry of entries) expect(`${entry.id} ${entry.label} ${entry.kindLabel} ${entry.url ?? ''}`).not.toMatch(BANNED);
  });

  it('renders other non-patch registry entries with a neutral Source kind', () => {
    const entries = formatSourceRegistry([
      { id: 'community-forum', label: 'Community forum notes', kind: 'forum' },
      { id: 'bad', label: 'Official patch notes', kind: 'official' },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kindLabel).toBe('Source');
    expect(entries[0].tone).toBe('unknown');
  });

  it('contains only the two expected entries in the shipped rules registry too', () => {
    const entries = formatSourceRegistry(rulesJson.sourceRegistry);
    expect(entries).toHaveLength(2);
    expect(entries.some((e) => BANNED.test(e.label))).toBe(false);
  });

  it('handles malformed input safely', () => {
    expect(formatSourceRegistry(undefined)).toEqual([]);
    expect(formatSourceRegistry([null, 1, 'x'])).toEqual([]);
  });
});

describe('neutralizeWording', () => {
  it('removes deprecated confidence and patch-notes wording without breaking names', () => {
    const samples = [
      'No verified source yet',
      'Perk text is verified from the installed 2.0 game build (Steam build 20548371).',
      'The 4th slot is not enabled until its unlock condition is verified.',
      'Verify how to obtain them in-game.',
      'As of 2.0.36, every standard perk is eligible except the 12 official exclusions.',
      'Official 2.0 patch notes',
      'Patch notes archive',
      'Socket Patched Ball into the Artifact Trait Slot to grant Add to the Mix.',
    ];
    for (const sample of samples) {
      const result = neutralizeWording(sample);
      expect(result, sample).not.toMatch(BANNED);
      expect(result, sample).not.toMatch(/\bverify\b/i);
    }
    expect(neutralizeWording('No verified source yet')).toBe('No documented source yet');
    expect(neutralizeWording('Socket Patched Ball')).toBe('Socket Patched Ball');
    expect(neutralizeWording(null)).toBe('');
  });
});
