// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import { buildIndexes } from './sim/dataCore';
import { communityEntry, myBuildEntry, suggestRelevantLibrary } from './compare';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), communityBuilds: readShard('communityBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

describe('compare helpers', () => {
  it('suggests relevant community builds from specialization, shared pieces and stage', () => {
    const anchor = data.communityBuilds.builds.find((b) => b.name === 'Chain Lightning Evoker')!;
    const copy = { ...anchor.build, originCommunityId: anchor.id };
    const suggestions = suggestRelevantLibrary(copy, data, index, 6);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(6);
    expect(suggestions.some((s) => s.record.id === anchor.id)).toBe(false);
    for (const s of suggestions) {
      expect(s.reasons.length).toBeGreaterThan(0);
      expect(s.score).toBeGreaterThan(0);
    }
    // At least one suggestion should be the same specialization (Evoker has 20 community builds).
    expect(suggestions.some((s) => s.record.specId === anchor.specId && s.reasons.some((r) => r.startsWith('same specialization')))).toBe(true);
    // Sorted by score descending.
    const scores = suggestions.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('builds comparable library entries that remember their origin record', () => {
    const rec = data.communityBuilds.builds.find((b) => b.name === 'Animator: Provoke Stack')!;
    const entry = communityEntry(rec);
    expect(entry.source).toBe('library');
    expect(entry.key).toBe(`lib:${rec.id}`);
    expect(entry.build.name).toBe(rec.name);
    expect(entry.build.originCommunityId).toBe(rec.id);
    expect(entry.record).toBe(rec);
  });

  it('wraps saved builds as My builds entries', () => {
    const b = data.communityBuilds.builds[0].build;
    const entry = myBuildEntry({ ...b, id: 'build_test', name: 'Test build' });
    expect(entry.source).toBe('mine');
    expect(entry.key).toBe('mine:build_test');
    expect(entry.name).toBe('Test build');
    expect(entry.build.id).toBe('build_test');
  });

  it('suggests same-specialization builds even for a custom build with no community origin', () => {
    const rec = data.communityBuilds.builds.find((b) => b.name === 'Chain Lightning Evoker')!;
    const custom = { ...rec.build, originCommunityId: undefined };
    const suggestions = suggestRelevantLibrary(custom, data, index, 4);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.some((s) => s.record.specId === rec.specId)).toBe(true);
  });
});
