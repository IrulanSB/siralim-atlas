// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, ScenarioDef, ScenariosData } from '../types';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { buildIndexes } from './dataCore';
import { deriveParty, scaleBaseStats } from './derive';
import { evaluateBuild, evaluateQuick } from './evaluate';
import type { SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let scenariosShard: ScenariosData | null = null;
try {
  const parsed = readShard<ScenariosData>('scenarios');
  if (parsed && Array.isArray(parsed.scenarios)) scenariosShard = parsed;
} catch {
  scenariosShard = null;
}

const scenariosData: ScenariosData = scenariosShard ?? {
  meta: { snapshot: 'test', ruleset: 'Siralim Ultimate', gameBuildId: 'test', counts: {} },
  scenarios: [],
  notes: [],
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
        creatureId: null,
        proxyStats: { health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10 },
        proxyClass: 'Death',
        label: 'Proxy God',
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
function custom(waves: SimOptions['encounter'] extends infer E ? E extends { waves: infer W } ? W : never : never, patch: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    scenario: 'custom',
    level: 100,
    horizon: 3,
    encounter: { waves },
    ...patch,
  };
}

describe('enemy derivation', () => {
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
    const enemy = derived.enemyTemplates[0];
    expect(enemy.name).toBe('Flame Knight');
    expect(enemy.klass).toBe('Life'); // fusion partner class inherited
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
    // Modeled fair enemy loadout: class artifact (Life -> Helmet T5 at RD 1) adds +1.5% type stat
    // and one +10% Health stat slot, so Health scales by 1.115 while other stats stay at base scale.
    const expectedScaled = scaleBaseStats(raw, 100, 'Life', false);
    expect(enemy.stats).toEqual({ ...expectedScaled, health: Math.round(expectedScaled.health * 1.115) });
    expect(enemy.artifactLabel).toBe('Helmet T5');
    expect(enemy.traitNames).toEqual(expect.arrayContaining(['Ashes to Ashes', 'Pyre', 'Living Flame']));
    expect(enemy.traitNames).toHaveLength(3);
    expect(enemy.gemModels).toHaveLength(1);
    expect(enemy.gemModels[0].spell.name).toBe('Fireball');
    expect(enemy.gemModels[0].tier).toBe(10);
    expect(enemy.gemModels[0].props.some((p) => p.damagePctPerTier)).toBe(true);

    // Enemy coverage is separate from player coverage and carries slot/wave labels.
    expect(derived.coverage.entries.every((e) => !e.slotLabel || !e.slotLabel.startsWith('Wave 1'))).toBe(true);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'trait' && e.name.includes('Pyre') && e.slotLabel?.includes('Wave 1'))).toBe(true);
    expect(derived.enemyCoverage.entries.some((e) => e.kind === 'spell' && e.name.includes('Fireball') && e.slotLabel?.includes('Enemy 1'))).toBe(true);

    const res = evaluateBuild(b, data, index, opts, 'enemy-derivation');
    const combatant = res.expected.combatants.find((c) => c.side === 'enemy')!;
    expect(combatant.name).toBe('Flame Knight');
    expect(combatant.klass).toBe('Life');
    expect(combatant.slot).toBe(0);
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
    const derived = deriveParty(b, data, index, opts);
    const enemy = derived.enemyTemplates[0];
    const base = creatureByName('Diamond Paragon').baseStats!;
    const scaled = scaleBaseStats(base, 100, 'Life', false);
    // Life -> Helmet T5 (RD 1 custom) gives +11.5% Health; boss multipliers apply on top.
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
    const enemy = derived.enemyTemplates[0];
    expect(enemy.isProxy).toBe(true);
    expect(enemy.name).toBe('Proxy God');
    expect(enemy.klass).toBe('Death');
    expect(enemy.baseStats).toEqual({ health: 20, attack: 10, intelligence: 10, defense: 10, speed: 10 });
    // Gate proxy is Death -> Shield at endgame depth T50: +15% Defense type stat and 3x +10% Defense stat slots.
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

  it('drops missing or unstatted creatures with warnings/coverage and falls back to dummy when none remain', () => {
    // Keep the fixture self-contained: synthesize an unstatted creature even after data snapshots fill missing stats.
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
    expect(derived.enemyTemplates[0].name).toBe('Valid Enemy');
    const missingEntries = derived.enemyCoverage.entries.filter((e) => !e.modeled && /Missing enemy/i.test(e.name));
    expect(missingEntries.length).toBe(2);
    expect(missingEntries.every((e) => !!e.slotLabel && e.slotLabel.includes('Wave 1'))).toBe(true);
    expect(derived.warnings.some((w) => /dropped/i.test(w))).toBe(true);
    const res = evaluateBuild(b, localData, localIndex, opts, 'missing-drop');
    expect(res.expected.combatants.filter((c) => c.side === 'enemy')).toHaveLength(1);
    expect(res.assumptions.some((a) => /dropped/i.test(a))).toBe(true);

    const onlyMissing = deriveParty(b, localData, localIndex, custom([[{ creatureId: 'creature:missing-only-enemy' }]]));
    expect(onlyMissing.resolvedScenario.kind).toBe('fallback-dummy');
    expect(onlyMissing.resolvedScenario.objective).toBe('dummy');
    expect(onlyMissing.resolvedScenario.warnings.some((w) => /No simulatable enemies/i.test(w))).toBe(true);

    const libraryMissing: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'test:missing-only', level: 100, horizon: 2,
    };
    const fallbackRes = evaluateBuild(b, localData, localIndex, libraryMissing, 'missing-fallback');
    expect(fallbackRes.expected.combatants.find((c) => c.side === 'enemy')?.name).toBe('Training Dummy');
    expect(fallbackRes.assumptions.some((a) => /No simulatable enemies/i.test(a))).toBe(true);
  });
});

describe('enemy combat, waves and clear metrics', () => {
  it('lets an enemy cast a modeled spell gem at allies in all RNG modes', () => {
    const b = buildWith(['King Dumpling']);
    const opts = custom([[
      {
        creatureId: creatureByName('Wildfire Efreet').id,
        level: 6,
        gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }],
        label: 'Caster',
      },
    ]], { level: 5, horizon: 2, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-cast');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const m = res[mode];
      expect(m.damageTaken).toBeGreaterThan(0);
      expect(m.log.some((l) => l.includes('Caster') && l.includes('casts Fireball'))).toBe(true);
      expect(m.log.some((l) => l.includes('takes Burning damage'))).toBe(true);
    }
    expect(res.expected.damageTaken).toBeGreaterThanOrEqual(res.expected.healingDone);
  });

  it('resolves enemy-sourced DoTs with the correct enemy (stable uid, not the first enemy slot)', () => {
    const b = buildWith(['King Dumpling']);
    const opts = custom([[
      { creatureId: creatureByName('Aegis Angel').id, level: 1, label: 'Decoy' },
      {
        creatureId: creatureByName('Wildfire Efreet').id, level: 6,
        gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }], label: 'Burner',
      },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    // Two turns so the Burning applied by Burner resolves on King Dumpling's next turn; the enemy
    // now carries its modeled artifact (Staff T5 -> +spell potency / Intelligence), so the tick is 19.
    const res = evaluateBuild(b, data, index, { ...opts, horizon: 2 }, 'dot-source');
    // Sorcery (Burner) is strong vs Nature (King Dumpling): 2x. If slot 0 (Life Aegis) were used it would be 0.5x
    // and the Burning tick would be fully absorbed by Defense (no Burning damage log at all).
    const burnLog = res.expected.log.find((l) => l.includes('takes Burning damage'));
    expect(burnLog).toBeTruthy();
    expect(burnLog).toContain('19');
  });

  it('activates all six enemies in a wave and populates enemy combatants with slot/wave/kit', () => {
    // A full durable party keeps every enemy alive long enough to take its turn (crit/dodge variance can otherwise kill a lone ally early).
    const b = buildWith(['Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel', 'Aegis Angel']);
    const labels = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5'];
    // Allies are durable enough to survive the modeled enemy loadout while every enemy takes a turn.
    const opts = custom([labels.map((label) => ({
      creatureId: creatureByName('Diamond Paragon').id, level: 5, label,
    }))], { level: 100, horizon: 1, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'six-stack');
    // Enemies now carry a modeled fair loadout (auto class-legal Spell Gems), so they may cast
    // spells instead of basic attacks; each enemy must still take and log its action.
    for (const label of labels) {
      expect(res.expected.log.some((l) => l.includes(label) && (l.includes('attacks') || l.includes('casts')))).toBe(true);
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
    const hpEach = derived.enemyTemplates[0].maxHp;
    const res = evaluateBuild(b, data, index, opts, 'waves');
    const m = res.expected;
    expect(m.targetHp).toBe(hpEach * 2);
    expect(m.encounterHp).toBe(hpEach * 2);
    expect(m.waves).toBe(2);
    expect(m.wavesCleared).toBe(2);
    expect(m.clearTurns).toBe(2);
    expect(m.ttkTurns).toBe(2);
    expect(m.totalDamage).toBe(hpEach * 2);
    expect(m.enemyHpRemainingPct).toBe(0);
    expect(m.perTurn).toHaveLength(2);
    expect(m.perTurn[0].enemyHpRemainingPct).toBeCloseTo(50, 5);
    expect(m.perTurn[1].enemyHpRemainingPct).toBe(0);
    expect(m.log.some((l) => l.includes('Wave 2 enters'))).toBe(true);
    expect(m.log.every((l) => !/^T[3-9]/.test(l))).toBe(true);
    const enemies = m.combatants.filter((c) => c.side === 'enemy');
    expect(enemies).toHaveLength(2);
    expect(enemies.map((c) => (c as unknown as { wave?: number }).wave)).toEqual([0, 1]);
    expect(enemies.map((c) => c.name)).toEqual(['W1', 'W2']);
  });

  it('leaves clearTurns null and wavesCleared 0 when the encounter is not cleared', () => {
    const b = buildWith(['Aegis Angel']);
    const opts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Unbeatable' },
    ]], { level: 1, horizon: 1, enemyLevel: 1 });
    const res = evaluateBuild(b, data, index, opts, 'not-cleared');
    const m = res.expected;
    expect(m.clearTurns).toBeNull();
    expect(m.ttkTurns).toBeNull();
    expect(m.waves).toBe(1);
    expect(m.wavesCleared).toBe(0);
    expect(m.encounterHp).toBe(m.targetHp);
    expect(m.totalDamage).toBeLessThanOrEqual(m.targetHp);
    expect(m.enemyHpRemainingPct).toBeGreaterThan(0);
  });

  it('scores clear encounters with player-centric bounds (best >= expected >= worst)', () => {
    const b = buildWith(['Aegis Angel']);
    b.party[0].artifact.typeId = 'boots';
    b.party[0].artifact.tier = 50;
    b.party[0].artifact.extraUpgrade = true;
    b.party[0].artifact.spellSlotId = spellIdByName('Fireball');
    b.party[0].gems = b.party[0].gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spellIdByName('Fireball'), tier: 10 } : g));
    const opts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dummy Boss' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const q = evaluateQuick(b, data, index, opts, 'clear-bounds');
    expect(q.best.totalDamage).toBeGreaterThanOrEqual(q.expected.totalDamage);
    expect(q.expected.totalDamage).toBeGreaterThanOrEqual(q.worst.totalDamage);
    expect(q.enemyCoverage.total).toBeGreaterThan(0);
  });
});

describe('side-aware enemy traits', () => {
  it('enemy Pyre burns allies on attack', () => {
    const b = buildWith(['King Dumpling']);
    const opts = custom([[
      { creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Pyre Enemy' },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-pyre');
    expect(res.expected.log.some((l) => l.includes('Pyre Enemy') && l.includes('attacks'))).toBe(true);
    expect(res.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(true);
    const derived = deriveParty(b, data, index, opts);
    expect(derived.enemyTemplates[0].traitModels.some((m) => m.pyre)).toBe(true);
  });

  it('enemy Ashes to Ashes spreads Burning to all allies when the target already burns', () => {
    const b = buildWith(['King Dumpling', 'King Dumpling']);
    const opts = custom([[
      {
        creatureId: creatureByName('Wildfire Efreet').id, level: 10, label: 'Ashes Enemy',
        traitIds: [traitIdByName('Red Hot Kiss')],
      },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-ashes');
    expect(res.expected.log.some((l) => l.includes('Ashes to Ashes spreads Burning to all allies'))).toBe(true);
  });

  it('enemy Firedevil\'s Will grants enemy-side Burning immunity and amplifies Burning taken by allies', () => {
    const b = buildWith(['Firewound Angel']);
    const opts = custom([[
      {
        creatureId: creatureByName('Fallen Carnage').id, level: 30, label: 'Immune Enemy',
        traitIds: [traitIdByName("Firedevil's Will")],
      },
    ]], { level: 20, horizon: 2, enemyLevel: 20 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-immune');
    expect(res.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(false);

    const bControl = buildWith(['Firewound Angel']);
    const optsControl = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, level: 30, label: 'Plain Enemy' },
    ]], { level: 20, horizon: 2, enemyLevel: 20 });
    const control = evaluateBuild(bControl, data, index, optsControl, 'enemy-immune-control');
    expect(control.expected.log.some((l) => l.includes('takes Burning damage'))).toBe(true);

    // Amplified Burning taken by allies when the enemy carries Firedevil's Will.
    const allyBuild = buildWith(['King Dumpling']);
    const baseOpts = custom([[
      { creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Burn Enemy' },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const plain = evaluateBuild(allyBuild, data, index, baseOpts, 'fdw-plain');
    const boostedOpts: SimOptions = {
      ...baseOpts,
      encounter: { waves: [[{
        creatureId: creatureByName('Firewound Angel').id, level: 10, label: 'Burn Enemy',
        traitIds: [traitIdByName("Firedevil's Will")],
      }]] },
    };
    const boosted = evaluateBuild(allyBuild, data, index, boostedOpts, 'fdw-boost');
    const amountOf = (log: string[]): number => {
      const line = log.find((l) => l.includes('takes Burning damage'));
      const m = line ? /takes Burning damage ([\d,]+)/.exec(line) : null;
      return m ? Number(m[1].replace(/,/g, '')) : 0;
    };
    const plainBurn = amountOf(plain.expected.log);
    const boostedBurn = amountOf(boosted.expected.log);
    expect(plainBurn).toBeGreaterThan(0);
    expect(boostedBurn).toBeGreaterThan(plainBurn);
  });
});

const realLibraryScenario = scenariosData.scenarios.find(
  (s) => !s.id.startsWith('test:') && s.statsPolicy === 'data-backed' && s.category === 'realm' && s.waves.length > 0,
);

describe('library scenario integration', () => {
  it.skipIf(!realLibraryScenario)('runs a generated data-backed library scenario', () => {
    const def = realLibraryScenario!;
    const b = buildWith(['Wildfire Efreet', 'Volcanic Efreet', 'Frostfire Efreet', 'Ashbone Efreet', 'Dreadful Efreet', 'Obsidian Efreet']);
    const opts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: def.id, level: 100, horizon: 2,
    };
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

function parseLogAmount(log: string[], phrase: string): number {
  const line = log.find((l) => l.includes(phrase));
  const m = line ? new RegExp(`${phrase} ([\\d,]+)`).exec(line) : null;
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}
function breakdownAmount(metrics: { breakdown: { source: string; amount: number }[] }, source: string): number {
  return metrics.breakdown.find((b) => b.source === source)?.amount ?? 0;
}

describe('follow-up engine regressions', () => {
  it('stops enemy Chain Lightning bounces in player-best mode and keeps bounds ordered', () => {
    const b = buildWith(['King Dumpling', 'King Dumpling', 'King Dumpling']);
    const opts = custom([[
      {
        creatureId: creatureByName('Evil Vortex').id,
        level: 4,
        gems: [{ spellId: spellIdByName('Chain Lightning'), tier: 10 }],
        label: 'Chain Caster',
      },
    ]], { level: 5, horizon: 1, enemyLevel: 5 });
    const res = evaluateBuild(b, data, index, opts, 'enemy-chain');
    const bounceCount = (m: typeof res.expected): number => m.log.filter((l) => l.includes('casts Chain Lightning at')).length;
    expect(bounceCount(res.expected)).toBe(3);
    // Enemy unfavored in player-best stops bounces; with crit/dodge bounds the caster may even die before acting.
    expect(bounceCount(res.best)).toBeLessThanOrEqual(1);
    expect(bounceCount(res.worst)).toBe(3);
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
      b.party[slot].gems = b.party[slot].gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: acid, tier: 10 } : g));
    }
    const opts = custom([[
      { creatureId: creatureByName('King Dumpling').id, level: 67, label: 'Venom Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, data, index, opts, 'poison-source');
    expect(res.expected.log.some((l) => l.includes('Miracle Spider') && l.includes('casts Acid Breath'))).toBe(true);
    expect(res.expected.log.some((l) => l.includes('Stag Abstract') && l.includes('casts Acid Breath'))).toBe(true);
    const poisonDamage = parseLogAmount(res.expected.log, 'takes Poisoned damage');
    // Retained source is Sorcery (2x vs Nature), not the weaker Life refresher (0.5x -> ~32 damage).
    expect(poisonDamage).toBeGreaterThan(200);
  });

  it('does not trigger Living Flame / Ceaseless Flame when Burning heals instead of damaging', () => {
    const b = buildWith(['Frostfire Efreet', 'Aegis Angel']);
    b.party[1].artifactTraitId = traitIdByName('Ceaseless Flame');
    const opts = custom([[
      {
        creatureId: creatureByName('Wildfire Efreet').id, level: 100, label: 'Healing Enemy A',
        traitIds: [traitIdByName('In Flames')],
      },
      {
        creatureId: creatureByName('Wildfire Efreet').id, level: 100, label: 'Healing Enemy B',
        traitIds: [traitIdByName('In Flames')],
      },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, data, index, opts, 'heal-no-damage-triggers');
    expect(res.expected.log.some((l) => l.includes('Burning heals'))).toBe(true);
    expect(res.expected.log.some((l) => l.includes('Living Flame splash'))).toBe(false);
    expect(res.expected.log.some((l) => l.includes('Ceaseless Flame repeat'))).toBe(false);
    expect(breakdownAmount(res.expected, 'Trait: Living Flame')).toBe(0);
    expect(breakdownAmount(res.expected, 'Trait: Ceaseless Flame')).toBe(0);
  });

  it('weights 50% periodic Burning and 50% periodic Silenced consistently in expected mode', () => {
    // 50% periodic Burning (Red Hot Kiss): best full potency, expected half potency, worst none.
    const burnBuild = buildWith(['Aegis Angel']);
    burnBuild.party[0].artifactTraitId = traitIdByName('Red Hot Kiss');
    const burnOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Burn Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const burnRes = evaluateBuild(burnBuild, data, index, burnOpts, 'chance-burning');
    const burnBest = breakdownAmount(burnRes.best, 'Burning');
    const burnExpected = breakdownAmount(burnRes.expected, 'Burning');
    const burnWorst = breakdownAmount(burnRes.worst, 'Burning');
    expect(burnBest).toBeGreaterThan(0);
    expect(burnExpected).toBeGreaterThan(0);
    expect(burnBest).toBeGreaterThan(burnExpected);
    expect(burnExpected).toBeGreaterThan(burnWorst);
    expect(burnWorst).toBe(0);

    // 50% periodic Silenced from an enemy trait (Lights Out): player-best casts full, expected half, worst none.
    const castBuild = buildWith(['Astral Spacecat']);
    castBuild.party[0].gems = castBuild.party[0].gems.map((g, i) => (i === 0 ? { ...makeEmptyGem(), spellId: spellIdByName('Fireball'), tier: 10 } : g));
    // A T50 Health artifact keeps the lone caster alive through the modeled enemy attack while
    // staying slower than the boss, so the 50% periodic Silenced weighting (best > expected > 0=worst) is tested.
    castBuild.party[0].artifact = {
      ...castBuild.party[0].artifact,
      typeId: 'helmet',
      tier: 50,
      statSlots: ['artmod:health', 'artmod:health', 'artmod:health'],
    };
    const castOpts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 120, label: 'Silencer', traitIds: [traitIdByName('Lights Out')] },
    ]], { level: 100, horizon: 2, enemyLevel: 100 });
    const castRes = evaluateBuild(castBuild, data, index, castOpts, 'chance-silence');
    const fireballBest = breakdownAmount(castRes.best, 'Spell: Fireball');
    const fireballExpected = breakdownAmount(castRes.expected, 'Spell: Fireball');
    const fireballWorst = breakdownAmount(castRes.worst, 'Spell: Fireball');
    expect(fireballBest).toBeGreaterThan(0);
    expect(fireballExpected).toBeGreaterThan(0);
    expect(fireballBest).toBeGreaterThan(fireballExpected);
    expect(fireballExpected).toBeGreaterThan(fireballWorst);
    expect(fireballWorst).toBe(0);
  });

  it('weights 50% periodic Poisoned and Bleeding potency in expected mode (full best, none worst)', () => {
    const trait = {
      ...data.traits[0],
      id: 'trait:test-chance-poison-bleed',
      name: 'Test Chance Poison Bleed',
      text: "At the start of this creature's turn, each enemy has a 50% chance to be afflicted with Poisoned and Bleeding.",
    };
    const localData: AppData = { ...data, traits: [...data.traits, trait] };
    const localIndex = buildIndexes(localData);
    const b = createEmptyBuild(localData.meta.snapshot, 'chance dots');
    b.party[0].creatureId = creatureByName('Aegis Angel').id;
    b.party[0].artifactTraitId = trait.id;
    const opts = custom([[
      { creatureId: creatureByName('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dot Target' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const res = evaluateBuild(b, localData, localIndex, opts, 'chance-dots');
    for (const source of ['Poisoned', 'Bleeding']) {
      const best = breakdownAmount(res.best, source);
      const expected = breakdownAmount(res.expected, source);
      const worst = breakdownAmount(res.worst, source);
      expect(best).toBeGreaterThan(0);
      expect(expected).toBeGreaterThan(0);
      expect(best).toBeGreaterThan(expected);
      expect(expected).toBeGreaterThan(worst);
      expect(worst).toBe(0);
    }
  });
});

describe('scenario mechanics: Gate and Master', () => {
  const libraryOpts = (scenarioId: string, patch: Partial<SimOptions> = {}): SimOptions => ({
    ...DEFAULT_SIM_OPTIONS,
    scenario: 'library',
    scenarioId,
    level: 100,
    horizon: 1,
    enemyLevel: null,
    ...patch,
  });

  it('applies Gate 65% indirect DR and attaches the challenge trait to the god proxy only', () => {
    const gates = data.scenarios.scenarios.filter((s) => s.category === 'gate');
    const reflection = gates.find((s) => s.traitId === 'gotg:reflection');
    expect(reflection).toBeTruthy();
    const b = buildWith(['Aegis Angel']);
    const derived = deriveParty(b, data, index, libraryOpts(reflection!.id));
    expect(derived.enemyTemplates).toHaveLength(6);
    const [god, ...companions] = derived.enemyTemplates;
    expect(god!.isProxy).toBe(true);
    expect(god!.isBoss).toBe(true);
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

    // Every Gate enemy receives the 65% incoming indirect damage reduction.
    expect(god!.indirectTakenLess).toBeCloseTo(0.65, 8);
    expect(derived.enemyTemplates.every((e) => e.indirectTakenLess >= 0.65 - 1e-9)).toBe(true);
    const modEntry = derived.enemyCoverage.entries.find((e) => e.name === 'Gate of the Gods: 65% indirect damage reduction');
    expect(modEntry).toMatchObject({ kind: 'trait', modeled: true, tier: 'exact' });
    expect(modEntry!.rules.join(' ')).toMatch(/65% incoming indirect damage reduction/i);

    const traitEntry = derived.enemyCoverage.entries.find(
      (e) => e.sourceId === 'gotg:reflection' && e.slotLabel === 'Wave 1 · Enemy 1',
    );
    expect(traitEntry).toBeTruthy();
    expect(traitEntry!.modeled).toBe(true);
    expect(traitEntry!.clauses?.length).toBeGreaterThan(0);
    expect(
      derived.enemyCoverage.entries
        .filter((e) => e.sourceId === 'gotg:reflection')
        .every((e) => e.slotLabel === 'Wave 1 · Enemy 1'),
    ).toBe(true);
  });

  it('attaches all 30 Gate challenge traits without crashing and preserves coverage gaps', () => {
    const gates = data.scenarios.scenarios.filter((s) => s.category === 'gate');
    const firstByTrait = new Map<string, ScenarioDef>();
    for (const scenario of gates) {
      const traitId = scenario.traitId;
      if (traitId && !firstByTrait.has(traitId)) firstByTrait.set(traitId, scenario);
    }
    expect(firstByTrait.size).toBe(30);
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
      const cov = derived.enemyCoverage.entries.find(
        (e) => e.sourceId === traitId && e.slotLabel === 'Wave 1 · Enemy 1',
      );
      expect(cov, traitId).toBeTruthy();
      if (cov!.modeled) modeledCount += 1;
      expect(derived.enemyTemplates.slice(1).some((e) => e.traitIds.includes(traitId)), traitId).toBe(false);
    }
    // Parser gaps remain honestly unmodeled instead of pretending all 30 parse.
    expect(modeledCount).toBeGreaterThanOrEqual(2);
    expect(modeledCount).toBeLessThanOrEqual(30);

    // Concrete challenge traits: Gempocalypse has a structured exact indirect-damage clause.
    const gempocalypse = [...firstByTrait.values()].find((s) => s.traitId === 'gotg:gempocalypse');
    expect(gempocalypse).toBeTruthy();
    const gempDerived = deriveParty(b, data, index, libraryOpts(gempocalypse!.id));
    const gempModel = gempDerived.enemyTemplates[0]!.traitModels.find((m) => m.traitId === 'gotg:gempocalypse');
    expect(gempModel?.coverage?.tier).toBe('exact');
    expect(gempModel!.ir!.clauses.some((c) =>
      c.actions.some((a) => a.type === 'dealDamage' && a.damageKind === 'indirect'),
    )).toBe(true);
    // Representative challenge traits also execute through evaluation without crashing.
    const reflectionDef = [...firstByTrait.values()].find((s) => s.traitId === 'gotg:reflection');
    const reflectionEval = evaluateBuild(b, data, index, libraryOpts(reflectionDef!.id), 'gate-reflection');
    expect(reflectionEval.expected.engineStats).toBeDefined();
    const gempEval = evaluateBuild(b, data, index, libraryOpts(gempocalypse!.id), 'gate-gempocalypse');
    expect(gempEval.expected.engineStats).toBeDefined();
  });

  it('applies Master mastery traits and effective family overrides to every enemy, including off-race guests', () => {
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
      // Team passives dedupe: each enemy receives one compiled aura binding, not one per teammate.
      expect(enemy.runtimeBindings?.filter((binding) => binding.sourceId === 'trait:master-of-abominations')).toHaveLength(1);
    }
    const noteEntry = derived.enemyCoverage.entries.find((e) => e.name === 'Master scenario: Master of Abominations');
    expect(noteEntry).toMatchObject({ kind: 'trait', modeled: true });
    expect(noteEntry!.rules.join(' ')).toMatch(/effective family\/race set to Abomination/i);

    // Master of Abominations' all-Abomination clause now runs and afflicts the player side.
    const res = evaluateBuild(b, data, index, libraryOpts(abomination!.id), 'master-abomination');
    expect(res.expected.engineStats?.statusesApplied?.weak ?? 0).toBeGreaterThan(0);
    expect(res.expected.engineStats?.statusesApplied?.vulnerable ?? 0).toBeGreaterThan(0);
    expect(res.expected.engineStats?.actionTypes?.modifyRule ?? 0).toBeGreaterThan(0);

    // Alemental Master keeps off-race guests in the roster but treats the whole wave as Alemental.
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
    expect(
      alementalDerived.enemyCoverage.entries.some((e) =>
        e.name === 'Master scenario: Master of Alementals' && /off-race guest/i.test(e.rules.join(' ')),
      ),
    ).toBe(true);
  });
});

describe('enemy scenario determinism', () => {
  it('returns identical results for repeated runs and different target HP across encounters', () => {
    const b = buildWith(['Aegis Angel']);
    const opts = custom([[
      { creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'One' },
    ]], { level: 100, horizon: 2 });
    const first = evaluateBuild(b, data, index, opts, 'determinism');
    const second = evaluateBuild(b, data, index, opts, 'determinism');
    expect(JSON.stringify(first.expected)).toBe(JSON.stringify(second.expected));
    expect(JSON.stringify(first.best)).toBe(JSON.stringify(second.best));
    expect(JSON.stringify(first.enemyCoverage)).toBe(JSON.stringify(second.enemyCoverage));
    const two = evaluateBuild(b, data, index, custom([[
      { creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'One' },
      { creatureId: creatureByName('Diamond Paragon').id, level: 2, label: 'Two' },
    ]], { level: 100, horizon: 2 }), 'determinism');
    expect(two.expected.targetHp).toBe(first.expected.targetHp * 2);
  });
});

describe('modeled fair enemy loadout', () => {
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
    // Lower depth -> lower artifact tier, same class-legal gem assumption.
    const shallow = custom([[{ creatureId: creatureByName('Diamond Paragon').id }]], { realmDepth: 1, enemyLevel: 100 });
    const derivedShallow = deriveParty(b, data, index, shallow);
    expect(derivedShallow.enemyTemplates[0]!.artifactLabel).toBe('Helmet T5');
    expect(derivedShallow.enemyTemplates[0]!.gemModels).toHaveLength(3);
    // Explicit custom gems win and are not auto-replaced.
    const explicit = custom([[{ creatureId: creatureByName('Diamond Paragon').id, gems: [{ spellId: spellIdByName('Fireball'), tier: 10 }] }]], { realmDepth: 240 });
    const derivedExplicit = deriveParty(b, data, index, explicit);
    expect(derivedExplicit.enemyTemplates[0]!.gemModels).toHaveLength(1);
    expect(derivedExplicit.enemyTemplates[0]!.gemModels[0]!.spell.name).toBe('Fireball');
  });
});
