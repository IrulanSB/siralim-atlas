import { describe, expect, it } from 'vitest';
import {
  adviceCoverage, adviceFactChips, adviceMetrics, advicePrimaryAction, parseFacts,
} from './insights';
import { buildStaticAdvice } from './rules';
import { FIXTURE, newBuild, testEnv } from './testFixtures';
import type { AdviceItem } from './types';
import type { SimOptions } from '../sim/types';

function item(overrides: Partial<AdviceItem> = {}): AdviceItem {
  return {
    id: 'measured:low-survivability',
    category: 'improve',
    priority: 'high',
    tier: 1,
    scope: 'team',
    title: 'Low survivability',
    reason: 'The party finished with 35% team HP.',
    confidence: 'measured',
    evidence: {
      facts: ['teamHpRemainingPct=35%', 'deaths=1', 'damageTaken=1,500', 'unsupported=abc'],
      coverage: { exact: 2, approx: 1, unmodeled: 1, total: 4, modeledPct: 75, exactPct: 50, tier: 'exact' },
    },
    actions: [
      { id: 'go:numbers', label: 'Open Numbers', kind: 'navigate', target: 'numbers' },
      { id: 'go:team', label: 'Review party', kind: 'navigate', target: 'team', anchor: 'overview', primary: true },
    ],
    evidenceHash: 'hash',
    ...overrides,
  };
}

describe('Advisor insight helpers', () => {
  it('parses fact chips, percentage bars and coverage from item evidence without inventing values', () => {
    const facts = parseFacts(item().evidence.facts);
    expect(facts.get('teamHpRemainingPct')).toBe('35%');
    expect(facts.get('unsupported')).toBe('abc');
    const metrics = adviceMetrics(item());
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({ key: 'teamHpRemainingPct', label: 'Team HP left', value: '35%', pct: 35, tone: 'bad' });
    const chips = adviceFactChips(item());
    expect(chips.map((c) => c.key)).toEqual(['deaths', 'damageTaken']);
    expect(chips[0].tone).toBe('bad');
    expect(adviceCoverage(item())).toEqual({ exactPct: 50, approxPct: 25, unmodeledPct: 25 });
    expect(advicePrimaryAction(item())?.id).toBe('go:team');
    expect(adviceMetrics(item({ evidence: {} }))).toEqual([]);
  });

  it('adds a contextual Realm Instability verification item only when the scenario setting is above 0', () => {
    const { data, index } = testEnv();
    const build = newBuild('Instability context');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const base: SimOptions = {
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
    };
    const off = buildStaticAdvice(build, data, index, { simOptions: { ...base, instability: 0 } });
    expect(off.some((i) => i.id === 'verify:instability:0')).toBe(false);
    const on = buildStaticAdvice(build, data, index, { simOptions: { ...base, instability: 3 } });
    const item3 = on.find((i) => i.id === 'verify:instability:3');
    expect(item3).toBeDefined();
    expect(item3?.category).toBe('verify');
    expect(item3?.confidence).toBe('modeled');
    expect(item3?.evidence.facts?.some((f) => f.startsWith('fusionChancePct='))).toBe(true);
    expect(item3?.reason).toContain('Realm Instability 3');
  });
});
