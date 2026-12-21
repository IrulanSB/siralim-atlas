// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../types';
import { createEmptyBuild, createEmptySlot, makeEmptyGem } from '../build';
import { buildIndexes } from './dataCore';
import { analyzeGenericText, analyzePerk, analyzeSpell, analyzeTrait } from './effects';
import { deriveParty, scaleBaseStats } from './derive';
import { evaluateBuild, evaluateQuick } from './evaluate';
import { DEFAULT_SIM_OPTIONS } from './types';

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
const creature = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};
const trait = (name: string) => {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t;
};
const spell = (name: string) => {
  const s = data.spells.find((x) => x.name === name);
  if (!s) throw new Error(`Missing spell ${name}`);
  return s;
};
const EFREETS = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Flammetongue Efreet'];

function efreetBuild(names = ['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet']): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Efreet test');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creature(names[i]).id : null }));
  return b;
}

describe('simulator model assumptions', () => {
  it('documents the Efreet/Burning rule set and named traits', () => {
    expect(analyzeTrait(trait('Ashes to Ashes')).ashesToAshes).toBe(true);
    expect(analyzeTrait(trait('Smolder')).smolder).toBe(true);
    expect(analyzeTrait(trait('Living Flame')).livingFlamePct).toBe(0.3);
    expect(analyzeTrait(trait('Infinite Inferno')).infiniteInferno).toBe(true);
    expect(analyzeTrait(trait('Stoke')).stoke).toBe(true);
    expect(analyzeTrait(trait('In Flames')).inFlames).toBe(true);
    expect(analyzeTrait(trait('Snuff')).snuffTurns).toBe(5);
    expect(analyzeTrait(trait('In Flames')).startAlliesStatuses).toContain('burning');
    expect(analyzeTrait(trait('Master of Efreets')).burningPotencyPerEfreet).toBe(0.5);
  });

  it('models common triggered and conditional trait patterns conservatively', () => {
    expect(analyzeTrait(trait('Bloodline')).alwaysStrong).toBe(true);
    expect(analyzeTrait(trait('Song of Wit')).attackIntBlend).toBe(0.5);
    expect(analyzeTrait(trait('Endurance Aura')).indirectTakenLessPct).toBeCloseTo(0.7, 5);
    expect(analyzeTrait(trait('Sacrimony')).spellClassPct.Death).toBe(1);
    expect(analyzeTrait(trait('Divine Form')).divineFormPct).toBe(1);
    expect(analyzeTrait(trait('Cana')).canaChance).toBe(0.5);
    expect(analyzeTrait(trait('Thaumaturgy')).intPerGemClass[0]).toEqual({ klass: 'Sorcery', pct: 0.07 });
    expect(analyzeTrait(trait('Valiant Heart')).extraAttacksPerFusionMatch).toBe(1);
    expect(analyzeTrait(trait('Metaphysics')).offClassSpellPct).toBe(0.75);
    // Conditional traits are covered via approx IR without being misread as unconditional numeric bonuses.
    const negativeNoise = analyzeTrait(trait('Negative Noise'));
    expect(negativeNoise.dealtPct.attack).toBe(0);
    expect(negativeNoise.takenLessPct).toBe(0);
    expect(negativeNoise.modeled).toBe(true);
  });

  it('does not misread conditional text as unconditional bonuses', () => {
    const muddle = data.perks.find((p) => p.name === 'Muddle')!;
    expect(analyzePerk(muddle, 1).extraAttacks).toBe(0);
    const enduring = data.perks.find((p) => p.name === 'Enduring Rage')!;
    expect(analyzePerk(enduring, 1).extraAttacks).toBe(1);
    const titanic = data.perks.find((p) => p.name === 'Titanic Rage')!;
    expect(analyzePerk(titanic, 1).dealtPct.attack).toBe(0);
    // Conditional/utility text may be approximated in IR but must not become an unconditional numeric bonus.
    expect(analyzePerk(titanic, 1).takenLessPct).toBe(0);
    const maniac = data.cards.find((c) => c.family === 'Maniac')!;
    expect(analyzeGenericText('Maniac', maniac.tiers[0].text).passive.dealtPct.attack).toBe(0);
    const automaton = data.cards.find((c) => c.family === 'Automaton')!;
    expect(analyzeGenericText('Automaton', automaton.tiers[0].text).passive.dealtPct.attack).toBe(0);
    const angel = data.cards.find((c) => c.family === 'Angel')!;
    expect(analyzeGenericText('Angel', angel.tiers[0].text).passive.dealtPct.attack).toBe(0);
    expect(analyzeGenericText('Amaranth', 'Your creatures have 5% more defense.').modeled).toBe(true);
  });

  it('parses spell damage tiers and Burning application', () => {
    const fireball = analyzeSpell(spell('Fireball'));
    expect(fireball.damage?.tier.key).toBe('moderate');
    expect(fireball.applies).toContain('burning');
    expect(fireball.modeled).toBe(true);
    const inferno = analyzeSpell(spell('Inferno'));
    expect(inferno.extendBurning).toBe(1);
    expect(inferno.boostBurningPotency).toBe(1);
    const chain = analyzeSpell(spell('Chain Lightning'));
    expect(chain.damage?.targets).toBe('chain');
    const colorwave = analyzeSpell(spell('Colorwave (Chaos)'));
    expect(colorwave.modeled).toBe(true);
    expect(colorwave.damage?.tier.key).toBe('devastating');
  });

  it('scales stats with the wiki level x base x personality formula', () => {
    const base = { health: 20, attack: 20, intelligence: 20, defense: 20, speed: 20 };
    const neutral = scaleBaseStats(base, 100, 'Chaos', false);
    expect(neutral).toEqual({ health: 600, attack: 600, intelligence: 600, defense: 600, speed: 600 });
    const optimal = scaleBaseStats({ ...base, attack: 30 }, 100, 'Chaos', true);
    expect(optimal.attack).toBe(1200); // 100 * 30 * 0.40
    expect(optimal.health).toBe(400); // 100 * 20 * 0.20
    expect(optimal.intelligence).toBe(600);
  });
});

describe('combat engine', () => {
  it('applies the wiki attack formula and gear/passive modifiers consistently', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Attack formula');
    b.party[0].creatureId = creature('Aegis Angel').id;
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'dummy' as const, dummy: { hp: 1_000_000_000, defense: 0 } };
    const derived = deriveParty(b, data, index, opts);
    const ally = derived.allies[0];
    const res = evaluateBuild(b, data, index, opts, 'attack-formula');
    const attackRow = res.expected.breakdown.find((x) => x.source === 'Attack');
    const expectedPer = Math.round((ally.stats.attack + 0.01 * ally.stats.attack) * (1 + ally.dealtPct.attack));
    const attacks = 1 + ally.extraAttacks;
    expect(attackRow?.amount).toBe(expectedPer * attacks);
    expect(res.expected.totalDamage).toBeGreaterThanOrEqual(attackRow?.amount ?? 0);
  });

  it('models the Efreet/Burning package end to end', () => {
    const b = efreetBuild();
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'dummy' as const };
    const res = evaluateBuild(b, data, index, opts, 'efreets');
    expect(res.coverage.total).toBe(6);
    expect(res.coverage.modeled).toBe(6);
    expect(res.coverage.pct).toBe(100);
    const sources = res.expected.breakdown.map((x) => x.source);
    expect(sources).toContain('Burning');
    expect(sources).toContain('Trait: Smolder');
    expect(sources).toContain('Attack');
    expect(res.expected.totalDamage).toBeGreaterThan(0);
    expect(res.expected.ttkTurns).not.toBeNull();
    // Deterministic package without random procs: bounds match the expected value.
    expect(res.best.totalDamage).toBe(res.expected.totalDamage);
    expect(res.worst.totalDamage).toBe(res.expected.totalDamage);
    // The infinite-inferno + stoke combo compounds Burning potency and Smolder damage.
    expect(res.expected.breakdown.find((x) => x.source === 'Trait: Smolder')!.amount).toBeGreaterThan(res.expected.breakdown.find((x) => x.source === 'Attack')!.amount);
  });

  it('keeps best >= expected >= worst on random proc builds (training dummy full horizon)', () => {
    const b = efreetBuild();
    b.specializationId = null;
    b.party[0].artifact.typeId = 'boots';
    b.party[0].artifact.tier = 50;
    b.party[0].artifact.extraUpgrade = true;
    b.party[0].artifact.spellSlotId = spell('Fireball').id;
    b.party[0].gems = b.party[0].gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spell('Fireball').id, tier: 10 } : g));
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 2, scenario: 'dummy' as const };
    const q = evaluateQuick(b, data, index, opts, 'bounds');
    expect(q.best.totalDamage).toBeGreaterThanOrEqual(q.expected.totalDamage);
    expect(q.expected.totalDamage).toBeGreaterThanOrEqual(q.worst.totalDamage);
  });

  it('models empty builds without crashing and reports zero coverage', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Empty');
    const res = evaluateBuild(b, data, index, { ...DEFAULT_SIM_OPTIONS, horizon: 3 }, 'empty');
    expect(res.expected.totalDamage).toBe(0);
    expect(res.coverage.total).toBe(0);
    expect(res.coverage.pct).toBe(100);
    expect(res.expected.log.length).toBe(0);
  });

  it('simulates a realm pack with enemy turns (survivability and damage taken)', () => {
    const b = efreetBuild();
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, scenario: 'realm' as const };
    const res = evaluateBuild(b, data, index, opts, 'realm');
    expect(res.expected.damageTaken).toBeGreaterThan(0);
    expect(res.expected.combatants.filter((c) => c.side === 'enemy').length).toBe(6);
    expect(res.expected.teamHpRemainingPct).toBeLessThanOrEqual(100);
  });

  it('reports gear and slot stats for every ally', () => {
    const b = efreetBuild();
    b.party[0].artifact.typeId = 'staff';
    b.party[0].artifact.tier = 50;
    b.party[0].artifact.statSlots = ['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence'];
    const opts = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1 };
    const derived = deriveParty(b, data, index, opts);
    const noGear = deriveParty(efreetBuild(), data, index, opts).allies.find((a) => a.name === 'Wildfire Efreet')!;
    const geared = derived.allies.find((a) => a.name === 'Wildfire Efreet')!;
    // staff gives +15% Intelligence at tier 50; 3 stat slots +10% each; passive named traits don't add Int here.
    expect(geared.stats.intelligence).toBeGreaterThan(noGear.stats.intelligence * 1.4);
    expect(geared.maxHp).toBeGreaterThan(0);
  });
});
