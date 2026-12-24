// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot, Trait } from '../types';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { buildIndexes } from './dataCore';
import { deriveParty } from './derive';
import { analyzeTrait, type TraitModel } from './effects';
import { evaluateBuild, evaluateQuick } from './evaluate';
import type { SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

// The simulator does not depend on the shared-build library; keep an empty shard so this file stays
// independent of the community/shared build data migration.
const data = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'),
  sharedBuilds: {
    meta: { schemaVersion: 1, generatedAt: '', count: 0, reviewPolicy: '', note: '' },
    builds: [],
  },
  scenarios: readShard('scenarios'),
} as unknown as AppData;
const index = buildIndexes(data);

function creature(name: string) {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
}
function traitByName(name: string): Trait {
  const t = data.traits.find((x) => x.name === name);
  if (!t) throw new Error(`Missing trait ${name}`);
  return t;
}
function spellIdByName(name: string): string {
  const s = data.spells.find((x) => x.name === name);
  if (!s) throw new Error(`Missing spell ${name}`);
  return s.id;
}
function emptyBuild(): Build {
  return createEmptyBuild(data.meta.snapshot, 'fusion model test');
}
function fillParty(build: Build, creatureName: string, patch?: (slot: PartySlot, i: number) => void): Build {
  build.party = build.party.map((slot, i) => {
    const next: PartySlot = { ...slot, creatureId: creature(creatureName).id };
    patch?.(next, i);
    return next;
  });
  return build;
}
function assignArtifactTrait(build: Build, traitName: string, slotIndices: number[]): Build {
  const id = traitByName(traitName).id;
  for (const i of slotIndices) build.party[i].artifactTraitId = id;
  return build;
}
function fusedParty(creatureName: string, partnerName: string): Build {
  const b = emptyBuild();
  return fillParty(b, creatureName, (slot) => { slot.fusionId = creature(partnerName).id; });
}
function traitPassiveCount(derived: ReturnType<typeof deriveParty>, traitId: string): number {
  return derived.partyPassives.filter((p) => (p.model as TraitModel).traitId === traitId).length;
}

const dummyOpts: SimOptions = {
  ...DEFAULT_SIM_OPTIONS,
  level: 100,
  horizon: 1,
  scenario: 'dummy',
  dummy: { hp: 10_000_000, defense: 0 },
};

function custom(
  waves: NonNullable<SimOptions['encounter']>['waves'],
  patch: Partial<SimOptions> = {},
): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    scenario: 'custom',
    level: 100,
    horizon: 1,
    encounter: { waves },
    ...patch,
  };
}
function paperTarget(label = 'Paper Target') {
  // Custom encounters require a real creature id; level 1 Aegis Angel has ~9 HP at neutral personality.
  return {
    creatureId: creature('Aegis Angel').id,
    level: 1,
    label,
  };
}

describe('doesNotStack trait propagation and deduplication', () => {
  it('propagates traitId and doesNotStack from Trait data onto TraitModel', () => {
    const smoking = analyzeTrait(traitByName('Smoking Kills'));
    expect(smoking.traitId).toBe(traitByName('Smoking Kills').id);
    expect(smoking.doesNotStack).toBe(true);
    const hand = analyzeTrait(traitByName('Hand of Light'));
    expect(hand.traitId).toBe(traitByName('Hand of Light').id);
    expect(hand.doesNotStack).toBe(false);
  });

  it('applies Smoking Kills once across six copies (damage dealt and damage taken)', () => {
    const id = traitByName('Smoking Kills').id;
    const none = deriveParty(fillParty(emptyBuild(), 'Aegis Angel'), data, index, dummyOpts);
    const oneBuild = assignArtifactTrait(fillParty(emptyBuild(), 'Aegis Angel'), 'Smoking Kills', [0]);
    const sixBuild = assignArtifactTrait(fillParty(emptyBuild(), 'Aegis Angel'), 'Smoking Kills', [0, 1, 2, 3, 4, 5]);
    const one = deriveParty(oneBuild, data, index, dummyOpts);
    const six = deriveParty(sixBuild, data, index, dummyOpts);

    expect(one.allies[0].dealtPct.attack).toBeGreaterThan(none.allies[0].dealtPct.attack);
    expect(traitPassiveCount(one, id)).toBe(1);
    expect(traitPassiveCount(six, id)).toBe(1);
    for (let i = 0; i < 6; i += 1) {
      expect(six.allies[i].dealtPct.attack).toBeCloseTo(one.allies[i].dealtPct.attack, 10);
      expect(six.allies[i].dealtPct.spell).toBeCloseTo(one.allies[i].dealtPct.spell, 10);
      expect(six.allies[i].dealtPct.indirect).toBeCloseTo(one.allies[i].dealtPct.indirect, 10);
      expect(six.allies[i].takenLessList).toEqual(one.allies[i].takenLessList);
    }

    const rOne = evaluateBuild(oneBuild, data, index, dummyOpts, 'smoking-once');
    const rSix = evaluateBuild(sixBuild, data, index, dummyOpts, 'smoking-once');
    expect(rOne.expected.totalDamage).toBeGreaterThan(0);
    expect(rSix.expected.totalDamage).toBe(rOne.expected.totalDamage);
  });

  it('applies Capitalize once across six copies (team-wide damage)', () => {
    const id = traitByName('Capitalize').id;
    const baseBuild = fillParty(emptyBuild(), 'King Dumpling');
    const oneBuild = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Capitalize', [0]);
    const sixBuild = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Capitalize', [0, 1, 2, 3, 4, 5]);
    const base = deriveParty(baseBuild, data, index, dummyOpts);
    const one = deriveParty(oneBuild, data, index, dummyOpts);
    const six = deriveParty(sixBuild, data, index, dummyOpts);

    expect(one.allies[0].dealtPct.attack).toBeGreaterThan(base.allies[0].dealtPct.attack);
    expect(traitPassiveCount(one, id)).toBe(1);
    expect(traitPassiveCount(six, id)).toBe(1);
    for (let i = 0; i < 6; i += 1) {
      expect(six.allies[i].dealtPct.attack).toBeCloseTo(one.allies[i].dealtPct.attack, 10);
      expect(six.allies[i].dealtPct.spell).toBeCloseTo(one.allies[i].dealtPct.spell, 10);
    }

    const rBase = evaluateBuild(baseBuild, data, index, dummyOpts, 'capitalize-once');
    const rOne = evaluateBuild(oneBuild, data, index, dummyOpts, 'capitalize-once');
    const rSix = evaluateBuild(sixBuild, data, index, dummyOpts, 'capitalize-once');
    expect(rOne.expected.totalDamage).toBeGreaterThan(rBase.expected.totalDamage);
    expect(rSix.expected.totalDamage).toBe(rOne.expected.totalDamage);
  });

  it('applies Divine Form once across six copies and dedupes innate + fused duplicates', () => {
    const id = traitByName('Divine Form').id;
    const baseBuild = fusedParty('Aegis Angel', 'Firewound Angel');
    const oneBuild = assignArtifactTrait(fusedParty('Aegis Angel', 'Firewound Angel'), 'Divine Form', [0]);
    const sixBuild = assignArtifactTrait(fusedParty('Aegis Angel', 'Firewound Angel'), 'Divine Form', [0, 1, 2, 3, 4, 5]);
    const base = deriveParty(baseBuild, data, index, dummyOpts);
    const one = deriveParty(oneBuild, data, index, dummyOpts);
    const six = deriveParty(sixBuild, data, index, dummyOpts);

    expect(traitPassiveCount(one, id)).toBe(1);
    expect(traitPassiveCount(six, id)).toBe(1);
    expect(one.allies[0].stats.health).toBe(base.allies[0].stats.health * 2);
    for (let i = 0; i < 6; i += 1) {
      expect(six.allies[i].stats.health).toBe(one.allies[i].stats.health);
    }

    // Draco Chimera fused with itself carries Divine Form as both innate and fused trait.
    const selfFused = fusedParty('Draco Chimera', 'Draco Chimera');
    const dSelf = deriveParty(selfFused, data, index, dummyOpts);
    expect(dSelf.allies[0].traitNames).toEqual(['Divine Form']);
    expect(dSelf.allies[0].traitModels.filter((m) => m.traitId === id)).toHaveLength(1);
    expect(traitPassiveCount(dSelf, id)).toBe(1);
    // v4.2 default baseline personality is optimal: level 100 * 16 * 0.40 = 640, +100% once = 1280.
    expect(dSelf.allies[0].stats.intelligence).toBe(1280);

    const sixSelfFused = fusedParty('Draco Chimera', 'Draco Chimera');
    // Clone the self-fused slot across all six slots.
    sixSelfFused.party = sixSelfFused.party.map((slot) => ({ ...slot, fusionId: creature('Draco Chimera').id }));
    const dSixSelf = deriveParty(sixSelfFused, data, index, { ...dummyOpts, horizon: 1 });
    expect(traitPassiveCount(dSixSelf, id)).toBe(1);
    expect(dSixSelf.allies.every((a) => a.stats.intelligence === 1280)).toBe(true);
  });

  it('keeps non-doesNotStack team-wide traits stacking (Triple Suns and a synthetic stat trait)', () => {
    const sunsId = traitByName('Triple Suns').id;
    const one = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0]);
    const two = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0, 1]);
    const six = assignArtifactTrait(fillParty(emptyBuild(), 'King Dumpling'), 'Triple Suns', [0, 1, 2, 3, 4, 5]);
    const dOne = deriveParty(one, data, index, dummyOpts);
    const dTwo = deriveParty(two, data, index, dummyOpts);
    const dSix = deriveParty(six, data, index, dummyOpts);
    expect(traitPassiveCount(dOne, sunsId)).toBe(1);
    expect(traitPassiveCount(dTwo, sunsId)).toBe(2);
    expect(traitPassiveCount(dSix, sunsId)).toBe(6);
    expect(dTwo.allies[0].statusTakenLess.burning!).toBeGreaterThan(dOne.allies[0].statusTakenLess.burning!);
    expect(dSix.allies[0].statusTakenLess.burning!).toBeGreaterThan(dTwo.allies[0].statusTakenLess.burning!);

    // Synthetic linear stacking check: six copies of +10% defense => +60% total.
    const stackingTrait: Trait = {
      ...traitByName('Jailbreak'),
      id: 'trait:test-stacking-defense',
      name: 'Test Stacking Defense',
      text: 'Your creatures have 10% more defense.',
      doesNotStack: false,
    };
    const localData: AppData = { ...data, traits: [...data.traits, stackingTrait] };
    const localIndex = buildIndexes(localData);
    const make = (slots: number[]) => {
      const b = fillParty(emptyBuild(), 'Aegis Angel');
      for (const i of slots) b.party[i].artifactTraitId = stackingTrait.id;
      return b;
    };
    const baseDef = deriveParty(make([]), localData, localIndex, dummyOpts).allies[0].stats.defense;
    const oneDef = deriveParty(make([0]), localData, localIndex, dummyOpts).allies[0].stats.defense;
    const sixDef = deriveParty(make([0, 1, 2, 3, 4, 5]), localData, localIndex, dummyOpts).allies[0].stats.defense;
    expect(oneDef / baseDef).toBeCloseTo(1.1, 2);
    expect(sixDef / baseDef).toBeCloseTo(1.6, 2);
  });

  it('dedupes doesNotStack team-wide traits across enemies in the same wave', () => {
    const enemy = () => ({
      creatureId: creature('Diamond Paragon').id,
      level: 100,
      label: 'Paragon',
      traitIds: [traitByName('Jailbreak').id],
    });
    const soloOpts = custom([[enemy()]], { enemyLevel: 100, horizon: 1 });
    const pairOpts = custom([[enemy(), enemy()]], { enemyLevel: 100, horizon: 1 });
    const solo = deriveParty(emptyBuild(), data, index, soloOpts).enemyTemplates[0];
    const pair = deriveParty(emptyBuild(), data, index, pairOpts).enemyTemplates;
    expect(pair).toHaveLength(2);
    expect(pair[0].stats.defense).toBe(solo.stats.defense);
    expect(pair[1].stats.defense).toBe(solo.stats.defense);
  });
});

describe('uncapped enemy damage metrics', () => {
  it('tracks raw and overkill damage for a lethal hit beyond remaining HP', () => {
    const b = emptyBuild();
    b.party[0].creatureId = creature('Aegis Angel').id;
    const opts = custom([[paperTarget()]], { enemyLevel: 1, horizon: 1 });
    const targetHp = deriveParty(b, data, index, opts).enemyTemplates[0].maxHp;
    expect(targetHp).toBeGreaterThan(0);
    expect(targetHp).toBeLessThan(20);
    const res = evaluateBuild(b, data, index, opts, 'overkill-single');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const m = res[mode];
      expect(m.targetHp).toBe(targetHp);
      // Player-worst lets the enemy dodge (documented bounds semantics), so a lethal hit is guaranteed in expected/best.
      if (mode !== 'worst') {
        expect(m.totalDamage).toBe(targetHp);
        expect(m.rawDamage).toBeGreaterThan(m.totalDamage);
        expect(m.overkillDamage).toBeGreaterThan(0);
      }
      expect(m.totalDamage).toBeLessThanOrEqual(targetHp);
      expect(m.rawDamage).toBe(m.totalDamage + m.overkillDamage!);
    }
    if (res.expected.totalDamage < targetHp) throw new Error('expected lethal hit should land');
    const m = res.expected;
    expect(m.overkillDamage!).toBeGreaterThan(100);
    // Existing totalDamage breakdown / log semantics are unchanged (capped at remaining HP).
    expect(m.breakdown.reduce((sum, row) => sum + row.amount, 0)).toBe(m.totalDamage);
    expect(m.log.some((line) => line.includes('Paper Target') && line.includes('attacks'))).toBe(true);
  });

  it('sums raw and overkill damage across multiple waves', () => {
    const b = emptyBuild();
    b.party[0].creatureId = creature('Aegis Angel').id;
    const one = evaluateBuild(b, data, index, custom([[paperTarget('W1')]], { enemyLevel: 1, horizon: 1 }), 'raw-waves').expected;
    const multi = evaluateBuild(
      b, data, index,
      custom([[paperTarget('W1')], [paperTarget('W2')]], { enemyLevel: 1, horizon: 3 }),
      'raw-waves',
    ).expected;
    const hpEach = one.targetHp;
    expect(hpEach).toBeGreaterThan(0);
    expect(one.totalDamage).toBe(hpEach);
    expect(multi.wavesCleared).toBe(2);
    expect(multi.totalDamage).toBe(hpEach * 2);
    expect(multi.rawDamage).toBe(one.rawDamage! * 2);
    expect(multi.overkillDamage).toBe(multi.rawDamage! - multi.totalDamage);
    expect(multi.rawDamage).toBe(multi.totalDamage + multi.overkillDamage!);
  });

  it('sets dummy rawDamage equal to totalDamage with zero overkill even after HP floors', () => {
    const b = emptyBuild();
    b.party[0].creatureId = creature('Aegis Angel').id;
    const opts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 2, scenario: 'dummy', dummy: { hp: 10, defense: 0 },
    };
    const res = evaluateBuild(b, data, index, opts, 'raw-dummy');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const m = res[mode];
      expect(m.totalDamage).toBeGreaterThan(10);
      expect(m.rawDamage).toBe(m.totalDamage);
      expect(m.overkillDamage).toBe(0);
    }
  });

  it('keeps rawDamage ordered best >= expected >= worst on clear builds', () => {
    const b = emptyBuild();
    b.party[0].creatureId = creature('Aegis Angel').id;
    b.party[0].artifact.typeId = 'boots';
    b.party[0].artifact.tier = 50;
    b.party[0].artifact.extraUpgrade = true;
    b.party[0].artifact.spellSlotId = spellIdByName('Fireball');
    b.party[0].gems = b.party[0].gems.map((g, i) => (
      i === 0 ? { ...makeEmptyGem(), spellId: spellIdByName('Fireball'), tier: 10 } : g
    ));
    const opts = custom([[
      { creatureId: creature('Fallen Carnage').id, isBoss: true, level: 100, label: 'Dummy Boss' },
    ]], { level: 100, horizon: 1, enemyLevel: 100 });
    const q = evaluateQuick(b, data, index, opts, 'raw-bounds');
    expect(q.best.rawDamage!).toBeGreaterThanOrEqual(q.expected.rawDamage!);
    expect(q.expected.rawDamage!).toBeGreaterThanOrEqual(q.worst.rawDamage!);
    for (const m of [q.best, q.expected, q.worst]) {
      expect(m.rawDamage).toBe(m.totalDamage + m.overkillDamage!);
    }
  });
});
