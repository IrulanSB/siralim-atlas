import { describe, expect, it } from 'vitest';
import { ASSUMPTION_LINES } from '../../lib/sim/assumptions';
import { buildPlaybookAssumptions } from './playbookAssumptions';

describe('Playbook assumptions sourced from the simulator registry', () => {
  it('builds a concise 5–7 line summary without the superseded legacy crit line', () => {
    const result = buildPlaybookAssumptions();
    expect(result.summary.length).toBeGreaterThanOrEqual(5);
    expect(result.summary.length).toBeLessThanOrEqual(7);
    expect(result.summary.some((line) => /Critical chance is 5% base/i.test(line))).toBe(true);
    expect(result.summary.some((line) => /Critical chance\/damage from Speed has no published formula/i.test(line))).toBe(false);
    expect(result.summary.some((line) => /not simulated/i.test(line))).toBe(false);
    for (const line of result.summary) {
      expect(line.length).toBeGreaterThan(20);
      expect(line).not.toBe(ASSUMPTION_LINES.find((l) => /has no published formula/i.test(l)));
    }
  });

  it('builds a full categorized appendix from every registry entry', () => {
    const result = buildPlaybookAssumptions();
    const categories = result.full.map((c) => c.category);
    expect(categories).toContain('crit');
    expect(categories).toContain('dodge');
    expect(categories).toContain('status');
    expect(categories).toContain('parser');
    expect(new Set(categories).size).toBe(categories.length);
    const crit = result.full.find((c) => c.category === 'crit');
    expect(crit?.entries.some((e) => e.id === 'crit.formula')).toBe(true);
    expect(crit?.entries.find((e) => e.id === 'crit.formula')?.headline).toMatch(/Critical chance is 5% base/i);
    expect(result.totalCount).toBeGreaterThan(20);
    // No legacy contradicting crit line anywhere in the full appendix.
    const allText = result.full.flatMap((c) => c.entries.map((e) => `${e.headline ?? ''} ${e.text}`)).join('\n');
    expect(allText).not.toMatch(/Critical chance\/damage from Speed has no published formula/i);
  });

  it('dedupes engine assumptions and separates scenario warnings/unmodeled notes', () => {
    const fakeResult = {
      assumptions: [
        ASSUMPTION_LINES[0],
        ASSUMPTION_LINES[0],
        'Warning: something risky',
        'Warning: something risky',
        'Unmodeled: an odd clause',
        'A custom extra line not in the registry',
      ],
    } as unknown as Parameters<typeof buildPlaybookAssumptions>[0];
    const result = buildPlaybookAssumptions(fakeResult);
    expect(result.warnings).toEqual(['something risky']);
    expect(result.unmodeled).toEqual(['an odd clause']);
    expect(result.extras).toEqual(['A custom extra line not in the registry']);
    expect(result.summary.filter((x) => x === result.summary[0])).toHaveLength(1);
    expect(result.totalCount).toBe(result.full.reduce((n, c) => n + c.entries.length, 0) + 1);
  });

  it('never includes the superseded legacy critical-hit contradiction in ASSUMPTION_LINES', () => {
    expect(ASSUMPTION_LINES.some((line) => /Critical chance\/damage from Speed has no published formula/i.test(line))).toBe(false);
  });
});
