/**
 * Approximate tag-based fallback and utility classification.
 *
 * When sentence syntax is partially understood (or not understood at all) the
 * curated data tags (verbs/triggers/targets/statusInteractions/conditions)
 * supply concrete approximate IR primitives. Every fallback clause carries
 * `parser.tag_fallback` plus any missing-target/timing/magnitude assumption.
 * Non-combat / pure utility text becomes unmodeled with a specific reason.
 */

import type {
  EffectAction,
  ModifyRuleAction,
  RuleModifierKey,
  ScalingAmount,
  TargetSelector,
} from '../ir';
import { getStatusDefinition, normalizeStatusId, type StatusId } from '../statusRegistry';
import {
  CLASS_NAMES,
  PARSER_DEFAULTS,
  STAT_WORDS,
  extractStatuses,
  extractStats,
  inferTargetFromTags,
  numberFromWord,
  targetFromPhrase,
} from '../effectLexicon';
import { parseScalingPhrase, pushAction } from './actions';
import {
  addAssumption,
  addCondition,
  addDraftTag,
  type ClauseDraft,
  type EffectSourceInfo,
} from './shared';

function firstPercent(text: string): number | null {
  const m = /(\d+(?:\.\d+)?)%/.exec(text);
  return m ? Number(m[1]) / 100 : null;
}

function firstNumber(text: string): number | null {
  const m = /(\d+)/.exec(text);
  return m ? Number(m[1]) : null;
}

function targetForVerb(draft: ClauseDraft, source: EffectSourceInfo, harmful: boolean, explicitStatus?: StatusId): TargetSelector {
  const text = draft.normText;
  // Try explicit target phrases in text first.
  const phrases = [
    /\b(all enemies|each enemy|every enemy|enemies)\b/i,
    /\b(a random enemy|random enemy|random enemies)\b/i,
    /\b(adjacent enemies)\b/i,
    /\b(your other creatures|other allies)\b/i,
    /\b(your creatures|allies|your party)\b/i,
    /\b(adjacent allies)\b/i,
    /\b(this creature|the bearer|bearer|caster|itself)\b/i,
    /\b(the target|target)\b/i,
    /\b(the attacker|attacker)\b/i,
    /\b(dead ally|dead creature)\b/i,
    /\b(random ally|a random ally)\b/i,
  ];
  for (const re of phrases) {
    const m = re.exec(text);
    if (m) {
      const t = targetFromPhrase(m[0], { text, spell: source.sourceKind === 'spell', tagTargets: source.dataTags?.targets });
      if (t) return t;
    }
  }
  const fromTags = inferTargetFromTags(source.dataTags?.targets);
  if (fromTags) {
    if (harmful && (fromTags.kind === 'self' || fromTags.kind === 'allAllies') && !explicitStatus) {
      addAssumption(draft, 'parser.default_target');
      return { kind: source.sourceKind === 'spell' ? 'spellTarget' : 'primaryTarget' };
    }
    if (!harmful && (fromTags.kind === 'allEnemies' || fromTags.kind === 'randomEnemy')) {
      addAssumption(draft, 'parser.default_target');
      return { kind: 'allAllies' };
    }
    addAssumption(draft, 'parser.default_target');
    return fromTags;
  }
  addAssumption(draft, 'parser.default_target');
  if (harmful) return { kind: source.sourceKind === 'spell' ? 'spellTarget' : 'allEnemies' };
  return { kind: 'self' };
}

function probabilisticChance(draft: ClauseDraft, source: EffectSourceInfo): number | undefined {
  if (draft.chance != null) return draft.chance;
  if ((source.dataTags?.markers ?? []).some((m) => /chance/i.test(m))) {
    addAssumption(draft, 'parser.unstated_chance');
    return PARSER_DEFAULTS.unstatedChance;
  }
  const text = draft.normText;
  if (/\b(?:has|have|with)?\s*(?:an?\s+)?chance\s+to\b/i.test(text)) {
    addAssumption(draft, 'parser.unstated_chance');
    return PARSER_DEFAULTS.unstatedChance;
  }
  if ((source.dataTags?.conditions ?? []).some((c) => /once_per_battle/i.test(c))) {
    addCondition(draft, { type: 'oncePerBattle' });
  }
  return undefined;
}

function addAction(draft: ClauseDraft, source: EffectSourceInfo, action: EffectAction, harmful: boolean, status?: StatusId): void {
  if (!action.targetOverride) action.targetOverride = targetForVerb(draft, source, harmful, status);
  if (!draft.target) draft.target = action.targetOverride;
  pushAction(draft, action);
}

function ruleAction(rule: RuleModifierKey, value: number, extra: Partial<ModifyRuleAction> = {}): ModifyRuleAction {
  return { type: 'modifyRule', rule, mode: 'percent', value, ...extra };
}

/**
 * Synthesize approximate actions from curated tags when syntax parsing produced
 * no executable primitive. Returns true when at least one action was added.
 */
export function runTagFallback(draft: ClauseDraft, source: EffectSourceInfo): boolean {
  if (draft.actions.some((a) => a.type !== 'doNothing')) return false;
  const tags = source.dataTags ?? {};
  const verbs = [...(tags.verbs ?? [])];
  if (verbs.length === 0) {
    // Infer a verb from statusInteractions if verbs tag missing.
    if ((tags.statusInteractions ?? []).some((s) => /\|inflicts$/.test(s))) verbs.push('apply_status');
  }
  const text = draft.normText;
  const work = draft.workText;
  const chance = probabilisticChance(draft, source);
  const statuses = extractStatuses(work);
  const prevStatuses = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
  const tagStatuses: StatusId[] = [];
  for (const si of tags.statusInteractions ?? []) {
    const [name, action] = si.split('|');
    if (!/inflicts|grants/.test(action ?? '')) continue;
    const id = normalizeStatusId(name);
    if (id && !tagStatuses.includes(id)) tagStatuses.push(id);
  }
  const allStatuses = statuses.length ? statuses : tagStatuses;
  const stats = extractStats(text);
  const pct = firstPercent(work);
  const lower = text.toLowerCase();
  const chanceBased = /\bchance\b/i.test(text) || (tags.markers ?? []).some((m) => /chance/i.test(m));
  const before: string[] = [];
  let added = false;

  const mark = () => {
    added = true;
    addAssumption(draft, 'parser.tag_fallback');
    if (!draft.trigger || draft.trigger === 'passive') {
      // trigger tags already mapped in extractTrigger; passive remains passive
    }
  };

  const addStatuses = (targets: string[], poolIfNone?: 'buff' | 'debuff' | 'status') => {
    if (allStatuses.length) {
      for (const st of allStatuses) {
        const def = getStatusDefinition(st);
        const harmful = def?.kind === 'debuff';
        const action: EffectAction = {
          type: 'applyStatus',
          status: st,
          chance,
          turns: 'default',
        };
        addAction(draft, source, action, harmful, st);
        addDraftTag(draft, 'status', st);
      }
    } else if (poolIfNone) {
      const action: EffectAction = {
        type: 'applyRandomStatus',
        pool: poolIfNone,
        count: /\brandom\b/i.test(text) ? 1 : 1,
        exclude: poolIfNone === 'debuff' ? ['inverted', 'mania'] : undefined,
        chance,
      };
      addAction(draft, source, action, poolIfNone === 'debuff');
      addDraftTag(draft, 'status', 'random');
    } else if (/\brandom\s+(debuff|buff|status)/i.test(text)) {
      const m = /\brandom\s+(debuff|buff|status)/i.exec(text)!;
      const pool = m[1].toLowerCase() as 'buff' | 'debuff' | 'status';
      const action: EffectAction = { type: 'applyRandomStatus', pool: pool === 'status' ? 'debuff' : pool, count: 1, chance };
      addAction(draft, source, action, pool === 'debuff');
      addDraftTag(draft, 'status', 'random');
    } else {
      const action: EffectAction = { type: 'applyRandomStatus', pool: 'debuff', count: 1, exclude: ['inverted', 'mania'], chance };
      addAction(draft, source, action, true);
      addDraftTag(draft, 'status', 'random');
    }
    void targets;
  };

  for (const verb of verbs) {
    switch (verb) {
      case 'apply_status':
      case 'steal_status': {
        if (verb === 'steal_status' && /\b(steal|copy)\b/i.test(text)) {
          const action: EffectAction = {
            type: 'copyBuff',
            mode: /steal/i.test(text) ? 'steal' : 'copy',
            kind: /debuff/i.test(text) ? 'debuff' : /buff/i.test(text) ? 'buff' : 'any',
            from: 'target',
            chance,
          };
          addAction(draft, source, action, true);
          addDraftTag(draft, 'status', 'steal');
        } else {
          addStatuses(tags.targets ?? [], /\bbuff/i.test(text) ? 'buff' : 'debuff');
        }
        mark();
        break;
      }
      case 'deal_damage': {
        if (draft.actions.some((a) => a.type === 'dealDamage' || a.type === 'attack')) break;
        const pctM = firstPercent(work);
        let amount: ScalingAmount;
        if (/damage equal to/i.test(text) || /% of/i.test(text)) {
          const sm = /(\d+(?:\.\d+)?)%\s+of\s+([^.;]+)/i.exec(text);
          amount = parseScalingPhrase(sm?.[2] ?? text, { defaultFrom: 'self' });
          amount.value = sm ? Number(sm[1]) / 100 : 0.25;
          amount.formula = sm ? `${sm[1]}% of ${sm[2].trim()}` : '25% default damage';
          if (!sm) addAssumption(draft, 'parser.unstated_magnitude');
        } else if (/\b(small|moderate|large|massive|devastating|tiny|huge|significant)\b/i.test(text)) {
          const w = /\b(small|moderate|large|massive|devastating|tiny|huge|significant)\b/i.exec(text)![1].toLowerCase();
          const map: Record<string, number> = { small: 1, moderate: 1.2, large: 1.3, massive: 1.4, devastating: 1.6, tiny: 1, huge: 1.3, significant: 1.2 };
          amount = { scaling: 'stat', stat: 'intelligence', value: map[w] ?? 1.2, from: 'actor', formula: `${w} spell damage (fallback)` };
        } else if (pctM != null) {
          amount = { scaling: 'stat', stat: 'intelligence', value: 1, from: 'actor', formula: `unstated damage with ${Math.round(pctM * 100)}% modifier` };
        } else {
          amount = { scaling: 'highestStat', value: PARSER_DEFAULTS.unstatedPercent, from: 'self', formula: '10% highest stat default damage' };
          addAssumption(draft, 'parser.unstated_magnitude');
        }
        const kind = /\battack/i.test(text) && !/\bspell/i.test(text)
          ? 'attack'
          : /\bspell/i.test(text) || source.sourceKind === 'spell'
            ? 'spell'
            : /\bindirect\b/i.test(text)
              ? 'indirect'
              : 'indirect';
        const action: EffectAction = {
          type: 'dealDamage',
          damageKind: kind,
          amount,
          hits: (() => {
            const hm = /\b(\d+|one|two|three|four|five)\s+times\b/i.exec(text);
            return hm ? numberFromWord(hm[1]) ?? 1 : undefined;
          })(),
          additional: /\badditional\b/i.test(text),
          chance,
          tags: [kind],
        };
        addAction(draft, source, action, true);
        addDraftTag(draft, 'damage', kind);
        mark();
        break;
      }
      case 'heal': {
        if (draft.actions.some((a) => a.type === 'heal')) break;
        let amount: ScalingAmount;
        if (pct != null) {
          amount = { scaling: 'maxHp', value: pct, from: 'target', pool: 'maxHp', formula: `${Math.round(pct * 100)}% max health` };
        } else {
          const sm = /(\d+(?:\.\d+)?)%\s+of\s+([^.;]+)/i.exec(text);
          if (sm) {
            amount = parseScalingPhrase(sm[2], { defaultFrom: 'self' });
            amount.value = Number(sm[1]) / 100;
          } else {
            amount = { scaling: 'maxHp', value: PARSER_DEFAULTS.unstatedHealPct, from: 'target', pool: 'maxHp', formula: '25% max health default healing' };
            addAssumption(draft, 'parser.unstated_magnitude');
          }
        }
        const action: EffectAction = { type: 'heal', amount, chance };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'healing');
        mark();
        break;
      }
      case 'stat_change': {
        if (draft.actions.some((a) => a.type === 'modifyStats')) break;
        const statList = stats.length ? stats : (['attack', 'intelligence', 'defense', 'speed'] as const).slice();
        const isLoss = /\b(lose|loses|losing|reduc|decreas|lower|less|minus|remove)\b/i.test(lower);
        const isSteal = /\bsteal/i.test(lower);
        const isShare = /\bshare/i.test(lower);
        const isCopy = /\bcopy|swap/i.test(lower);
        const isSet = /\bset (?:equal|to)\b|\bequal to\b/i.test(lower);
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const action: EffectAction = {
          type: 'modifyStats',
          operation: isSteal ? 'steal' : isShare ? 'share' : isCopy ? 'copy' : isSet ? 'set' : isLoss ? 'subtract' : 'add',
          stats: statList,
          amount: value,
          mode: 'percent',
          permanence: 'battle',
          fraction: isSteal || isShare || isCopy ? value : undefined,
          source: isSteal ? 'target' : /this creature|its|their/i.test(text) ? 'self' : undefined,
          fromStat: /highest stat/i.test(text) ? 'highestStat' : /lowest stat/i.test(text) ? 'lowestStat' : undefined,
          note: isSteal ? 'stat steal (fallback)' : isShare ? 'stat share (fallback)' : isCopy ? 'stat copy/swap (fallback)' : isSet ? 'stat set (fallback)' : undefined,
          chance,
        };
        addAction(draft, source, action, isLoss || /\benem/i.test(lower) ? true : false);
        addDraftTag(draft, 'stats', isLoss ? 'stat-loss' : 'stat-gain');
        mark();
        break;
      }
      case 'damage_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /Damage|damageDealt|damageTaken|spellPotency/.test(a.rule))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const less = /\bless\b|\breduc|\btake.*less/i.test(lower);
        const isTaken = /\btake(?:s|n)?\s+\d+(?:\.\d+)?%/i.test(text) || /\bfrom attacks?\b|\bfrom spells?\b/i.test(text) && !/\bdeal/i.test(text);
        const isSpell = /\bspells?\b/i.test(text) && !/\battacks?\b/i.test(text);
        const isAttack = /\battacks?\b/i.test(text) && !/\bspells?\b/i.test(text);
        const isHealing = /\bheal/i.test(text);
        const isIndirect = /\bindirect\b/i.test(text);
        const rule: RuleModifierKey = isHealing
          ? isTaken || /received/i.test(text)
            ? 'healingReceived'
            : 'healingDone'
          : isTaken
            ? 'damageTaken'
            : isSpell
              ? /\bpotent/i.test(text)
                ? 'spellPotency'
                : 'spellDamage'
              : isAttack
                ? 'attackDamage'
                : isIndirect
                  ? 'indirectDamage'
                  : 'damageDealt';
        const scope = /\benem/i.test(lower) && isTaken
          ? 'enemies'
          : /\byour creatures\b|\ballies\b|\bparty\b/i.test(lower)
            ? 'allies'
            : /\bthis creature\b|\bbearer\b/i.test(lower)
              ? 'self'
              : (source.dataTags?.targets ?? []).some((t) => t === 'allies' || t === 'other')
                ? 'allies'
                : 'self';
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule,
          mode: 'percent',
          value: (less ? -1 : 1) * value,
          scope,
          damageKind: isIndirect ? 'indirect' : isAttack ? 'attack' : isSpell ? 'spell' : undefined,
          klass: CLASS_NAMES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text)),
          chance,
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'damage-modifier');
        mark();
        break;
      }
      case 'cast': {
        if (draft.actions.some((a) => a.type === 'castSpell' || a.type === 'extraCast')) break;
        const action: EffectAction = {
          type: 'castSpell',
          random: /\brandom\b/i.test(text) ? 'known' : 'known',
          automatic: true,
          spellClass: CLASS_NAMES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text)),
          chance,
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'spell', 'cast');
        mark();
        break;
      }
      case 'attack': {
        if (draft.actions.some((a) => a.type === 'attack' || a.type === 'extraAttack')) break;
        const extra = /\badditional\s+times?|\bextra\s+times?|\battacks?\b[^.;]{0,15}\baddit/i.test(text);
        const action: EffectAction = extra ? { type: 'extraAttack', count: 1 } : { type: 'attack', hits: 1, multiplier: 1 };
        addAction(draft, source, action, /\benem/i.test(lower));
        addDraftTag(draft, 'attack');
        mark();
        break;
      }
      case 'kill': {
        if (draft.actions.some((a) => a.type === 'kill')) break;
        const action: EffectAction = { type: 'kill', execute: /\binstant/i.test(text), hpThresholdPct: undefined };
        addAction(draft, source, action, true);
        addDraftTag(draft, 'kill');
        mark();
        break;
      }
      case 'resurrect': {
        if (draft.actions.some((a) => a.type === 'resurrect')) break;
        const hp = firstPercent(work);
        const action: EffectAction = { type: 'resurrect', hpPct: hp ?? 0.5, consumesStatus: /\brebirth\b/i.test(text) ? 'rebirth' : undefined };
        if (hp == null) addAssumption(draft, 'resurrection.rules');
        addAction(draft, source, action, false);
        addDraftTag(draft, 'resurrection');
        mark();
        break;
      }
      case 'timeline_move': {
        if (draft.actions.some((a) => a.type === 'moveTimeline')) break;
        const to = /\btop\b/i.test(text) ? 'top' : /\bbottom\b/i.test(text) ? 'bottom' : 'bottom';
        const action: EffectAction = { type: 'moveTimeline', to, resetTurnLimits: to === 'top' ? true : undefined };
        addAction(draft, source, action, /\benem/i.test(lower) || /\bsend|move|put/i.test(lower));
        addDraftTag(draft, 'timeline');
        if (!/\b(top|bottom)\b/i.test(text)) addAssumption(draft, 'parser.default_timing');
        mark();
        break;
      }
      case 'summon_minion': {
        if (draft.actions.some((a) => a.type === 'summonMinion' || a.type === 'addMinionStack')) break;
        const nm = /\b(?:summon|gain|add|create)s?\s+(?:a\s+|an\s+|\d+\s+)?(?:stacks?\s+of\s+)?([A-Z][A-Za-z']+(?:\s+[A-Z][A-Za-z']+){0,2})/.exec(text);
        const minionName = nm?.[1];
        const action: EffectAction = /\bstacks?\b/i.test(text)
          ? { type: 'addMinionStack', minionName, stacks: 1 }
          : { type: 'summonMinion', minionName, stacks: 1, owner: 'self' };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'minion');
        mark();
        break;
      }
      case 'remove_status': {
        if (draft.actions.some((a) => a.type === 'removeStatus' || a.type === 'copyBuff')) break;
        const kind = /\bbuff/i.test(text) ? 'buff' : /\bdebuff|status/i.test(text) ? 'debuff' : 'any';
        const action: EffectAction = {
          type: 'removeStatus',
          mode: /\bcleanse/i.test(text) ? 'cleanse' : /\bdispel/i.test(text) ? 'dispel' : /\bsteal/i.test(text) ? 'steal' : 'remove',
          statuses: allStatuses.length ? allStatuses : undefined,
          kind: allStatuses.length ? undefined : kind,
          count: firstNumber(text) ?? undefined,
        };
        addAction(draft, source, action, kind !== 'debuff');
        addDraftTag(draft, 'status', 'remove');
        mark();
        break;
      }
      case 'prevent_status':
      case 'prevent_action': {
        if (draft.actions.some((a) => a.type === 'negate' || a.type === 'modifyRule' || a.type === 'avoidDamage')) break;
        if (verb === 'prevent_action') {
          if (allStatuses.length) {
            addStatuses([], 'debuff');
          } else {
            const action: EffectAction = { type: 'negate', what: /\bcast/i.test(text) ? 'spell' : /\battack/i.test(text) ? 'attack' : 'action', mode: 'always' };
            addAction(draft, source, action, true);
          }
        } else if (allStatuses.length) {
          for (const st of allStatuses) {
            const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusImmunity', mode: 'flag', flag: true, status: st, scope: /\benem/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self' };
            addAction(draft, source, action, false);
          }
        } else {
          const action: EffectAction = { type: 'negate', what: 'debuff', mode: 'chance', chance: chance ?? PARSER_DEFAULTS.unstatedChance };
          if (chance == null) addAssumption(draft, 'parser.unstated_chance');
          addAction(draft, source, action, false);
        }
        addDraftTag(draft, 'immunity');
        mark();
        break;
      }
      case 'grant_ability': {
        if (draft.actions.some((a) => a.type === 'grantAbility' || a.type === 'grantTrait' || a.type === 'castSpell')) break;
        const nm = /\b(?:gain|grant|learn|add)s?\s+(?:a\s+|an\s+)?([A-Z][A-Za-z'\- ]{1,40}?)\s+(Spell|Trait|Perk|Minion|Ability)\b/.exec(text);
        const action: EffectAction = {
          type: 'grantAbility',
          ability: nm ? (nm[2].toLowerCase() as 'spell' | 'trait' | 'perk' | 'minion') : 'other',
          abilityName: nm?.[1]?.trim(),
          description: text,
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'grant');
        mark();
        break;
      }
      case 'status_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /status/.test(a.rule))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule: /\bduration\b|\bturn/i.test(text) ? 'statusDuration' : /\bchance\b/i.test(text) ? 'statusChance' : 'statusPotency',
          mode: 'percent',
          value: (/\bless|reduc|decreas|shorter/i.test(text) ? -1 : 1) * value,
          status: allStatuses[0],
          scope: /\benem/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'status', 'modifier');
        mark();
        break;
      }
      case 'spell_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /spell|cast/i.test(a.rule))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule: /\bpotent/i.test(text) ? 'spellPotency' : /\bignore.*defen/i.test(text) ? 'spellIgnoreDefense' : 'spellDamage',
          mode: 'percent',
          value: (/\bless|reduc|decreas/i.test(text) ? -1 : 1) * value,
          scope: /\benem/i.test(lower) && !/\byour creatures/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'spell');
        mark();
        break;
      }
      case 'dodge_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyDodge' || a.type === 'modifyRule')) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const neg = /\bless|lower|can(?:'t|not)|never|cannot/i.test(text);
        const action: EffectAction = {
          type: 'modifyDodge',
          mode: neg ? (/\bcannot|can't|never/i.test(text) ? 'set' : 'flat') : 'flat',
          value: neg ? (/\bcannot|can't|never/i.test(text) ? 0 : -value) : value,
          independent: /\bindependent\b/i.test(text),
          scope: /\benem/i.test(lower) && !/\byour creatures/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
          stacking: /\bindependent\b/i.test(text) ? 'independent' : 'additive',
        };
        addAction(draft, source, action, false);
        addAssumption(draft, 'dodge.stacking');
        addDraftTag(draft, 'dodge');
        mark();
        break;
      }
      case 'crit_chance_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyCrit' || (a.type === 'modifyRule' && a.rule === 'critDamage'))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        const neg = /\bless|lower|can(?:'t|not)|never|cannot/i.test(text);
        const isDamage = /\bcritical\s+damage\b/i.test(text) && !/\bchance\b/i.test(text);
        const action: EffectAction = isDamage
          ? ruleAction('critDamage', (neg ? -1 : 1) * value, { scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self' })
          : {
              type: 'modifyCrit',
              stat: 'chance',
              mode: neg && /\bcannot|can't|never/i.test(text) ? 'set' : 'flat',
              value: neg && /\bcannot|can't|never/i.test(text) ? 0 : (neg ? -1 : 1) * value,
              independent: /\bindependent\b/i.test(text),
              scope: /\benem/i.test(lower) && !/\byour creatures/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
            };
        addAction(draft, source, action, false);
        addAssumption(draft, 'crit.damage_stacking');
        addDraftTag(draft, 'crit');
        mark();
        break;
      }
      case 'activation_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /Chance|extra/.test(a.rule))) break;
        const scope: ModifyRuleAction['scope'] = /\byour creatures|allies/i.test(lower) ? 'allies' : /\benem/i.test(lower) ? 'enemies' : 'self';
        // Only "activate/repeat N additional times / repeat twice" without chance/spell/gem wording maps to
        // extra-attack/cast/action chance; suppression, gem-property and triggered clauses stay non-numeric.
        const repeatText = (/\brepeats?\s+twice\b|\b(?:additional|extra)\s+times?\b/i.test(text) && !/\bchance\b/i.test(text))
          && !/\bspell\b|\bdamage\b|\bignored\b|\bpropert(?:y|ies)\b|\bspell\s+gems?\b/i.test(text)
          && (!draft.trigger || draft.trigger === 'passive');
        if (!repeatText) {
          const action: ModifyRuleAction = {
            type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope, limitCategory: 'activation-modifier', note: text.trim(),
          };
          addAction(draft, source, action, false);
          addAssumption(draft, 'parser.partial_text');
          addDraftTag(draft, 'trigger');
          mark();
          break;
        }
        const n = firstNumber(text) ?? 1;
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule: /\bcast/i.test(text) ? 'extraCastChance' : /\battack/i.test(text) ? 'extraAttackChance' : 'extraActionChance',
          mode: 'flat',
          value: n,
          scope,
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'trigger');
        mark();
        break;
      }
      case 'copy': {
        if (draft.actions.some((a) => a.type === 'copyBuff' || a.type === 'grantTrait' || a.type === 'modifyStats')) break;
        if (/\btrait/i.test(text)) {
          addAction(draft, source, { type: 'grantTrait', copy: true, source: /\btarget/i.test(text) ? 'target' : 'triggerSubject' }, false);
        } else if (/\bstat/i.test(text)) {
          addAction(draft, source, { type: 'modifyStats', operation: 'copy', stats: ['attack', 'intelligence', 'defense', 'speed'], amount: 1, fraction: 1, mode: 'flat', permanence: 'battle', source: 'target' }, false);
        } else {
          addAction(draft, source, { type: 'copyBuff', mode: /\bsteal/i.test(text) ? 'steal' : /\bshare/i.test(text) ? 'share' : 'copy', kind: /\bdebuff/i.test(text) ? 'debuff' : /\bbuff/i.test(text) ? 'buff' : 'any', from: 'target' }, false);
        }
        addDraftTag(draft, 'copy');
        mark();
        break;
      }
      case 'redirect_target': {
        if (draft.actions.some((a) => a.type === 'redirectTarget')) break;
        addAction(draft, source, { type: 'redirectTarget', redirectTo: { kind: 'self' }, mode: 'permanent' }, false);
        addDraftTag(draft, 'redirect');
        mark();
        break;
      }
      case 'detonate': {
        if (draft.actions.some((a) => a.type === 'dealDamage' && a.statusSource)) break;
        const st = allStatuses[0] ?? 'bomb';
        addAction(draft, source, {
          type: 'dealDamage',
          damageKind: 'indirect',
          amount: { scaling: 'custom', value: 1, from: 'target', formula: `${st} detonation (fallback)` },
          statusSource: st,
          additional: true,
        }, true);
        addAction(draft, source, { type: 'removeStatus', mode: 'expire', statuses: [st] }, true);
        addAssumption(draft, 'parser.unstated_magnitude');
        addDraftTag(draft, 'status', 'detonate');
        mark();
        break;
      }
      case 'minion_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /minion/i.test(a.rule))) break;
        const scope: ModifyRuleAction['scope'] = /\byour creatures|allies/i.test(lower) ? 'allies' : /\benem/i.test(lower) ? 'enemies' : 'self';
        // Only explicit minion power/damage/effectiveness wording maps to damage effectiveness;
        // "persist through death", "stack cap", "never go away" etc. stay non-numeric flags.
        if (/\b(?:more|less)\s+powerful\b|\b(?:more|less)\s+effective\b|minion\s+damage|damage\s+of\s+(?:your\s+)?minions|\beffectiveness\b/i.test(text)) {
          const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
          if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
          addAction(draft, source, ruleAction('minionEffectiveness', /\bless|lower|reduc/i.test(text) ? -value : value, { scope }), false);
        } else {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope, limitCategory: 'minion-behavior', note: text.trim() }, false);
          addAssumption(draft, 'parser.partial_text');
        }
        addDraftTag(draft, 'minion');
        mark();
        break;
      }
      case 'charge_modifier':
      case 'gain_charges': {
        if (draft.actions.some((a) => a.type === 'modifyCharges')) break;
        const n = firstNumber(text) ?? 1;
        const action: EffectAction = {
          type: 'modifyCharges',
          mode: verb === 'gain_charges' ? 'gain' : /\bnot consume|cannot consume|do not lose/i.test(text) ? 'prevent_spend' : /\bspend|consume|cost/i.test(text) ? 'spend' : 'gain',
          amount: n,
          allSpells: /\bspell|\bgem/i.test(text) || true,
        };
        addAction(draft, source, action, false);
        addDraftTag(draft, 'charges');
        mark();
        break;
      }
      case 'extra_turn': {
        if (draft.actions.some((a) => a.type === 'extraTurn')) break;
        const n = firstNumber(text) ?? 1;
        addAction(draft, source, { type: 'extraTurn', count: n, immediate: true, chance }, false);
        addDraftTag(draft, 'turn');
        mark();
        break;
      }
      case 'equipment_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /artifact|relic|statGain/i.test(a.rule))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        addAction(draft, source, ruleAction('statGain', value, { scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self', limitCategory: /\brelic/i.test(lower) ? 'relic' : 'artifact' }), false);
        addDraftTag(draft, 'equipment');
        mark();
        break;
      }
      case 'limit_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /Limit/.test(a.rule))) break;
        const n = firstNumber(text) ?? 1;
        const scope: ModifyRuleAction['scope'] = /\byour creatures|allies/i.test(lower) ? 'allies' : /\benem/i.test(lower) ? 'enemies' : 'self';
        const extraRepeat = /\b(?:additional|extra|more)\s+times?\b/i.test(text);
        if (/\bonly\s+attack\s+once\b/i.test(text)) {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope, limitCategory: 'single-attack-cap', note: text.trim() }, false);
          addAssumption(draft, 'parser.partial_text');
          addDraftTag(draft, 'limit');
          mark();
          break;
        }
        if (/\badditional\s+(?:creature|avatar|anointment)/i.test(text) || /\bonly\s+use\s+\d+\s+creatures?\b/i.test(text)
          || /\bcan\s+equip\s+\d+\s+additional\s+Anointments?\b/i.test(text)) {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'flat', value: n, scope, limitCategory: 'party-size-limit', note: text.trim() }, false);
          addAssumption(draft, 'parser.partial_text');
          addDraftTag(draft, 'limit');
          mark();
          break;
        }
        if (/\badditional\s+stacks?\b/i.test(text)) {
          addAction(draft, source, { type: 'modifyRule', rule: 'minionStacks', mode: 'flat', value: n, scope, note: text.trim() }, false);
          addDraftTag(draft, 'limit');
          mark();
          break;
        }
        if (/\bmaximum\s+of\s+\d+%\s+of.*health\b|\bdamage.{0,30}(?:exceed|prevented)\b|\bcannot\s+take\s+damage\s+that\s+exceeds\b/i.test(text)) {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope, limitCategory: 'damage-cap', note: text.trim() }, false);
          addAssumption(draft, 'parser.partial_text');
          addDraftTag(draft, 'limit');
          mark();
          break;
        }
        if (/\bmaximum\s+stat\s+limit|diminishing\s+returns|further\s+beyond\b/i.test(text)) {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'percent', value: pct ?? 0.1, scope, limitCategory: 'stat-gain-threshold-pct', note: text.trim() }, false);
          if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
          addAssumption(draft, 'parser.partial_text');
          addDraftTag(draft, 'limit');
          mark();
          break;
        }
        if (/\b(?:additional|extra|more)\s+times?\b|\bper\s+turn\b/i.test(text)) {
          const rule: RuleModifierKey = /\bresurrect/i.test(text) ? 'resurrectionLimit' : /\btrait/i.test(text) ? 'extraTraitLimit'
            : /attack/i.test(text) && extraRepeat ? 'extraAttackChance'
              : /\bcast/i.test(text) && extraRepeat ? 'extraCastChance' : 'actionLimit';
          addAction(draft, source, { type: 'modifyRule', rule, mode: 'flat', value: n, scope, chance }, false);
        } else {
          addAction(draft, source, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope, limitCategory: 'limit-note', note: text.trim() }, false);
          addAssumption(draft, 'parser.partial_text');
        }
        addDraftTag(draft, 'limit');
        mark();
        break;
      }
      case 'stat_rule': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /stat|damage/.test(a.rule))) break;
        const loss = /\blose|reduc|decreas|lower/i.test(text);
        addAction(draft, source, { type: 'modifyRule', rule: loss ? 'statLoss' : 'statGain', mode: 'percent', value: (loss ? -1 : 1) * (pct ?? PARSER_DEFAULTS.unstatedPercent), scope: /\byour creatures|allies/i.test(lower) ? 'allies' : /\benem/i.test(lower) ? 'enemies' : 'self' }, false);
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        addDraftTag(draft, 'stats');
        mark();
        break;
      }
      case 'healing_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && /heal/i.test(a.rule))) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        addAction(draft, source, ruleAction(/\breceived\b/i.test(text) ? 'healingReceived' : 'healingDone', /\bless|reduc/i.test(text) ? -value : value, { scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self' }), false);
        addDraftTag(draft, 'healing');
        mark();
        break;
      }
      case 'resource_gain': {
        if (draft.actions.some((a) => a.type === 'modifyRule' && a.rule === 'resourceGain')) break;
        addAction(draft, source, ruleAction('resourceGain', pct ?? PARSER_DEFAULTS.unstatedPercent, { scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self' }), false);
        mark();
        break;
      }
      case 'transform': {
        // Transformations cannot be represented safely with current primitives;
        // leave as unmodeled with an explicit reason.
        return false;
      }
      case 'trait_modifier': {
        if (draft.actions.some((a) => a.type === 'modifyRule' || a.type === 'grantTrait')) break;
        const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
        if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
        addAction(draft, source, ruleAction('other', value, { mode: 'percent', scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self', limitCategory: 'traitModifier', note: text }), false);
        addDraftTag(draft, 'trait');
        mark();
        break;
      }
      case 'other':
      case 'prevent_status_other':
        break;
      default:
        break;
    }
    if (added) before.push(verb);
  }

  // If no verb matched but statusInteractions imply an infliction/grant, apply statuses.
  // (Never fall back to applying statuses merely because status names appear in modifier text.)
  if (!added && allStatuses.length > 0 && verbs.includes('apply_status')) {
    const harmful = allStatuses.some((s) => getStatusDefinition(s)?.kind === 'debuff');
    addStatuses([], harmful ? 'debuff' : undefined);
    mark();
  }

  // Last-resort action inference from explicit magnitude wording even if verbs tags are missing.
  if (!added) {
    if (/\bdodge/i.test(text)) {
      const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
      if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
      const neg = /\bless|lower|never|cannot|can't/i.test(text);
      addAction(draft, source, {
        type: 'modifyDodge',
        mode: /\bnever|cannot|can't/i.test(text) ? 'set' : 'flat',
        value: /\bnever|cannot|can't/i.test(text) ? 0 : (neg ? -1 : 1) * value,
        independent: /\bindependent\b/i.test(text),
        scope: /\benem/i.test(lower) && !/\byour creatures/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
      }, false);
      addAssumption(draft, 'dodge.stacking');
      addDraftTag(draft, 'dodge');
      mark();
    } else if (/\bcritical|\bcrit\b/i.test(text)) {
      const value = pct ?? PARSER_DEFAULTS.unstatedPercent;
      if (pct == null) addAssumption(draft, 'parser.unstated_magnitude');
      addAssumption(draft, 'crit.damage_stacking');
      const neg = /\bless|lower|never|cannot|can't/i.test(text);
      addAction(draft, source, /\bcritical\s+damage\b/i.test(text) && !/\bchance\b/i.test(text)
        ? ruleAction('critDamage', (neg ? -1 : 1) * value, { scope: /\byour creatures|allies/i.test(lower) ? 'allies' : 'self' })
        : {
            type: 'modifyCrit',
            stat: 'chance',
            mode: /\bnever|cannot|can't/i.test(text) ? 'set' : 'flat',
            value: /\bnever|cannot|can't/i.test(text) ? 0 : (neg ? -1 : 1) * value,
            independent: /\bindependent\b/i.test(text),
            scope: /\benem/i.test(lower) && !/\byour creatures/i.test(lower) ? 'enemies' : /\byour creatures|allies/i.test(lower) ? 'allies' : 'self',
          }, false);
      addDraftTag(draft, 'crit');
      mark();
    } else if (pct != null && /\b(?:damage|attack|spell|heal|status|stat|turn|timeline|minion|charge|resurrect|kill|trait|card|relic|artifact|gem)\b/i.test(text) && /\b(?:more|less|increase[sd]?|reduce[sd]?|deal(?:s)?|take(?:s)?|gain(?:s)?|lose(?:s)?|powerful|chance)\b/i.test(text)) {
      // Only with an explicit printed magnitude and comparative effect wording.
      const topics: Array<[RegExp, RuleModifierKey]> = [
        [/\bheal/i, 'healingDone'],
        [/\bspell/i, 'spellDamage'],
        [/\battack/i, 'attackDamage'],
        [/\bindirect/i, 'indirectDamage'],
        [/\bdamage/i, 'damageDealt'],
        [/\bstatus|debuff|buff/i, 'statusPotency'],
        [/\bstat/i, 'statGain'],
        [/\bminion/i, 'minionEffectiveness'],
        [/\bcharge/i, 'resourceGain'],
        [/\bturn/i, 'actionLimit'],
      ];
      const found = topics.find(([re]) => re.test(text));
      if (found) {
        addAction(draft, source, {
          type: 'modifyRule',
          rule: found[1],
          mode: 'percent',
          value: /\bless|lower|reduc|decreas|lose/i.test(text) ? -pct : pct,
          scope: /\byour creatures|allies/i.test(lower) ? 'allies' : /\benem/i.test(lower) ? 'enemies' : 'self',
          limitCategory: 'fallback',
          note: text,
        }, false);
        mark();
      }
    }
  }
  if (added) {
    draft.meta.fallbackVerbs = before;
  }
  return added;
}

// ---------------------------------------------------------------------------
// Utility / non-combat classification
// ---------------------------------------------------------------------------

export interface UtilityClassification {
  utility: NonNullable<import('../ir').DoNothingAction['utility']>;
  reason: string;
  tags: string[];
}

const UTILITY_RULES: Array<{ re: RegExp; utility: UtilityClassification['utility']; reason: string; tags?: string[] }> = [
  { re: /\bnotoriety\b/i, utility: 'non_combat', reason: 'non-combat reward: notoriety', tags: ['utility', 'non-combat'] },
  { re: /\bglory\b(?!\s*(?:strike|spell))/i, utility: 'non_combat', reason: 'non-combat reward: glory', tags: ['utility', 'non-combat'] },
  { re: /\bexperience points?\b|\bexperience\b/i, utility: 'non_combat', reason: 'non-combat reward: experience', tags: ['utility', 'non-combat'] },
  { re: /\b(?:gain(?:s|ed)?|more|%|double)\b[^.;]*\bresources\b|\bresources?\s+from\s+(?:battles?|resource nodes?|realms?)\b/i, utility: 'non_combat', reason: 'non-combat reward: resources', tags: ['utility', 'non-combat'] },
  { re: /\b(?:gain(?:s|ed)?|more|%|double)\b[^.;]*\b(?:gold|shards?|brimstone|embers?|amber|crystal|essence|granite|power)\b|\b(?:gold|shards?|brimstone|embers?|amber|crystal|essence|granite|power)\b[^.;]*\b(?:from battles?|gained from)\b|\b(?:increases? the base amount of|chance to gain double)\b[^.;]*\bfrom battles?\b/i, utility: 'non_combat', reason: 'non-combat currency/reward', tags: ['utility', 'non-combat'] },
  { re: /\bdrop(?:s)?\b[^.;]*\bloot\b|\bloot\b|\breceive\s+treasure\b|\badditional\s+tickets?\b|\bbreakable\s+objects\b/i, utility: 'non_combat', reason: 'non-combat loot utility', tags: ['utility', 'non-combat'] },
  { re: /\bgain(?:s|ed)?\b[^.;]*\bfavor\b|\bfavor (?:rank|points|from|reward)\b/i, utility: 'non_combat', reason: 'non-combat reward: favor', tags: ['utility', 'non-combat'] },
  { re: /\b(?:treasure|chests?|drops?|loot|rarity|gambling|arena|cards?)\b[^.]*\b(?:chance|drop|spawn|gain|increase|more|higher|found|reward)/i, utility: 'non_combat', reason: 'non-combat loot/drop utility', tags: ['utility', 'non-combat'] },
  { re: /\bspawn\b/i, utility: 'non_combat', reason: 'spawn utility', tags: ['utility', 'non-combat'] },
  { re: /\bcrafting\b|\bblacksmith\b|\bmerchant\b|\bshop\b/i, utility: 'non_combat', reason: 'non-combat crafting/shop utility', tags: ['utility', 'non-combat'] },
  { re: /\b(?:godforge|evolves?\s+\d*%?\s*faster|herbling[^.;]*evolve|herbling to evolve|evolve to a higher tier)\b/i, utility: 'non_combat', reason: 'non-combat progression utility (Godforge/Herbling evolution)', tags: ['utility', 'non-combat'] },
  { re: /\bdo(?:es)? nothing\b/i, utility: 'flavor', reason: 'explicit no-op text', tags: ['utility', 'no-op'] },
  { re: /\b(?:quacking sound|makes? a .* sound|flavor text)\b/i, utility: 'flavor', reason: 'flavor text (no combat effect)', tags: ['utility', 'flavor'] },
];

export function classifyUtilityClause(text: string): UtilityClassification | null {
  const t = text.replace(/\s+/g, ' ').trim();
  for (const rule of UTILITY_RULES) {
    if (rule.re.test(t)) {
      return { utility: rule.utility, reason: rule.reason, tags: rule.tags ?? ['utility'] };
    }
  }
  return null;
}

/** Residual analysis: identify meaningful unmatched wording after action parsing. */
export function computeResidualText(draft: ClauseDraft): string {
  const chars = draft.workText.split('');
  for (const r of draft.ranges) {
    for (let i = Math.max(0, r.start); i < Math.min(chars.length, r.end); i += 1) chars[i] = ' ';
  }
  for (const r of draft.actionRanges) {
    for (let i = Math.max(0, r.start); i < Math.min(chars.length, r.end); i += 1) chars[i] = ' ';
  }
  return chars.join('').replace(/\s+/g, ' ').trim();
}

const RESIDUAL_STOPWORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'its', 'their', 'your', 'our', 'his', 'her', 'they',
  'it', 'them', 'itself', 'themselves', 'and', 'or', 'but', 'if', 'then', 'than', 'so', 'of', 'to', 'for',
  'with', 'without', 'from', 'into', 'onto', 'on', 'in', 'at', 'by', 'as', 'is', 'are', 'was', 'were', 'be',
  'been', 'being', 'has', 'have', 'had', 'do', 'does', 'did', 'can', 'could', 'will', 'would', 'may', 'might',
  'must', 'shall', 'should', 'not', 'no', 'any', 'all', 'each', 'every', 'other', 'another', 'more', 'less',
  'most', 'least', 'additional', 'extra', 'same', 'different', 'one', 'two', 'three', 'four', 'five', 'six',
  'once', 'twice', 'per', 'also', 'only', 'both', 'either', 'while', 'when', 'after', 'before', 'during', 'until',
  'up', 'out', 'down', 'over', 'under', 'again', 'further', 'here', 'there', 'where', 'why', 'how', 'what',
  'which', 'who', 'whom', 'whose', 'such', 'very', 'too', 'just', 'now', 'even', 'still', 'ever', 'never', 'always',
  'creature', 'creatures', 'enemy', 'enemies', 'ally', 'allies', 'target', 'targets', 'card', 'cards', 'spell',
  'spells', 'spell gems', 'gem', 'gems', 'attack', 'attacks', 'buff', 'buffs', 'debuff', 'debuffs', 'status',
  'statuses', 'turn', 'turns', 'time', 'times', 'damage', 'health', 'hp', 'stats', 'stat', 'point', 'points',
  'amount', 'way', 'ways', 'type', 'types', 'round', 'rounds', 'effect', 'effects', 'source', 'sources', 'battle',
  'battles', 'current', 'maximum', 'max', 'base', 'random', 'randomly', 'first', 'last', 'next', 'own', 'owner',
  'trait', 'traits', 'perk', 'perks', 'relic', 'relics', 'artifact', 'artifacts', 'minion', 'minions', 'charge',
  'charges', 'timeline', 'position', 'slot', 'slots', 'half', 'top', 'bottom', 'left', 'right', 'adjacent', 'living',
  'dead', 'alive', 'new', 'active', 'inactive', 'may', 'gain', 'gains', 'gaining', 'gained', 'deal', 'deals',
  'dealing', 'take', 'takes', 'taking', 'taken', 'cause', 'causes', 'make', 'makes', 'made', 'use', 'uses', 'used',
  'using', 'apply', 'applies', 'applied', 'inflict', 'inflicts', 'afflict', 'afflicts', 'receive', 'receives',
  'received', 'get', 'gets', 'getting', 'give', 'gives', 'given', 'grant', 'grants', 'granted', 'trigger', 'triggers',
  'triggered', 'activate', 'activates', 'activated', 'act', 'acts', 'acted', 'action', 'actions', 'ability',
  'abilities', 'chance', 'independent', 'other', 'additional', 'more', 'less', 'twice', 'time', 'times',
  'caster', 'bearer', 'holder', 'user', 'wielder', 'source', 'attacker', 'defender', 'enemies', 'allies',
  'their', 'theyre', 'creatures', "creature", 'this', 'that', 'these', 'those', 's', 't', 'd', 'll', 're', 've',
  'has', 'have', 'had', 'do', 'does', 'did', 'can', 'cannot', 'could', 'will', 'would', 'may', 'might', 'must',
  'theyr', 'its', 'their', 'your', 'our', 'his', 'her', 'my', 'mine', 'yours', 'theirs', 'hers', 'ours',
  'addition', 'also', 'instead', 'lowest', 'highest', 'remaining', 'equipped', 'topmost', 'top-most', 'bottom-most',
  'on-attack', 'on-cast', 'on-defend', 'on-provoke', 'most', 'recent', 'same', 'such', 'each', 'every', 'any',
  'second', 'third', 'fourth', 'fifth', 'sixth', 'additional', 'extra', 'other', 'another', 'all', 'both',
  'low', 'high', 'powerful', 'damaging', 'healing', 'buffing', 'random', 'permanent', 'temporary', 'unique',
]);

/** Return true when the residual contains meaningful effect wording not mapped. */
export function residualIsSignificant(residual: string): boolean {
  if (!residual) return false;
  const tokens = residual
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/['’]/g, '')
    .replace(/[0-9]+(?:\.[0-9]+)?%?/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !RESIDUAL_STOPWORDS.has(w));
  if (tokens.length === 0) return false;
  // Detect explicit effect-bearing keywords or 2+ content tokens.
  const effectWords = /^(?:immune|prevent|negat|copy|steal|share|transform|convert|swap|revive|resurrect|summon|minion|timeline|extra|damage|heal|status|buff|debuff|dodge|critical|crit|block|ignore|resist|redirect|reflect|counter|detonate|seal|unseal|cast|spawn|gain|gains|lose|loses|reduce|reduces|increase|increases|lower|lowers|deal|deals|take|takes|afflict|afflicts|trigger|triggers|activate|activates|double|doubles|triple|halve|add|adds|remove|removes|prevent|prevents)/;
  return tokens.some((w) => effectWords.test(w)) || tokens.length >= 2;
}
