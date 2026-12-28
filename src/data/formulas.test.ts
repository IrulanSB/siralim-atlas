// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../lib/types';
import { SIM_CONSTANTS } from '../lib/sim/assumptions';
import { ASSUMPTION_BY_ID } from '../lib/sim/assumptionRegistry';
import { computeDodge, critBonusFromSpeed, critChanceFromSpeed, speedDodgeContribution } from '../lib/sim/rules';
import { scaleBaseStats } from '../lib/sim/derive';
import { personalityRuleOf } from '../lib/personality';
import {
  ALL_FORMULAS,
  FORMULA_GROUPS,
  FORMULA_HONESTY_LABELS,
  formulaById,
  type FormulaReference,
} from './formulas';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  perks: readShard<AppData['perks']>('perks'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
} as unknown as AppData;

const gameCodex = JSON.parse(
  fs.readFileSync(new URL('../../data/snapshots/2026-12-19/game/codex.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

function resolveRulePath(path: string): unknown {
  let current: unknown = data.rules;
  for (const part of path.split('.')) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function missingReference(ref: FormulaReference): boolean {
  switch (ref.kind) {
    case 'constant':
      return !Object.prototype.hasOwnProperty.call(SIM_CONSTANTS, ref.id);
    case 'assumption':
      return !ASSUMPTION_BY_ID[ref.id];
    case 'rule':
      return resolveRulePath(ref.id) === undefined;
    case 'perk':
      return !data.perks.some((perk) => perk.id === ref.id);
    case 'trait':
      return !data.traits.some((trait) => trait.id === ref.id);
    case 'mod':
      return !data.artifactMods.some((mod) => mod.id === ref.id);
    case 'creature':
      return !data.creatures.some((creature) => creature.id === ref.id);
    case 'status':
      return !data.reference.statuses.some((status) => status.id === ref.id);
    case 'gameText':
      return !(ref.id in gameCodex);
    case 'source':
      return ref.id.trim().length === 0;
    default:
      return true;
  }
}

describe('curated formulas data', () => {
  it('groups entries and uses only allowed honesty labels with references and examples', () => {
    expect(FORMULA_GROUPS.map((group) => group.id)).toEqual(['stats-personality', 'gem-capacity', 'damage-crit-dodge']);
    expect(FORMULA_GROUPS.map((group) => group.title)).toEqual(['Stats & personality', 'Spell Gem capacity', 'Damage, critical hits & dodge']);
    expect(ALL_FORMULAS.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ALL_FORMULAS.map((entry) => entry.id)).size).toBe(ALL_FORMULAS.length);
    const ids = ALL_FORMULAS.map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining([
      'stat-level-growth',
      'personality-rates',
      'spell-gem-capacity',
      'attack-damage',
      'crit-chance',
      'crit-bonus',
      'crit-expected-multiplier',
      'dodge-chance',
    ]));
    for (const group of FORMULA_GROUPS) {
      expect(group.title.trim()).toBeTruthy();
      expect(group.description.trim()).toBeTruthy();
      expect(group.entries.length).toBeGreaterThan(0);
      for (const entry of group.entries) {
        expect(FORMULA_HONESTY_LABELS, entry.id).toContain(entry.label);
        expect(['Game', 'Wiki', 'Game+Wiki', 'Unknown', 'Simulated', 'Modeled', 'Proxy']).toContain(entry.label);
        expect(entry.title.trim(), entry.id).toBeTruthy();
        expect(entry.formula.trim(), entry.id).toBeTruthy();
        expect(entry.explanation.trim(), entry.id).toBeTruthy();
        expect(entry.examples.length, entry.id).toBeGreaterThan(0);
        expect(entry.references.length, entry.id).toBeGreaterThan(0);
        for (const example of entry.examples) {
          expect(example.label.trim(), entry.id).toBeTruthy();
          expect(example.calculation.trim(), entry.id).toBeTruthy();
          expect(example.outcome.trim(), entry.id).toBeTruthy();
        }
        for (const reference of entry.references) {
          expect(missingReference(reference), `${entry.id}: ${reference.kind} ${reference.id}`).toBe(false);
        }
      }
    }
    expect(formulaById('crit-bonus')?.label).toBe('Modeled');
    expect(formulaById('attack-damage')?.label).toBe('Wiki');
    expect(formulaById('crit-expected-multiplier')?.label).toBe('Simulated');
    expect(formulaById('stat-level-growth')?.label).toBe('Game');
    expect(formulaById('spell-gem-capacity')?.label).toBe('Game');
    expect(formulaById('missing')).toBeNull();
  });

  it('verifies the Lv 100 Lazy Abomination Brute worked example against game data and sim scaling', () => {
    const brute = data.creatures.find((creature) => creature.id === 'creature:abomination-brute')!;
    expect(brute.baseStats).toMatchObject({ health: 42, attack: 22, intelligence: 12, defense: 17, speed: 17 });
    const lazy = personalityRuleOf(data, 'personality:lazy')!;
    expect(lazy).toMatchObject({ name: 'Lazy', boostStat: 'health', penaltyStat: 'attack' });
    const scaled = scaleBaseStats(brute.baseStats!, 100, brute.klass, false, lazy);
    expect(scaled.health).toBeCloseTo(100 * 42 * 0.40, 8);
    expect(scaled.health).toBe(1680);
    expect(scaled.attack).toBeCloseTo(100 * 22 * 0.20, 8);
    expect(scaled.attack).toBe(440);
    expect(scaled.intelligence).toBeCloseTo(100 * 12 * 0.30, 8);
    expect(scaled.defense).toBeCloseTo(100 * 17 * 0.30, 8);
    expect(scaled.speed).toBeCloseTo(100 * 17 * 0.30, 8);
    const neutral = scaleBaseStats(brute.baseStats!, 100, brute.klass, false);
    expect(neutral.health).toBeCloseTo(100 * 42 * 0.30, 8);
    expect(neutral.health).toBe(1260);
    expect(SIM_CONSTANTS.personalityNeutral).toBe(0.30);
    expect(SIM_CONSTANTS.personalityBoost).toBe(0.40);
    expect(SIM_CONSTANTS.personalityPenalty).toBe(0.20);
    expect(data.rules.personalities).toHaveLength(20);
    // The worked example must not repeat the incorrect 1.40/4,200-health interpretation.
    const entry = formulaById('stat-level-growth')!;
    const text = `${entry.formula} ${entry.explanation} ${entry.examples.map((e) => `${e.calculation} ${e.outcome} ${e.note ?? ''}`).join(' ')}`;
    expect(text).toContain('1,680');
    expect(text).toContain('440');
    expect(text).toContain('4,200');
    expect(text).not.toContain('5,880');
    expect(text).toContain('1,260');
  });

  it('verifies the Spell Gem capacity breakdown against game rules and referenced catalogs', () => {
    const entry = formulaById('spell-gem-capacity')!;
    expect(data.rules.spellGemRules.defaultSlots).toBe(3);
    const trick = data.artifactMods.find((mod) => mod.id === 'artmod:spellgemslots')!;
    expect(trick.key).toBe('SPELLGEMSLOTS');
    expect(trick.text).toBe('Creature has additional Spell Gem slots.');
    const expandedMind = data.perks.find((perk) => perk.id === 'perk:evoker:expanded-mind')!;
    expect(expandedMind.name).toBe('Expanded Mind');
    expect(expandedMind.text).toContain('1 additional Spell Gem per rank');
    const total = data.rules.spellGemRules.defaultSlots + 1 + 1;
    expect(total).toBe(5);
    expect(entry.examples[0]!.outcome).toContain('5');
    expect(`${entry.explanation} ${entry.examples.map((e) => e.calculation).join(' ')}`).toContain('3 base + 1');
    expect((gameCodex.L_CODD_SPELLGEMS_INTRODUCTION as { english?: string })?.english).toContain('up to 3 Spell Gems');
    expect((gameCodex.L_CODD_SPELLGEMS_INTRODUCTION as { english?: string })?.english).toContain('18 Spell Gems');
  });

  it('uses actual simulator formulas/constants for attack damage, crit and dodge examples', () => {
    expect(SIM_CONSTANTS.attackBasePct).toBe(0.01);
    const attackBase = Math.max(1000 - 400, 0) + SIM_CONSTANTS.attackBasePct * 1000;
    expect(attackBase).toBe(610);
    expect(attackBase * 1.20).toBeCloseTo(732, 8);
    expect(formulaById('attack-damage')!.examples[0]!.outcome).toContain('732');

    expect(critChanceFromSpeed(100, 100)).toBeCloseTo(0.05, 8);
    expect(critChanceFromSpeed(200, 100)).toBeCloseTo(0.10, 8);
    expect(critChanceFromSpeed(100, 200)).toBeCloseTo(0.05, 8);
    expect(formulaById('crit-chance')!.examples.map((e) => e.outcome).join(' ')).toContain('5%');
    expect(formulaById('crit-chance')!.examples.map((e) => e.outcome).join(' ')).toContain('10%');

    expect(critBonusFromSpeed(100, 100)).toBeCloseTo(1.25, 8);
    expect(critBonusFromSpeed(200, 100)).toBeCloseTo(0.25 + 1 + Math.log(2), 8);
    expect(critBonusFromSpeed(300, 100)).toBeCloseTo(0.25 + 1 + Math.log(3), 8);
    expect(critBonusFromSpeed(2700, 100)).toBeCloseTo(0.25 + 1 + Math.log(27), 8);
    const bonusText = formulaById('crit-bonus')!.examples.map((e) => `${e.calculation} ${e.outcome}`).join(' ');
    expect(bonusText).toContain('125%');
    expect(bonusText).toContain('194.31%');
    expect(bonusText).toContain('234.86%');
    expect(bonusText).toContain('454.59%');

    const expectedMultiplier = 1 + critChanceFromSpeed(200, 100) * critBonusFromSpeed(200, 100);
    expect(expectedMultiplier).toBeCloseTo(1.1943147, 6);
    expect(formulaById('crit-expected-multiplier')!.examples[0]!.outcome).toContain('19.4%');

    expect(SIM_CONSTANTS.dodgeBasePct).toBe(0.05);
    expect(speedDodgeContribution(200, 100)).toBeCloseTo(0.30, 8);
    expect(speedDodgeContribution(100, 200)).toBe(0);
    const baseDodge = computeDodge({
      attackerSpeed: 100,
      defenderSpeed: 200,
      attackerLevel: 100,
      defenderLevel: 100,
      defenderSide: 'ally',
      defenderIsPlayer: true,
      mode: 'expected',
    });
    expect(baseDodge.chance).toBeCloseTo(0.35, 8);
    const equalDodge = computeDodge({
      attackerSpeed: 100,
      defenderSpeed: 100,
      attackerLevel: 100,
      defenderLevel: 100,
      defenderSide: 'ally',
      defenderIsPlayer: true,
      mode: 'expected',
    });
    expect(equalDodge.chance).toBeCloseTo(0.05, 8);
    expect(1 - (1 - 0.35) * (1 - 0.20)).toBeCloseTo(0.48, 8);
    const dodgeText = formulaById('dodge-chance')!.examples.map((e) => `${e.calculation} ${e.outcome}`).join(' ');
    expect(dodgeText).toContain('35%');
    expect(dodgeText).toContain('48%');
    expect(formulaById('dodge-chance')!.label).toBe('Modeled');
  });
});
