/**
 * Effect-source compilation for derivation: turns parser models (with optional
 * `model.ir`) into coverage entries, runtime trigger bindings, static rule
 * modifiers, always-have statuses and initial minions, while tolerating legacy
 * model fields when IR is absent.
 */

import {
  summarizeEffectIR,
  type ClauseCoverage,
  type EffectAction,
  type EffectClause,
  type EffectCondition,
  type EffectCoverage,
  type EffectIR,
  type EffectSourceKind,
  type ModifyCritAction,
  type ModifyDodgeAction,
  type ModifyRuleAction,
  type TargetSelector,
} from './ir';
import {
  applyIRRuleMod,
  cloneRuleMods,
  createRuleMods,
  createScopeRuleSet,
  getModelIRs,
  mergeRuleModsInto,
  modelPrefersIR,
  type RuleMods,
  type ScopeRuleSet,
} from './rules';
import type { SimStatus } from './effects';
import { statusesFromList } from './effects';
import {
  normalizeStatusId,
  type StatusId,
} from './statusRegistry';
import { resolveMinion } from './minions';
import type { DamageKind, StatKey } from './types';

export interface IrBindingRuntime {
  ir: EffectIR;
  clause: EffectClause;
  sourceName: string;
  sourceKind: EffectSourceKind;
  sourceId: string;
  /** True when the effect belongs to the whole side ("your creatures"/allies). */
  teamWide: boolean;
  doesNotStack?: boolean;
  /** For relic ranks / cards: extra label context. */
  slotLabel?: string;
  /** Gem index when this binding came from a socketed Spell Gem property. */
  gemIndex?: number;
}

export interface AlwaysStatusSpec {
  status: StatusId;
  /** Relative to the effect owner (for legacy side arrays this is the side). */
  scope: 'self' | 'allies' | 'enemies';
  sourceName: string;
  permanent?: boolean;
  potency?: number;
  turns?: number | 'permanent';
}

export interface ModelCompileResult {
  preferIR: boolean;
  coverage: EffectCoverage | null;
  bindings: IrBindingRuntime[];
  rules: RuleMods;
  /** Static rules whose IR scope targets allies/enemies/all creatures instead of only the owner. */
  scopedRules: ScopeRuleSet;
  alwaysStatuses: AlwaysStatusSpec[];
  statusImmunity: StatusId[];
  statusResistant: StatusId[];
  initialMinions: { name: string; stacks: number }[];
  namedFlags: Record<string, boolean>;
  /** Legacy-field contributions derived from IR passive clauses (used when preferIR). */
  legacyFromIR: {
    statPct: Partial<Record<StatKey, number>>;
    statFlat: Partial<Record<StatKey, number>>;
    dealtPct: { attack: number; spell: number; indirect: number };
    takenLess: number[];
    extraAttacks: number;
    barrierPct: number;
    spellPotencyPct: number;
  };
  /** Passive clauses with runtime actions not fully represented by static legacy mapping. */
  runtimeBindings: IrBindingRuntime[];
}

const STAT_KEYS_LIST: StatKey[] = ['health', 'attack', 'intelligence', 'defense', 'speed'];

function isStatKey(v: unknown): v is StatKey {
  return typeof v === 'string' && (STAT_KEYS_LIST as string[]).includes(v);
}

function statTargets(selector: TargetSelector | undefined, defaultSelf: boolean): ('self' | 'allies' | 'enemies')[] {
  if (!selector) return [defaultSelf ? 'self' : 'allies'];
  switch (selector.kind) {
    case 'self':
    case 'sourceOwner':
      return ['self'];
    case 'allAllies':
    case 'adjacentAllies':
    case 'randomAlly':
    case 'deadAlly':
    case 'sameRace':
    case 'sameClass':
    case 'sameFamily':
    case 'lowestStat':
    case 'highestStat':
      if ('side' in selector && selector.side === 'enemy') return ['enemies'];
      return ['allies'];
    case 'allEnemies':
    case 'adjacentEnemies':
    case 'randomEnemy':
    case 'primaryTarget':
    case 'spellTarget':
    case 'deadEnemy':
    case 'attacker':
      return ['enemies'];
    case 'triggerSubject':
    case 'minion':
    case 'specific':
      return ['allies'];
    default:
      return [defaultSelf ? 'self' : 'allies'];
  }
}

function actionIsStaticRule(action: EffectAction): action is ModifyRuleAction | ModifyDodgeAction | ModifyCritAction {
  return action.type === 'modifyRule' || action.type === 'modifyDodge' || action.type === 'modifyCrit';
}

/** Rule keys routed into side-scoped bags when the IR action carries an allies/enemies/allCreatures scope. */
const SCOPED_STATIC_RULE_KEYS: ReadonlySet<string> = new Set([
  'statusDuration', 'statusPotency', 'statusChance', 'statusImmunity',
  'damageDealt', 'attackDamage', 'spellDamage', 'indirectDamage', 'damageTaken',
  'spellPotency', 'spellIgnoreDefense', 'healingDone', 'healingReceived',
  'extraAttackChance', 'extraActionChance', 'extraCastChance', 'actionChance',
  'critDamage',
]);

/** Named custom limitCategory rules routed to side-scoped bags (e.g. Languid Limbs, bomb modifiers). */
const SCOPED_CUSTOM_CATEGORIES: ReadonlySet<string> = new Set([
  'cap-attacks-once', 'arcane-charge-chance', 'bomb-extra-detonations',
  'bomb-extra-detonation-toxdwellers', 'bomb-extra-detonation', 'bomb-repeat-chance',
  'inverted-loss-mult', 'status-persist', 'status-persist-all-buffs', 'wake-damage-pct',
  'frozen-skip-double',
  'cap-healing-received-per-turn', 'cap-stat-gains-per-turn', 'cap-buffs-per-turn',
  'cap-damage-taken-per-turn', 'stat-gain-threshold-pct', 'poisoned-damage-cap-pct',
  'party-size-limit', 'anointment-capacity', 'gem-capacity-handled',
]);

/** Actions whose rule handlers already weight by action.chance internally. */
const SELF_WEIGHTING_RULES: ReadonlySet<string> = new Set([
  'statusChance', 'actionChance', 'extraAttackChance', 'extraActionChance', 'extraCastChance',
]);

/** Convert a probabilistic static rule ("25% chance to double healing") into its expected value. */
function expectedStaticRuleAction(action: ModifyRuleAction): ModifyRuleAction {
  const chance = action.chance;
  if (chance == null || chance >= 1 || !(chance > 0)) return action;
  if (SELF_WEIGHTING_RULES.has(action.rule)) return action;
  const mode = action.mode ?? 'flat';
  const value = action.value;
  if (value == null || mode === 'set' || mode === 'flag') return action;
  if (mode === 'percent') return { ...action, value: value * chance };
  if (mode === 'multiplier') return { ...action, mode: 'percent', value: (value - 1) * chance };
  if (mode === 'flat') return { ...action, value: value * chance };
  return action;
}

function actionIsStaticStat(action: EffectAction): action is Extract<EffectAction, { type: 'modifyStats' }> {
  return action.type === 'modifyStats';
}

/** True when the parser model's legacy fields already represent an overlapping modifier. */
function legacyCoversRule(model: unknown, action: ModifyRuleAction | ModifyDodgeAction | ModifyCritAction): boolean {
  if (!model || typeof model !== 'object') return false;
  const m = model as Record<string, unknown>;
  const legacy = m as {
    dealtPct?: { attack?: number; spell?: number; indirect?: number };
    takenLessPct?: number;
    indirectTakenLessPct?: number;
    statusTakenLess?: Record<string, number>;
    spellPotencyPct?: number;
    statPct?: Record<string, number>;
    attackAppliesStatuses?: string[];
    startAlliesStatuses?: string[];
    startEnemyStatuses?: string[];
    burningImmuneAllies?: boolean;
    enemyBurningTakenMorePct?: number;
    inFlamesHeal?: boolean;
    infiniteInferno?: boolean;
    smolder?: boolean;
    ashesToAshes?: boolean;
    pyre?: boolean;
    stoke?: boolean;
    snuffTurns?: number;
    burningPotencyPerEfreet?: number;
    burningPotencyOnCastPct?: number;
    burningPotencyOnAttackPct?: number;
    burningDealtPct?: number;
    spellBurningDealtPct?: number;
    burningSecondTickChance?: number;
    inFlames?: boolean;
  };
  if (action.type !== 'modifyRule') return false;
  const rule = action.rule;
  if (rule === 'damageDealt' || rule === 'attackDamage' || rule === 'spellDamage' || rule === 'indirectDamage') {
    const d = legacy.dealtPct;
    if (!d) return false;
    if (rule === 'damageDealt') return Math.abs(d.attack ?? 0) + Math.abs(d.spell ?? 0) + Math.abs(d.indirect ?? 0) > 1e-9;
    if (rule === 'attackDamage') return Math.abs(d.attack ?? 0) > 1e-9;
    if (rule === 'spellDamage') return Math.abs(d.spell ?? 0) > 1e-9;
    return Math.abs(d.indirect ?? 0) > 1e-9;
  }
  if (rule === 'damageTaken') {
    if (action.status) {
      const v = legacy.statusTakenLess?.[action.status] ?? 0;
      if (Math.abs(v) > 1e-9) return true;
      if (action.status === 'burning' && ((legacy.enemyBurningTakenMorePct ?? 0) !== 0 && action.scope === 'enemies')) return true;
      if (action.status === 'burning' && legacy.burningImmuneAllies && action.scope === 'allies') return true;
      return false;
    }
    if (action.damageKind === 'indirect') return Math.abs(legacy.indirectTakenLessPct ?? 0) > 1e-9;
    return Math.abs(legacy.takenLessPct ?? 0) > 1e-9;
  }
  if (rule === 'spellPotency') return Math.abs(legacy.spellPotencyPct ?? 0) > 1e-9;
  if (rule === 'statusImmunity') {
    if (action.scope === 'allies' || action.scope === 'self' || action.scope == null) {
      if (action.status && ((legacy.startAlliesStatuses ?? []).includes(action.status) || (legacy.startEnemyStatuses ?? []).includes(action.status))) return true;
    }
    return false;
  }
  if (rule === 'statusPotency') {
    if (action.status === 'burning') {
      return (legacy.burningDealtPct ?? 0) > 1e-9 || (legacy.spellBurningDealtPct ?? 0) > 1e-9
        || (legacy.burningPotencyOnAttackPct ?? 0) > 1e-9 || (legacy.burningPotencyOnCastPct ?? 0) > 1e-9
        || (legacy.burningPotencyPerEfreet ?? 0) > 1e-9;
    }
    return false;
  }
  if (rule === 'statusDuration' && action.status === 'burning' && legacy.infiniteInferno) return true;
  if (rule === 'other' && action.limitCategory === 'burning-heals' && (legacy.inFlamesHeal || legacy.inFlames)) return true;
  return false;
}

/** Extract passive static rule/stat contributions from IR; returns remaining bindings for runtime. */
function processIR(
  ir: EffectIR,
  opts: {
    sourceName: string;
    teamWide: boolean;
    doesNotStack?: boolean;
    slotLabel?: string;
    staticRules: RuleMods;
    scopedRules: ScopeRuleSet;
    legacy: ModelCompileResult['legacyFromIR'];
    alwaysStatuses: AlwaysStatusSpec[];
    initialMinions: { name: string; stacks: number }[];
    namedFlags: Record<string, boolean>;
    bindings: IrBindingRuntime[];
    runtimeBindings: IrBindingRuntime[];
    statusImmunity: StatusId[];
    statusResistant: StatusId[];
    legacyModel?: unknown;
  },
): void {
  for (const clause of ir.clauses ?? []) {
    const tier = clause.tier;
    if (tier === 'unmodeled') continue;
    const binding: IrBindingRuntime = {
      ir,
      clause,
      sourceName: opts.sourceName,
      sourceKind: ir.sourceKind,
      sourceId: ir.sourceId,
      teamWide: opts.teamWide,
      doesNotStack: opts.doesNotStack,
      slotLabel: opts.slotLabel,
    };
    opts.bindings.push(binding);

    const metaAlways = !!(clause.meta as Record<string, unknown> | undefined)?.always || /always\s+h(?:a|as)ve/i.test(ir.text ?? clause.text ?? '');
    const isAlwaysClause = metaAlways && clause.actions.some((a) => a.type === 'applyStatus');
    const isPassiveLike = clause.trigger === 'passive' || isAlwaysClause;
    if (!isPassiveLike || clause.conditions.length > 0) {
      // Battle-start and triggered clauses (and conditional passives) run through the event executor.
      // Strip spell-internal damage-rule markers (e.g. "based on lowest stat instead of intelligence")
      // so they never persist as stacking caster rules when the spell is cast.
      const filteredActions = ir.sourceKind === 'spell'
        ? clause.actions.filter((a) => !(a.type === 'modifyRule' && a.limitCategory === 'damage-rule'))
        : clause.actions;
      if (filteredActions.length === 0) continue;
      if (filteredActions.length === clause.actions.length) opts.runtimeBindings.push(binding);
      else opts.runtimeBindings.push({ ...binding, clause: { ...clause, actions: filteredActions } });
      continue;
    }

    const legacyModel = opts.legacyModel as { extraAttacks?: number; statPct?: Partial<Record<StatKey, number>> } | undefined;
    const clauseText = `${clause.text ?? ''} ${ir.text ?? ''}`;
    const conditionalClauseText = /\b(after|when|whenever|if|while|unless|each|per rank|for each|for every|that (?:have|are|belong|is)|kills?|dies?|damaged|defends?|casts?)\b/i.test(clauseText)
      || /\bto (?:a |an )?(?:chaos|death|life|nature|sorcery|[a-z]+) creatures?\b/i.test(clauseText)
      || /\bwith start-of-battle effects\b/i.test(clauseText);
    const remainingActions: EffectAction[] = [];
    for (const action of clause.actions) {
      if (action.type === 'doNothing') continue;
      // Internal spell damage modifiers (e.g. "damage is based on lowest stat instead of intelligence")
      // describe how that spell computes damage; applying them as permanent modifyRule actions would
      // stack a +100% spell damage buff on the caster every time the spell is cast.
      if (ir.sourceKind === 'spell' && action.type === 'modifyRule' && action.limitCategory === 'damage-rule') continue;
      if (actionIsStaticRule(action)) {
        if (legacyCoversRule(opts.legacyModel, action)) continue;
        if (conditionalClauseText && action.type === 'modifyRule' && (action.rule === 'spellDamage' || action.rule === 'damageDealt' || action.rule === 'damageTaken' || action.rule === 'attackDamage' || action.rule === 'indirectDamage')) continue;
        if (action.type === 'modifyRule' && (action.klass || action.race) && (action.rule === 'damageDealt' || action.rule === 'spellDamage' || action.rule === 'attackDamage' || action.rule === 'indirectDamage' || action.rule === 'damageTaken')) continue;
        const rule = action.type === 'modifyRule' ? action.rule : null;
        const actionScope = action.scope;
        // "Your attacks cannot be dodged" / "Enemies cannot dodge ..." rules set the owner's
        // cannot-be-dodged flag instead of dropping the owner's own dodge chance to 0.
        if (action.type === 'modifyRule' && rule === 'dodgeChance' && action.mode === 'set' && (action.value ?? 0) <= 0) {
          opts.staticRules.flags.cannotBeDodged = true;
          continue;
        }
        const scopeApplies = actionScope === 'allies' || actionScope === 'enemies' || actionScope === 'allCreatures';
        if (scopeApplies && (action.type === 'modifyDodge' || action.type === 'modifyCrit')) {
          applyIRRuleMod(opts.scopedRules[actionScope], action);
          continue;
        }
        if (action.type === 'modifyRule' && rule === 'statusImmunity' && action.mode === 'flag' && action.flag === false) {
          // "Enemies cannot be immune to X" / "X resistance is ignored" applies to the effect owner's attempts.
          applyIRRuleMod(opts.staticRules, action);
          continue;
        }
        if (action.type === 'modifyRule' && rule && SCOPED_STATIC_RULE_KEYS.has(rule) && scopeApplies) {
          applyIRRuleMod(opts.scopedRules[actionScope], expectedStaticRuleAction(action));
          continue;
        }
        if (action.type === 'modifyRule' && action.limitCategory && SCOPED_CUSTOM_CATEGORIES.has(action.limitCategory) && scopeApplies) {
          applyIRRuleMod(opts.scopedRules[actionScope], expectedStaticRuleAction(action));
          continue;
        }
        const overlapMapRule = action.type === 'modifyRule' && (
          rule === 'damageDealt' || rule === 'attackDamage' || rule === 'spellDamage' || rule === 'indirectDamage' || rule === 'spellPotency'
          || (rule === 'damageTaken' && !action.status)
        );
        if (overlapMapRule) {
          mapRuleToLegacy(expectedStaticRuleAction(action), opts.legacy, opts.staticRules);
          continue;
        }
        applyIRRuleMod(opts.staticRules, action.type === 'modifyRule' ? expectedStaticRuleAction(action) : action);
        if (action.type === 'modifyRule' && action.rule === 'statusImmunity') {
          if (action.status && action.scope !== 'enemies') {
            if (!opts.statusImmunity.includes(action.status)) opts.statusImmunity.push(action.status);
          }
        }
        continue;
      }
      if (actionIsStaticStat(action) && !conditionalClauseText && action.operation !== 'steal' && !action.fromStat && (action.source == null || action.source === 'self')) {
        const targets = statTargets(action.targetOverride ?? clause.target, true);
        const affectsSelf = targets.includes('self') || targets.includes('allies');
        if (affectsSelf) {
          const modePercent = action.mode === 'percent';
          const sign = action.operation === 'subtract' ? -1 : 1;
          const coveredPct = (k: StatKey): boolean => Math.abs(legacyModel?.statPct?.[k] ?? 0) > 1e-9;
          if (action.operation === 'add' || action.operation === 'subtract') {
            if (modePercent) {
              if (action.amounts) {
                for (const [k, v] of Object.entries(action.amounts) as [StatKey, number][]) {
                  if (v && !coveredPct(k)) opts.legacy.statPct[k] = (opts.legacy.statPct[k] ?? 0) + sign * v;
                }
              } else if (action.amount != null) {
                const stats = action.stats ?? (action.allStats ? STAT_KEYS_LIST : []);
                for (const k of stats) if (!coveredPct(k)) opts.legacy.statPct[k] = (opts.legacy.statPct[k] ?? 0) + sign * action.amount;
              }
            } else {
              if (action.amounts) {
                for (const [k, v] of Object.entries(action.amounts) as [StatKey, number][]) {
                  if (v) opts.legacy.statFlat[k] = (opts.legacy.statFlat[k] ?? 0) + sign * v;
                }
              } else if (action.amount != null) {
                const stats = action.stats ?? (action.allStats ? STAT_KEYS_LIST : []);
                for (const k of stats) opts.legacy.statFlat[k] = (opts.legacy.statFlat[k] ?? 0) + sign * action.amount;
              }
            }
            continue;
          }
          if (action.operation === 'multiply') {
            if (action.amounts) {
              for (const [k, v] of Object.entries(action.amounts) as [StatKey, number][]) {
                if (!coveredPct(k)) opts.legacy.statPct[k] = (opts.legacy.statPct[k] ?? 0) + (v - 1);
              }
            } else if (action.amount != null) {
              const stats = action.stats ?? (action.allStats ? STAT_KEYS_LIST : []);
              for (const k of stats) if (!coveredPct(k)) opts.legacy.statPct[k] = (opts.legacy.statPct[k] ?? 0) + (action.amount - 1);
            }
            continue;
          }
          if (action.operation === 'set' || action.operation === 'share' || action.operation === 'copy') {
            // Approximate parser fallbacks for "current health" phrasing / stat swaps must not execute as
            // unconditional battle-start stat mutations (e.g. Ante clearing ally health to 5%).
            if (clause.tier === 'exact') remainingActions.push(action);
            continue;
          }
        }
        remainingActions.push(action);
        continue;
      }
      if (action.type === 'extraAttack' && isPassiveLike) {
        if (!(legacyModel?.extraAttacks && legacyModel.extraAttacks > 0)) {
          opts.legacy.extraAttacks += Math.max(0, action.count ?? 1);
        }
        continue;
      }
      if ((action.type === 'extraCast' || action.type === 'dealDamage' || action.type === 'attack' || action.type === 'heal' || action.type === 'extraTurn' || action.type === 'applyRandomStatus') && isPassiveLike) {
        // Passive clauses do not execute combat actions at battle start; their rule/stat clauses carry the effect.
        continue;
      }
      if (action.type === 'modifyCharges' && isPassiveLike) {
        // Charge modifiers on passive clauses ("Spell Gems have N more charges") run once at battle start.
        remainingActions.push(action);
        continue;
      }
      if (action.type === 'applyStatus') {
        const sel = action.targetOverride ?? clause.target;
        const alwaysTarget = sel.kind === 'self' || sel.kind === 'sourceOwner' || sel.kind === 'allAllies' || sel.kind === 'allEnemies' || sel.kind === 'allCreatures' || sel.kind === 'randomAlly' || sel.kind === 'randomEnemy';
        const textSaysAlways = /always\s+h(?:a|as)ve/i.test(ir.text ?? clause.text ?? '') || metaAlways;
        if (!alwaysTarget || !textSaysAlways) {
          // Passive clause that is actually an on-attack/on-defend status grant (parser misclassified trigger).
          const clauseText = `${clause.text} ${ir.text ?? ''}`;
          const reclass = /\battacks?\b/i.test(clauseText) && /\b(deal|deals|afflict|grant|gain|inflict)/i.test(clauseText)
            ? 'after_attack'
            : /\bdefend/i.test(clauseText) ? 'after_defend'
              : /\bprovoke/i.test(clauseText) ? 'after_provoke'
                : null;
          if (reclass) {
            const runtimeClause: EffectClause = { ...clause, trigger: reclass, actions: [action] };
            opts.runtimeBindings.push({ ...binding, clause: runtimeClause });
          }
          continue;
        }
        const status = normalizeStatusId(action.status);
        if (status) {
          const targets = statTargets(sel, true);
          const scope: AlwaysStatusSpec['scope'] = targets.includes('enemies')
            ? 'enemies'
            : targets.includes('self') && !opts.teamWide && !textSaysAlways
              ? 'self'
              : 'allies';
          opts.alwaysStatuses.push({
            status,
            scope,
            sourceName: opts.sourceName,
            permanent: true,
            potency: action.potency,
            turns: action.turns === 'permanent' ? 'permanent' : (typeof action.turns === 'number' ? action.turns : (status === 'burning' ? 'permanent' : undefined)),
          });
        }
        continue;
      }
      if (action.type === 'summonMinion' || action.type === 'addMinionStack') {
        const rawName = action.minionName ?? action.minionId ?? '';
        const def = resolveMinion(rawName);
        if (def) {
          const stacks = Math.max(1, action.stacks ?? 1);
          const existing = opts.initialMinions.find((m) => m.name === def.name);
          if (existing) existing.stacks += stacks;
          else opts.initialMinions.push({ name: def.name, stacks });
        }
        continue;
      }
      if (action.type === 'avoidDamage' && isPassiveLike) {
        const chance = action.mode === 'always' || action.mode === 'next' ? 1 : Math.max(0, Math.min(1, action.chance ?? 0.2));
        opts.staticRules.avoidDamage.push({ kind: action.kind, chance, mode: action.mode, remaining: 999 });
        continue;
      }
      if (action.type === 'grantBarrier' && (action.amount.scaling === 'highestStat' || action.amount.scaling === 'percent')) {
        const targets = statTargets(action.targetOverride ?? clause.target, true);
        if (targets.includes('self') || targets.includes('allies')) {
          opts.legacy.barrierPct += action.amount.value;
          continue;
        }
      }
      if (isPassiveLike) continue;
      remainingActions.push(action);
    }

    if (remainingActions.length > 0) {
      const runtimeClause: EffectClause = { ...clause, actions: remainingActions };
      opts.runtimeBindings.push({ ...binding, clause: runtimeClause });
    }
  }
}

function mapRuleToLegacy(action: ModifyRuleAction | ModifyDodgeAction | ModifyCritAction, legacy: ModelCompileResult['legacyFromIR'], rules: RuleMods): void {
  if (action.type !== 'modifyRule') return;
  const v = action.value ?? 0;
  const mode = action.mode ?? 'flat';
  const pct = mode === 'multiplier' ? v - 1 : mode === 'percent' ? v : 0;
  switch (action.rule) {
    case 'damageDealt': {
      const add = mode === 'flat' ? 0 : pct;
      legacy.dealtPct.attack += add;
      legacy.dealtPct.spell += add;
      legacy.dealtPct.indirect += add;
      break;
    }
    case 'attackDamage':
      legacy.dealtPct.attack += mode === 'flat' ? 0 : pct;
      break;
    case 'spellDamage':
      legacy.dealtPct.spell += mode === 'flat' ? 0 : pct;
      break;
    case 'indirectDamage':
      legacy.dealtPct.indirect += mode === 'flat' ? 0 : pct;
      break;
    case 'damageTaken':
      if (pct < 0 && mode !== 'flat') legacy.takenLess.push(Math.min(0.9, -pct));
      break;
    case 'spellPotency':
      legacy.spellPotencyPct += mode === 'flat' ? 0 : pct;
      break;
    case 'extraActionChance':
    case 'extraAttackChance':
      // extra attacks are handled by engine rules rather than legacy extraAttacks (which is deterministic count each attack loop)
      break;
    case 'minionEffectiveness':
      rules.custom.minionEffectiveness = (rules.custom.minionEffectiveness ?? 1) * (1 + pct);
      break;
    default:
      break;
  }
}

/** Merge duplicate already-have statuses and normalize status lists. */
function pushAlways(list: AlwaysStatusSpec[], spec: AlwaysStatusSpec): void {
  if (!list.some((s) => s.status === spec.status && s.scope === spec.scope && s.sourceName === spec.sourceName)) list.push(spec);
}

/** Fallback text scan for new-mechanic traits before parser IR is available. */
function scanLegacyText(text: string, teamWide: boolean, sourceName: string, out: ModelCompileResult): void {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return;

  // Immunity / resistance to statuses ("immune to Confused", "resistant to Frozen").
  const immRe = /\bimmune to ([^.;]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = immRe.exec(t)) !== null) {
    const seg = m[1]!;
    if (/debuff/i.test(seg)) {
      // "immune to debuffs" handled as immune status rule flag in engine via custom
      out.rules.flags.immuneToDebuffs = true;
      continue;
    }
    for (const s of statusesFromList(seg)) {
      const id = normalizeStatusId(s);
      if (id && !out.statusImmunity.includes(id)) out.statusImmunity.push(id);
    }
  }
  const resRe = /\bresistant to ([^.;]+)/gi;
  while ((m = resRe.exec(t)) !== null) {
    for (const s of statusesFromList(m[1]!)) {
      const id = normalizeStatusId(s);
      if (id && !out.statusResistant.includes(id)) out.statusResistant.push(id);
    }
  }
  for (const s of out.statusImmunity) if (!out.rules.statusImmunity.includes(s)) out.rules.statusImmunity.push(s);
  for (const s of out.statusResistant) if (!out.rules.statusResistant.includes(s)) out.rules.statusResistant.push(s);

  // Always-have statuses ("enemies always have Burning", "your creatures always have Agile").
  const enemyAlways = /enemies always have ([^.;]+)/gi;
  while ((m = enemyAlways.exec(t)) !== null) {
    for (const s of statusesFromList(m[1]!)) {
      const id = normalizeStatusId(s);
      if (id) pushAlways(out.alwaysStatuses, { status: id, scope: 'enemies', sourceName, permanent: true, turns: 'permanent' });
    }
  }
  const allyAlways = /(?:your creatures|allies|this creature) always (?:have|has) ([^.;]+)/gi;
  while ((m = allyAlways.exec(t)) !== null) {
    for (const s of statusesFromList(m[1]!)) {
      const id = normalizeStatusId(s);
      if (id) pushAlways(out.alwaysStatuses, { status: id, scope: teamWide || /this creature/i.test(m[0]) ? (teamWide ? 'allies' : 'self') : 'allies', sourceName, permanent: true, turns: 'permanent' });
    }
  }

  // Dodge / crit / avoidance rules from legacy text. Conditional phrases are skipped for safety.
  const conditional = /\b(while|when|whenever|if|after|for each|for every|per rank|each time|up to|while they|while it)\b/i;
  const segments = t.split(/(?<=[.!?])\s+|\s+and\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (conditional.test(seg)) continue;
    // Independent dodge / crit chances.
    const indDodge = seg.match(/independent (\d+)% chance to dodge/i);
    if (indDodge) {
      out.rules.dodgeIndependent.push(Math.min(1, Number(indDodge[1]) / 100));
    }
    const indCrit = seg.match(/independent (\d+)% chance to deal critical damage/i);
    if (indCrit) {
      out.rules.critIndependent.push(Math.min(1, Number(indCrit[1]) / 100));
    }
    const greaterDodge = seg.match(/(\d+)% greater chance to dodge/i);
    if (greaterDodge) out.rules.dodgeChanceFlat += Number(greaterDodge[1]) / 100;
    const lowerDodge = seg.match(/(\d+)% lower chance to dodge/i);
    if (lowerDodge) out.rules.dodgeChanceFlat -= Number(lowerDodge[1]) / 100;
    if (/always dodges? attacks?|dodges? attacks? always|always dodge/i.test(seg) && !/cannot|never|prevent/i.test(seg)) {
      out.rules.flags.alwaysDodge = true;
    }
    if (/can(?:not|'t) dodge|never dodge/i.test(seg)) out.rules.flags.cannotDodge = true;
    if (/attacks? cannot be dodged|enemies cannot dodge/i.test(seg)) out.rules.flags.cannotBeDodged = true;
    const alwaysCrit = seg.match(/always deals? critical damage|always deal critical damage|always critical/i);
    if (alwaysCrit) out.rules.flags.alwaysCrit = true;
    if (/can(?:not|'t) (?:deal|do) critical damage|never (?:deal|do) critical damage/i.test(seg)) out.rules.flags.cannotCrit = true;
    const critChance = seg.match(/(\d+)% (?:greater|increased) chance to (?:deal critical|crit)/i);
    if (critChance) out.rules.critChanceFlat += Number(critChance[1]) / 100;
    const critDamage = seg.match(/(\d+)% (?:more|additional) critical damage/i);
    if (critDamage) out.rules.critDamageBonusFlat += Number(critDamage[1]) / 100;
    const avoid = seg.match(/(\d+)% chance to avoid (?:that )?damage/i);
    if (avoid) {
      const kindMatch = seg.match(/avoid damage (?:from|with) (attacks|spells|indirect)/i);
      const kind: 'attack' | 'spell' | 'indirect' | 'any' = kindMatch
        ? (kindMatch[1]!.toLowerCase().startsWith('attack') ? 'attack' : kindMatch[1]!.toLowerCase().startsWith('spell') ? 'spell' : 'indirect')
        : 'any';
      out.rules.avoidDamage.push({ kind, chance: Math.min(1, Number(avoid[1]) / 100), mode: 'chance', remaining: 999 });
    }
    if (/\bimmune to indirect damage\b/i.test(seg)) {
      out.rules.flags.immuneIndirect = true;
    }
  }

  // Traits that always deal/never take critical etc. specific names handled by engine; Oulala named flag.
  if (/oulala/i.test(sourceName)) out.namedFlags.oulala = true;

  // Minions gained at battle start ("At the start of battle, this creature gains X" / "always has X" minion names).
  const minionNames = [
    'Amalgamation', 'Animated Gem', 'Animated Weapon', 'Asmodeus', 'Beelzebub', 'Belphegor', 'Brim Fiends',
    'Chaos Satyrs', 'Conquest', 'Death', 'Dire Wolves', 'Doppelganger', 'Famine', 'Fire Imps',
    'Guardian of Surathli', 'Illusion', 'Leviathan', 'Lucifer', 'Mammon', 'Microbots', 'Satanachia',
    'Spiderlings', 'Torun Junior', 'Unstable Horror', 'War', 'Writhelings', 'Zombies',
  ];
  for (const name of minionNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:start of battle|start of the battle|always has|starts? (?:the )?battle with|gains?) (?:a |an |\\d+ stacks? of )?${escaped}`, 'i');
    if (re.test(t)) {
      const stacksMatch = new RegExp(`(\\d+) stacks? of ${escaped}`, 'i').exec(t);
      const stacks = stacksMatch ? Number(stacksMatch[1]) : 1;
      const def = resolveMinion(name);
      if (def) {
        const ex = out.initialMinions.find((x) => x.name === def.name);
        if (ex) ex.stacks = Math.max(ex.stacks, stacks);
        else out.initialMinions.push({ name: def.name, stacks });
      }
    }
  }
}

export interface CompileModelOptions {
  sourceName: string;
  teamWide?: boolean;
  doesNotStack?: boolean;
  slotLabel?: string;
  /** Legacy model fields for fallback extraction. */
  legacyStatuses?: { allies?: SimStatus[]; enemies?: SimStatus[] };
  extraIRs?: EffectIR[];
  /** Force legacy start-status arrays to become always specs even when IR exists (legacy named traits). */
  forceLegacyAlwaysStatuses?: boolean;
}

/** True when a legacy model's named flags handle its mechanics in the legacy engine path. */
export function isLegacySpecialModel(model: unknown, kind: 'trait' | 'perk' | 'other' = 'other'): boolean {
  if (!model || typeof model !== 'object') return false;
  const m = model as Record<string, unknown>;
  if (kind === 'trait') {
    return m.ashesToAshes === true || m.smolder === true || m.livingFlamePct != null || m.infiniteInferno === true
      || m.stoke === true || m.snuffTurns != null || m.inFlames === true || m.pyre === true
      || m.burningPotencyPerEfreet != null || m.burningPotencyOnCastPct != null || m.burningPotencyOnAttackPct != null
      || m.burningDealtPct != null || m.spellBurningDealtPct != null || m.burningSecondTickChance != null
      || m.burningImmuneAllies === true || m.enemyBurningTakenMorePct != null || m.inFlamesHeal === true
      || (Array.isArray(m.periodicEnemyStatuses) && m.periodicEnemyStatuses.length > 0)
      || (Array.isArray(m.startAlliesStatuses) && m.startAlliesStatuses.length > 0)
      || (Array.isArray(m.startEnemyStatuses) && m.startEnemyStatuses.length > 0);
  }
  if (kind === 'perk') {
    return m.enemyAlwaysBurning === true || m.alliesAlwaysBurning === true || m.alliesHealedByBurning === true
      || m.hotStreakPct != null || m.burnOutPct != null || m.conflagrationPct != null || m.immolationPct != null
      || m.kindleTheFlame === true || /^(unity|hybridization)$/i.test(String(m.name ?? ''));
  }
  return false;
}

/** Compile one parser model (plus optional data-object IR) into runtime derivation data. */
export function compileModel(model: unknown, opts: CompileModelOptions): ModelCompileResult {
  const extra = opts.extraIRs ?? [];
  // An explicit IR attached to raw data overrides parser-model IR (used by tests/custom data).
  const irs = extra.length > 0 ? [...extra] : getModelIRs(model);
  const preferIR = irs.some((ir) => ir.clauses?.some((c) => c.tier !== 'unmodeled'));
  const result: ModelCompileResult = {
    preferIR,
    coverage: null,
    bindings: [],
    runtimeBindings: [],
    rules: createRuleMods(),
    scopedRules: createScopeRuleSet(),
    alwaysStatuses: [],
    statusImmunity: [],
    statusResistant: [],
    initialMinions: [],
    namedFlags: {},
    legacyFromIR: { statPct: {}, statFlat: {}, dealtPct: { attack: 0, spell: 0, indirect: 0 }, takenLess: [], extraAttacks: 0, barrierPct: 0, spellPotencyPct: 0 },
  };

  // Legacy start-status arrays: used for fallback models (no modeled IR) or legacy-special models.
  if (opts.legacyStatuses && (!preferIR || opts.forceLegacyAlwaysStatuses)) {
    const modelText = typeof (model as { text?: string } | null)?.text === 'string' ? (model as { text: string }).text : '';
    const permanent = /always\s+h(?:a|as)ve/i.test(modelText);
    for (const s of opts.legacyStatuses.allies ?? []) {
      const id = normalizeStatusId(s);
      if (id) pushAlways(result.alwaysStatuses, { status: id, scope: 'allies', sourceName: opts.sourceName, permanent, turns: permanent ? 'permanent' : undefined });
    }
    for (const s of opts.legacyStatuses.enemies ?? []) {
      const id = normalizeStatusId(s);
      if (id) pushAlways(result.alwaysStatuses, { status: id, scope: 'enemies', sourceName: opts.sourceName, permanent, turns: permanent ? 'permanent' : undefined });
    }
  }

  if (irs.length > 0) {
    const summaries = irs.map((ir) => summarizeEffectIR(ir));
    if (summaries.length === 1) result.coverage = summaries[0]!;
    else {
      const mergedIR: EffectIR = {
        sourceKind: irs[0]!.sourceKind,
        sourceId: irs[0]!.sourceId,
        name: irs[0]!.name,
        clauses: irs.flatMap((ir) => ir.clauses ?? []),
        tags: [...new Set(irs.flatMap((ir) => ir.tags ?? []))],
      };
      result.coverage = summarizeEffectIR(mergedIR);
    }
    for (const ir of irs) {
      processIR(ir, {
        sourceName: opts.sourceName,
        teamWide: !!opts.teamWide,
        doesNotStack: opts.doesNotStack,
        slotLabel: opts.slotLabel,
        staticRules: result.rules,
        scopedRules: result.scopedRules,
        legacy: result.legacyFromIR,
        alwaysStatuses: result.alwaysStatuses,
        initialMinions: result.initialMinions,
        namedFlags: result.namedFlags,
        bindings: result.bindings,
        runtimeBindings: result.runtimeBindings,
        statusImmunity: result.statusImmunity,
        statusResistant: result.statusResistant,
        legacyModel: model,
      });
    }
  }

  // Legacy text scan for new-mechanic fields not present in old model aggregates.
  // Always useful even with IR for named flags, but avoid duplicate rule extraction when IR is modeled.
  const text = (model as { text?: string } | null)?.text ?? (model as { name?: string } | null)?.name ?? '';
  if (!result.preferIR && typeof text === 'string' && text) {
    scanLegacyText(text, !!opts.teamWide, opts.sourceName, result);
  } else if (typeof text === 'string' && text) {
    // Named flags like Oulala are harmless to detect even with IR.
    if (/oulala/i.test(opts.sourceName)) result.namedFlags.oulala = true;
  }

  // Legacy model start status arrays (already declared as always statuses).
  // Legacy model "attack applies statuses", "extraAttacks", etc. are consumed by derive directly.

  // If coverage exists, ensure legacy always-status scans that weren't represented in IR are not lost.
  if (!result.coverage) result.coverage = null;
  return result;
}

export interface CoverageFallback {
  rules?: string[];
  ignored?: string;
  slotLabel?: string;
  kind?: import('./types').EffectKind;
  name?: string;
}

/** Build a CoverageEntry from a compiled model (IR summary when available, legacy fallback otherwise). */
export function coverageEntryFromCompile(
  kind: import('./types').EffectKind,
  name: string,
  compiled: ModelCompileResult,
  fallback: CoverageFallback & { modeled: boolean },
): import('./types').CoverageEntry {
  const cov = compiled.coverage;
  if (!cov) {
    return {
      kind,
      name,
      slotLabel: fallback.slotLabel,
      modeled: fallback.modeled,
      rules: fallback.rules ?? [],
      ignored: fallback.ignored,
    };
  }
  const rules: string[] = [];
  const unmodeledParts: string[] = [];
  for (const c of cov.clauses) {
    if (c.tier === 'unmodeled') {
      const reason = c.unmodeledReason ?? 'unmodeled';
      unmodeledParts.push(c.text ? `${reason}: ${c.text}` : reason);
    } else {
      const txt = c.text?.trim();
      rules.push(txt ? `${c.tier === 'approx' ? '[approx] ' : ''}${txt}` : `${c.tier} ${c.actionTypes.join('/')}`);
    }
  }
  const ignored = cov.unmodeled > 0
    ? (unmodeledParts.join(' | ') || cov.unmodeledReasons.join(' | ') || fallback.ignored)
    : undefined;
  return {
    kind,
    name,
    slotLabel: fallback.slotLabel,
    modeled: cov.modeled,
    rules: rules.length > 0 ? rules : (fallback.rules ?? []),
    ignored: cov.modeled ? (cov.unmodeled > 0 ? ignored : undefined) : (ignored ?? fallback.ignored),
    tier: cov.tier,
    clauses: cov.clauses as ClauseCoverage[],
    effectCoverage: cov,
    assumptionIds: cov.assumptionIds,
    unmodeledParts: unmodeledParts.length > 0 ? unmodeledParts : undefined,
    sourceId: cov.sourceId,
  };
}

/** Compute a short merged rules description from an IR summary for UI. */
export function summarizeIRRules(cov: EffectCoverage): string[] {
  const out: string[] = [];
  for (const c of cov.clauses) {
    if (c.tier === 'unmodeled') continue;
    const text = c.text?.trim();
    if (text) out.push(text);
    else if (c.actionTypes.length > 0) out.push(c.actionTypes.join(', '));
  }
  return out;
}

/** Read an optional artifact-type IR from the raw data object. */
export function compileArtifactTypeIR(artifactType: unknown): EffectIR[] {
  return getModelIRs(artifactType);
}

/** Helpers for tests/engine to clone merged rules. */
export function finalizeRules(base: RuleMods): RuleMods {
  const out = cloneRuleMods(base);
  return out;
}

export function mergeCompiledRules(target: RuleMods, source: ModelCompileResult): void {
  mergeRuleModsInto(target, source.rules);
}
