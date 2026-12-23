import { describe, expect, it } from 'vitest';
import { computeSimulatedEvidence, evidenceBarPct, hasUsableEvidence } from './communityEvidence';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';
import type { AppData } from './types';

describe('community Simulated evidence', () => {
  it('returns null instead of throwing for unusable data', () => {
    expect(computeSimulatedEvidence({} as AppData, makeTestBuild())).toBeNull();
    expect(computeSimulatedEvidence(testData, null)).toBeNull();
    expect(computeSimulatedEvidence(testData, { party: null } as never)).toBeNull();
  });

  it('computes deterministic Simulated evidence with finite metrics for a real fixture build', () => {
    const build = makeTestBuild({ name: 'Evidence Fixture' });
    const evidence = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' });
    expect(evidence).not.toBeNull();
    const e = evidence!;
    expect(e.kind).toBe('simulated');
    expect(e.generatedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(e.dataVersion).toBe(String(testData.meta.snapshot));
    expect(Number.isFinite(e.dummy.expectedDamage)).toBe(true);
    expect(e.dummy.expectedDamage).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(e.enemy.survivabilityPct)).toBe(true);
    expect(e.enemy.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(e.enemy.survivabilityPct).toBeLessThanOrEqual(100);
    expect(e.dummy.consistencyPct).toBeGreaterThanOrEqual(0);
    expect(e.dummy.consistencyPct).toBeLessThanOrEqual(100);
    expect(typeof e.score).toBe('number');
    expect(e.score!).toBeGreaterThanOrEqual(0);
    expect(e.score!).toBeLessThanOrEqual(100);
    expect(e.coverage.exactPct + e.coverage.approxPct + e.coverage.unmodeledPct).toBeGreaterThan(0);
    expect(hasUsableEvidence(e)).toBe(true);
    expect(hasUsableEvidence(null)).toBe(false);
    expect(hasUsableEvidence({} as never)).toBe(false);

    // Deterministic for the same build/seed except for the generated timestamp.
    const again = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' })!;
    expect(again.dummy).toEqual(e.dummy);
    expect(again.enemy).toEqual(e.enemy);
    expect(again.coverage).toEqual(e.coverage);
    expect(again.score).toBe(e.score);
  });

  it('clamps bar percentages to 0–100', () => {
    expect(evidenceBarPct(52.34)).toBe(52.3);
    expect(evidenceBarPct(-5)).toBe(0);
    expect(evidenceBarPct(140)).toBe(100);
    expect(evidenceBarPct(null)).toBe(0);
    expect(evidenceBarPct(Number.NaN)).toBe(0);
  });
});
