import { describe, expect, it } from 'vitest';
import {
  roleTagsForModel, roleTagsForSpell, roleTagsForTrait, roleTagsForText, rolesBySource,
  ROLE_IDS, ROLE_LABELS, ROLE_GROUPS, roleLabel,
} from './roles';
import { FIXTURE, spellId, testEnv, traitId } from './testFixtures';
import type { EffectIR } from '../sim/ir';

describe('Advisor role vocabulary and provenance', () => {
  it('exposes a role label and a group for every role', () => {
    for (const role of ROLE_IDS) {
      expect(ROLE_LABELS[role], role).toBeTruthy();
      expect(roleLabel(role), role).toBe(ROLE_LABELS[role]);
      expect(ROLE_GROUPS.some((g) => g.roles.includes(role)), role).toBe(true);
    }
  });

  it('derives spell roles with exact/approx IR provenance', () => {
    const { data, index } = testEnv();
    const fireball = data.spells.find((s) => s.id === spellId('Fireball'))!;
    const facts = roleTagsForSpell(fireball);
    expect(facts.roleList).toEqual(expect.arrayContaining(['damage', 'spell-damage', 'debuff']));
    expect(facts.roles.damage).toContain('ir-exact');
    expect(facts.coverage.tier).toBe('exact');
    expect(facts.coverage.exact).toBeGreaterThan(0);

    const aegis = data.spells.find((s) => s.id === spellId('Divine Aegis'))!;
    const aegisFacts = roleTagsForSpell(aegis);
    expect(aegisFacts.roleList).toEqual(expect.arrayContaining(['barrier']));
    expect(aegisFacts.coverage.tier).toBe('approx');
    expect(
      aegisFacts.roles.barrier?.includes('ir-approx') || aegisFacts.roles.barrier?.includes('data-tag'),
      'approx barrier is not labeled exact',
    ).toBe(true);
    expect(aegisFacts.roles.barrier?.includes('ir-exact')).toBeFalsy();
    void index;
  });

  it('records data-tag provenance for curated trait tags', () => {
    const { data } = testEnv();
    const fleshRot = data.traits.find((t) => t.id === traitId('Flesh Rot'))!;
    const facts = roleTagsForTrait(fleshRot);
    expect(facts.roleList).toContain('debuff');
    expect(facts.roles.debuff ?? []).toContain('data-tag');
    expect(facts.dependencies?.some((d) => d.kind === 'status')).toBe(true);

    const hand = data.traits.find((t) => t.id === traitId('Hand of Light'))!;
    const handFacts = roleTagsForTrait(hand);
    expect(handFacts.roleList).toEqual(expect.arrayContaining(['damage', 'attack-damage', 'avoid']));
    expect(rolesBySource(handFacts, 'data-tag').length + rolesBySource(handFacts, 'ir-exact').length).toBeGreaterThan(0);
  });

  it('distinguishes ir-exact and ir-approx clauses in a single synthetic IR', () => {
    const ir: EffectIR = {
      sourceKind: 'spell',
      sourceId: 'test:mixed',
      name: 'Mixed',
      clauses: [
        {
          id: 'c0',
          text: 'Deal a moderate amount of damage to the target.',
          trigger: 'activated',
          conditions: [],
          target: { kind: 'primaryTarget' },
          actions: [{ type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'stat', stat: 'intelligence', value: 1 } }],
          tier: 'exact',
          assumptionIds: [],
          tags: [],
        },
        {
          id: 'c1',
          text: 'The target recovers a moderate amount of health.',
          trigger: 'activated',
          conditions: [],
          target: { kind: 'primaryTarget' },
          actions: [{ type: 'heal', amount: { scaling: 'flat', value: 25 } }],
          tier: 'approx',
          assumptionIds: ['parser.unstated_magnitude'],
          tags: [],
        },
      ],
      tags: [],
    };
    const facts = roleTagsForModel({ ir }, { text: 'Deal damage. Heal target.' });
    expect(facts.roles.damage).toContain('ir-exact');
    expect(facts.roles.heal).toContain('ir-approx');
    expect(facts.roles.heal).not.toContain('ir-exact');
    expect(facts.coverage.exact).toBe(1);
    expect(facts.coverage.approx).toBe(1);
    expect(facts.coverage.tier).toBe('approx');
  });

  it('never counts doNothing utility as strength and marks it utility', () => {
    const ir: EffectIR = {
      sourceKind: 'trait',
      sourceId: 'test:noop',
      name: 'Noop',
      clauses: [
        {
          id: 'c0',
          text: 'Does nothing.',
          trigger: 'passive',
          conditions: [],
          target: { kind: 'self' },
          actions: [{ type: 'doNothing', reason: 'utility/no-op', utility: 'flavor' }],
          tier: 'exact',
          assumptionIds: [],
          tags: [],
        },
      ],
      tags: [],
    };
    const facts = roleTagsForModel({ ir }, {
      text: 'Does nothing.',
      tags: { verbs: ['deal_damage'], triggers: ['passive'] },
    });
    expect(facts.utility).toBe(true);
    expect(facts.utilityReasons.length).toBeGreaterThan(0);
    expect(facts.roleList).toEqual([]);
    expect(facts.coverage.tier).toBe('unmodeled');
    expect(facts.coverage.unmodeled).toBe(1);
    expect(facts.coverage.exact).toBe(0);
  });

  it('labels text fallback as heuristic provenance, not modeled', () => {
    const facts = roleTagsForModel({}, { text: 'This creature deals damage and heals allies whenever it attacks.' });
    expect(facts.roleList).toEqual(expect.arrayContaining(['damage', 'heal']));
    for (const role of facts.roleList) {
      expect(facts.roles[role]).toContain('text-fallback');
    }
    expect(facts.coverage.total).toBe(0);
    expect(facts.coverage.tier).toBe('unmodeled');
    // Direct text helper keeps fallback provenance.
    const direct = roleTagsForText('Custom', 'Deals damage to the target.');
    expect(direct.roleList).toContain('damage');
    expect(direct.roles.damage).toContain('text-fallback');
  });

  it('classifies status interactions and dependencies for common text', () => {
    const facts = roleTagsForModel({}, {
      text: 'Your creatures deal damage. If all allies are Efreets, enemies are Frozen.',
      tags: {
        triggers: ['passive'],
        verbs: ['deal_damage', 'apply_status'],
        targets: ['enemies'],
        statusInteractions: ['Frozen|inflicts'],
        conditions: ['team_composition'],
      },
    });
    expect(facts.roleList).toEqual(expect.arrayContaining(['damage', 'debuff', 'control', 'hard-control']));
    expect(facts.roles['hard-control']).toContain('data-tag');
    expect(facts.dependencies.some((d) => d.kind === 'race' && /Efreet/i.test(d.value ?? ''))).toBe(true);
  });

  it('does not double count duplicates and uses FIXTURE spell ids consistently', () => {
    expect(FIXTURE.healing).toBe('spell:healing');
    const { data } = testEnv();
    const spirit = data.spells.find((s) => s.id === spellId('Healing'))!;
    const facts = roleTagsForSpell(spirit);
    expect(facts.roleList).toContain('heal');
    expect(facts.roles.heal).toEqual(expect.arrayContaining(['ir-approx']));
    expect(facts.coverage.tier).toBe('approx');
  });
});
