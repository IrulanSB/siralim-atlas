// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild, makeEmptyGem } from '../build';
import type { AppData, Build, Creature, ScenarioDef, ScenariosData, Spell, Trait } from '../types';
import { buildIndexes } from './dataCore';
import { deriveParty, scaleBaseStats } from './derive';
import { evaluateBuild, evaluateQuick } from './evaluate';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from './ir';
import { buildDummyBenchmarkOptions, buildEnemyBenchmarkOptions, selectEnemyAttackBenchmark } from './optimizerBenchmarks';
import { SIM_TRACE_MAX_EVENTS, hasTrace, traceEventsOf } from './trace';
import type { SimEventKind, SimTraceEvent } from './trace';
import type { TriggerId } from './triggerRegistry';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { SimOptions } from './types';

const shardCache = new Map<string, unknown>();
function readShard<T>(name: string): T {
  if (!shardCache.has(name)) {
    const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
    shardCache.set(name, JSON.parse(fs.readFileSync(url, 'utf8')));
  }
  return shardCache.get(name) as T;
}

let scenariosShard: ScenariosData | null = null;
try {
  const parsed = JSON.parse(JSON.stringify(readShard<ScenariosData>('scenarios'))) as ScenariosData;
  if (parsed && Array.isArray(parsed.scenarios)) scenariosShard = parsed;
} catch {
  scenariosShard = null;
}
const scenariosData: ScenariosData = scenariosShard ?? {
  meta: { snapshot: 'test', ruleset: 'Siralim Ultimate', gameBuildId: 'test', counts: {} },
  scenarios: [], notes: [],
};

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: scenariosData,
};

const TEST_SCENARIOS: ScenarioDef[] = [
  {
    id: 'test:gate-proxy', name: 'Test Gate Proxy', category: 'gate', difficulty: 1,
    description: 'Proxy gate test', confidence: 'proxy', statsPolicy: 'proxy', objective: 'clear',
    allyLevel: 100, enemyLevel: null, tags: ['gate'], unmodeled: [],
    waves: [{
      enemies: [{
        creatureId: null, proxyStats: { health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10 },
        proxyClass: 'Death', label: 'Proxy God',
      }],
    }],
  },
  {
    id: 'test:missing-only', name: 'Test Missing Only', category: 'story',
    description: 'Only missing enemies', confidence: 'verified', statsPolicy: 'data-backed', objective: 'clear',
    allyLevel: 100, enemyLevel: 100, tags: ['test'], unmodeled: [],
    waves: [{ enemies: [{ creatureId: 'creature:missing-only-enemy' }] }],
  },
];
for (const def of TEST_SCENARIOS) {
  if (!scenariosData.scenarios.some((s) => s.id === def.id)) scenariosData.scenarios.push(def);
}
const index = buildIndexes(data);

function creatureByName(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}
function traitIdByName(name: string): string {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t.id;
}
function spellIdByName(name: string): string {
  const s = data.spells.find((x) => x.name === name);
  if (!s) throw new Error(`Missing spell ${name}`);
  return s.id;
}
function buildWith(names: (string | null)[], snapshot = data.meta.snapshot): Build {
  const b = createEmptyBuild(snapshot, 'enemy test');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creatureByName(names[i]!).id : null }));
  return b;
}
function custom(
  waves: NonNullable<SimOptions['encounter']>['waves'],
  patch: Partial<SimOptions> = {},
): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, scenario: 'custom', level: 100, horizon: 3, encounter: { waves }, ...patch };
}
function parseLogAmount(log: string[], phrase: string): number {
  const line = log.find((l) => l.includes(phrase));
  const m = line ? new RegExp(`${phrase} ([\\d,]+)`).exec(line) : null;
  return m ? Number(m[1]!.replace(/,/g, '')) : 0;
}
function breakdownAmount(metrics: { breakdown: { source: string; amount: number }[] }, source: string): number {
  return metrics.breakdown.find((b) => b.source === source)?.amount ?? 0;
}

describe('enemy derivation and loadouts', () => {
  it('uses real creature base stats, inherited fusion class, traits, gems and stat scaling', () => {
    const b = buildWith([]);
    const opts = custom([[
      {
        creatureId: creatureByName('Wildfire Efreet').id,
        fusionId: creatureByName('Firewound Angel').id,
        traitIds: ['trait:living-flame'],
        gems: [{ spellId: spellIdByName('Fireball'), tier: 10, propertyIds: ['gemprop:increaseddamage'] }],
        level: 100,
        label: 'Flame Knight',
      },
    ]], { enemyLevel: 100 });
    const derived = deriveParty(b, data, index, opts);
    expect(derived.enemyTemplates).toHaveLength(1);
    const enemy = derived.enemyTemplates[0]!;
    expect(enemy.name).toBe('Flame Knight');
    expect(enemy.klass).toBe('Life');
    const primary = creatureByName('Wildfire Efreet').baseStats!;
    const partner = creatureByName('Firewound Angel').baseStats!;
    const raw = {
      health: Math.floor((primary.health + partner.health) / 2),
      attack: Math.floor((primary.attack + partner.attack) / 2),
      intelligence: Math.floor((primary.intelligence + partner.intelligence) / 2),
      defense: Math.floor((primary.defense + partner.defense) / 2),
      speed: Math.floor((primary.speed + partner.speed) / 2),
    };
    expect(enemy.baseStats).toEqual(raw);
    const expectedScaled = scaleBaseStats(raw, 100, 'Life', false);
    expect(enemy.stats).toEqual({ ...expectedScaled, health: Math.round(expectedScaled.health * 1.115) });
    expect(enemy.artifactLabel).toBe('Helmet T5');
    expect(enemy.traitNames).toEqual(expect.arrayContaining(['Ashes to Ashes', 'Pyre', 'Living Flame']));
    expect(enemy.traitNames).toHaveLength(3);
    expect(enemy.gemModels).toHaveLength(1);
    expect(enemy.gemModels[0]!.spell.name).toBe('Fireball');
    expect(enemy.gemModels[0]!.tier).toBe(10);
    expect(enemy.gemModels[0]!.props.some((p) => p.damagePctPerTier)).toBe(true);

    expect(derived.coverage.entries.every((e) => !e.slotLabel || !e.slotLabel.startsWith('Wave 1'))).toBe(true);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'trait' && e.name.includes('Pyre') && e.slotLabel?.includes('Wave 1'))).toBe(true);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'spell' && e.name.includes('Fireball') && e.slotLabel?.includes('Enemy 1'))).toBe(true);

    const res = evaluateBuild(b, data, index, opts, 'enemy-derivation');
    const combatant = res.expected.combatants.find((c) => c.side === 'enemy')!;
    expect(combatant).toMatchObject({ name: 'Flame Knight', klass: 'Life', slot: 0 });
    expect((combatant as unknown as { wave?: number }).wave).toBe(0);
    expect(combatant.base).toEqual(raw);
    expect(combatant.final).toEqual(enemy.stats);
    expect(combatant.traits).toEqual(expect.arrayContaining(['Ashes to Ashes', 'Pyre', 'Living Flame']));
    expect(combatant.spellGems).toEqual(['Fireball']);
    expect(res.enemyCoverage?.total).toBe(derived.enemyCoverage.total);
    expect(res.coverage.entries.every((e) => e.name !== 'Proxy stats: Proxy God')).toBe(true);
  });

  it('applies statScale and benchmark boss multipliers to enemy templates', () => {
    const b = buildWith([]);
    const opts = custom([[
      { creatureId: creatureByName('Diamond Paragon').id, isBoss: true, statScale: 2, level: 100 },
    ]], { enemyLevel: 100 });
    const enemy = deriveParty(b, data, index, opts).enemyTemplates[0]!;
    const base = creatureByName('Diamond Paragon').baseStats!;
    const scaled = scaleBaseStats(base, 100, 'Life', false);
    expect(enemy.stats.health).toBe(Math.round(scaled.health * 1.115 * 2 * 25));
    expect(enemy.stats.attack).toBe(Math.round(scaled.attack * 2 * 1.25));
    expect(enemy.stats.intelligence).toBe(Math.round(scaled.intelligence * 2 * 1.25));
    expect(enemy.stats.defense).toBe(Math.round(scaled.defense * 2 * 1.15));
    expect(enemy.stats.speed).toBe(Math.round(scaled.speed * 2 * 0.9));
    expect(enemy.isBoss).toBe(true);
    expect(enemy.artifactLabel).toBe('Helmet T5');
  });

  it('labels proxy Gate stats in enemyCoverage and warnings without pretending they are verified', () => {
    const b = buildWith(['Aegis Angel']);
    const opts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'test:gate-proxy',
      level: 100, horizon: 1, enemyLevel: null,
    };
    const derived = deriveParty(b, data, index, opts);
    expect(derived.resolvedScenario.kind).toBe('library');
    expect(derived.enemyTemplates).toHaveLength(1);
    const enemy = derived.enemyTemplates[0]!;
    expect(enemy).toMatchObject({ isProxy: true, name: 'Proxy God', klass: 'Death' });
    expect(enemy.baseStats).toEqual({ health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10 });
    const baseScaled = scaleBaseStats(enemy.baseStats, 100, 'Death', false);
    expect(enemy.stats).toEqual({ ...baseScaled, defense: Math.round(baseScaled.defense * 1.45) });
    expect(enemy.artifactLabel).toBe('Shield T50');
    const proxyEntry = derived.enemyCoverage.entries.find((e) => e.name.startsWith('Proxy stats:'));
    expect(proxyEntry).toBeTruthy();
    expect(proxyEntry!.modeled).toBe(false);
    expect(proxyEntry!.slotLabel).toContain('Wave 1');
    expect(proxyEntry!.rules.join(' ').toLowerCase()).toContain('proxy');
    expect(derived.warnings.some((w) => /proxy/i.test(w))).toBe(true);
    const res = evaluateBuild(b, data, index, opts, 'proxy-gate');
    expect(res.assumptions.some((a) => /proxy/i.test(a))).toBe(true);
    expect(res.coverage.entries.some((e) => e.name.startsWith('Proxy stats:'))).toBe(false);
    const combatant = res.expected.combatants.find((c) => c.side === 'enemy')!;
    expect(combatant.klass).toBe('Death');
    expect(combatant.final.health).toBe(600);
  });

  it('drops missing or unstatted creatures with warnings and falls back to dummy when none remain', () => {
    const unstatted = { ...data.creatures[0]!, id: 'creature:test-unstatted', name: 'Unstatted Test', baseStats: null };
    const localData: AppData = { ...data, creatures: [...data.creatures, unstatted] };
    const localIndex = buildIndexes(localData);
    const b = buildWith(['Aegis Angel']);
    const opts = custom([[
      { creatureId: creatureByName('Firewound Angel').id, label: 'Valid Enemy' },
      { creatureId: 'creature:missing-xyz', label: 'Ghost' },
      { creatureId: unstatted.id, label: 'No Stats' },
    ]]);
    const derived = deriveParty(b, localData, localIndex, opts);
    expect(derived.enemyTemplates).toHaveLength(1);
    expect(derived.enemyTemplates[0]!.name).toBe('Valid Enemy');
    const missingEntries = derived.enemyCoverage.entries.filter((e) => !e.modeled && /Missing enemy/i.test(e.name));
    expect(missingEntries).toHaveLength(2);
    expect(missingEntries.every((e) => !!e.slotLabel && e.slotLabel.includes('Wave 1'))).toBe(true);
    expect(derived.warnings.some((w) => /dropped/i.test(w))).toBe(true);
    const res = evaluateBuild(b, localData, localIndex, opts, 'missing-drop');
    expect(res.expected.combatants.filter((c) => c.side === 'enemy')).toHaveLength(1);
    expect(res.assumptions.some((a) => /dropped/i.test(a))).toBe(true);

    const onlyMissing = deriveParty(b, localData, localIndex, custom([[{ creatureId: 'creature:missing-only-enemy' }]]));
    expect(onlyMissing.resolvedScenario).toMatchObject({ kind: 'fallback-dummy', objective: 'dummy' });
    expect(onlyMissing.resolvedScenario.warnings.some((w) => /No simulatable enemies/i.test(w))).toBe(true);
    const libraryMissing: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'test:missing-only', level: 100, horizon: 2,
    };
    const fallbackRes = evaluateBuild(b, localData, localIndex, libraryMissing, 'missing-fallback');
    expect(fallbackRes.expected.combatants.find((c) => c.side === 'enemy')?.name).toBe('Training Dummy');
    expect(fallbackRes.assumptions.some((a) => /No simulatable enemies/i.test(a))).toBe(true);
  });

  it('auto-assigns a depth-scaled class artifact and up to 3 property-less class-legal tier-15 gems', () => {
    const b = buildWith(['Aegis Angel']);
    const deep = custom([[{ creatureId: creatureByName('Diamond Paragon').id }]], { realmDepth: 240, enemyLevel: 100 });
    const derivedDeep = deriveParty(b, data, index, deep);
    const enemy = derivedDeep.enemyTemplates[0]!;
    expect(enemy.artifactLabel).toBe('Helmet T50');
    expect(enemy.gemModels).toHaveLength(3);
    expect(enemy.gemModels.every((g) => g.tier === 15 && g.props.length === 0 && g.spell.klass === enemy.klass)).toBe(true);
    expect(derivedDeep.enemyCoverage.entries.some((e) => /Modeled enemy artifact/.test(e.name))).toBe(true);
    expect(derivedDeep.enemyCoverage.entries.some((e) => /Modeled enemy Spell Gems/.test(e.name))).toBe(true);
    const shallow = custom([[{ creatureId: creatureByName('Diamond Paragon').id }]], { realmDepth: 1, enemyLevel: 100 });
    const derivedShallow = deriveParty(b, data, index, shallow);
    expect(derivedShallow.enemyTemplates[0]!.artifactLabel).toBe('Helmet T5');
    expect(derivedShallow.enemyTemplates[0]!.gemModels).toHaveLength(3);
    const explicit = custom([[{ creatureId: creatureByName('Diamond Paragon').id, gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }] }]], { realmDepth: 240 });
    const derivedExplicit = deriveParty(b, data, index, explicit);
    expect(derivedExplicit.enemyTemplates[0]!.gemModels).toHaveLength(1);
    expect(derivedExplicit.enemyTemplates[0]!.gemModels[0]!.spell.name).toBe('Fireball');
  });
});

describe('enemy combat, waves, traits and scenario mechanics', () => {
  it('lets an enemy cast a modeled spell gem and resolves enemy-sourced DoTs with stable source attribution', () => {
    const b = buildWith(['King Dumpling']);
    const opts = custom([[
      { creatureId: creatureByName('Wildfire Efreet').id, level: 6, gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }], label: 'Caster' },
    ]], { level: 5, horizon: 2, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-cast');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const m = res[mode];
      expect(m.damageTaken).toBeGreaterThan(0);
      expect(m.log.some((l) => l.includes('Caster') && l.includes('casts Fireball'))).toBe(true);
      expect(m.log.some((l) => l.includes('takes Burning damage'))).toBe(true);
    }
    expect(res.expected.damageTaken).toBeGreaterThanOrEqual(res.expected.healingDone);

    // Two enemies: Burner is slot 1; DoT must use Burner's class (Sorcery 2x vs Nature), not slot 0 (Life 0.5x).
    const dotOpts = custom([[
      { creatureId: creatureByName('Aegis Angel').id, level: 1, label: 'Decoy' },
      { creatureId: creatureByName('Wildfire Efreet').id, level: 6, gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }], label: 'Burner' },
    ]], { level: 5, horizon: 2, enemyLevel: 5 });
    const dotRes = evaluateBuild(b, data, index, dotOpts, 'dot-source');
    const burnLog = dotRes.expected.log.find((l) => l.includes('takes Burning damage'));
    expect(burnLog).toBeTruthy();
    expect(burnLog).toContain('19');
  });

  it('activates all six enemies in a wave and populates enemy combatants with slot and wave', () => {
    const b = buildWith(['Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel']);
    const labels = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5'];
    const opts = custom([labels.map((label) => ({ creatureId: creatureByName('Diamond Paragon').id, level: 5, label }))], {
      level: 100, horizon: 1, enemyLevel: 5,
    });
    const res = evaluateBuild(b, data, index, opts, 'six-stack');
    for (const label of labels) {
      expect(res.expected.log.some((l) => l.includes(label) && (l.includes('attacks') || l.includes('casts'))), label).toBe(true);
    }
    const enemies = res.expected.combatants.filter((c) => c.side === 'enemy');
    expect(enemies).toHaveLength(6);
    expect(enemies.map((c) => c.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(enemies.every((c) => (c as unknown as { wave?: number }).wave === 0)).toBe(true);
    expect(enemies.every((c) => c.traits.length > 0)).toBe(true);
  });

  it('transitions waves at the next turn, spans target HP across waves and sets clearTurns', () => {
    const b = buildWith(['Aegis Angel']);
    const opts = custom([
      [{ creatureId: creatureByName('Diamond Paragon').id, level: 1, label: 'W1' }],
      [{ creatureId: creatureByName('Diamond Paragon').id, level: 1, label: 'W2' }],
    ], { level: 100, horizon: 5, enemyLevel: 100 });
    const derived = deriveParty(b, data, index, opts);
    expect(derived.enemyWaves).toHaveLength(2);
    const hpEach = derived.enemyTemplates[0]!.maxHp;
    const m = evaluateBuild(b, data, index, opts, 'waves').expected;
    expect(m).toMatchObject({
      targetHp: hpEach * 2, encounterHp: hpEach * 2, waves: 2, wavesCleared: 2, clearTurns: 2, ttkTurns: 2,
      totalDamage: hpEach * 2, enemyHpRemainingPct: 0,
    });
    expect(m.perTurn).toHaveLength(2);
    expect(m.perTurn[0]!.enemyHpRemainingPct).toBeCloseTo(50, 5);
    expect(m.perTurn[1]!.enemyHpRemainingPct).toBe(0);
    expect(m.log.some((l) => l.includes('Wave 2 enters'))).toBe(true);
    expect(m.log.every((l) => !/^T[3-9]/.test(l))).toBe(true);
    const enemies = m.combatants.filter((c) => c.side === 'enemy');
    expect(enemies).toHaveLength(2);
    expect(enemies.map((c) => (c as unknown as { wave?: number }).wave)).toEqual([0, 1]);
    expect(enemies.map((c) => c.name)).toEqual(['W1', 'W2']);
  });

  it('leaves clear metrics open when not cleared and scores clear encounters with ordered bounds', () => {
    const b = buildWith(['Aegis Angel']);
    const opts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Unbeatable' },
    ]], { level: 1, horizon: 1, enemyLevel: 1 });
    const m = evaluateBuild(b, data, index, opts, 'not-cleared').expected;
    expect(m).toMatchObject({ clearTurns: null, ttkTurns: null, waves: 1, wavesCleared: 0 });
    expect(m.encounterHp).toBe(m.targetHp);
    expect(m.totalDamage).toBeLessThanOrEqual(m.targetHp);
    expect(m.enemyHpRemainingPct).toBeGreaterThan(0);

    const full = buildWith(['Aegis Angel']);
    full.party[0]!.artifact.typeId = 'boots';
    full.party[0]!.artifact.tier = 50;
    full.party[0]!.artifact.extraUpgrade = true;
    full.party[0]!.artifact.spellSlotId = spellIdByName('Fireball');
    full.party[0]!.gems = full.party[0]!.gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spellIdByName('Fireball'), tier: 10 } : g));
    const clearOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dummy Boss' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const q = evaluateQuick(full, data, index, clearOpts, 'clear-bounds');
    expect(q.best.totalDamage).toBeGreaterThanOrEqual(q.expected.totalDamage);
    expect(q.expected.totalDamage).toBeGreaterThanOrEqual(q.worst.totalDamage);
    expect(q.enemyCoverage.total).toBeGreaterThan(0);
  });

  it('applies side-aware enemy Pyre, Ashes to Ashes and Firedevil\'s Will', () => {
    const pyre = custom([[
      { creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Pyre Enemy' },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const pyreDerived = deriveParty(buildWith(['King Dumpling']), data, index, pyre);
    expect(pyreDerived.enemyTemplates[0]!.traitModels.some((m) => m.pyre)).toBe(true);
    const pyreRes = evaluateBuild(buildWith(['King Dumpling']), data, index, pyre, 'enemy-pyre');
    expect(pyreRes.expected.log.some((l) => l.includes('Pyre Enemy') && l.includes('attacks'))).toBe(true);
    expect(pyreRes.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(true);

    const ashes = custom([[
      { creatureId: creatureByName('Wildfire Efreet').id, level: 10, label: 'Ashes Enemy', traitIds: [traitIdByName('Red Hot Kiss')] },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const ashesRes = evaluateBuild(buildWith(['King Dumpling', 'King Dumpling']), data, index, ashes, 'enemy-ashes');
    expect(ashesRes.expected.log.some((l) => l.includes('Ashes to Ashes spreads Burning to all allies'))).toBe(true);

    const immune = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, level: 30, label: 'Immune Enemy', traitIds: [traitIdByName("Firedevil's Will")] },
    ]], { level: 20, horizon: 2, enemyLevel: 20 });
    const immuneRes = evaluateBuild(buildWith(['Firewound Angel']), data, index, immune, 'enemy-immune');
    expect(immuneRes.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(false);
    const controlOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, level: 30, label: 'Plain Enemy' },
    ]], { level: 20, horizon: 2, enemyLevel: 20 });
    const control = evaluateBuild(buildWith(['Firewound Angel']), data, index, controlOpts, 'enemy-immune-control');
    expect(control.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(true);

    const allyBuild = buildWith(['King Dumpling']);
    const baseAllyOpts = custom([[
      { creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Burn Enemy' },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const plain = evaluateBuild(allyBuild, data, index, baseAllyOpts, 'fdw-plain');
    const boosted = evaluateBuild(allyBuild, data, index, {
      ...baseAllyOpts,
      encounter: { waves: [[{
        creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Burn Enemy',
        traitIds: [traitIdByName("Firedevil's Will")],
      }]] },
    }, 'fdw-boost');
    const amountOf = (log: string[]): number => parseLogAmount(log, 'takes Burning damage');
    expect(amountOf(plain.expected.log)).toBeGreaterThan(0);
    expect(amountOf(boosted.expected.log)).toBeGreaterThan(amountOf(plain.expected.log));
  });

  it('applies Gate 65% indirect DR and attaches the challenge trait to the god proxy only', () => {
    const libraryOpts = (scenarioId: string): SimOptions => ({
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId, level: 100, horizon: 1, enemyLevel: null,
    });
    const gates = data.scenarios.scenarios.filter((s) => s.category === 'gate');
    const reflection = gates.find((s) => s.traitId === 'gotg:reflection');
    expect(reflection).toBeTruthy();
    const b = buildWith(['Aegis Angel']);
    const derived = deriveParty(b, data, index, libraryOpts(reflection!.id));
    expect(derived.enemyTemplates).toHaveLength(6);
    const [god, ...companions] = derived.enemyTemplates;
    expect(god).toMatchObject({ isProxy: true, isBoss: true });
    expect(god!.traitIds).toContain('gotg:reflection');
    expect(god!.traitNames).toContain('Reflection');
    expect(god!.traitIds.filter((id) => id === 'gotg:reflection')).toHaveLength(1);
    const model = god!.traitModels.find((m) => m.traitId === 'gotg:reflection');
    expect(model).toBeTruthy();
    expect(model!.ir?.sourceId).toBe('gotg:reflection');
    expect(model!.ir!.clauses.length).toBeGreaterThan(0);
    expect(model!.modeled).toBe(true);
    expect(model!.coverage?.totalClauses).toBeGreaterThan(0);
    for (const companion of companions) {
      expect(companion.traitIds).not.toContain('gotg:reflection');
      expect(companion.traitModels.some((m) => m.traitId === 'gotg:reflection')).toBe(false);
    }

    expect(god!.indirectTakenLess).toBeCloseTo(0.65, 8);
    expect(derived.enemyTemplates.every((e) => e.indirectTakenLess >= 0.65 - 1e-9)).toBe(true);
    const modEntry = derived.enemyCoverage.entries.find((e) => e.name === 'Gate of the Gods: 65% indirect damage reduction');
    expect(modEntry).toMatchObject({ kind: 'trait', modeled: true, tier: 'exact' });
    expect(modEntry!.rules.join(' ')).toMatch(/65% incoming indirect damage reduction/i);
    const traitEntry = derived.enemyCoverage.entries.find((e) => e.sourceId === 'gotg:reflection' && e.slotLabel === 'Wave 1 · Enemy 1');
    expect(traitEntry).toBeTruthy();
    expect(traitEntry!.modeled).toBe(true);
    expect(traitEntry!.clauses?.length).toBeGreaterThan(0);
    expect(derived.enemyCoverage.entries.filter((e) => e.sourceId === 'gotg:reflection').every((e) => e.slotLabel === 'Wave 1 · Enemy 1')).toBe(true);
  });

  it('attaches every Gate challenge trait without crashing and preserves coverage gaps', () => {
    const libraryOpts = (scenarioId: string): SimOptions => ({
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId, level: 100, horizon: 1, enemyLevel: null,
    });
    const gates = data.scenarios.scenarios.filter((s) => s.category === 'gate');
    const firstByTrait = new Map<string, ScenarioDef>();
    for (const scenario of gates) {
      const traitId = scenario.traitId;
      if (traitId && !firstByTrait.has(traitId)) firstByTrait.set(traitId, scenario);
    }
    expect(firstByTrait.size).toBe(new Set(gates.map((s) => s.traitId).filter(Boolean)).size);
    expect(firstByTrait.size).toBeGreaterThan(0);
    const b = buildWith(['Aegis Angel']);
    let modeledCount = 0;
    for (const [traitId, def] of firstByTrait) {
      const derived = deriveParty(b, data, index, libraryOpts(def.id));
      const god = derived.enemyTemplates.find((e) => e.isProxy);
      expect(god, def.id).toBeTruthy();
      expect(god!.traitIds, traitId).toContain(traitId);
      expect(god!.traitNames, traitId).toContain(def.traitName);
      const model = god!.traitModels.find((m) => m.traitId === traitId);
      expect(model, traitId).toBeTruthy();
      expect(model!.ir?.sourceId, traitId).toBe(traitId);
      expect(model!.ir!.clauses.length, traitId).toBeGreaterThan(0);
      const cov = derived.enemyCoverage.entries.find((e) => e.sourceId === traitId && e.slotLabel === 'Wave 1 · Enemy 1');
      expect(cov, traitId).toBeTruthy();
      if (cov!.modeled) modeledCount += 1;
      expect(derived.enemyTemplates.slice(1).some((e) => e.traitIds.includes(traitId)), traitId).toBe(false);
    }
    expect(modeledCount).toBeGreaterThanOrEqual(2);
    expect(modeledCount).toBeLessThanOrEqual(firstByTrait.size);

    const gempocalypse = [...firstByTrait.values()].find((s) => s.traitId === 'gotg:gempocalypse');
    expect(gempocalypse).toBeTruthy();
    const gempDerived = deriveParty(b, data, index, libraryOpts(gempocalypse!.id));
    const gempModel = gempDerived.enemyTemplates[0]!.traitModels.find((m) => m.traitId === 'gotg:gempocalypse');
    expect(gempModel?.coverage?.tier).toBe('exact');
    expect(gempModel!.ir!.clauses.some((c) => c.actions.some((a) => a.type === 'dealDamage' && a.damageKind === 'indirect'))).toBe(true);
    const reflectionDef = [...firstByTrait.values()].find((s) => s.traitId === 'gotg:reflection')!;
    expect(evaluateBuild(b, data, index, libraryOpts(reflectionDef.id), 'gate-reflection').expected.engineStats).toBeDefined();
    expect(evaluateBuild(b, data, index, libraryOpts(gempocalypse!.id), 'gate-gempocalypse').expected.engineStats).toBeDefined();
  });

  it('applies Master mastery traits and effective family overrides to every enemy, including off-race guests', () => {
    const libraryOpts = (scenarioId: string): SimOptions => ({
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId, level: 100, horizon: 1, enemyLevel: null,
    });
    const b = buildWith(['Aegis Angel']);
    const abomination = data.scenarios.scenarios.find((s) => s.id === 'master:abomination');
    expect(abomination).toBeTruthy();
    const derived = deriveParty(b, data, index, libraryOpts(abomination!.id));
    expect(derived.enemyTemplates).toHaveLength(6);
    for (const enemy of derived.enemyTemplates) {
      expect(enemy.family).toBe('Abomination');
      expect(enemy.traitIds).toContain('trait:master-of-abominations');
      expect(enemy.traitNames).toContain('Master of Abominations');
      expect(enemy.traitIds.filter((id) => id === 'trait:master-of-abominations')).toHaveLength(1);
      const masteryModel = enemy.traitModels.find((m) => m.traitId === 'trait:master-of-abominations');
      expect(masteryModel).toBeTruthy();
      expect(masteryModel!.ir!.clauses[0]!.conditions).toContainEqual({ type: 'allRace', race: 'Abomination' });
      expect(enemy.runtimeBindings?.filter((binding) => binding.sourceId === 'trait:master-of-abominations')).toHaveLength(1);
    }
    const noteEntry = derived.enemyCoverage.entries.find((e) => e.name === 'Master scenario: Master of Abominations');
    expect(noteEntry).toMatchObject({ kind: 'trait', modeled: true });
    expect(noteEntry!.rules.join(' ')).toMatch(/effective family\/race set to Abomination/i);

    const res = evaluateBuild(b, data, index, libraryOpts(abomination!.id), 'master-abomination');
    expect(res.expected.engineStats?.statusesApplied?.weak ?? 0).toBeGreaterThan(0);
    expect(res.expected.engineStats?.statusesApplied?.vulnerable ?? 0).toBeGreaterThan(0);
    expect(res.expected.engineStats?.actionTypes?.modifyRule ?? 0).toBeGreaterThan(0);

    const alemental = data.scenarios.scenarios.find((s) => s.id === 'master:alemental');
    expect(alemental).toBeTruthy();
    expect(alemental!.offRaceGuests?.length ?? 0).toBeGreaterThan(0);
    const guestId = alemental!.offRaceGuests![0]!.creatureId;
    const guest = data.creatures.find((c) => c.id === guestId)!;
    expect(guest.family).not.toBe('Alemental');
    const alementalDerived = deriveParty(b, data, index, libraryOpts(alemental!.id));
    expect(new Set(alementalDerived.enemyTemplates.map((e) => e.family))).toEqual(new Set(['Alemental']));
    expect(alementalDerived.enemyTemplates.every((e) => e.traitIds.includes('trait:master-of-alementals'))).toBe(true);
    const guestTemplate = alementalDerived.enemyTemplates.find((e) => e.creatureId === guestId);
    expect(guestTemplate?.family).toBe('Alemental');
    expect(guestTemplate?.traitIds).toContain('trait:master-of-alementals');
    expect(guestTemplate?.traitModels.some((m) => m.traitId === 'trait:master-of-alementals')).toBe(true);
    expect(alementalDerived.enemyCoverage.entries.some((e) =>
      e.name === 'Master scenario: Master of Alementals' && /off-race guest/i.test(e.rules.join(' ')))).toBe(true);
  });

  it('returns deterministic results across repeated runs and doubles target HP for two enemies', () => {
    const b = buildWith(['Aegis Angel']);
    const opts = custom([[{ creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'One' }]], { level: 100, horizon: 2 });
    const first = evaluateBuild(b, data, index, opts, 'determinism');
    const second = evaluateBuild(b, data, index, opts, 'determinism');
    expect(JSON.stringify(second.expected)).toBe(JSON.stringify(first.expected));
    expect(JSON.stringify(second.best)).toBe(JSON.stringify(first.best));
    expect(JSON.stringify(second.enemyCoverage)).toBe(JSON.stringify(first.enemyCoverage));
    const two = evaluateBuild(b, data, index, custom([[
      { creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'One' },
      { creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'Two' },
    ]], { level: 100, horizon: 2 }), 'determinism');
    expect(two.expected.targetHp).toBe(first.expected.targetHp * 2);
  });
});

const realLibraryScenario = scenariosData.scenarios.find(
  (s) => !s.id.startsWith('test:') && s.statsPolicy === 'data-backed' && s.category === 'realm' && s.waves.length > 0,
);

describe('library scenario integration', () => {
  it.skipIf(!realLibraryScenario)('runs a generated data-backed library scenario', () => {
    const def = realLibraryScenario!;
    const b = buildWith(['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet']);
    const opts: SimOptions = { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: def.id, level: 100, horizon: 2 };
    const derived = deriveParty(b, data, index, opts);
    expect(derived.resolvedScenario.kind).toBe('library');
    expect(derived.enemyTemplates.length).toBeGreaterThan(0);
    const res = evaluateBuild(b, data, index, opts, 'library-real');
    expect(res.expected.targetHp).toBeGreaterThan(0);
    expect(res.expected.encounterHp).toBe(res.expected.targetHp);
    expect(res.expected.combatants.some((c) => c.side === 'enemy')).toBe(true);
    expect(res.expected.waves).toBeGreaterThanOrEqual(1);
  });
});

describe('follow-up engine regressions', () => {
  it('stops enemy Chain Lightning bounces in player-best mode and keeps bounds ordered', () => {
    const b = buildWith(['King Dumpling', 'King Dumpling', 'King Dumpling']);
    const opts = custom([[
      { creatureId: creatureByName('Evil Vortex').id, level: 4, gems: [{ spellId: spellIdByName('Chain Lightning'), tier: 10 }], label: 'Chain Caster' },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-chain');
    const bounces = (m: typeof res.expected): number => m.log.filter((l) => l.includes('casts Chain Lightning at')).length;
    expect(bounces(res.expected)).toBe(3);
    expect(bounces(res.best)).toBeLessThanOrEqual(1);
    expect(bounces(res.worst)).toBe(3);
    expect(res.best.damageTaken).toBeLessThan(res.expected.damageTaken);
    expect(res.expected.damageTaken).toBeLessThanOrEqual(res.worst.damageTaken);
    expect(res.best.totalDamage).toBeGreaterThanOrEqual(res.expected.totalDamage);
    expect(res.expected.totalDamage).toBeGreaterThanOrEqual(res.worst.totalDamage);
    expect(res.bounds.high).toBeGreaterThanOrEqual(res.bounds.low);
  });

  it('preserves stronger Poisoned source attribution when a weaker different-class source refreshes it', () => {
    const b = buildWith(['Miracle Spider', 'Stag Abstract']);
    const acid = spellIdByName('Acid Breath');
    for (const slot of [0, 1]) {
      b.party[slot]!.gems = b.party[slot]!.gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: acid, tier: 10 } : g));
    }
    const opts = custom([[
      { creatureId: creatureByName('King Dumpling').id, level: 67, label: 'Venom Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, data, index, opts, 'poison-source');
    expect(res.expected.log.some((l) => l.includes('Miracle Spider') && l.includes('casts Acid Breath'))).toBe(true);
    expect(res.expected.log.some((l) => l.includes('Stag Abstract') && l.includes('casts Acid Breath'))).toBe(true);
    expect(parseLogAmount(res.expected.log, 'takes Poisoned damage')).toBeGreaterThan(200);
  });

  it('does not trigger Living Flame / Ceaseless Flame when Burning heals instead of damaging', () => {
    const b = buildWith(['Frostfire Efreet', 'Aegis Angel']);
    b.party[1]!.artifactTraitId = traitIdByName('Ceaseless Flame');
    const opts = custom([[
      { creatureId: creatureByName('Wildfire Efreet').id, level: 100, label: 'Healing Enemy A', traitIds: [traitIdByName('In Flames')] },
      { creatureId: creatureByName('Wildfire Efreet').id, level: 100, label: 'Healing Enemy B', traitIds: [traitIdByName('In Flames')] },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, data, index, opts, 'heal-no-damage-triggers');
    expect(res.expected.log.some((l) => l.includes('Burning heals'))).toBe(true);
    expect(res.expected.log.some((l) => l.includes('Living Flame splash'))).toBe(false);
    expect(res.expected.log.some((l) => l.includes('Ceaseless Flame repeat'))).toBe(false);
    expect(breakdownAmount(res.expected, 'Trait: Living Flame')).toBe(0);
    expect(breakdownAmount(res.expected, 'Trait: Ceaseless Flame')).toBe(0);
  });

  it('weights 50% periodic Burning and Silenced consistently in expected mode', () => {
    const burnBuild = buildWith(['Aegis Angel']);
    burnBuild.party[0]!.artifactTraitId = traitIdByName('Red Hot Kiss');
    const burnOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Burn Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const burnRes = evaluateBuild(burnBuild, data, index, burnOpts, 'chance-burning');
    const burnBest = breakdownAmount(burnRes.best, 'Burning');
    const burnExpected = breakdownAmount(burnRes.expected, 'Burning');
    const burnWorst = breakdownAmount(burnRes.worst, 'Burning');
    expect(burnBest).toBeGreaterThan(burnExpected);
    expect(burnExpected).toBeGreaterThan(burnWorst);
    expect(burnWorst).toBe(0);
    expect(burnBest).toBeGreaterThan(0);
    expect(burnExpected).toBeGreaterThan(0);

    const castBuild = buildWith(['Astral Spacecat']);
    castBuild.party[0]!.gems = castBuild.party[0]!.gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spellIdByName('Fireball'), tier: 10 } : g));
    castBuild.party[0]!.artifact = {
      ...castBuild.party[0]!.artifact, typeId: 'helmet', tier: 50, statSlots: ['artmod:health', 'artmod:health', 'artmod:health'],
    };
    const castOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 120, label: 'Silencer', traitIds: [traitIdByName('Lights Out')] },
    ]], { level: 100, horizon: 2, enemyLevel: 100 });
    const castRes = evaluateBuild(castBuild, data, index, castOpts, 'chance-silence');
    const fbBest = breakdownAmount(castRes.best, 'Spell: Fireball');
    const fbExpected = breakdownAmount(castRes.expected, 'Spell: Fireball');
    const fbWorst = breakdownAmount(castRes.worst, 'Spell: Fireball');
    expect(fbBest).toBeGreaterThan(fbExpected);
    expect(fbExpected).toBeGreaterThan(fbWorst);
    expect(fbWorst).toBe(0);
    expect(fbBest).toBeGreaterThan(0);
    expect(fbExpected).toBeGreaterThan(0);
  });

  it('weights 50% periodic Poisoned and Bleeding potency in expected mode (full best, none worst)', () => {
    const trait = {
      ...data.traits[0]!, id: 'trait:test-chance-poison-bleed', name: 'Test Chance Poison Bleed',
      text: "At the start of this creature's turn, each enemy has a 50% chance to be afflicted with Poisoned and Bleeding.",
    };
    const localData: AppData = { ...data, traits: [...data.traits, trait] };
    const localIndex = buildIndexes(localData);
    const b = createEmptyBuild(localData.meta.snapshot, 'chance dots');
    b.party[0]!.creatureId = creatureByName('Aegis Angel').id;
    b.party[0]!.artifactTraitId = trait.id;
    const opts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dot Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, localData, localIndex, opts, 'chance-dots');
    for (const source of ['Poisoned', 'Bleeding']) {
      const best = breakdownAmount(res.best, source);
      const expected = breakdownAmount(res.expected, source);
      const worst = breakdownAmount(res.worst, source);
      expect(best, source).toBeGreaterThan(expected);
      expect(expected, source).toBeGreaterThan(worst);
      expect(worst, source).toBe(0);
      expect(best, source).toBeGreaterThan(0);
      expect(expected, source).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Structured simulator trace
// ---------------------------------------------------------------------------

function statBlock(health: number, attack: number, intelligence: number, defense: number, speed: number) {
  return { health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed };
}
function synthCreature(id: string, name: string, klass: string, stats: ReturnType<typeof statBlock>): Creature {
  return {
    id, name, family: 'TestFamily', race: 'TestFamily', klass, baseStats: stats,
    traitName: '', traitId: null, materialName: '', materialId: '', sprite: '', isNew2_0: false,
    masteryTrait: '', realmDepth: 0, acquisition: [], hasStats: true,
  } as unknown as Creature;
}
const TEST_CREATURES: Creature[] = [
  synthCreature('creature:trace-ally', 'Trace Ally', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:trace-buddy', 'Trace Buddy', 'Chaos', statBlock(100000, 100, 100, 0, 1000)),
  synthCreature('creature:trace-caster', 'Trace Caster', 'Chaos', statBlock(100000, 0, 1000, 0, 1000)),
  synthCreature('creature:trace-brute', 'Trace Brute', 'Death', statBlock(100000, 300, 0, 0, 2000)),
  synthCreature('creature:trace-target-a', 'Trace Target A', 'Nature', statBlock(100000, 0, 0, 0, 1)),
];
let irSeq = 0;
interface TraitSpec { id: string; name: string; clauses: EffectClause[] }
interface SpellSpec { id: string; name: string; klass: string; clauses: EffectClause[] }

function makeClause(
  trigger: TriggerId,
  target: TargetSelector,
  actions: EffectAction[],
  patch: Partial<EffectClause> = {},
): EffectClause {
  return {
    id: patch.id ?? `trace-clause-${++irSeq}`, text: patch.text ?? 'synthetic trace clause',
    trigger, conditions: [], target, actions, tier: 'exact', assumptionIds: [], tags: [], ...patch,
  };
}
function traitSpec(name: string, clauses: EffectClause[], id?: string): TraitSpec {
  const tid = id ?? `trait:trace-${++irSeq}`;
  return { id: tid, name, clauses: clauses.map((c, i) => ({ ...c, id: `${tid}#c${i}` })) };
}
function spellSpec(name: string, klass: string, clauses: EffectClause[]): SpellSpec {
  const id = `spell:trace-${++irSeq}`;
  return { id, name, klass, clauses: clauses.map((c, i) => ({ ...c, id: `${id}#c${i}` })) };
}
function makeWorld(traits: TraitSpec[] = [], spells: SpellSpec[] = []) {
  const rawTraits = traits.map((t) => {
    const ir: EffectIR = {
      sourceKind: 'trait', sourceId: t.id, name: t.name, text: t.clauses.map((c) => c.text).join(' '),
      clauses: t.clauses, tags: [],
    };
    return {
      id: t.id, name: t.name, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
      materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [], ir,
    } as unknown as Trait;
  });
  const rawSpells = spells.map((s) => {
    const ir: EffectIR = {
      sourceKind: 'spell', sourceId: s.id, name: s.name, text: s.clauses.map((c) => c.text).join(' '),
      clauses: s.clauses, tags: [],
    };
    return {
      id: s.id, name: s.name, text: '', textConfidence: 'verified', klass: s.klass, charges: 15,
      isNew2_0: false, tags: {}, acquisition: [], ir,
    } as unknown as Spell;
  });
  const worldData: AppData = {
    ...data,
    creatures: [...data.creatures, ...TEST_CREATURES],
    traits: [...data.traits, ...rawTraits],
    spells: [...data.spells, ...rawSpells],
  };
  const ids: Record<string, string> = {};
  for (const t of traits) ids[t.name] = t.id;
  for (const s of spells) ids[s.name] = s.id;
  return { data: worldData, index: buildIndexes(worldData), ids };
}
function makeBuild(
  world: ReturnType<typeof makeWorld>,
  traitNames: Array<string | null>,
  creatures: string[] = ['creature:trace-ally'],
): Build {
  const build = createEmptyBuild(world.data.meta.snapshot, 'Trace test');
  build.party = build.party.map((slot, i) => {
    if (i >= creatures.length) return { ...slot, creatureId: null, artifactTraitId: null };
    const traitName = traitNames[i] ?? null;
    return {
      ...slot, creatureId: creatures[i]!,
      artifactTraitId: traitName ? world.ids[traitName] ?? null : null,
    };
  });
  return build;
}
function dummyOpts(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, level: 1, horizon: 1, scenario: 'dummy', dummy: { hp: 1_000_000, defense: 0 }, ...patch };
}
function encounterOpts(enemies: Array<Record<string, unknown>>, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS, level: 1, enemyLevel: 1, horizon: 1, scenario: 'custom',
    encounter: { waves: [enemies.map((e) => ({ creatureId: 'creature:trace-target-a', level: 1, ...e }))] },
    ...patch,
  };
}
function runSynthetic(
  trait: TraitSpec,
  opts: SimOptions,
  config: {
    traits?: TraitSpec[];
    spells?: SpellSpec[];
    traitNames?: Array<string | null>;
    creatures?: string[];
    patchBuild?: (build: Build) => void;
  } = {},
) {
  const world = makeWorld([trait, ...(config.traits ?? [])], config.spells ?? []);
  const traitNames = config.traitNames ?? [trait.name];
  const build = makeBuild(world, traitNames, config.creatures);
  config.patchBuild?.(build);
  const result = evaluateBuild(build, world.data, world.index, opts, 'trace-test');
  return { world, build, result };
}
const selfTarget: TargetSelector = { kind: 'self' };
const allEnemies: TargetSelector = { kind: 'allEnemies' };
const allAllies: TargetSelector = { kind: 'allAllies' };
function eventsOf(trace: SimTraceEvent[] | undefined, kind: SimEventKind): SimTraceEvent[] {
  return (trace ?? []).filter((e) => e.kind === kind);
}
const VALID_KINDS: SimEventKind[] = [
  'attack', 'cast', 'statusApply', 'statusTick', 'statusExpire', 'heal', 'barrier',
  'proc', 'extraTurn', 'timeline', 'death', 'summon', 'revive', 'dodge', 'crit', 'other',
];

describe('structured simulator trace capture', () => {
  it('captures traces on full expected/best/worst runs while lightweight and quick runs stay trace-free', () => {
    const trait = traitSpec('Trace Basic', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'vulnerable', turns: 2 }]),
    ]);
    const world = makeWorld([trait]);
    const build = makeBuild(world, [trait.name]);
    const opts = dummyOpts({ horizon: 2 });
    const res = evaluateBuild(build, world.data, world.index, opts, 'trace-basic');

    for (const mode of ['expected', 'best', 'worst'] as const) {
      const metrics = res[mode];
      expect(hasTrace(metrics)).toBe(true);
      expect(metrics.trace).toBeDefined();
      const trace = metrics.trace!;
      expect(trace.events.length).toBeGreaterThan(0);
      expect(trace.events.length).toBeLessThanOrEqual(SIM_TRACE_MAX_EVENTS);
      expect(trace.combatants.length).toBeGreaterThanOrEqual(2);
      expect(trace.truncated).toBe(false);
      expect(traceEventsOf(metrics)).toBe(trace.events);
      expect(metrics.log.length).toBeGreaterThan(0);
      expect(metrics.log.every((line) => /^T\d+ /.test(line))).toBe(true);
      expect(metrics.log.some((line) => line.includes('Training Dummy') && line.includes('attacks'))).toBe(true);
      for (let i = 0; i < trace.events.length; i += 1) {
        const ev = trace.events[i]!;
        expect(ev.seq).toBe(i);
        expect(ev.turn).toBeGreaterThanOrEqual(1);
        expect(ev.turn).toBeLessThanOrEqual(opts.horizon);
        expect(VALID_KINDS).toContain(ev.kind);
        expect(typeof ev.actor).toBe('string');
        expect(ev.actor.length).toBeGreaterThan(0);
        expect(['ally', 'enemy', 'system']).toContain(ev.actorSide);
        if (ev.actorUid) expect(trace.combatants.some((c) => c.uid === ev.actorUid)).toBe(true);
        if (ev.targetUid) expect(trace.combatants.some((c) => c.uid === ev.targetUid)).toBe(true);
      }
      expect(eventsOf(trace.events, 'attack').length).toBeGreaterThan(0);
      expect(eventsOf(trace.events, 'proc').length).toBeGreaterThan(0);
      expect(trace.events.some((e) => e.kind === 'attack' && e.actorUid && e.actorUid.startsWith('ally:'))).toBe(true);
      expect(trace.events.some((e) => e.targetUid === 'enemy:dummy:0' && e.amount != null)).toBe(true);
    }

    const quick = evaluateQuick(build, world.data, world.index, opts, 'trace-basic');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      expect(quick[mode].trace, mode).toBeUndefined();
      expect(quick[mode].totalDamage, mode).toBe(res[mode].totalDamage);
    }
    expect(hasTrace(quick.expected)).toBe(false);
    expect(traceEventsOf(quick.expected)).toEqual([]);
    expect(quick.expected.log).toEqual([]);

    const lightweight = evaluateBuild(build, world.data, world.index, { ...opts, lightweight: true }, 'trace-basic');
    expect(lightweight.expected.trace).toBeUndefined();
    expect(lightweight.expected.totalDamage).toBe(res.expected.totalDamage);
    expect(lightweight.expected.log).toEqual([]);
  });

  it('is deterministic across repeated runs (events, seq, uids, combatants and legacy log)', () => {
    const trait = traitSpec('Trace Determinism', [
      makeClause('battle_start', allEnemies, [{ type: 'applyStatus', status: 'burning', potency: 30, turns: 2 }]),
      makeClause('after_damage_dealt', { kind: 'primaryTarget' }, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 7 }, targetOverride: { kind: 'triggerSubject' } },
      ]),
    ]);
    const world = makeWorld([trait]);
    const build = makeBuild(world, [trait.name]);
    const opts = encounterOpts([{ label: 'Target', creatureId: 'creature:trace-target-a' }], { horizon: 2 });
    const first = evaluateBuild(build, world.data, world.index, opts, 'trace-determinism');
    const second = evaluateBuild(build, world.data, world.index, opts, 'trace-determinism');
    expect(first.expected.trace).toBeDefined();
    expect(second.expected.trace).toEqual(first.expected.trace);
    expect(JSON.stringify(second.expected.trace)).toBe(JSON.stringify(first.expected.trace));
    expect(second.expected.log).toEqual(first.expected.log);
    expect(second.best.trace).toEqual(first.best.trace);
    expect(second.worst.trace).toEqual(first.worst.trace);
    expect(SIM_TRACE_MAX_EVENTS).toBeGreaterThanOrEqual(400);
  });

  it('collects combatant metadata for dummy, enemy benchmark, library and proxy traces', () => {
    const creatureId = (name: string) => creatureByName(name).id;
    const build = createEmptyBuild(data.meta.snapshot, 'Trace metadata');
    build.party[0]!.creatureId = creatureId('Aegis Angel');
    const snapshotSim: SimOptions = { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, gearMode: 'max' };

    const dummyBench = evaluateBuild(build, data, index, buildDummyBenchmarkOptions(snapshotSim), 'trace-dummy-bench');
    expect(dummyBench.expected.trace).toBeDefined();
    const ally = dummyBench.expected.trace!.combatants.find((c) => c.side === 'ally')!;
    expect(ally.creatureId).toBe(creatureId('Aegis Angel'));
    expect(ally.uid.startsWith('ally:')).toBe(true);
    expect(ally.level).toBe(100);
    expect(ally.maxHp).toBeGreaterThan(0);
    expect(ally.startHp).toBe(ally.maxHp);
    const dummy = dummyBench.expected.trace!.combatants.find((c) => c.side === 'enemy')!;
    expect(dummy).toMatchObject({ isDummy: true, name: 'Training Dummy', uid: 'enemy:dummy:0', wave: 0, creatureId: null });

    const enemyDef = selectEnemyAttackBenchmark(data, index);
    const enemyBenchOpts = buildEnemyBenchmarkOptions(snapshotSim, enemyDef);
    expect(enemyBenchOpts.lightweight).toBeUndefined();
    const enemyBench = evaluateBuild(build, data, index, enemyBenchOpts, 'trace-enemy-bench');
    expect(enemyBench.expected.trace).toBeDefined();
    const enemies = enemyBench.expected.trace!.combatants.filter((c) => c.side === 'enemy');
    expect(enemies).toHaveLength(enemyDef.creatures.length);
    expect(enemies.length).toBeGreaterThan(0);
    for (const enemy of enemies) {
      expect(enemy.uid.startsWith('enemy:')).toBe(true);
      expect(enemy.creatureId).toBeTruthy();
      expect(data.creatures.some((c) => c.id === enemy.creatureId)).toBe(true);
      expect(enemy).toMatchObject({ level: 100, wave: 0, isDummy: false, isBoss: false });
      expect(enemy.maxHp).toBeGreaterThan(0);
      expect(enemy.startHp).toBe(enemy.maxHp);
    }
    expect(enemyBench.expected.trace!.events.length).toBeGreaterThan(0);

    const libraryDef = data.scenarios.scenarios.find(
      (s) => !s.id.startsWith('test:') && s.statsPolicy === 'data-backed' && s.category === 'realm' && s.waves.length > 0,
    ) ?? data.scenarios.scenarios.find((s) => s.waves.length > 0);
    expect(libraryDef).toBeDefined();
    const libraryOpts: SimOptions = { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: libraryDef!.id, level: 100, horizon: 1 };
    const libraryRes = evaluateBuild(build, data, index, libraryOpts, 'trace-library');
    expect(libraryRes.expected.trace).toBeDefined();
    const libraryEnemies = libraryRes.expected.trace!.combatants.filter((c) => c.side === 'enemy');
    expect(libraryEnemies.length).toBeGreaterThan(0);
    for (const enemy of libraryEnemies) {
      expect(enemy.uid.startsWith('enemy:')).toBe(true);
      expect(enemy.klass.length).toBeGreaterThan(0);
      expect(enemy.wave).toBeGreaterThanOrEqual(0);
      expect(enemy.maxHp).toBeGreaterThan(0);
      expect(enemy.startHp).toBe(enemy.maxHp);
      expect(enemy.creatureId === null || typeof enemy.creatureId === 'string').toBe(true);
      for (const flag of ['isProxy', 'isDummy', 'isBoss'] as const) expect(typeof enemy[flag]).toBe('boolean');
    }
    expect(libraryRes.expected.trace!.events.some((e) => e.actorSide === 'enemy' || e.targetSide === 'enemy')).toBe(true);
    expect(evaluateQuick(build, data, index, libraryOpts, 'trace-library').expected.trace).toBeUndefined();

    const proxyDef: ScenarioDef | undefined = data.scenarios.scenarios.find(
      (s) => s.category === 'gate' && s.waves.some((w) => w.enemies.some((e) => !!e.proxyStats)),
    );
    if (proxyDef) {
      const proxyRes = evaluateBuild(build, data, index, {
        ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: proxyDef.id, level: 100, horizon: 1,
      }, 'trace-proxy');
      const proxyEnemies = proxyRes.expected.trace!.combatants.filter((c) => c.side === 'enemy');
      expect(proxyEnemies.length).toBeGreaterThan(0);
      expect(proxyEnemies.some((e) => e.isProxy === true)).toBe(true);
      expect(proxyEnemies.some((e) => e.isProxy === true && e.isBoss === true)).toBe(true);
    }
  });

  it('captures status apply/tick/expire, healing and barrier events', () => {
    const dotTrait = traitSpec('Trace Dot Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'poisoned', potency: 80, turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bleeding', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'bomb', potency: 60, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mending', turns: 2, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'mania', potency: 50, targetOverride: selfTarget },
      ]),
    ]);
    const { result } = runSynthetic(dotTrait, dummyOpts({ horizon: 2 }));
    const trace = result.expected.trace!;
    const allyUid = trace.combatants.find((c) => c.side === 'ally')!.uid;
    const dotStatuses = ['burning', 'poisoned', 'bleeding', 'bomb', 'mending', 'mania'];
    const applies = eventsOf(trace.events, 'statusApply');
    for (const id of dotStatuses) {
      const ev = applies.find((e) => e.statusId === id);
      expect(ev, `statusApply ${id}`).toBeTruthy();
      expect(ev!.actorSide === 'ally' || ev!.actorSide === 'system').toBe(true);
      expect(ev!.targetUid).toBe(allyUid);
      expect(ev!.target).toBe('Trace Ally');
    }
    const ticks = eventsOf(trace.events, 'statusTick');
    for (const id of dotStatuses) expect(ticks.some((e) => e.statusId === id), `statusTick ${id}`).toBe(true);
    expect(ticks.some((e) => e.statusId === 'burning' && (e.amount ?? 0) > 0)).toBe(true);
    expect(ticks.some((e) => e.statusId === 'mending' && e.actorUid === allyUid)).toBe(true);
    const expires = eventsOf(trace.events, 'statusExpire');
    for (const id of ['burning', 'poisoned', 'bleeding', 'mending']) {
      expect(expires.some((e) => e.statusId === id && e.note === 'expire'), `statusExpire ${id}`).toBe(true);
    }

    const leechTrait = traitSpec('Trace Leech', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'bleeding', turns: 3, targetOverride: selfTarget },
        { type: 'applyStatus', status: 'leeching', turns: 3, targetOverride: selfTarget },
      ]),
    ]);
    const leech = runSynthetic(leechTrait, dummyOpts({ horizon: 1 }));
    const heals = eventsOf(leech.result.expected.trace!.events, 'heal');
    expect(heals.length).toBeGreaterThan(0);
    expect(heals.some((e) => (e.amount ?? 0) > 0 && e.actorUid === leech.result.expected.trace!.combatants.find((c) => c.side === 'ally')!.uid)).toBe(true);

    const barrierTrait = traitSpec('Trace Barrier', [
      makeClause('battle_start', selfTarget, [
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 999999 }, targetOverride: selfTarget },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 5000 }, targetOverride: selfTarget },
      ]),
    ]);
    const barrier = runSynthetic(barrierTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:trace-brute' }], { horizon: 1 }));
    const barrierEvents = eventsOf(barrier.result.expected.trace!.events, 'barrier');
    expect(barrierEvents.some((e) => e.action === 'grants Barrier' && e.statusId === 'barrier' && (e.amount ?? 0) > 0)).toBe(true);
    expect(barrierEvents.some((e) => e.action === 'absorbs damage with Barrier' && e.statusId === 'barrier' && (e.amount ?? 0) > 0)).toBe(true);
  });

  it('captures attacks, casts, deaths, summons, revives, extra turns, timeline moves, procs, dodge and crit', () => {
    const kitTrait = traitSpec('Trace Action Kit', [
      makeClause('battle_start', selfTarget, [
        { type: 'summonMinion', minionName: 'Zombies', stacks: 2, owner: 'self' },
        { type: 'grantBarrier', amount: { scaling: 'flat', value: 50 }, targetOverride: selfTarget },
        { type: 'moveTimeline', to: 'bottom', targetOverride: selfTarget },
      ]),
      makeClause('turn_start', selfTarget, [{ type: 'extraTurn', count: 1, targetOverride: selfTarget }]),
    ]);
    const kit = runSynthetic(kitTrait, dummyOpts({ horizon: 1 }));
    const kitTrace = kit.result.expected.trace!;
    const summons = eventsOf(kitTrace.events, 'summon');
    expect(summons.some((e) => (e.action ?? '').includes('Zombies') && (e.amount ?? 0) === 2)).toBe(true);
    const extraTurns = eventsOf(kitTrace.events, 'extraTurn');
    expect(extraTurns.some((e) => (e.action ?? '').includes('extra turn') && e.actorUid?.startsWith('ally:'))).toBe(true);
    const timeline = eventsOf(kitTrace.events, 'timeline');
    expect(timeline.some((e) => (e.action ?? '').includes('Timeline'))).toBe(true);
    const procs = eventsOf(kitTrace.events, 'proc');
    expect(procs.some((e) => (e.note ?? '').includes('trigger:'))).toBe(true);
    expect(eventsOf(kitTrace.events, 'attack').length).toBeGreaterThanOrEqual(2);

    const spell = spellSpec('Trace Bolt', 'Chaos', [
      makeClause('activated', { kind: 'spellTarget' }, [
        { type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'flat', value: 200, from: 'actor' }, targetOverride: { kind: 'spellTarget' } },
      ]),
    ]);
    const castTrait = traitSpec('Trace Cast Kit', [
      makeClause('turn_start', selfTarget, [{ type: 'castSpell', spellName: 'Trace Bolt', automatic: true }]),
    ]);
    const castWorld = makeWorld([castTrait], [spell]);
    const castBuild = makeBuild(castWorld, [castTrait.name], ['creature:trace-caster']);
    const castRes = evaluateBuild(castBuild, castWorld.data, castWorld.index, dummyOpts({ horizon: 1 }), 'trace-cast');
    const castEvents = eventsOf(castRes.expected.trace!.events, 'cast');
    expect(castEvents.some((e) => e.spellName === 'Trace Bolt' && e.action === 'casts Trace Bolt' && e.amount === undefined && e.actorUid?.startsWith('ally:'))).toBe(true);
    expect(castEvents.some((e) => e.spellName === 'Trace Bolt' && (e.amount ?? 0) > 0 && e.targetUid === 'enemy:dummy:0')).toBe(true);

    const proxyOpts = encounterOpts([{
      label: 'Squishy', creatureId: 'creature:trace-target-a',
      proxyStats: { health: 10, attack: 0, intelligence: 0, defense: 0, speed: 1 }, proxyClass: 'Nature',
    }], { horizon: 1 });
    const killWorld = makeWorld([]);
    const killRes = evaluateBuild(makeBuild(killWorld, [], ['creature:trace-ally']), killWorld.data, killWorld.index, proxyOpts, 'trace-death');
    const deathEvents = eventsOf(killRes.expected.trace!.events, 'death');
    const deathEv = deathEvents.find((e) => e.target === 'Squishy')!;
    expect(deathEv).toBeTruthy();
    expect(deathEv.targetSide).toBe('enemy');
    expect(deathEv.targetHp).toBe(0);
    expect(deathEv.actorUid?.startsWith('ally:')).toBe(true);
    const attackIdx = killRes.expected.trace!.events.findIndex((e) => e.kind === 'attack' && e.target === 'Squishy' && (e.amount ?? 0) > 0);
    expect(attackIdx).toBeGreaterThanOrEqual(0);
    expect(attackIdx).toBeLessThan(killRes.expected.trace!.events.indexOf(deathEv));

    const rebirthTrait = traitSpec('Trace Rebirth', [
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'rebirth', turns: 3, targetOverride: selfTarget },
        { type: 'kill', targetOverride: selfTarget },
      ]),
    ]);
    const rebirth = runSynthetic(rebirthTrait, dummyOpts({ horizon: 1 }));
    const rebirthTrace = rebirth.result.expected.trace!;
    const rbDeaths = eventsOf(rebirthTrace.events, 'death');
    const rbRevives = eventsOf(rebirthTrace.events, 'revive');
    expect(rbDeaths.length).toBeGreaterThan(0);
    expect(rbRevives.length).toBeGreaterThan(0);
    expect(rebirthTrace.events.indexOf(rbDeaths[0]!)).toBeLessThan(rebirthTrace.events.indexOf(rbRevives[0]!));
    expect(rbRevives[0]!.amount ?? 0).toBeGreaterThan(0);
    expect(rbRevives[0]!.targetSide).toBe('ally');

    const avoidTrait = traitSpec('Trace Avoid', [
      makeClause('battle_start', selfTarget, [
        { type: 'avoidDamage', kind: 'attack', mode: 'next', chance: 1, targetOverride: selfTarget },
      ]),
    ]);
    const avoid = runSynthetic(avoidTrait, encounterOpts([{ label: 'Brute', creatureId: 'creature:trace-brute' }], { horizon: 1 }));
    const dodgeEvents = eventsOf(avoid.result.expected.trace!.events, 'dodge');
    expect(dodgeEvents.length).toBeGreaterThan(0);
    expect(dodgeEvents.some((e) => e.dodge === true && e.actorUid?.startsWith('enemy:') && e.targetUid?.startsWith('ally:'))).toBe(true);

    const critTrait = traitSpec('Trace Crit', [
      makeClause('passive', selfTarget, [
        { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 1, scope: 'self', targetOverride: selfTarget },
      ]),
    ]);
    const crit = runSynthetic(critTrait, encounterOpts([{ label: 'Target', creatureId: 'creature:trace-target-a' }], { horizon: 1 }));
    const critTrace = crit.result.best.trace!;
    const critEvents = eventsOf(critTrace.events, 'crit');
    expect(critEvents.length).toBeGreaterThan(0);
    expect(critEvents.some((e) => e.crit === true && (e.amount ?? 0) > 0)).toBe(true);
    expect(critTrace.events.some((e) => e.kind === 'attack' && e.crit === true)).toBe(true);
    expect(eventsOf(crit.result.expected.trace!.events, 'crit')).toEqual([]);
  });

  it('marks approximate coverage events with approx and leaves exact events unmarked', () => {
    const exactTrait = traitSpec('Trace Exact', [
      makeClause('turn_start', selfTarget, [{ type: 'applyStatus', status: 'weak', turns: 1, targetOverride: allEnemies }]),
    ]);
    const approxTrait = traitSpec('Trace Approx', [
      makeClause('turn_start', selfTarget, [
        { type: 'dealDamage', damageKind: 'indirect', amount: { scaling: 'flat', value: 5 }, targetOverride: allEnemies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
      makeClause('battle_start', selfTarget, [
        { type: 'applyStatus', status: 'burning', potency: 20, turns: 2, targetOverride: allAllies },
      ], { tier: 'approx', assumptionIds: ['test.assumption'] }),
    ]);
    const { result } = runSynthetic(exactTrait, dummyOpts({ horizon: 2 }), {
      traits: [approxTrait], traitNames: [exactTrait.name, approxTrait.name], creatures: ['creature:trace-ally', 'creature:trace-buddy'],
    });
    const trace = result.expected.trace!;
    const approxEvents = trace.events.filter((e) => e.approx === true);
    expect(approxEvents.length).toBeGreaterThan(0);
    expect(approxEvents.some((e) => e.kind === 'proc' && e.source === 'Trait: Trace Approx')).toBe(true);
    expect(approxEvents.some((e) => e.kind === 'other' && e.source === 'Trait: Trace Approx' && (e.amount ?? 0) > 0)).toBe(true);
    for (const kind of ['statusApply', 'statusTick', 'statusExpire'] as const) {
      expect(approxEvents.some((e) => e.kind === kind && e.statusId === 'burning'), kind).toBe(true);
    }
    expect(trace.events.some((e) => e.approx === undefined)).toBe(true);
    const exactProc = trace.events.find((e) => e.kind === 'proc' && e.source === 'Trait: Trace Exact');
    expect(exactProc).toBeTruthy();
    expect(exactProc!.approx).toBeUndefined();
  });
});
