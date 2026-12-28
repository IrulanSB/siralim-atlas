import { describe, expect, it } from 'vitest';
import { DEFAULT_SIM_OPTIONS, FUSION_POLICIES, type SimOptions } from '../../../lib/sim/types';
import {
  benchmarkWeightShare,
  CHANGE_PREVIEW_ROWS,
  conciseChangeLine,
  fmtInt,
  fmtPct,
  fmtScore,
  formatJobElapsed,
  fusionPolicyLabel,
  gearCapsSummary,
  gearPolicyNote,
  parseChangeRows,
  pctDelta,
  replayBenchmarkSpec,
  replayCacheKey,
  replayOptionsFor,
  replayOptionsKey,
  type ChangeRow,
} from './optimizeUi';
import {
  applyPresetSimOverrides, listPresetUiDefs, normalizePresetId, presetUiDef, presetUiDefs,
} from './optimizePresetUi';

describe('optimizeUi formatting', () => {
  it('formats integers, percentages and scores', () => {
    expect(fmtInt(12345.4)).toBe('12,345');
    expect(fmtPct(42)).toBe('42');
    expect(fmtPct(42.345)).toBe('42.3');
    expect(fmtPct(Number.NaN)).toBe('—');
    expect(fmtScore(12.3456)).toBe('12.35');
    expect(fmtScore(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('formats background job elapsed labels', () => {
    expect(formatJobElapsed(0)).toBe('0.0s');
    expect(formatJobElapsed(4200)).toBe('4.2s');
    expect(formatJobElapsed(12600)).toBe('13s');
    expect(formatJobElapsed(65000)).toBe('1m 5s');
    expect(formatJobElapsed(Number.NaN)).toBe('0.0s');
  });

  it('formats deltas and fusion policy labels', () => {
    expect(pctDelta(150, 100)).toBe('+50.0%');
    expect(pctDelta(2400, 100)).toBe('\u00d724');
    expect(pctDelta(100, 100)).toBe('');
    expect(pctDelta(0, 0)).toBe('');
    expect(fusionPolicyLabel('require-all')).toBe('Require all slots fused');
    expect(fusionPolicyLabel(undefined)).toBe('Prefer fusions');
    expect(fusionPolicyLabel('unknown')).toBe('Prefer fusions');
    const preferHint = FUSION_POLICIES.find((p) => p.id === 'prefer')?.hint ?? '';
    expect(FUSION_POLICIES.find((p) => p.id === 'prefer')?.label).toBe('Prefer fusions');
    expect(preferHint).toMatch(/Default:/);
    expect(preferHint).toMatch(/tie-break/i);
    expect(preferHint).not.toMatch(/near-ties/i);
  });

  it('summarizes resolved gear caps', () => {
    const text = gearCapsSummary({
      maxArtifactTier: 50,
      allowExtraUpgrade: true,
      maxGemTier: 10,
      maxRelicRank: 0,
      maxCardTier: 2,
      allowNether: false,
      allowGuilds: true,
      allowAnointments: true,
      allowAscension: false,
      maxCreatureRd: 80,
      allowExotics: false,
    });
    expect(text).toContain('artifacts T50+');
    expect(text).toContain('gems T10');
    expect(text).toContain('no relics');
    expect(text).toContain('cards ≤T2');
    expect(text).toContain('no Nether');
    expect(text).toContain('Guilds');
    expect(text).toContain('no Ascension');
    expect(text).toContain('creature RD ≤80');
    expect(text).toContain('no exotics');
  });

  it('describes the loadout policy without the generic Gear label', () => {
    expect(gearPolicyNote('free')).toMatch(/Artifacts, Nether, gems/);
    expect(gearPolicyNote('upgrade')).toMatch(/Keeps existing Artifact, Nether, Spell Gem/);
    expect(gearPolicyNote('keep')).toMatch(/Never adds/);
    expect(gearPolicyNote('unknown')).toBe(gearPolicyNote('free'));
    expect(gearPolicyNote('free').toLowerCase()).not.toContain('gear');
  });
});

describe('parseChangeRows', () => {
  it('parses known optimizer change prefixes into labeled rows', () => {
    const rows = parseChangeRows([
      'Party: Aegis Angel, Efreet',
      'Fusions: Aegis Angel + Efreet',
      'Specialization: Animator',
      'Spell Gems: Fireball · tiers 10/15 · properties: Greater Spell Damage',
      'Nether spells: Replicate',
      'Artifacts: Staff T50+ · Intelligence/Intelligence/Health',
      'Trait placement: Artifact: Flesh Rot · Nether: Burning',
      'Relics: Crown (rank 100, slot 1)',
    ]);
    expect(rows.map((r) => r.area)).toEqual([
      'party', 'fusions', 'spec', 'gems', 'nether-spells', 'artifacts', 'traits', 'relics',
    ]);
    expect(rows[0]).toMatchObject({ label: 'Party order', body: 'Aegis Angel, Efreet' });
    expect(rows[1].label).toBe('Fusions');
    expect(rows[2].label).toBe('Specialization');
    expect(rows[4]).toMatchObject({ label: 'Nether spells', body: 'Replicate' });
    expect(rows[6].label).toBe('Trait placement');
  });

  it('splits combined Perks/Anointments and Cards/Guilds lines', () => {
    const rows = parseChangeRows([
      'Perks: Charcoal R2, Pyromancy R1 · Anointments: Blazing Soul, Kindling',
      'Cards: Brimstone T3 · Guilds: Pyromancy Guild rank 25',
    ]);
    expect(rows.map((r) => [r.area, r.label, r.body])).toEqual([
      ['perks', 'Perks', 'Charcoal R2, Pyromancy R1'],
      ['anointments', 'Anointments', 'Blazing Soul, Kindling'],
      ['cards', 'Cards', 'Brimstone T3'],
      ['guilds', 'Guilds', 'Pyromancy Guild rank 25'],
    ]);
  });

  it('keeps single-side Perks or Cards lines intact without extra rows', () => {
    const rows = parseChangeRows(['Perks: none · Anointments: none', 'Cards: none · Guilds: none']);
    expect(rows.map((r) => r.area)).toEqual(['perks', 'anointments', 'cards', 'guilds']);
    expect(parseChangeRows(['Perks: Dark Anima R2'])).toHaveLength(1);
    expect(parseChangeRows(['Cards: Brimstone T2'])).toHaveLength(1);
  });

  it('filters blanks and empty Fusions lines, and handles No changes', () => {
    const rows = parseChangeRows(['', '   ', 'Fusions:   ', 'No changes — the current build already scored best under these settings.']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      area: 'no-changes',
      label: 'No changes',
      body: 'the current build already scored best under these settings.',
    });
  });

  it('handles unknown structured and unstructured entries', () => {
    const rows = parseChangeRows(['Mystery Area: some detail', 'Something happened']);
    expect(rows[0]).toMatchObject({ area: 'other', label: 'Mystery Area', body: 'some detail' });
    expect(rows[1]).toMatchObject({ area: 'other', label: 'Change', body: 'Something happened' });
  });

  it('never drops the body of a long change and keeps raw text', () => {
    const raw = `Artifacts: ${'Long artifact description, '.repeat(12)}end`;
    const rows = parseChangeRows([raw]);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe(raw.replace(/^Artifacts:\s*/i, ''));
    expect(rows[0].raw).toBe(raw);
    expect(CHANGE_PREVIEW_ROWS).toBe(4);
  });
});

describe('conciseChangeLine', () => {
  it('prefers specialization or party and summarizes the rest', () => {
    expect(conciseChangeLine(['Party: A, B', 'Specialization: Animator', 'Relics: X']))
      .toBe('Specialization: Animator · +2 more areas');
    expect(conciseChangeLine(['Relics: Crown (rank 100, slot 1)']))
      .toBe('Relics: Crown (rank 100, slot 1)');
  });

  it('returns the no-change summary when nothing changed', () => {
    expect(conciseChangeLine([])).toBe('No changes — current build already best');
    expect(conciseChangeLine(['No changes — already best'])).toBe('No changes — current build already best');
  });

  it('truncates long comma lists and long bodies', () => {
    const line = conciseChangeLine(['Party: One, Two, Three, Four, Five']);
    expect(line).toContain('One, Two, Three +2 more');
    const long = `Relics: ${'x'.repeat(120)}`;
    expect(conciseChangeLine([long]).length).toBeLessThanOrEqual(80);
    expect(conciseChangeLine([long])).toMatch(/…$/);
  });
});

describe('benchmarkWeightShare', () => {
  it('returns each benchmark share of the scoring weight', () => {
    const breakdown = [
      { benchmark: 'dummy' as const, weight: 8 },
      { benchmark: 'dummy' as const, weight: 5 },
      { benchmark: 'dummy' as const, weight: 2 },
      { benchmark: 'enemy' as const, weight: 4 },
      { benchmark: 'enemy' as const, weight: 3 },
      { benchmark: 'enemy' as const, weight: 3 },
      { benchmark: 'acquisition' as const, weight: 0 },
    ];
    expect(benchmarkWeightShare(breakdown, 'dummy')).toBeCloseTo(60, 5);
    expect(benchmarkWeightShare(breakdown, 'enemy')).toBeCloseTo(40, 5);
  });

  it('includes weighted acquisition in the denominator and ignores negative or missing values', () => {
    const breakdown = [
      { benchmark: 'dummy' as const, weight: 16 },
      { benchmark: 'enemy' as const, weight: 4 },
      { benchmark: 'acquisition' as const, weight: 5 },
    ];
    expect(benchmarkWeightShare(breakdown, 'dummy')).toBeCloseTo(64, 5);
    expect(benchmarkWeightShare(breakdown, 'enemy')).toBeCloseTo(16, 5);
    expect(benchmarkWeightShare([{ benchmark: 'dummy', weight: -3 }, { benchmark: 'enemy', weight: 2 }], 'enemy')).toBe(100);
  });

  it('is zero for empty or zero-weight breakdowns', () => {
    expect(benchmarkWeightShare([], 'dummy')).toBe(0);
    expect(benchmarkWeightShare(null, 'enemy')).toBe(0);
    expect(benchmarkWeightShare([{ benchmark: 'dummy', weight: 0 }], 'dummy')).toBe(0);
  });
});

describe('replay helpers', () => {
  const base: SimOptions = {
    ...DEFAULT_SIM_OPTIONS,
    level: 100,
    horizon: 5,
    scenario: 'custom',
    enemyLevel: null,
    baseline: { guildBonuses: true, mastery: false, knowledge: false, personality: true },
    dummy: { hp: 123, defense: null },
  };

  it('names replay dialogs and scenario labels per benchmark', () => {
    expect(replayBenchmarkSpec('dummy')).toMatchObject({
      title: 'Battle replay — Training Dummy',
      scenarioLabel: 'Training Dummy benchmark',
    });
    expect(replayBenchmarkSpec('enemy')).toMatchObject({
      title: 'Battle replay — Enemy attack',
      scenarioLabel: 'Enemy attack benchmark',
    });
    expect(replayBenchmarkSpec('dummy').buttonAriaLabel).toContain('Training Dummy');
    expect(replayBenchmarkSpec('enemy').buttonAriaLabel).toContain('enemy attack');
  });

  it('strips the lightweight flag for full replay options and does not mutate input', () => {
    const lightweight: SimOptions = { ...base, lightweight: true };
    const full = replayOptionsFor(lightweight);
    expect(full.lightweight).toBeUndefined();
    expect(lightweight.lightweight).toBe(true);
    expect(full.horizon).toBe(5);
    expect(full.encounter).toEqual(base.encounter);
  });

  it('keys replay options stably and ignores lightweight', () => {
    expect(replayOptionsKey({ ...base, lightweight: true })).toBe(replayOptionsKey(base));
    expect(replayOptionsKey({ ...base, horizon: 9 })).not.toBe(replayOptionsKey(base));
    expect(replayOptionsKey({ ...base, dummy: { hp: null, defense: null } }))
      .not.toBe(replayOptionsKey(base));
    const reordered: SimOptions = {
      encounter: base.encounter,
      enemyLevel: base.enemyLevel,
      realmDepth: base.realmDepth,
      scenarioId: base.scenarioId,
      dummy: base.dummy,
      baseline: base.baseline,
      gearMode: base.gearMode,
      scenario: base.scenario,
      horizon: base.horizon,
      level: base.level,
    };
    expect(replayOptionsKey(reordered)).toBe(replayOptionsKey(base));
  });

  it('isolates cache keys per candidate signature, benchmark and settings', () => {
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-b', 'dummy', base));
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-a', 'enemy', base));
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-a', 'dummy', { ...base, horizon: 9 }));
    expect(replayCacheKey('sig-a', 'dummy', base)).toBe(replayCacheKey('sig-a', 'dummy', { ...base, lightweight: true }));
    expect(replayCacheKey('sig-a', 'dummy', undefined)).toContain('missing-options');
  });
});

{
describe('optimize preset UI adapter', () => {
  it('exposes every config preset with a plain name and optimize/trade-off copy', () => {
    const defs = listPresetUiDefs();
    expect(defs.length).toBeGreaterThanOrEqual(5);
    expect(defs).toEqual(presetUiDefs());
    for (const p of defs) {
      expect(p.id).toBeTruthy();
      expect(p.label.length).toBeGreaterThan(1);
      expect(p.optimizes.length).toBeGreaterThan(4);
      expect(p.description).toContain(p.optimizes);
      expect(p.weightSummary.length).toBeGreaterThan(0);
    }
    const neverDie = presetUiDef('never-die');
    expect(neverDie?.label).toBe('Never die');
    expect(neverDie?.objective).toBe('no-loss');
    expect(neverDie?.objectiveLabel).toMatch(/no-loss/i);
    expect(neverDie?.sacrifices.toLowerCase()).toContain('damage');
    expect(neverDie?.weightSummary).toContain('Worst-case 10');
    expect(neverDie?.weightSummary.split('·').length).toBe(8);
    // Never die carries the No-loss badge, so the compact card line avoids repeating zero deaths.
    expect(neverDie?.optimizes.toLowerCase()).not.toContain('zero deaths');
    expect(neverDie?.optimizes.toLowerCase()).not.toContain('no-loss');
    expect(presetUiDef('boss-killer')?.optimizes).toContain('False God');
    expect(presetUiDef('dodge-control')?.optimizes).toContain('Confusion');
  });

  it('normalizes stored preset ids to the config default when unknown', () => {
    expect(normalizePresetId('never-die')).toBe('never-die');
    expect(normalizePresetId('custom')).toBe('custom');
    const fallback = normalizePresetId('some-removed-preset');
    expect(presetUiDef(fallback)).not.toBeNull();
  });

  it('applies preset objective/sim overrides without mutating other snapshot fields', () => {
    const def = presetUiDef('never-die');
    expect(def).not.toBeNull();
    const sim = { ...DEFAULT_SIM_OPTIONS, level: 321 };
    const next = applyPresetSimOverrides(sim, def!);
    expect(next.objective).toBe('no-loss');
    expect(next.level).toBe(321);
    expect(sim.objective).toBe(DEFAULT_SIM_OPTIONS.objective);
  });
});
}
