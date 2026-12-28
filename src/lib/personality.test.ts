// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from './types';
import { createEmptyBuild, normalizeBuildGems, validateBuild } from './build';
import { buildIndexes } from './sim/dataCore';
import { deriveParty, partyPersonalityBenefitPct } from './sim/derive';
import { evaluateQuick } from './sim/evaluate';
import { DEFAULT_SIM_OPTIONS } from './sim/types';
import {
  normalizePersonalityId, personalityEffectText, personalityMultipliers, personalityRuleOf, personalityRulesOf,
} from './personality';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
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
const creatureByName = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};
const dummyOpts = (overrides: Partial<typeof DEFAULT_SIM_OPTIONS> = {}) => ({
  ...DEFAULT_SIM_OPTIONS,
  level: 100,
  horizon: 1,
  scenario: 'dummy' as const,
  dummy: { hp: 1_000_000_000, defense: 0 },
  ...overrides,
});

function singleCreatureBuild(name: string): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Personality test');
  b.party[0] = { ...b.party[0], creatureId: creatureByName(name).id };
  return b;
}

describe('personality data + helpers', () => {
  it('loads all 20 curated personalities from rules with valid boost/penalty stats', () => {
    const rules = personalityRulesOf(data);
    expect(rules).toHaveLength(20);
    expect(new Set(rules.map((r) => r.id)).size).toBe(20);
    expect(new Set(rules.map((r) => r.name)).size).toBe(20);
    const stats = new Set(['health', 'attack', 'intelligence', 'defense', 'speed']);
    for (const r of rules) {
      expect(stats.has(r.boostStat)).toBe(true);
      expect(stats.has(r.penaltyStat)).toBe(true);
      expect(r.boostStat).not.toBe(r.penaltyStat);
      expect(r.id.startsWith('personality:')).toBe(true);
    }
    // Exact Codex examples: Lazy is +Health / -Attack; Timid is +Speed / -Defense.
    expect(personalityRuleOf(data, 'personality:lazy')).toMatchObject({ name: 'Lazy', boostStat: 'health', penaltyStat: 'attack' });
    expect(personalityRuleOf(data, 'personality:timid')).toMatchObject({ name: 'Timid', boostStat: 'speed', penaltyStat: 'defense' });
    expect(personalityEffectText(personalityRuleOf(data, 'personality:lazy')!)).toContain('+40% Health growth');
    expect(personalityEffectText(personalityRuleOf(data, 'personality:lazy')!)).toContain('20% Attack growth');
  });

  it('normalizes/drops invalid and unknown personality ids against data rules', () => {
    expect(normalizePersonalityId(' personality:brave ', data)).toBe('personality:brave');
    expect(normalizePersonalityId('personality:not-real', data)).toBeUndefined();
    expect(normalizePersonalityId('', data)).toBeUndefined();
    expect(normalizePersonalityId(null, data)).toBeUndefined();
    expect(normalizePersonalityId(7, data)).toBeUndefined();

    const b = singleCreatureBuild('Aegis Angel');
    b.party[0].personality = 'personality:not-real';
    const cleaned = normalizeBuildGems(b, data, index);
    expect('personality' in cleaned.party[0]).toBe(false);
    b.party[0].personality = ' personality:lazy ';
    expect(normalizeBuildGems(b, data, index).party[0].personality).toBe('personality:lazy');
    const issues = validateBuild(b, data, index);
    expect(issues.some((i) => i.id === 'slot-1-personality-bad')).toBe(false);
    b.party[0].personality = 'personality:not-real';
    expect(validateBuild(b, data, index).some((i) => i.id === 'slot-1-personality-bad' && i.severity === 'error')).toBe(true);
  });

  it('helper exposes boost/penalty scaling including False Bravado / Calumnier benefit expansion', () => {
    const base = { health: 50, attack: 20, intelligence: 20, defense: 20, speed: 20 };
    const lazy = { boostStat: 'health' as const, penaltyStat: 'attack' as const };
    const neutral = personalityMultipliers(base, 'Chaos', false, lazy);
    expect(neutral.health).toBeCloseTo(0.4, 6);
    expect(neutral.attack).toBeCloseTo(0.2, 6);
    expect(neutral.intelligence).toBeCloseTo(0.3, 6);
    expect(neutral.defense).toBeCloseTo(0.3, 6);
    expect(neutral.speed).toBeCloseTo(0.3, 6);
    // +100% benefit (False Bravado): deviation 10% doubles -> 50% / 10%.
    const bravado = personalityMultipliers(base, 'Chaos', false, lazy, 100);
    expect(bravado.health).toBeCloseTo(0.5, 6);
    expect(bravado.attack).toBeCloseTo(0.1, 6);
    expect(bravado.intelligence).toBeCloseTo(0.3, 6);
    expect(bravado.defense).toBeCloseTo(0.3, 6);
    expect(bravado.speed).toBeCloseTo(0.3, 6);
    // Calumnier Tier 1 +3% additive.
    expect(personalityMultipliers(base, 'Chaos', false, lazy, 3).health).toBeCloseTo(0.403, 6);
    expect(personalityMultipliers(base, 'Chaos', false, lazy, 3).attack).toBeCloseTo(0.197, 6);
  });
});

describe('personality simulation scaling', () => {
  it('explicit slot personality uses Codex 40/20/30 rates and overrides the baseline toggle', () => {
    const b = singleCreatureBuild('Aegis Angel');
    const raw = creatureByName('Aegis Angel').baseStats!;
    b.party[0].personality = 'personality:lazy';

    const optimalOn = deriveParty(b, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } })).allies[0];
    const optimalOff = deriveParty(b, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } })).allies[0];
    const expected = {
      health: Math.round(100 * raw.health * 0.4),
      attack: Math.round(100 * raw.attack * 0.2),
      intelligence: Math.round(100 * raw.intelligence * 0.3),
      defense: Math.round(100 * raw.defense * 0.3),
      speed: Math.round(100 * raw.speed * 0.3),
    };
    expect(optimalOn.stats).toEqual(expected);
    expect(optimalOff.stats).toEqual(expected);

    // Unset slot keeps the existing global toggle behaviour (optimal vs neutral).
    const unset = singleCreatureBuild('Aegis Angel');
    const unsetOn = deriveParty(unset, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } })).allies[0];
    const unsetOff = deriveParty(unset, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } })).allies[0];
    expect(unsetOn.stats.health).toBe(Math.round(100 * raw.health * 0.4)); // Life primary = Health
    expect(unsetOff.stats.health).toBe(Math.round(100 * raw.health * 0.3));
    expect(unsetOn.stats).not.toEqual(unsetOff.stats);
    expect(optimalOn.stats).not.toEqual(unsetOn.stats);
  });

  it('scales a fused slot using its explicit slot personality on averaged base stats', () => {
    const b = singleCreatureBuild('Aegis Angel');
    const primary = creatureByName('Aegis Angel').baseStats!;
    const partner = creatureByName('Smoke Devil').baseStats!;
    b.party[0].fusionId = creatureByName('Smoke Devil').id;
    b.party[0].personality = 'personality:brutal'; // +Attack / -Intelligence
    const ally = deriveParty(b, data, index, dummyOpts()).allies[0];
    const avg = (k: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed') => Math.floor((primary[k] + partner[k]) / 2);
    expect(ally.stats.attack).toBe(Math.round(100 * avg('attack') * 0.4));
    expect(ally.stats.intelligence).toBe(Math.round(100 * avg('intelligence') * 0.2));
    expect(ally.stats.health).toBe(Math.round(100 * avg('health') * 0.3));
  });

  it('keeps enemies neutral regardless of explicit personalities or the baseline toggle', () => {
    const b = singleCreatureBuild('Aegis Angel');
    b.party[0].personality = 'personality:lazy';
    const scenario = data.scenarios.scenarios.find((s) => s.category === 'realm') ?? data.scenarios.scenarios[0];
    const optsOn = dummyOpts({ scenario: 'library', scenarioId: scenario.id, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true } });
    const optsOff = dummyOpts({ scenario: 'library', scenarioId: scenario.id, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } });
    const on = deriveParty(b, data, index, optsOn);
    const off = deriveParty(b, data, index, optsOff);
    expect(on.enemyTemplates.length).toBeGreaterThan(0);
    if (on.enemyTemplates.length > 0) {
      // Enemy stats do not change with the ally baseline toggle or explicit ally personalities.
      expect(on.enemyTemplates[0].stats).toEqual(off.enemyTemplates[0].stats);
    }
  });

  it('applies False Bravado and Calumnier personality-benefit bonuses to explicit personalities', () => {
    // False Bravado trait owner (does not stack).
    const bravado = singleCreatureBuild('Calumnier Fop');
    bravado.party[0].personality = 'personality:lazy';
    expect(partyPersonalityBenefitPct(bravado, index)).toBe(100);
    const raw = creatureByName('Calumnier Fop').baseStats!;
    const ally = deriveParty(bravado, data, index, dummyOpts()).allies[0];
    expect(ally.stats.health).toBe(Math.round(100 * raw.health * 0.5));
    expect(ally.stats.attack).toBe(Math.round(100 * raw.attack * 0.1));
    expect(ally.stats.defense).toBe(Math.round(100 * raw.defense * 0.3));

    // Calumnier card tiers are additive: tier 3 = 3 tiers x 3% = 9%.
    const cards = singleCreatureBuild('Aegis Angel');
    cards.party[0].personality = 'personality:lazy';
    cards.cardTargets = { 'cardset:calumnier': 3 };
    expect(partyPersonalityBenefitPct(cards, index)).toBe(9);
    const aegis = creatureByName('Aegis Angel').baseStats!;
    const cardAlly = deriveParty(cards, data, index, dummyOpts()).allies[0];
    expect(cardAlly.stats.health).toBe(Math.round(100 * aegis.health * 0.409));
    expect(cardAlly.stats.attack).toBe(Math.round(100 * aegis.attack * 0.191));

    // Quick evaluation path also sees explicit personality (not just deriveParty).
    const quickOn = evaluateQuick(bravado, data, index, dummyOpts({ baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: false } }));
    expect(quickOn.derived.allies[0].stats.health).toBe(Math.round(100 * raw.health * 0.5));
  });
});
