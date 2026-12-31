/**
 * Named/irregular effect rules keyed by stable source ids.
 *
 * Generic pattern parsing handles the bulk of the corpus; this table pins
 * high-value irregular traits, spells, perks and relic rank passives to
 * hand-curated structured IR fragments so their semantics are not lost to
 * syntax ambiguity. Fragments are merged into clause order by the parser.
 */

import type {
  CoverageTier,
  EffectAction,
  EffectCondition,
  EffectDuration,
  ScalingExpr,
  TargetSelector,
} from './ir';
import type { TriggerId } from './triggerRegistry';
import type { StatusId } from './statusRegistry';
import type { EffectSourceInfo } from './parsers/shared';

export interface NamedRuleContext {
  source: EffectSourceInfo;
  clauseText: string;
  normText: string;
  rank?: number;
  maxRank?: number;
}

export interface NamedClauseFragment {
  trigger?: TriggerId;
  conditions?: EffectCondition[];
  chance?: number;
  target?: TargetSelector;
  actions: EffectAction[];
  duration?: EffectDuration;
  stacks?: number;
  scaling?: ScalingExpr;
  tier?: CoverageTier;
  assumptionIds?: string[];
  unmodeledReason?: string;
  tags?: string[];
  note?: string;
  meta?: Record<string, unknown>;
  /** If false, generic parsing still runs and adds actions on top of this fragment. */
  replace?: boolean;
}

export interface NamedClauseRule {
  index?: number;
  match?: RegExp | string;
  build: (ctx: NamedRuleContext) => NamedClauseFragment | null;
}

export interface NamedEffectRule {
  sourceId: string;
  clauses: NamedClauseRule[];
}

const A = {
  status: (status: StatusId, extra: Partial<Extract<EffectAction, { type: 'applyStatus' }>> = {}): EffectAction => ({
    type: 'applyStatus',
    status,
    turns: 'default',
    ...extra,
  }),
  damage: (
    damageKind: 'attack' | 'spell' | 'indirect',
    amount: Extract<EffectAction, { type: 'dealDamage' }>['amount'],
    extra: Partial<Extract<EffectAction, { type: 'dealDamage' }>> = {},
  ): EffectAction => ({ type: 'dealDamage', damageKind, amount, ...extra }),
  rule: (
    rule: Extract<EffectAction, { type: 'modifyRule' }>['rule'],
    value: number,
    extra: Partial<Extract<EffectAction, { type: 'modifyRule' }>> = {},
  ): EffectAction => ({ type: 'modifyRule', rule, mode: 'percent', value, ...extra }),
  modDodge: (value: number, extra: Partial<Extract<EffectAction, { type: 'modifyDodge' }>> = {}): EffectAction => ({
    type: 'modifyDodge',
    mode: 'flat',
    value,
    ...extra,
  }),
  modCrit: (value: number, extra: Partial<Extract<EffectAction, { type: 'modifyCrit' }>> = {}): EffectAction => ({
    type: 'modifyCrit',
    stat: 'chance',
    mode: 'flat',
    value,
    ...extra,
  }),
  avoid: (chance: number, extra: Partial<Extract<EffectAction, { type: 'avoidDamage' }>> = {}): EffectAction => ({
    type: 'avoidDamage',
    kind: 'any',
    mode: 'chance',
    chance,
    ...extra,
  }),
  stats: (operation: Extract<EffectAction, { type: 'modifyStats' }>['operation'], stats: Array<'health' | 'attack' | 'intelligence' | 'defense' | 'speed'> | undefined, amount: number, extra: Partial<Extract<EffectAction, { type: 'modifyStats' }>> = {}): EffectAction => ({
    type: 'modifyStats',
    operation,
    stats,
    amount,
    mode: 'percent',
    ...extra,
  }),
  attack: (extra: Partial<Extract<EffectAction, { type: 'attack' }>> = {}): EffectAction => ({
    type: 'attack',
    mode: 'normal',
    hits: 1,
    multiplier: 1,
    ...extra,
  }),
  extraAttack: (count: number, extra: Partial<Extract<EffectAction, { type: 'extraAttack' }>> = {}): EffectAction => ({
    type: 'extraAttack',
    count,
    ...extra,
  }),
  extraCast: (count: number, extra: Partial<Extract<EffectAction, { type: 'extraCast' }>> = {}): EffectAction => ({
    type: 'extraCast',
    count,
    ...extra,
  }),
  cast: (extra: Partial<Extract<EffectAction, { type: 'castSpell' }>> = {}): EffectAction => ({
    type: 'castSpell',
    automatic: true,
    ...extra,
  }),
  kill: (extra: Partial<Extract<EffectAction, { type: 'kill' }>> = {}): EffectAction => ({ type: 'kill', ...extra }),
  resurrect: (extra: Partial<Extract<EffectAction, { type: 'resurrect' }>> = {}): EffectAction => ({ type: 'resurrect', hpPct: 0.5, ...extra }),
  grantTrait: (extra: Partial<Extract<EffectAction, { type: 'grantTrait' }>> = {}): EffectAction => ({ type: 'grantTrait', ...extra }),
  heal: (amount: Extract<EffectAction, { type: 'heal' }>['amount'], extra: Partial<Extract<EffectAction, { type: 'heal' }>> = {}): EffectAction => ({ type: 'heal', amount, ...extra }),
  barrier: (amount: Extract<EffectAction, { type: 'grantBarrier' }>['amount'], extra: Partial<Extract<EffectAction, { type: 'grantBarrier' }>> = {}): EffectAction => ({ type: 'grantBarrier', amount, ...extra }),
  move: (to: Extract<EffectAction, { type: 'moveTimeline' }>['to'], extra: Partial<Extract<EffectAction, { type: 'moveTimeline' }>> = {}): EffectAction => ({ type: 'moveTimeline', to, ...extra }),
  randomStatus: (pool: Extract<EffectAction, { type: 'applyRandomStatus' }>['pool'], count = 1, extra: Partial<Extract<EffectAction, { type: 'applyRandomStatus' }>> = {}): EffectAction => ({ type: 'applyRandomStatus', pool, count, ...extra }),
  removeStatus: (mode: Extract<EffectAction, { type: 'removeStatus' }>['mode'], extra: Partial<Extract<EffectAction, { type: 'removeStatus' }>> = {}): EffectAction => ({ type: 'removeStatus', mode, ...extra }),
  copyBuff: (mode: Extract<EffectAction, { type: 'copyBuff' }>['mode'], extra: Partial<Extract<EffectAction, { type: 'copyBuff' }>> = {}): EffectAction => ({ type: 'copyBuff', mode, ...extra }),
};

const targetAllEnemies: TargetSelector = { kind: 'allEnemies' };
const targetAllAllies: TargetSelector = { kind: 'allAllies' };
const targetSelf: TargetSelector = { kind: 'self' };
const targetSpell: TargetSelector = { kind: 'spellTarget' };
const targetRandomEnemy: TargetSelector = { kind: 'randomEnemy' };
const targetPrimary: TargetSelector = { kind: 'primaryTarget' };
const targetAttacker: TargetSelector = { kind: 'attacker' };

const rules: NamedEffectRule[] = [
  // -------------------------------------------------------------------------
  // Burning package (legacy engine specials, now explicit IR fragments)
  // -------------------------------------------------------------------------
  {
    sourceId: 'trait:ashes-to-ashes',
    clauses: [
      {
        match: /afflicts the target with Burning/i,
        build: () => ({
          trigger: 'after_attack',
          target: targetPrimary,
          actions: [A.status('burning')],
          tags: ['burning', 'status', 'attack'],
        }),
      },
      {
        match: /already has Burning/i,
        build: () => ({
          trigger: 'after_attack',
          conditions: [{ type: 'targetHasStatus', status: 'burning' }],
          target: targetAllEnemies,
          actions: [A.status('burning')],
          tags: ['burning', 'status', 'attack', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:smolder',
    clauses: [
      {
        build: () => ({
          trigger: 'after_attack',
          conditions: [{ type: 'targetHasStatus', status: 'burning' }],
          target: targetPrimary,
          actions: [
            A.damage(
              'indirect',
              { scaling: 'custom', value: 4, from: 'target', formula: '4 turns of the target Burning debuff' },
              { statusSource: 'burning', tags: ['burning', 'dot'], note: 'Burning debuff tick damage repeated for 4 turns' },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          note: 'Burning turn-damage interaction represented as custom scaling on IR damage action',
          tags: ['burning', 'damage', 'dot'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:living-flame',
    clauses: [
      {
        build: () => ({
          trigger: 'after_status_tick',
          target: { kind: 'allEnemies' },
          actions: [
            A.damage(
              'indirect',
              { scaling: 'damageDealt', value: 0.3, from: 'triggerSubject', formula: '30% of triggering Burning damage' },
              { statusSource: 'burning', tags: ['burning', 'aoe'], note: '"all other enemies" includes targets other than the Burning victim' },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['burning', 'damage', 'aoe'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:infinite-inferno',
    clauses: [
      {
        match: /Burning debuff lasts forever/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusDuration', 999, { mode: 'set', status: 'burning', scope: 'enemies', note: 'Burning lasts forever' })],
          tier: 'approx',
          assumptionIds: ['parser.unstated_magnitude'],
          tags: ['burning', 'status', 'duration'],
        }),
      },
      {
        match: /In Flames/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'hasTrait', traitName: 'In Flames', source: 'ally' }],
          target: targetAllAllies,
          actions: [A.rule('statusDuration', 999, { mode: 'set', status: 'burning', scope: 'allies', note: 'Burning lasts forever while In Flames present' })],
          tier: 'approx',
          assumptionIds: ['parser.unstated_magnitude'],
          tags: ['burning', 'status', 'duration', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:stoke',
    clauses: [
      {
        build: () => ({
          trigger: 'after_defend',
          meta: { alternateTriggers: ['after_provoke'] },
          target: targetAllEnemies,
          actions: [A.rule('statusPotency', 0.65, { status: 'burning', scope: 'enemies', note: 'each enemy Burning potency +65%' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          note: 'Defend or Provoke alternate trigger recorded in meta.alternateTriggers',
          tags: ['burning', 'status', 'defend', 'provoke'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:in-flames',
    clauses: [
      {
        match: /recover health from Burning/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [
            A.rule('other', 1, {
              mode: 'flag',
              flag: true,
              status: 'burning',
              scope: 'allies',
              limitCategory: 'burning-heals',
              note: 'Burning heals your creatures instead of damaging them',
            }),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['burning', 'healing', 'status'],
        }),
      },
      {
        match: /start each battle with Burning/i,
        build: () => ({
          trigger: 'battle_start',
          target: targetAllAllies,
          actions: [A.status('burning', { turns: 'permanent' })],
          tags: ['burning', 'status', 'battle-start'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:snuff',
    clauses: [
      {
        build: () => ({
          trigger: 'after_status_expired',
          meta: { alternateTriggers: ['after_status_removed'] },
          target: targetPrimary,
          actions: [
            A.damage(
              'indirect',
              { scaling: 'custom', value: 5, from: 'target', formula: '5 turns of the target Burning debuff' },
              { statusSource: 'burning', tags: ['burning', 'dot'] },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          note: 'Burning expiry/removal damage modeled with custom status-tick scaling',
          tags: ['burning', 'damage', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:master-of-efreets',
    clauses: [
      {
        build: () => ({
          trigger: 'after_status_applied',
          conditions: [
            { type: 'custom', description: 'your creatures afflict an enemy with Burning', params: { status: 'burning' } },
            { type: 'perStack', per: 'Efreet fighting on your side', min: 0 },
          ],
          target: targetAllEnemies,
          actions: [A.rule('statusPotency', 0.5, { status: 'burning', scope: 'enemies', note: 'Burning potency +50% per allied Efreet' })],
          scaling: { per: 'creature', amount: 0.5, basis: 'count', filter: { race: 'Efreet' }, formula: '+50% Burning potency per allied Efreet' },
          tags: ['burning', 'status', 'race'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:book-of-the-arsonist',
    clauses: [
      {
        match: /spells that apply the Burning/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'custom', description: 'spell applies Burning', params: { status: 'burning' } }],
          target: targetSelf,
          actions: [A.rule('spellDamage', 0.3, { status: 'burning', damageKind: 'spell', scope: 'self', limitCategory: 'burningSpell', note: 'spells applying Burning deal +30%' })],
          tags: ['burning', 'spell', 'damage'],
        }),
      },
      {
        match: /applied by this creature also deal 30%/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusPotency', 0.3, { status: 'burning', scope: 'enemies', note: 'Burning applied by this creature +30% potency/damage' })],
          tags: ['burning', 'status', 'damage'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:ceaseless-flame',
    clauses: [
      {
        build: () => ({
          trigger: 'after_status_tick',
          target: targetPrimary,
          actions: [
            A.damage(
              'indirect',
              { scaling: 'damageDealt', value: 1, from: 'triggerSubject', formula: 'repeat triggering Burning damage (50% chance, repeatable)' },
              { statusSource: 'burning', additional: true, chance: 0.5, tags: ['burning', 'dot', 'repeatable'], note: 'May repeat multiple times in a row' },
            ),
          ],
          meta: { repeatable: true },
          tags: ['burning', 'damage', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:inoculant',
    clauses: [
      {
        build: () => ({
          trigger: 'after_cast',
          target: targetAllEnemies,
          actions: (['burning', 'poisoned', 'bomb'] as StatusId[]).map((st) =>
            A.rule('statusPotency', 0.1, { status: st, scope: 'enemies', note: `${st} potency +10%` }),
          ),
          tags: ['burning', 'poisoned', 'bomb', 'status', 'cast'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:intensify',
    clauses: [
      {
        build: () => ({
          trigger: 'after_attack',
          target: targetPrimary,
          actions: (['poisoned', 'burning'] as StatusId[]).map((st) =>
            A.rule('statusPotency', 0.5, { status: st, scope: 'enemies', note: `target ${st} potency +50%` }),
          ),
          tags: ['burning', 'poisoned', 'status', 'attack'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:firedevil-s-will',
    clauses: [
      {
        match: /immune to Burning/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusImmunity', 1, { mode: 'flag', flag: true, status: 'burning', scope: 'allies' })],
          tags: ['burning', 'immunity', 'status'],
        }),
      },
      {
        match: /enemies take 50% more damage from this debuff/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('damageTaken', 0.5, { status: 'burning', scope: 'enemies', note: 'enemies take +50% damage from Burning' })],
          tags: ['burning', 'damage', 'damage-modifier'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:triple-suns',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: (['bleeding', 'poisoned', 'burning', 'bomb'] as StatusId[]).map((st) =>
            A.rule('damageTaken', -0.9, { status: st, scope: 'allies', note: `90% less damage from ${st}` }),
          ),
          tags: ['bleeding', 'poisoned', 'burning', 'bomb', 'damage-modifier'],
        }),
      },
    ],
  },
  // Perks (Burning package)
  {
    sourceId: 'perk:pyromancer:firestarter',
    clauses: [
      {
        build: () => ({
          trigger: 'battle_start',
          target: targetAllEnemies,
          actions: [A.status('burning', { turns: 'permanent' })],
          tags: ['burning', 'status', 'battle-start'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:living-flame',
    clauses: [
      {
        match: /always have Burning/i,
        build: () => ({
          trigger: 'battle_start',
          target: targetAllAllies,
          actions: [A.status('burning', { turns: 'permanent' })],
          tags: ['burning', 'status', 'battle-start'],
        }),
      },
      {
        match: /healed by it/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [
            A.rule('other', 1, {
              mode: 'flag',
              flag: true,
              status: 'burning',
              scope: 'allies',
              limitCategory: 'burning-heals',
              note: 'allies are healed by Burning instead of taking damage',
            }),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['burning', 'healing', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:hot-streak',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(0.5, 0.02 * rank);
          return {
            trigger: 'after_status_tick',
            conditions: [{ type: 'custom', description: 'ally damaged or healed by Burning', params: { status: 'burning' } }],
            target: targetAllEnemies,
            actions: [A.rule('statusPotency', pct, { status: 'burning', scope: 'allCreatures', note: `all Burning potency +${Math.round(pct * 100)}%` })],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            scaling: { per: 'rank', amount: 0.02, basis: 'rank', formula: `+2% per rank (rank ${rank}, max 50%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.02, maxPercent: 0.5, effectivePercent: pct }, maxBonus: '50% potency increase' },
            tags: ['burning', 'status', 'rank-scaling'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:burn-out',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(0.2, 0.01 * rank);
          return {
            trigger: 'after_damage_dealt',
            target: targetPrimary,
            actions: [
              A.damage(
                'indirect',
                { scaling: 'custom', value: pct, from: 'self', formula: `${Math.round(pct * 100)}% of Burning potency as additional damage` },
                { additional: true, statusSource: 'burning', tags: ['burning', 'additional-damage'] },
              ),
            ],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling', 'parser.partial_text'],
            scaling: { per: 'rank', amount: 0.01, basis: 'rank', formula: `+1% per rank (rank ${rank}, max 20%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.01, maxPercent: 0.2, effectivePercent: pct }, maxBonus: '20% of Burn potency' },
            tags: ['burning', 'damage', 'rank-scaling'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:immolation',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(1, 0.05 * rank);
          return {
            trigger: 'passive',
            conditions: [{ type: 'custom', description: 'spell interacts with Burning', params: { status: 'burning' } }],
            target: targetAllAllies,
            actions: [A.rule('spellPotency', pct, { status: 'burning', damageKind: 'spell', scope: 'allies', limitCategory: 'burningSpell', note: `Burning-interacting spells +${Math.round(pct * 100)}% potency` })],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            scaling: { per: 'rank', amount: 0.05, basis: 'rank', formula: `+5% per rank (rank ${rank}, max 100%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.05, maxPercent: 1, effectivePercent: pct }, maxBonus: '100% more potency' },
            tags: ['burning', 'spell', 'rank-scaling'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:kindle-the-flame',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'custom', description: 'spell interacts with Burning', params: { status: 'burning' } }],
          target: targetAllAllies,
          actions: [{ type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, note: 'Burning-interacting spells do not consume charges' }],
          tags: ['burning', 'spell', 'charges'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:pyromancer:conflagration',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(1, 0.05 * rank);
          return {
            trigger: 'after_status_tick',
            conditions: [{ type: 'custom', description: 'ally damaged or healed by Burning', params: { status: 'burning' } }],
            target: targetRandomEnemy,
            actions: [
              A.damage(
                'indirect',
                { scaling: 'damageDealt', value: pct, from: 'triggerSubject', formula: `${Math.round(pct * 100)}% of Burning damage/healing to a random enemy` },
                { statusSource: 'burning', tags: ['burning', 'damage'] },
              ),
            ],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            scaling: { per: 'rank', amount: 0.05, basis: 'rank', formula: `+5% per rank (rank ${rank}, max 100%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.05, maxPercent: 1, effectivePercent: pct }, maxBonus: '100% of the amount' },
            tags: ['burning', 'damage', 'rank-scaling', 'random'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:sorcerer:unity',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(0.2, 0.025 * rank);
          return {
            trigger: 'after_damage_dealt',
            target: targetAllAllies,
            actions: [A.rule('damageDealt', pct, { scope: 'allies', note: `+${Math.round(pct * 100)}% damage per consecutive adjacent ally` })],
            conditions: [{ type: 'perStack', per: 'consecutive adjacent ally on the timeline', min: 0 }],
            scaling: { per: 'ally', amount: pct, basis: 'count', formula: `+${Math.round(pct * 100)}% per adjacent ally` },
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            meta: { rank, rankScaling: { percentPerRank: 0.025, maxPercent: 0.2, effectivePercent: pct }, maxBonus: '20% damage per consecutive ally' },
            tags: ['damage-modifier', 'rank-scaling', 'adjacent'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:tribalist:hybridization',
    clauses: [
      {
        build: (ctx) => {
          const rank = ctx.rank ?? 1;
          const pct = Math.min(0.05, 0.01 * rank);
          return {
            trigger: 'passive',
            target: targetAllAllies,
            actions: [A.stats('add', ['attack', 'intelligence', 'defense', 'speed'], pct, { permanence: 'battle', note: `+${Math.round(pct * 100)}% stats per same-race ally` })],
            conditions: [{ type: 'perStack', per: 'same-race creature fighting on your side', min: 0 }],
            scaling: { per: 'ally', amount: pct, basis: 'count', formula: `+${Math.round(pct * 100)}% stats per same-race ally` },
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            meta: { rank, rankScaling: { percentPerRank: 0.01, maxPercent: 0.05, effectivePercent: pct }, maxBonus: '5% more stats' },
            tags: ['stats', 'rank-scaling', 'race'],
          };
        },
      },
    ],
  },
  // -------------------------------------------------------------------------
  // Confusion / dodge fixtures and irregular control effects
  // -------------------------------------------------------------------------
  {
    sourceId: 'trait:medierra-s-mockery',
    clauses: [
      {
        build: () => ({
          trigger: 'after_defend',
          meta: { alternateTriggers: ['after_provoke'] },
          target: targetAllAllies,
          actions: [
            { type: 'defend', chance: 0.5, targetOverride: targetAllAllies },
            { type: 'provoke', chance: 0.5, targetOverride: targetAllAllies },
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['defend', 'provoke', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:agility-aura',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.modDodge(0.4, { mode: 'flat', scope: 'allies', stacking: 'additive' })],
          tier: 'approx',
          assumptionIds: ['dodge.stacking'],
          tags: ['dodge', 'team-wide'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:poof',
    clauses: [
      {
        match: /always deals critical damage/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.modCrit(1, { mode: 'set', scope: 'self' }), A.modDodge(0.9, { independent: true, stacking: 'independent', scope: 'self' })],
          tier: 'approx',
          assumptionIds: ['dodge.stacking'],
          tags: ['crit', 'dodge'],
        }),
      },
      {
        match: /sent to the bottom of the Timeline/i,
        build: () => ({
          trigger: 'after_damage_taken',
          target: targetSelf,
          actions: [A.move('bottom', { ignoresBossImmunity: undefined })],
          tags: ['timeline'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:bob-and-weave',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          conditions: [{ type: 'perStack', per: 'buff the enemy has', min: 0 }],
          actions: [A.modDodge(0.25, { independent: true, stacking: 'independent', scope: 'allies' })],
          scaling: { per: 'buff', amount: 0.25, basis: 'count', formula: '+25% independent dodge per enemy buff' },
          tier: 'approx',
          assumptionIds: ['dodge.stacking'],
          tags: ['dodge', 'team-wide', 'scaling'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:drunken-brawler',
    clauses: [
      {
        build: () => ({
          trigger: 'after_dodged',
          target: targetPrimary,
          actions: [A.extraAttack(1, { kind: 'retaliate', multiplier: 0.4 })],
          tags: ['dodge', 'counter', 'attack'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:chase-down',
    clauses: [
      {
        match: /afflicts the target with Bleeding/i,
        build: () => ({
          trigger: 'after_attack',
          target: targetPrimary,
          actions: [A.status('bleeding')],
          tags: ['bleeding', 'status', 'attack'],
        }),
      },
      {
        match: /cannot dodge/i,
        build: () => ({
          trigger: 'after_attack',
          conditions: [{ type: 'targetHasStatus', status: 'bleeding' }],
          target: targetAllEnemies,
          actions: [A.modDodge(0, { mode: 'set', scope: 'enemies', note: 'attacks against enemies with Bleeding cannot be dodged' })],
          tags: ['bleeding', 'dodge', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:stasis',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [
            A.rule('attackDamage', 0.75, { scope: 'self', damageKind: 'attack', note: 'attacks deal 75% more damage' }),
            A.status('confused', { targetOverride: targetPrimary }),
          ],
          tags: ['confused', 'status', 'attack', 'damage-modifier'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:red-hot-kiss',
    clauses: [
      {
        build: () => ({
          trigger: 'turn_start',
          target: targetAllEnemies,
          actions: [A.status('burning', { chance: 0.5 }), A.status('confused', { chance: 0.5 })],
          tags: ['burning', 'confused', 'status', 'chance', 'turn-start'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:brain-bash',
    clauses: [
      {
        build: () => ({
          trigger: 'after_attack',
          target: targetPrimary,
          actions: [
            A.status('confused', { chance: 1, targetOverride: targetPrimary }),
            A.status('confused', { chance: 0.5, targetOverride: { kind: 'adjacentEnemies', of: 'target' } }),
          ],
          tags: ['confused', 'status', 'attack', 'adjacent'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:brain-zap',
    clauses: [
      {
        build: () => ({
          trigger: 'after_enemy_dodge',
          target: targetAllEnemies,
          actions: [A.status('confused')],
          tags: ['confused', 'status', 'dodge'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:big-brained',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusImmunity', 1, { mode: 'flag', flag: true, status: 'confused', scope: 'allies', note: 'immune to Confused' })],
          tags: ['confused', 'immunity', 'status', 'team-wide'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:oulala',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'targetHasStatus', status: 'confused' }],
          target: targetAllEnemies,
          actions: [A.rule('damageDealt', 1.5, { scope: 'enemies', damageKind: 'attack', note: 'Confused enemies deal 150% more damage to each other with attacks' })],
          tags: ['confused', 'damage-modifier', 'attack'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:skreee',
    clauses: [
      {
        build: () => ({
          trigger: 'turn_start',
          target: { kind: 'triggerSubject' },
          meta: { triggerScope: 'enemy' },
          actions: [A.status('confused', { chance: 0.2 })],
          tags: ['confused', 'status', 'chance', 'turn-start'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:siren-charms',
    clauses: [
      {
        build: () => ({
          trigger: 'battle_start',
          target: { kind: 'allEnemies', count: 3, select: 'random' },
          actions: [A.status('confused')],
          tags: ['confused', 'status', 'battle-start', 'random'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:master-of-cockatrices',
    clauses: [
      {
        match: /enemies always have Confused/i,
        build: () => ({
          trigger: 'battle_start',
          conditions: [{ type: 'allRace', race: 'Cockatrices' }],
          target: targetAllEnemies,
          actions: [A.status('confused', { turns: 'permanent' })],
          tags: ['confused', 'status', 'team-wide'],
        }),
      },
      {
        match: /innate traits have a 25% chance/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'allRace', race: 'Cockatrices' }],
          target: targetAllAllies,
          actions: [A.rule('actionChance', 0.25, { scope: 'allies', triggerFilter: ['innate'], note: 'innate traits have a 25% chance to activate even if damaged between turns' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['trait', 'chance', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:soup-ffleyed',
    clauses: [
      {
        match: /always has Proficient/i,
        build: () => ({
          trigger: 'battle_start',
          target: targetSelf,
          actions: [A.status('proficient', { turns: 'permanent' })],
          tags: ['proficient', 'status', 'battle-start'],
        }),
      },
      {
        match: /afflicted with Confused/i,
        build: () => ({
          trigger: 'after_attacked',
          conditions: [{ type: 'isRace', race: 'Eggxotic', source: 'ally' }],
          target: targetAttacker,
          actions: [A.status('confused')],
          tags: ['confused', 'status', 'attacked'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:master-of-cockatrices-extra',
    clauses: [],
  },
  // Spells
  {
    sourceId: 'spell:confusion',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [A.status('confused', { chance: 0.5 })],
          tags: ['confused', 'status', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:delirium',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetSpell,
          actions: [
            A.status('confused'),
            A.status('blind'),
            A.status('berserk'),
            A.status('savage'),
          ],
          tags: ['confused', 'blind', 'berserk', 'savage', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:inferno',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [
            A.rule('statusDuration', 1, { mode: 'flat', status: 'burning', scope: 'enemies', note: 'Burning duration +1 turn' }),
            A.rule('statusPotency', 1, { status: 'burning', scope: 'enemies', note: 'Burning potency +100%' }),
          ],
          tags: ['burning', 'status', 'duration', 'potency'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:devastation',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [
            A.rule('statusDuration', 3, { mode: 'flat', status: 'burning', scope: 'enemies' }),
            A.rule('statusDuration', 3, { mode: 'flat', status: 'poisoned', scope: 'enemies' }),
            A.rule('statusPotency', 0.5, { status: 'burning', scope: 'enemies' }),
            A.rule('statusPotency', 0.5, { status: 'poisoned', scope: 'enemies' }),
          ],
          tags: ['burning', 'poisoned', 'status', 'duration', 'potency'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:blastwave',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.0, from: 'actor', formula: 'Small all-enemy spell damage' }, {
              conditions: [{ type: 'targetHasStatus', status: 'burning', negate: true }],
              tags: ['spell', 'small'],
            }),
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.4, from: 'actor', formula: 'Massive all-enemy spell damage' }, {
              conditions: [{ type: 'targetHasStatus', status: 'burning' }],
              tags: ['spell', 'massive'],
            }),
          ],
          tags: ['burning', 'spell', 'damage', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:infernal-pillars',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetSpell,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.0, from: 'actor', formula: 'Small spell damage' }, {
              conditions: [{ type: 'targetHasStatus', status: 'burning', negate: true }],
              tags: ['spell', 'small'],
            }),
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.4, from: 'actor', formula: 'Massive spell damage' }, {
              conditions: [{ type: 'targetHasStatus', status: 'burning' }],
              tags: ['spell', 'massive'],
            }),
          ],
          tags: ['burning', 'spell', 'damage', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:raze',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [
            A.damage(
              'indirect',
              { scaling: 'custom', value: 2, from: 'target', formula: '2 turns of the target Burning debuff' },
              { statusSource: 'burning', tags: ['burning', 'dot'], note: 'Deals 2 turns of Burning to all enemies' },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['burning', 'damage', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:conflagration',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetSpell,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.0, from: 'actor', formula: 'Small spell damage' }, { tags: ['spell', 'small'] }),
            A.damage(
              'indirect',
              { scaling: 'custom', value: 0.35, from: 'target', formula: "35% of the target's remaining Burning debuff damage to all enemies" },
              { statusSource: 'burning', targetOverride: targetAllEnemies, tags: ['burning', 'dot', 'aoe'] },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['burning', 'spell', 'damage', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:chain-lightning',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetSpell,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.3, from: 'actor', formula: 'Large spell damage' }, { tags: ['spell', 'large'] }),
            A.damage(
              'spell',
              { scaling: 'stat', stat: 'intelligence', value: 1.3 * 0.85, from: 'actor', formula: 'Large spell damage with -15% per bounce' },
              { targetOverride: targetAllAllies, tags: ['spell', 'bounce'], note: 'bounces to each of target allies at random, -15% per bounce' },
            ),
          ],
          meta: { bounce: { reductionPct: 0.15, target: "target's allies" } },
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['spell', 'damage', 'chain'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:fireball',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetSpell,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.2, from: 'actor', formula: 'Moderate spell damage' }, { tags: ['spell', 'moderate'] }),
            A.status('burning'),
          ],
          tags: ['burning', 'spell', 'damage', 'status'],
        }),
      },
    ],
  },
  {
    sourceId: 'spell:firestorm',
    clauses: [
      {
        build: () => ({
          trigger: 'activated',
          target: targetAllEnemies,
          actions: [
            A.damage('spell', { scaling: 'stat', stat: 'intelligence', value: 1.2, from: 'actor', formula: 'Moderate all-enemy spell damage' }, { tags: ['spell', 'moderate'] }),
            A.status('burning'),
          ],
          tags: ['burning', 'spell', 'damage', 'status'],
        }),
      },
    ],
  },
  // -------------------------------------------------------------------------
  // Confusion perks
  // -------------------------------------------------------------------------
  {
    sourceId: 'perk:trickster:bafflement',
    clauses: [
      {
        build: (ctx) => {
          const rank = Math.max(1, ctx.rank ?? 1);
          const count = Math.min(6, rank);
          return {
            trigger: 'battle_start',
            target: { kind: 'allEnemies', count, select: 'random' },
            actions: [A.status('confused')],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            scaling: { per: 'rank', amount: 1, basis: 'rank', formula: `1 enemy per rank (rank ${rank}, max 6 enemies)` },
            meta: { rank, rankScaling: { countPerRank: 1, maxCount: 6, effectiveCount: count }, maxBonus: 'All six enemies' },
            tags: ['confused', 'status', 'battle-start', 'rank-scaling', 'random'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:witch-doctor:mass-hysteria',
    clauses: [
      {
        build: () => ({
          trigger: 'after_damage_dealt',
          conditions: [{ type: 'custom', description: 'an enemy takes damage from an ally', params: { side: 'ally' } }],
          target: targetPrimary,
          actions: [A.status('blind'), A.status('confused')],
          tags: ['blind', 'confused', 'status', 'ally', 'damage'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:witch-doctor:hex',
    clauses: [
      {
        build: (ctx) => {
          const rank = Math.max(1, ctx.rank ?? 1);
          const chance = Math.min(0.5, 0.05 * rank);
          return {
            trigger: 'after_stat_gain',
            conditions: [{ type: 'targetHasStatus', status: 'confused' }],
            target: targetAllEnemies,
            chance,
            actions: [
              A.rule('statGain', -1, {
                mode: 'set',
                value: -1,
                scope: 'enemies',
                note: 'instead of increasing allies\' stats, lowers them',
              }),
            ],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling', 'parser.partial_text'],
            scaling: { per: 'rank', amount: 0.05, basis: 'rank', formula: `5% chance per rank (rank ${rank}, max 50%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.05, maxPercent: 0.5, effectivePercent: chance }, maxBonus: '50% chance' },
            tags: ['confused', 'status', 'chance', 'rank-scaling', 'stats'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:witch-doctor:mumbo-jumbo',
    clauses: [
      {
        build: (ctx) => {
          const rank = Math.max(1, ctx.rank ?? 1);
          const chance = Math.min(0.5, 0.05 * rank);
          return {
            trigger: 'after_buff_gained',
            conditions: [{ type: 'targetHasStatus', status: 'confused' }],
            target: targetAllEnemies,
            chance,
            actions: [A.randomStatus('debuff', 1, { exclude: ['inverted', 'mania'], note: 'afflicts allies with a debuff instead of a buff' })],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling', 'parser.partial_text'],
            scaling: { per: 'rank', amount: 0.05, basis: 'rank', formula: `5% chance per rank (rank ${rank}, max 50%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.05, maxPercent: 0.5, effectivePercent: chance }, maxBonus: '50% chance' },
            tags: ['confused', 'status', 'chance', 'rank-scaling', 'random'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:sorcerer:perplex',
    clauses: [
      {
        build: (ctx) => {
          const rank = Math.max(1, ctx.rank ?? 1);
          const chance = Math.min(0.25, 0.01 * rank);
          return {
            trigger: 'after_damage_dealt',
            target: targetPrimary,
            actions: [A.status('confused', { chance })],
            tier: 'approx',
            assumptionIds: ['parser.rank_scaling'],
            scaling: { per: 'rank', amount: 0.01, basis: 'rank', formula: `1% chance per rank (rank ${rank}, max 25%)` },
            meta: { rank, rankScaling: { percentPerRank: 0.01, maxPercent: 0.25, effectivePercent: chance }, maxBonus: '25% chance' },
            tags: ['confused', 'status', 'chance', 'rank-scaling'],
          };
        },
      },
    ],
  },
  {
    sourceId: 'perk:mime:mock',
    clauses: [
      {
        build: () => ({
          trigger: 'after_cast',
          meta: { triggerScope: 'enemy' },
          target: { kind: 'triggerSubject' },
          actions: [A.status('confused', { chance: 0.25 })],
          tags: ['confused', 'status', 'chance', 'cast'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:monk:celerity',
    clauses: [
      {
        build: () => ({
          trigger: 'after_dodged',
          target: targetPrimary,
          actions: [A.attack({ mode: 'additional', hits: 1, multiplier: 1 })],
          tags: ['dodge', 'attack'],
        }),
      },
    ],
  },
  // -------------------------------------------------------------------------
  // Relic rank passives (Prime & Ventus, Starwrath)
  // -------------------------------------------------------------------------
  {
    sourceId: 'relic:prime-ventus',
    clauses: [
      {
        match: /gains Agile/i,
        build: () => ({
          trigger: 'battle_start',
          target: targetSelf,
          actions: [A.status('agile')],
          tags: ['agile', 'battle-start', 'status'],
        }),
      },
      {
        match: /independent 25% chance to Dodge/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.modDodge(0.25, { independent: true, stacking: 'independent', scope: 'self' })],
          tier: 'approx',
          assumptionIds: ['dodge.stacking'],
          tags: ['dodge'],
        }),
      },
      {
        match: /attacks (?:a random enemy|the enemy) twice for 50% normal damage/i,
        build: (ctx) => ({
          trigger: /At the start of its bearer's turn/i.test(ctx.normText) ? 'turn_start' : 'after_dodged',
          meta: /After the bearer Dodges/i.test(ctx.normText) ? { alternateTriggers: ['after_critical'] } : undefined,
          target: /random enemy/i.test(ctx.normText) ? targetRandomEnemy : targetPrimary,
          actions: [A.attack({ mode: 'normal', hits: 2, multiplier: 0.5 })],
          tier: /After the bearer Dodges/i.test(ctx.normText) ? 'approx' : 'exact',
          assumptionIds: /After the bearer Dodges/i.test(ctx.normText) ? ['parser.partial_text'] : undefined,
          note: /After the bearer Dodges/i.test(ctx.normText) ? 'Dodge or critical delay alternate triggers recorded in meta.alternateTriggers' : undefined,
          tags: ['attack', 'relic', ...(/Dodges|critical/i.test(ctx.normText) ? ['dodge', 'crit'] : ['turn-start'])],
        }),
      },
      {
        match: /Agile buff activates twice/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('statusChance', 2, { mode: 'multiplier', status: 'agile', scope: 'self', note: 'Agile activates twice' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['agile', 'status'],
        }),
      },
      {
        match: /gains Savage/i,
        build: () => ({
          trigger: 'battle_start',
          target: targetSelf,
          actions: [A.status('savage')],
          tags: ['savage', 'battle-start', 'status'],
        }),
      },
      {
        match: /independent 25% chance to deal critical damage/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.modCrit(0.25, { independent: true, scope: 'self' })],
          tier: 'approx',
          assumptionIds: ['crit.damage_stacking'],
          tags: ['crit'],
        }),
      },
      {
        match: /cannot move the bearer to the bottom of the Timeline/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', 1, { mode: 'flag', flag: true, scope: 'self', limitCategory: 'timeline-bottom-immune', note: 'cannot be moved to the bottom of the Timeline' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['timeline', 'immunity'],
        }),
      },
      {
        match: /Savage buff activates twice/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('statusChance', 2, { mode: 'multiplier', status: 'savage', scope: 'self', note: 'Savage activates twice' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['savage', 'status'],
        }),
      },
      {
        match: /3% more damage for each time/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('damageDealt', 0.03, { scope: 'self', note: '+3% damage per attack or cast by bearer this battle' })],
          conditions: [{ type: 'perStack', per: 'time bearer attacked or cast a spell this battle', min: 0 }],
          scaling: { per: 'custom', amount: 0.03, basis: 'count', formula: '+3% damage per attack/cast this battle' },
          tags: ['damage-modifier', 'scaling', 'relic'],
        }),
      },
    ],
  },
  {
    sourceId: 'relic:starwrath',
    clauses: [
      {
        match: /afflicts a random enemy with Confused/i,
        build: () => ({
          trigger: 'after_defend',
          target: targetRandomEnemy,
          actions: [A.status('confused')],
          tags: ['confused', 'status', 'defend'],
        }),
      },
      {
        match: /While the bearer is defending, it cannot lose stats/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'isDefending', source: 'self' }],
          target: targetSelf,
          actions: [A.rule('statLoss', 0, { mode: 'set', scope: 'self', note: 'cannot lose stats while defending' })],
          tags: ['stats', 'defend', 'conditional'],
        }),
      },
      {
        match: /would gain stats, it has a 50% chance to lose stats instead/i,
        build: () => ({
          trigger: 'after_stat_gain',
          conditions: [{ type: 'targetHasStatus', status: 'confused' }],
          chance: 0.5,
          target: targetAllEnemies,
          actions: [A.rule('statGain', -1, { mode: 'multiplier', scope: 'enemies', note: 'loses stats instead of gaining them' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['confused', 'stats', 'chance', 'conditional'],
        }),
      },
      {
        match: /attacks a random enemy with Confused/i,
        build: () => ({
          trigger: 'turn_end',
          target: { kind: 'statusFiltered', statuses: ['confused'], statusMode: 'any', side: 'enemy', count: 1, select: 'random' },
          actions: [A.attack({ mode: 'normal', hits: 1, multiplier: 1 })],
          tags: ['confused', 'attack', 'turn-end'],
        }),
      },
      {
        match: /Enemies' Confused debuffs have an independent 20% chance to activate/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', 0.2, { mode: 'flat', status: 'confused', scope: 'enemies', stacking: 'independent', note: 'Confused has independent 20% chance to activate' })],
          tags: ['confused', 'status', 'chance'],
        }),
      },
      {
        match: /While the bearer is defending, enemies' Confused debuffs have a 50% greater chance/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'isDefending', source: 'self' }],
          target: targetAllEnemies,
          actions: [A.rule('statusChance', 0.5, { status: 'confused', scope: 'enemies', note: 'Confused +50% activation chance while defending' })],
          tags: ['confused', 'status', 'chance', 'defend', 'conditional'],
        }),
      },
      {
        match: /would be healed, it has a 50% chance to take damage instead/i,
        build: () => ({
          trigger: 'after_heal',
          conditions: [{ type: 'targetHasStatus', status: 'confused' }],
          chance: 0.5,
          target: targetPrimary,
          actions: [
            A.damage(
              'indirect',
              { scaling: 'custom', value: 1, from: 'target', formula: 'damage equal to attempted heal' },
              { tags: ['healing'], note: 'takes damage instead of being healed' },
            ),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['confused', 'healing', 'damage', 'chance'],
        }),
      },
      {
        match: /attacks an enemy with Confused, the enemy attacks itself/i,
        build: () => ({
          trigger: 'after_attack_damage',
          conditions: [{ type: 'targetHasStatus', status: 'confused' }],
          target: targetPrimary,
          actions: [A.attack({ mode: 'normal', hits: 1, multiplier: 1, note: 'the Confused enemy attacks itself' })],
          meta: { targetActsAsSelf: true },
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['confused', 'attack'],
        }),
      },
      {
        match: /While the bearer is defending, it has a 10% chance to avoid damage/i,
        build: () => ({
          trigger: 'passive',
          conditions: [{ type: 'isDefending', source: 'self' }],
          target: targetSelf,
          actions: [A.avoid(0.1)],
          tags: ['avoidance', 'defend', 'chance', 'conditional'],
        }),
      },
      {
        match: /10% chance to attack and cast spells as if they have Confused/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.status('confused', { chance: 0.1, note: 'enemies act as if Confused even without the debuff' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['confused', 'chance', 'conditional'],
        }),
      },
    ],
  },
  // -------------------------------------------------------------------------
  // Accuracy pass 3: status activation/persistence, action limits, crit scoping
  // -------------------------------------------------------------------------
  {
    sourceId: 'trait:memoriae',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusChance', 0.75, { mode: 'flat', status: 'invisible', scope: 'allies', limitCategory: 'status-persist', note: '75% chance to maintain Invisible after attacking/acting' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['invisible', 'status', 'chance', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:dream-touch',
    clauses: [
      {
        match: /after this creature attacks/i,
        build: () => ({
          trigger: 'after_attack',
          target: targetPrimary,
          actions: [A.status('sleeping')],
          tags: ['sleeping', 'status', 'attack'],
        }),
      },
      {
        match: /never wake up/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusChance', -1, { mode: 'flat', status: 'sleeping', scope: 'enemies', limitCategory: 'statusThaw', note: 'your creatures attacks never wake Sleeping enemies' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['sleeping', 'status', 'modifier'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:vivid-nightmares',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 0.2, { mode: 'flat', scope: 'enemies', limitCategory: 'wake-damage-pct', note: 'after an enemy wakes from Sleeping, it takes 20% max Health damage' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['sleeping', 'damage', 'wake'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:not-quite-a-dud',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', 0.5, { mode: 'flat', status: 'bomb', scope: 'enemies', limitCategory: 'status-persist', note: '50% chance Bomb is not removed when it detonates' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['bomb', 'status', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:master-of-toxdwellers',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', 0.5, { mode: 'flat', status: 'bomb', scope: 'enemies', stacking: 'independent', limitCategory: 'bomb-extra-detonation-toxdwellers', note: 'independent 50% chance per Toxdweller for an additional Bomb detonation' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['bomb', 'status', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:deathwalker-s-destruction',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 0.5, { mode: 'flat', scope: 'enemies', limitCategory: 'bomb-repeat-chance', note: '50% chance to repeat Bomb detonation damage (repeatable)' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['bomb', 'damage', 'repeat'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:languid-limbs',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 1, { mode: 'flag', flag: true, scope: 'enemies', limitCategory: 'cap-attacks-once', note: 'enemies can only attack once at a time (single hit/attack action cap; attack-again edge cases approximate)' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['attack', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:wretchedness',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [
            A.modCrit(0.5, { scope: 'allies', stacking: 'additive' }),
            A.rule('dodgeChance', 0, { mode: 'set', scope: 'enemies', note: 'attacks against Vulnerable enemies cannot be dodged' }),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['crit', 'dodge', 'vulnerable', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:big-wings',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [
            A.modCrit(1, { mode: 'set', scope: 'self' }),
            A.rule('dodgeChance', 0, { mode: 'set', scope: 'enemies', note: 'enemies cannot dodge its attacks' }),
          ],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['crit', 'dodge', 'conditional'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:unassigned:escamotage',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [
            A.rule('statusChance', 0.8, { mode: 'flat', status: 'arcane', scope: 'allies', limitCategory: 'status-persist', note: '80% chance Arcane persists when it would be removed' }),
            A.rule('statusChance', 0.8, { mode: 'flat', status: 'shelled', scope: 'allies', limitCategory: 'status-persist', note: '80% chance Shelled persists when it would be removed' }),
          ],
          tags: ['arcane', 'shelled', 'status', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:warden:unending-boon',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 0.5, { mode: 'flat', scope: 'allies', limitCategory: 'status-persist-all-buffs', note: '50% chance a buff that would be forcefully removed persists' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['buff', 'status', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:dreamshade:late-confessions',
    clauses: [
      {
        build: (ctx) => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', Math.min(0.5, 0.05 * Math.max(1, ctx.rank ?? 1)), { mode: 'flat', status: 'inverted', scope: 'enemies', limitCategory: 'inverted-potency-keep', note: '5% chance per rank (max 50%) Inverted potency is not decreased when it activates' })],
          tier: 'approx',
          assumptionIds: ['parser.rank_scaling'],
          tags: ['inverted', 'status', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:dreamshade:lucid-dreams',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 0.5, { mode: 'flat', scope: 'enemies', limitCategory: 'inverted-loss-mult', note: 'Inverted loses 50% less potency when it activates' })],
          tags: ['inverted', 'status', 'modifier'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:engineer:dimensional-stability',
    clauses: [
      {
        build: (ctx) => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', Math.min(2, Math.max(1, ctx.rank ?? 1)), { mode: 'flat', scope: 'enemies', limitCategory: 'bomb-extra-detonations', note: 'enemies Bomb debuffs detonate 1 additional time per rank (max 2)' })],
          tier: 'approx',
          assumptionIds: ['parser.rank_scaling'],
          tags: ['bomb', 'status', 'rank'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:yeti-tier-1',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', -0.05, { mode: 'flat', status: 'frozen', scope: 'enemies', limitCategory: 'statusThaw', note: 'Frozen enemies have 5% lower base chance to thaw' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['frozen', 'status', 'thaw'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:yeti-tier-2',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('statusChance', -0.1, { mode: 'flat', status: 'frozen', scope: 'enemies', limitCategory: 'statusThaw', note: 'Frozen enemies have 10% lower chance to thaw each turn' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['frozen', 'status', 'thaw'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:yeti-tier-3',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 0.5, { mode: 'flat', scope: 'enemies', limitCategory: 'frozen-skip-double', note: '50% chance Frozen enemies do not gain an increased thaw chance at end of turn' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['frozen', 'status', 'thaw'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:reaper-tier-3',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.modCrit(0.1, { mode: 'set', stat: 'minChance', scope: 'allies' })],
          tags: ['crit', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:grimoire-tier-1',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 0.05, { mode: 'flat', scope: 'allies', limitCategory: 'arcane-charge-chance', note: 'Arcane buffs have a 5% chance to grant the Spell Gem an extra charge when they activate' })],
          tags: ['arcane', 'charges', 'chance'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:grimoire-tier-2',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusChance', 0.1, { mode: 'flat', status: 'arcane', scope: 'allies', limitCategory: 'status-persist', note: 'Arcane buffs have a 10% chance to not be removed after casting a spell' })],
          tags: ['arcane', 'status', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'card-tier:shade-tier-2',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('statusChance', 0.1, { mode: 'flat', status: 'invisible', scope: 'allies', limitCategory: 'status-persist', note: 'Invisible buffs have a 10% chance to not be removed after attacking or casting spells' })],
          tags: ['invisible', 'status', 'persist'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:rough-recovery',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 1, { mode: 'flat', scope: 'enemies', limitCategory: 'cap-healing-received-per-turn', note: 'enemies can only heal each other 1 time per turn' })],
          tags: ['healing', 'limit', 'enemy'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:meaningless-mind',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 1, { mode: 'flat', scope: 'enemies', limitCategory: 'cap-stat-gains-per-turn', note: 'enemies can only gain each stat 1 time per turn' })],
          tags: ['stats', 'limit', 'enemy'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:faulty-fortune',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllEnemies,
          actions: [A.rule('other', 1, { mode: 'flat', scope: 'enemies', limitCategory: 'cap-buffs-per-turn', note: 'enemies can only gain 1 buff per turn' })],
          tags: ['buff', 'limit', 'enemy'],
        }),
      },
    ],
  },
  {
    sourceId: 'trait:vext-s-boldness',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 0.5, { mode: 'percent', scope: 'allies', limitCategory: 'stat-gain-threshold-pct', note: "increases your creatures' maximum stat limit before diminishing returns by 50%" })],
          tags: ['stats', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:bloodmage:hemostasis',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 1, { mode: 'flat', scope: 'allies', limitCategory: 'cap-damage-taken-per-turn', note: 'your creatures can take damage a maximum of 1 time during their turn' })],
          tags: ['limit', 'defense'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:windrunner:further-beyond',
    clauses: [
      {
        build: (ctx) => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 0.1 * Math.max(1, ctx.rank ?? 1), { mode: 'percent', scope: 'allies', limitCategory: 'stat-gain-threshold-pct', note: 'increases maximum stat limit before diminishing returns by 10% per rank (max 100%)' })],
          tags: ['stats', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:unassigned:taste-for-treasure',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 1, { mode: 'flag', flag: true, scope: 'allies', limitCategory: 'gem-capacity-handled', note: 'Guardian +5 Spell Gem slots handled by shared gem capacity' })],
          tags: ['gem', 'capacity'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:pariah:introversion',
    clauses: [
      {
        match: /only use 3 creatures/i,
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', 3, { mode: 'flat', scope: 'self', limitCategory: 'party-size-limit', note: 'you can only use 3 creatures at a time (planning limit; simulator still evaluates listed party)' })],
          tier: 'approx',
          assumptionIds: ['parser.partial_text'],
          tags: ['party', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:royal:highborn',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', 3, { mode: 'flat', scope: 'self', limitCategory: 'anointment-capacity', note: 'can equip 3 additional Anointments (5 after ascending others)' })],
          tags: ['anointment', 'capacity'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:royal:master-of-all',
    clauses: [
      {
        build: () => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', 10, { mode: 'flat', scope: 'self', limitCategory: 'anointment-capacity', note: 'can equip 10 additional Anointments' })],
          tags: ['anointment', 'capacity'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:druid:companion',
    clauses: [
      {
        build: (ctx) => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', Math.max(1, ctx.rank ?? 1), { mode: 'flat', scope: 'self', limitCategory: 'party-size-limit', note: 'can have 1 additional creature per rank in your group (Druid perk accounting)' })],
          tier: 'approx',
          assumptionIds: ['parser.rank_scaling'],
          tags: ['party', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:fanatic:army-of-gods',
    clauses: [
      {
        build: (ctx) => ({
          trigger: 'passive',
          target: targetSelf,
          actions: [A.rule('other', Math.max(1, ctx.rank ?? 1), { mode: 'flat', scope: 'self', limitCategory: 'party-size-limit', note: 'can have 1 additional Avatar creature per rank (max 2)' })],
          tier: 'approx',
          assumptionIds: ['parser.rank_scaling'],
          tags: ['party', 'limit'],
        }),
      },
    ],
  },
  {
    sourceId: 'perk:toxicologist:diagnosis',
    clauses: [
      {
        match: /always have Poisoned/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.status('poisoned', { turns: 'permanent', targetOverride: targetAllAllies })],
          tags: ['poisoned', 'status'],
        }),
      },
      {
        match: /maximum of 50% of their Current health/i,
        build: () => ({
          trigger: 'passive',
          target: targetAllAllies,
          actions: [A.rule('other', 0.5, { mode: 'flat', scope: 'allies', limitCategory: 'poisoned-damage-cap-pct', note: 'your creatures can take at most 50% of current Health as Poisoned damage' })],
          tags: ['poisoned', 'status', 'limit'],
        }),
      },
    ],
  },
];

const RULE_BY_ID: Record<string, NamedEffectRule> = Object.fromEntries(rules.map((r) => [r.sourceId, r]));

export function findNamedEffectRule(sourceId: string): NamedEffectRule | undefined {
  return RULE_BY_ID[sourceId];
}

export function matchNamedClause(
  sourceId: string,
  ctx: NamedRuleContext,
  clauseIndex: number,
): { fragment: NamedClauseFragment; rule: NamedEffectRule } | null {
  const rule = RULE_BY_ID[sourceId];
  if (!rule) return null;
  for (const clauseRule of rule.clauses) {
    if (clauseRule.index !== undefined && clauseRule.index !== clauseIndex) continue;
    if (clauseRule.match !== undefined) {
      if (typeof clauseRule.match === 'string') {
        if (!ctx.clauseText.toLowerCase().includes(clauseRule.match.toLowerCase()) && !ctx.normText.toLowerCase().includes(clauseRule.match.toLowerCase())) continue;
      } else if (!clauseRule.match.test(ctx.clauseText) && !clauseRule.match.test(ctx.normText)) {
        continue;
      }
    }
    const fragment = clauseRule.build(ctx);
    if (fragment) return { fragment, rule };
  }
  return null;
}

export const NAMED_EFFECT_RULES = rules;
export const NAMED_EFFECT_RULE_IDS = rules.map((r) => r.sourceId);
