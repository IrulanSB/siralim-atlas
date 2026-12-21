// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild } from '../build';
import { buildIndexes } from './dataCore';
import { evaluateMadeBuildComparison, madeBuildOptions } from './optimizerCompare';
import { buildSaveAndCompareNavigation, buildOptimizedCopy } from './optimizerOutput';
import { runOptimization } from './optimizer';
import { parseCompareShareLocation } from '../compareShare';
import { DEFAULT_GOALS, DEFAULT_SIM_OPTIONS } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}
const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);
const creature = (name: string) => data.creatures.find((c) => c.name === name)!;
function efreetBuild(): Build {
  const names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet'];
  const b = createEmptyBuild(data.meta.snapshot, 'Original Efreets');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: creature(names[i]).id }));
  return b;
}
const ALL_OFF = { roster: false, fusions: false, order: false, traits: false, gems: false, artifacts: false, relics: false, perks: false, cards: false };

describe('optimizer made-build comparison + Save & Compare output', () => {
  it('lists Original, Saved builds and approved Shared builds as made-build choices', () => {
    const source = efreetBuild();
    const saved = { ...efreetBuild(), id: 'saved_1', name: 'Saved variant' };
    const opts = madeBuildOptions(source, [source, saved], data);
    expect(opts[0].group).toBe('original');
    expect(opts[0].build.name).toBe('Original Efreets');
    expect(opts.some((o) => o.group === 'saved' && o.key === 'saved:saved_1')).toBe(true);
    // Shared builds from approved library records are included when present.
    for (const rec of data.sharedBuilds.builds) {
      expect(opts.some((o) => o.group === 'shared' && o.sharedRecordId === rec.id)).toBe(true);
    }
  }, 15000);

  it('compares candidate vs made build with raw metrics under both snapshot benchmarks (no optimizer weights)', () => {
    const source = efreetBuild();
    const made = createEmptyBuild(data.meta.snapshot, 'Weak empty made build');
    const req: any = {
      buildId: source.id, build: source,
      sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy', gearMode: 'max' },
      goals: { ...DEFAULT_GOALS }, acquisition: { hardMaxRd: null, softCost: false },
      moves: { ...ALL_OFF },
      specMode: 'lock', candidateMode: 'build',
      requiredCreatureNames: [], bannedCreatureNames: [], requiredTraitNames: [], bannedTraitNames: [],
    };
    const result = runOptimization(req, data, index);
    const comparison = evaluateMadeBuildComparison({
      candidateBuild: result.best.build,
      madeBuild: made,
      candidateName: 'Optimized copy',
      madeName: 'Weak made build',
      dummyOptions: result.dummyBenchmarkOptions,
      enemyOptions: result.enemyBenchmarkOptions,
      data,
      index,
    });
    expect(comparison.dummy.label).toBe('Training Dummy benchmark');
    expect(comparison.enemy.label).toBe('Enemy attack benchmark');
    // Raw metric rows exist with candidate/made values and deltas vs candidate.
    expect(comparison.dummy.compactRows.length).toBeGreaterThan(0);
    expect(comparison.dummy.compactRows.some((r) => r.candidateText.length > 0 && r.madeText.length > 0)).toBe(true);
    expect(comparison.dummy.rows.find((r) => r.key === 'exp')?.candidateRaw).toBe(
      comparison.dummy.candidate.expected.totalDamage,
    );
    expect(comparison.dummy.rows.find((r) => r.key === 'exp')?.madeRaw).toBe(
      comparison.dummy.made.expected.totalDamage,
    );
    expect(comparison.verdict.winner).toBe('candidate');
    expect(comparison.verdict.text).toMatch(/Optimized copy leads/);
    expect(comparison.verdict.candidateLeads).toBeGreaterThan(0);
    void made;
  }, 20000);

  it('builds unique optimized copies with snapshot/dual-benchmark notes and Save & Compare URL with exactly 2 builds', () => {
    const source = efreetBuild();
    const req: any = {
      buildId: source.id, build: source,
      sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 7, scenario: 'dummy', gearMode: 'max' },
      goals: { ...DEFAULT_GOALS, control: 4 }, acquisition: { hardMaxRd: null, softCost: false },
      moves: { ...ALL_OFF, artifacts: true },
      specMode: 'lock', candidateMode: 'build',
      requiredCreatureNames: [], bannedCreatureNames: [], requiredTraitNames: [], bannedTraitNames: [],
    };
    const result = runOptimization(req, data, index);
    const existingNames = ['Original Efreets · Optimized'];
    const copy = buildOptimizedCopy({
      candidate: result.best,
      request: req,
      result,
      fusionPolicy: 'prefer',
      presetLabel: 'Balanced',
      movesSummary: 'Artifacts',
      poolLabel: 'Current build',
      existingNames,
      data,
      index,
    });
    expect(copy.name).toBe('Original Efreets · Optimized (2)');
    expect(copy.notes).toMatch(/Optimizer notes:/);
    expect(copy.notes).toMatch(/dual benchmark scoring/i);
    expect(copy.notes).toMatch(/7 turns/);
    expect(copy.notes).toMatch(/Coverage \(never scored\): clauses exact/i);
    expect(copy.notes).toMatch(/Optimizer notes:\n- Candidate pool:/);
    expect(copy.notes).not.toMatch(/dropped|archive/i);
    expect(copy.notes).toContain('control 4');
    expect(copy.id).toBe(source.id);

    const madeOpts = madeBuildOptions(source, [], data);
    const made = madeOpts[0];
    const nav = buildSaveAndCompareNavigation({ optimizedCopy: copy, made, result });
    // Exactly 2 embedded builds + picks, settings snapshot carried.
    expect(nav.embedded).toHaveLength(2);
    expect(nav.picks).toEqual(['mine:embed_0', 'mine:embed_1']);
    expect(nav.path.startsWith('/compare?')).toBe(true);
    const parsed = parseCompareShareLocation(nav.path, data, index);
    expect(parsed.picks).toEqual(['mine:embed_0', 'mine:embed_1']);
    expect(parsed.embeddedBuilds).toHaveLength(2);
    expect(parsed.embeddedBuilds[0].name).toBe(copy.name);
    expect(parsed.embeddedBuilds[1].name).toBe('Original Efreets');
    expect(parsed.settings).toBeTruthy();
    expect(parsed.settings?.level).toBe(100);
    expect(parsed.settings?.horizon).toBe(7);
    expect(parsed.settings?.gearMode).toBe('max');
    expect(parsed.settings?.scenario).toBe('custom');
    expect(parsed.settings?.encounter?.label).toBe('Enemy attack benchmark');
    // Fallback auto set without data/index still round-trips through set= and recomputes in Compare.
    expect(parsed.scenarioSet?.mode).toBe('auto');
    expect(parsed.scenarioSet?.picks).toEqual([{ kind: 'dummy' }, { kind: 'enemy-attack' }]);

    // With data/index: current link scenario (Enemy attack benchmark) first, then Dummy, auto library pick.
    const navWithSet = buildSaveAndCompareNavigation({ optimizedCopy: copy, made, result, data, index });
    expect(navWithSet.scenarioSet.mode).toBe('auto');
    expect(navWithSet.scenarioSet.picks[0]).toEqual({ kind: 'current' });
    expect(navWithSet.scenarioSet.picks.map((p) => (p.kind === 'library' ? `library:${p.id}` : p.kind))).toEqual([
      'current', 'dummy', 'library:master:efreet',
    ]);
    expect(navWithSet.path).toContain('set=');
    const parsedWithSet = parseCompareShareLocation(navWithSet.path, data, index);
    expect(parsedWithSet.scenarioSet).toEqual(navWithSet.scenarioSet);
    expect(parsedWithSet.hasScenarioSetParam).toBe(true);
  }, 20000);
});
