// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppData, Spell } from '../types';
import { spellFacts, SPELL_CONCEPTS, type SpellFacts } from './effectTaxonomy';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let spells: Spell[];
const factsByName = (name: string): SpellFacts => {
  const spell = spells.find((s) => s.name === name);
  if (!spell) throw new Error(`Missing spell ${name}`);
  return spellFacts(spell);
};

beforeAll(() => {
  spells = readShard<AppData['spells']>('spells');
});

describe('spell taxonomy facts', () => {
  it('memoizes facts for every spell', () => {
    expect(spells).toHaveLength(747);
    for (const spell of spells) {
      const a = spellFacts(spell);
      expect(spellFacts(spell)).toBe(a);
      expect(a.id).toBe(spell.id);
      expect(a.name).toBe(spell.name);
      expect(a.coverage.total).toBeGreaterThan(0);
    }
  });

  it('does not treat Barrier absorption spells as damage', () => {
    const barrierAbsorb = ['Corpse Shield', 'Divine Aegis', 'Holy Armor', 'Holy Bulwark', 'Mental Barrier'];
    for (const name of barrierAbsorb) {
      const f = factsByName(name);
      expect(f.concepts.damage, name).toBe(false);
      expect(f.concepts.barrier, name).toBe(true);
      expect(f.damageTierKey, name).toBeNull();
      expect(f.concepts.buff, name).toBe(true);
    }
    // Barrier grants/costs are still recognized via tags when the parser has no grant action.
    const bloodShield = factsByName('Blood Shield');
    expect(bloodShield.concepts.damage).toBe(true);
    expect(bloodShield.concepts.barrier).toBe(true);
    expect(bloodShield.provenance.barrier).toContain('tag');
    // Windcutter ignores Barrier buffs; it is damage, not a Barrier spell.
    expect(factsByName('Windcutter').concepts.barrier).toBe(false);
    expect(factsByName('Windcutter').concepts.damage).toBe(true);
  });

  it('recognizes special-scaling damage spells as damage/special', () => {
    const fixtures = ['Mutilate', 'Clawing Shadows', 'Unbound Combustion', 'Volatile Strike', 'Holy Fire', 'Fracture'];
    for (const name of fixtures) {
      const f = factsByName(name);
      expect(f.concepts.damage, name).toBe(true);
      expect(f.specialScaling, name).toBe(true);
      expect(f.concepts['special-scaling'], name).toBe(true);
      expect(f.concepts.special, name).toBe(true);
    }
    expect(factsByName('Mutilate').damageTierKey).toBe('special');
    expect(factsByName('Clawing Shadows').damageTierKey).toBe('moderate');
    expect(factsByName('Unbound Combustion').damageTierKey).toBe('small');
    expect(factsByName('Holy Fire').damageTierKey).toBe('special');
    // Ordinary damage spells are not marked special scaling.
    expect(factsByName('Fireball').specialScaling).toBe(false);
    expect(factsByName('Fireball').damageTierKey).toBe('moderate');
    expect(factsByName('Chain Lightning').specialScaling).toBe(false);
  });

  it('distinguishes AoE, single-target and chain damage', () => {
    const fireball = factsByName('Fireball');
    expect(fireball.concepts.damage).toBe(true);
    expect(fireball.concepts.aoe).toBe(false);
    expect(fireball.concepts['single-target']).toBe(true);
    expect(fireball.targeting.singleEnemy).toBe(true);
    expect(fireball.targeting.allEnemies).toBe(false);

    const blastwave = factsByName('Blastwave');
    expect(blastwave.concepts.damage).toBe(true);
    expect(blastwave.concepts.aoe).toBe(true);
    expect(blastwave.targeting.allEnemies).toBe(true);
    expect(blastwave.concepts['single-target']).toBe(false);

    const chain = factsByName('Chain Lightning');
    expect(chain.concepts.damage).toBe(true);
    expect(chain.concepts.chain).toBe(true);
    expect(chain.concepts.aoe).toBe(false);
    expect(chain.targeting.allAllies).toBe(false);
  });

  it('separates ally heals from harmful heals', () => {
    const healing = factsByName('Healing');
    expect(healing.concepts['ally-heal']).toBe(true);
    expect(healing.concepts['harmful-heal']).toBe(false);
    expect(healing.roles).toContain('heal');

    const illFate = factsByName('Ill Fate');
    expect(illFate.concepts['harmful-heal']).toBe(true);
    expect(illFate.concepts['ally-heal']).toBe(false);
    expect(illFate.targeting.allEnemies).toBe(true);

    expect(factsByName('Party in the Back').concepts['harmful-heal']).toBe(true);
    expect(factsByName('Earthen Embrace').concepts['ally-heal']).toBe(true);
    expect(factsByName('Earthen Embrace').concepts.barrier).toBe(true);
  });

  it('classifies status-based concepts and tag-only status gaps', () => {
    const fireball = factsByName('Fireball');
    expect(fireball.concepts.damage).toBe(true);
    expect(fireball.concepts.debuff).toBe(true);
    expect(fireball.provenance.debuff).toContain('ir');

    // Boulder Crush has no IR applyStatus actions; taxonomy includes all 4 tagged statuses.
    const boulder = factsByName('Boulder Crush');
    expect(boulder.concepts.damage).toBe(true);
    expect(boulder.concepts.debuff).toBe(true);
    expect(boulder.concepts.control).toBe(true);
    expect(boulder.concepts['hard-control']).toBe(true);
    expect(boulder.provenance.debuff).toContain('tag');
    expect(boulder.statusesApplied.map((s) => s.status).sort()).toEqual(['bleeding', 'confused', 'vulnerable', 'weak']);
    expect(boulder.statusesApplied.every((s) => s.sources.includes('tag'))).toBe(true);

    // Tag-only grants (Savage, Invisible) are buffs with tag provenance.
    const chaosMastery = factsByName('Chaos Mastery');
    expect(chaosMastery.concepts.buff).toBe(true);
    expect(chaosMastery.provenance.buff).toContain('tag');
    expect(chaosMastery.statusesApplied.some((s) => s.status === 'savage' && s.sources.includes('tag'))).toBe(true);

    const ef5 = factsByName('EF5 Twister');
    expect(ef5.statusesApplied.map((s) => s.status).sort()).toEqual(['scorned', 'silenced', 'snared']);
    expect(ef5.concepts['hard-control']).toBe(true);

    const cloak = factsByName('Living Cloak');
    expect(cloak.concepts.buff).toBe(true);
    expect(cloak.provenance.buff).toContain('tag');

    // Generic control / barrier / arcane / charge concepts.
    expect(factsByName('Divine Aegis').concepts.barrier).toBe(true);
    expect(factsByName('Recharge').concepts.charges).toBe(true);
    expect(factsByName('Energize').concepts.charges).toBe(true);
  });

  it('handles cleanse, dispel, resurrect, kill, timeline, minions, extra actions and buff copy/steal', () => {
    const savingGrace = factsByName('Saving Grace');
    expect(savingGrace.concepts.cleanse).toBe(true);
    expect(savingGrace.concepts.dispel).toBe(false);
    expect(savingGrace.concepts.damage).toBe(false);
    expect(savingGrace.concepts.buff).toBe(true);

    const corruption = factsByName('Absolute Corruption');
    expect(corruption.concepts.dispel).toBe(true);
    expect(corruption.concepts.cleanse).toBe(false);

    expect(factsByName('Resurrection').concepts.resurrect).toBe(true);
    expect(factsByName('Euthanasia').concepts.kill).toBe(true);
    expect(factsByName('Timely Demise').concepts.timeline).toBe(false);
    expect(factsByName('Avalanche').concepts.timeline).toBe(true);
    expect(factsByName('Avalanche').concepts.damage).toBe(true);

    const summon = factsByName('Ritual of Summoning');
    expect(summon.concepts.minions).toBe(true);

    expect(factsByName('Ancient Prayer').concepts['copy-buff']).toBe(true);
    expect(factsByName('Charity').concepts['copy-buff']).toBe(true);
    expect(factsByName('Arbitration').concepts['steal-buff']).toBe(true);
    expect(factsByName('Dark Ritual').concepts['steal-buff']).toBe(true);
    // Epidemic copies debuffs and Spreading Plague moves debuffs; neither steals buffs.
    expect(factsByName('Epidemic').concepts['copy-buff']).toBe(false);
    expect(factsByName('Spreading Plague').concepts['steal-buff']).toBe(false);
  });

  it('includes all stat_change tag-only spells via the tag union', () => {
    let tagOnly = 0;
    for (const spell of spells) {
      const f = spellFacts(spell);
      const hasStats = f.concepts['stat-buff'] || f.concepts['stat-debuff'] || f.concepts['stat-steal'];
      if (!hasStats) continue;
      expect(f.roles).toContain('stats');
      const hasIrProvenance = ['stat-buff', 'stat-debuff', 'stat-steal'].some((c) => f.provenance[c as keyof typeof f.provenance]?.includes('ir'));
      if (!hasIrProvenance && (spell.tags?.verbs ?? []).includes('stat_change')) {
        tagOnly += 1;
        const evidences = [
          ...(f.provenance['stat-buff'] ?? []),
          ...(f.provenance['stat-debuff'] ?? []),
          ...(f.provenance['stat-steal'] ?? []),
        ];
        expect(evidences, spell.name).toContain('tag');
      }
    }
    expect(tagOnly).toBe(30);

    const chrysalis = factsByName('Chrysalis');
    expect(chrysalis.concepts['stat-buff']).toBe(true);
    expect(chrysalis.provenance['stat-buff']).toContain('tag');
    expect(chrysalis.roles).toEqual(expect.arrayContaining(['stats', 'timeline']));

    const muster = factsByName('Muster');
    expect(muster.concepts.buff).toBe(true);
    expect(muster.concepts['stat-buff']).toBe(true);
    expect(muster.provenance['stat-buff']).toContain('tag');

    const treasonous = factsByName('Treasonous Mind');
    expect(treasonous.concepts['stat-steal']).toBe(true);
    expect(treasonous.provenance['stat-steal']).toContain('tag');

    // Stats role count matches the curated stat_change verb population.
    const statsRoleCount = spells.filter((s) => spellFacts(s).roles.includes('stats')).length;
    expect(statsRoleCount).toBe(139);
  });

  it('flags cannotCastManually and auto-cast-only spells', () => {
    for (const name of ['Saving Grace', 'Sacrifice to the Light', 'Blitz Howl', 'Lycanthropy']) {
      const f = factsByName(name);
      expect(f.cannotCastManually, name).toBe(true);
      expect(f.autoCastOnly, name).toBe(true);
      expect(f.concepts['cannot-cast-manually'], name).toBe(true);
      expect(f.concepts['auto-cast-only'], name).toBe(true);
    }
    expect(factsByName('Fireball').autoCastOnly).toBe(false);
    expect(factsByName('Fireball').cannotCastManually).toBe(false);
  });

  it('classifies ultimate/special kinds and special spell kinds', () => {
    const heatBeam = factsByName('Heat Beam');
    expect(heatBeam.kind).toBe('Ultimate');
    expect(heatBeam.ultimate).toBe(true);
    expect(heatBeam.concepts.ultimate).toBe(true);
    expect(heatBeam.concepts.special).toBe(true);
    expect(heatBeam.damageTierKey).toBe('devastating');

    const livingArmor = factsByName('Living Armor');
    expect(livingArmor.kind).toBe('Arsenal');
    expect(livingArmor.ultimate).toBe(false);
    expect(livingArmor.concepts.special).toBe(true);
    expect(livingArmor.concepts.barrier).toBe(true);

    const booze = factsByName('Amber Ale');
    expect(booze.kind).toBe('Booze');
    expect(booze.concepts.special).toBe(true);

    const ultimateCount = spells.filter((s) => spellFacts(s).concepts.ultimate).length;
    expect(ultimateCount).toBe(31);
  });

  it('computes charges bands, coverage, counts and source kinds', () => {
    expect(factsByName('Holy Armor').chargesBand).toBe('low'); // 5
    expect(factsByName('Fireball').chargesBand).toBe('mid'); // 8
    expect(factsByName('Divine Aegis').chargesBand).toBe('high'); // 15

    expect(factsByName('Fireball').coverage.tier).toBe('exact');
    expect(factsByName('Divine Aegis').coverage.tier).toBe('approx');
    expect(factsByName('Lycanthropy').coverage.hasUnmodeled).toBe(true);

    expect(factsByName('Fireball').sourceKinds).toContain('godShop');
    expect(factsByName('Absolute Corruption').sourceKinds).toContain('godShop');
    const inscriptionSpell = spells.find((s) => (s.acquisition ?? []).some((c) => c.kind === 'inscription'));
    expect(inscriptionSpell).toBeTruthy();
    expect(spellFacts(inscriptionSpell!).sourceKinds).toContain('inscription');
    expect(factsByName('Healing').sourceKinds.length).toBeGreaterThan(0);

    const counts: Record<string, number> = {};
    for (const spell of spells) {
      const f = spellFacts(spell);
      for (const c of SPELL_CONCEPTS) if (f.concepts[c]) counts[c] = (counts[c] ?? 0) + 1;
    }
    expect(counts.damage).toBe(339);
    expect(counts.barrier).toBe(20);
    expect(counts.resurrect).toBe(22);
    expect(counts.minions).toBe(41);
    expect(counts.timeline).toBe(26);
    expect(counts.charges).toBe(14);
    expect(counts['stat-steal']).toBe(3);
    expect(counts['extra-attack']).toBe(28);

    const newCount = spells.filter((s) => spellFacts(s).isNew2_0).length;
    expect(newCount).toBe(spells.filter((s) => s.isNew2_0).length);
  });

  it('derives targeting flags for all enemies/all allies/self/random/dead ally', () => {
    expect(factsByName('Blastwave').targeting.allEnemies).toBe(true);
    expect(factsByName('Holy Bulwark').targeting.allAllies).toBe(true);
    expect(factsByName('Divine Aegis').targeting.self).toBe(true);
    expect(factsByName('Euthanasia').targeting.randomEnemy).toBe(true);
    expect(factsByName('Resurrection').targeting.deadAlly).toBe(true);
    expect(factsByName('Healing').targeting.self).toBe(false);
  });
});
