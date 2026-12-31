/**
 * Action pattern library: converts normalized clause working text into concrete
 * EffectIR actions (statuses, damage, stats, healing, timeline, minions, rule
 * modifiers, etc.). Patterns claim their matched ranges; unmatched wording is
 * handled by the tag-based approximate fallback and residual analysis.
 */

import {
  SPELL_TIERS,
  type SpellTier,
} from '../assumptions';
import type {
  ActionType,
  DealDamageAction,
  EffectAction,
  EffectCondition,
  ModifyRuleAction,
  RuleModifierKey,
  RuleModifierScope,
  ScalingAmount,
  ScalingBasis,
  ScalingExpr,
  TargetSelector,
} from '../ir';
import {
  CLASS_NAMES,
  PARSER_DEFAULTS,
  QUALITATIVE_HEAL_PCT,
  STATUS_LIST_PATTERN,
  STAT_WORDS,
  damageKindFromText,
  extractClass,
  extractStatuses,
  extractStats,
  inferTargetFromTags,
  numberFromWord,
  parsePercent,
  scalingForStat,
  targetFromPhrase,
  tierFromWord,
} from '../effectLexicon';
import { normalizeStatusId, type StatusId } from '../statusRegistry';
import {
  addAssumption,
  addCondition,
  addDraftTag,
  isActionRangeOverlap,
  markResidual,
  type ClauseDraft,
  type EffectSourceInfo,
} from './shared';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function pushAction(
  draft: ClauseDraft,
  action: EffectAction,
  range?: { start: number; end: number },
): number {
  const key = JSON.stringify(action);
  let idx = draft.actions.findIndex((a) => JSON.stringify(a) === key);
  if (idx < 0) {
    idx = draft.actions.length;
    draft.actions.push(action);
  }
  if (range) {
    draft.actionRanges.push({ start: range.start, end: range.end, actionIndex: idx });
  }
  return idx;
}

function pushActions(
  draft: ClauseDraft,
  actions: EffectAction[],
  range: { start: number; end: number },
): void {
  for (const action of actions) pushAction(draft, action, range);
}

function overlaps(draft: ClauseDraft, start: number, end: number): boolean {
  return isActionRangeOverlap(draft, start, end);
}

/** Trigger-category gate for actionChance rules named by the effect text (attack/cast/defend/turn etc.). */
function actionChanceTriggerFilter(text: string): string[] | undefined {
  const cats = new Set<string>();
  const t = text.toLowerCase();
  if (/\bstart[- ]of[- ](?:the\s+|their\s+|its\s+|each\s+)?turn\b|\bstart-of-turn\b/.test(t)) cats.add('turn_start');
  if (/\bend[- ]of[- ](?:the\s+|their\s+|its\s+|each\s+)?turn\b|\bend-of-turn\b/.test(t)) cats.add('turn_end');
  const attacked = /\bwhen[- ]attacked\b|\bafter [^.;]{0,30}\bis attacked\b|\bwhen attacked\b/.test(t);
  if (/\bon-attack\b/.test(t) || (/\battacks?\b|\battack\b/.test(t) && !attacked)) cats.add('attack');
  if (attacked) cats.add('attacked');
  if (/\bon-cast\b|\bcasts?\b|\bcast a spell\b/.test(t)) cats.add('cast');
  if (/\bon-defend\b|\bdefends?\b/.test(t)) cats.add('defend');
  if (/\bon-provoke\b|\bprovokes?\b/.test(t)) cats.add('provoke');
  if (/\bon-critical\b|\bcritical damage\b|\bcritically\b|\bcritical\b/.test(t)) cats.add('critical');
  if (/\bon-dodge\b|\bdodges?\b/.test(t)) cats.add('dodge');
  if (/\bon-heal\b|\bheals?\b|\bhealed\b/.test(t)) cats.add('heal');
  if (/\bon-death\b|\bdies?\b|\bkilled\b|\bwhen dead\b/.test(t)) cats.add('death');
  if (/\bon-resurrect\b|\bresurrect/.test(t)) cats.add('resurrect');
  if (/\bon-buff\b|\bgain(?:s|ed)? a buff\b/.test(t)) cats.add('buff');
  if (/\bon-debuff\b|\b(?:gain|receive)(?:s|d)? a debuff\b/.test(t)) cats.add('debuff');
  if (/\bon-minion\b|\bminion/.test(t)) cats.add('minion');
  if (/\binnate traits?\b/.test(t)) cats.add('innate');
  return cats.size > 0 ? [...cats] : undefined;
}

function resolveScope(text: string, tags: Record<string, string[]> | undefined, fallback: RuleModifierScope = 'self'): RuleModifierScope {
  const t = text.toLowerCase();
  if (/\ball creatures\b|\bevery creature\b/.test(t)) return 'allCreatures';
  if (/\benem(?:y|ies)\b/.test(t) && !/\byour creatures\b|\bthis creature\b/.test(t)) return 'enemies';
  if (/\byour creatures\b|\ballies\b|\byour party\b|\byour other creatures\b/.test(t)) return 'allies';
  if (/\bthis creature\b|\bthe bearer\b|\bbearer\b|\bcaster\b|\bitself\b/.test(t)) return 'self';
  const targets = tags?.targets ?? [];
  if (targets.some((x) => x === 'allies' || x === 'other' || x === 'adjacent_allies')) return 'allies';
  if (targets.some((x) => x === 'enemies' || x === 'random_enemy' || x === 'enemy' || x === 'adjacent_enemies')) return 'enemies';
  return fallback;
}

function actionTarget(
  draft: ClauseDraft,
  source: EffectSourceInfo,
  start: number,
  end: number,
  explicitPhrase?: string,
  kind: 'harmful' | 'beneficial' | 'self' | 'dead' | 'attacker' = 'harmful',
): { target: TargetSelector; inferred: boolean } {
  if (explicitPhrase) {
    const t = targetFromPhrase(explicitPhrase, { text: explicitPhrase, spell: source.sourceKind === 'spell', tagTargets: source.dataTags?.targets });
    if (t) return { target: t, inferred: false };
  }
  const localStart = Math.max(0, start - 80);
  const localEnd = Math.min(draft.normText.length, end + 50);
  const local = draft.normText.slice(localStart, localEnd);
  // Strongest explicit mentions around the action.
  const checks: Array<{ re: RegExp; target: TargetSelector }> = [
    { re: /\b(?:adjacent allies|allies adjacent to (?:it|this creature))\b/i, target: { kind: 'adjacentAllies', of: 'self' } },
    { re: /\badjacent enemies\b|\benemies adjacent to (?:the target|it)\b/i, target: { kind: 'adjacentEnemies', of: 'self' } },
    { re: /\brandom enemies\b|\ba random enemy\b|\brandom enemy\b/i, target: { kind: 'randomEnemy' } },
    { re: /\ba random ally\b|\brandom ally\b/i, target: { kind: 'randomAlly' } },
    { re: /\bdead all(?:y|ies)\b|\bdead creature\b/i, target: { kind: 'deadAlly' } },
    { re: /\ball enemies\b|\beach enemy\b|\bevery enemy\b|\benemies\b|\benemy creatures\b/i, target: { kind: 'allEnemies' } },
    { re: /\byour other creatures\b|\bother allies\b/i, target: { kind: 'allAllies', excludeSelf: true } },
    { re: /\byour creatures\b|\ballies\b|\byour party\b/i, target: { kind: 'allAllies' } },
    { re: /\bthe target\b|\btarget\b/i, target: { kind: source.sourceKind === 'spell' ? 'spellTarget' : 'primaryTarget' } },
    { re: /\bthe attacker\b|\battacker\b/i, target: { kind: 'attacker' } },
    { re: /\bthis creature\b|\bthe bearer\b|\bbearer\b|\bcaster\b|\bitself\b|\bit\b/i, target: { kind: 'self' } },
  ];
  // Prefer target mentioned closest before the verb, unless the action phrase itself names a target.
  for (const c of checks) {
    const combined = `${local}`;
    if (c.re.test(combined)) {
      // For "X gains Y", the subject closest before the verb is the target.
      const before = draft.normText.slice(Math.max(0, start - 60), start);
      const bm = c.re.exec(before);
      if (bm) return { target: c.target, inferred: false };
      if (kind === 'harmful' && (c.target.kind === 'self')) continue;
      if (kind === 'beneficial' && (c.target.kind === 'allEnemies' || c.target.kind === 'randomEnemy')) continue;
      return { target: c.target, inferred: false };
    }
  }
  if (kind === 'self') return { target: { kind: 'self' }, inferred: false };
  if (kind === 'dead') return { target: { kind: 'deadAlly' }, inferred: false };
  if (kind === 'attacker') return { target: { kind: 'attacker' }, inferred: false };
  const fromTags = inferTargetFromTags(source.dataTags?.targets);
  if (fromTags) {
    if (kind === 'harmful' && (fromTags.kind === 'self' || fromTags.kind === 'allAllies')) {
      return { target: { kind: source.sourceKind === 'spell' ? 'spellTarget' : 'primaryTarget' }, inferred: true };
    }
    if (kind === 'beneficial' && (fromTags.kind === 'allEnemies' || fromTags.kind === 'randomEnemy')) {
      return { target: { kind: 'allAllies' }, inferred: true };
    }
    return { target: fromTags, inferred: true };
  }
  if (source.sourceKind === 'spell') {
    return { target: { kind: kind === 'beneficial' ? 'self' : 'spellTarget' }, inferred: false };
  }
  return { target: { kind: kind === 'beneficial' ? 'self' : 'allEnemies' }, inferred: false };
}

function applyTarget(draft: ClauseDraft, source: EffectSourceInfo, action: EffectAction, kind: 'harmful' | 'beneficial' | 'self' | 'dead' | 'attacker', explicitPhrase?: string, start = 0, end = 0): void {
  if (!action.targetOverride) {
    const t = actionTarget(draft, source, start, end, explicitPhrase, kind);
    action.targetOverride = t.target;
    if (t.inferred) addAssumption(draft, 'parser.default_target');
  }
  if (!draft.target) draft.target = action.targetOverride;
}

function baseScaling(scaling: ScalingBasis, value: number, extra: Partial<ScalingAmount> = {}): ScalingAmount {
  return { scaling, value, ...extra };
}

// ---------------------------------------------------------------------------
// Scaling phrase parser ("X% of its current health", "100% of its defense")
// ---------------------------------------------------------------------------

export function parseScalingPhrase(phrase: string, opts: { defaultFrom?: 'self' | 'target'; subjectTakes?: boolean } = {}): ScalingAmount {
  const p = phrase.toLowerCase();
  const defaultFrom = opts.defaultFrom ?? 'self';
  const from = (): 'self' | 'target' => {
    if (/\bthe target's\b|\btarget's\b/.test(p)) return 'target';
    if (/\bthis creature's\b|\bthe bearer's\b|\bcaster's\b|\btheir\b|\bits\b/.test(p)) {
      if (/\bthe target's\b|\benemy's\b/.test(p)) return 'target';
      if (opts.subjectTakes) return 'target';
      return defaultFrom;
    }
    if (/\benemy's\b/.test(p)) return 'target';
    return defaultFrom;
  };
  const poolMatch = /(current health|current hp|maximum health|max health|missing health|maximum hp|health|attack|intelligence|defense|speed|highest stat|lowest stat|barrier(?: strength| potency)?|artifact'?s? stat total|stat slots?|damage dealt|damage taken|healing done|healing received)/i.exec(phrase);
  const kw = poolMatch?.[1]?.toLowerCase() ?? '';
  if (/damage dealt/.test(kw)) return baseScaling('damageDealt', 1, { from: from() });
  if (/healing done/.test(kw)) return baseScaling('healingDone', 1, { from: from() });
  if (/damage taken/.test(kw)) return baseScaling('custom', 1, { from: from(), formula: 'damage taken' });
  if (/barrier/.test(kw)) return baseScaling(from() === 'target' ? 'targetBarrier' : 'barrierPotency', 1, { from: from() });
  if (/stat slots?/.test(kw)) return baseScaling('statSlotTotal', 1, { from: from() });
  if (/artifact'?s? stat total/.test(kw)) return baseScaling('artifactStatTotal', 1, { from: from() });
  if (/missing health/.test(kw)) return baseScaling(from() === 'target' ? 'targetMissingHp' : 'missingHp', 1, { from: from() });
  if (/current health|current hp/.test(kw)) return baseScaling(from() === 'target' ? 'targetCurrentHp' : 'currentHp', 1, { from: from() });
  if (/maximum health|max health|maximum hp/.test(kw)) return baseScaling(from() === 'target' ? 'targetMaxHp' : 'maxHp', 1, { from: from() });
  if (/highest stat/.test(kw)) return baseScaling('highestStat', 1, { from: from() });
  if (/lowest stat/.test(kw)) return baseScaling('lowestStat', 1, { from: from() });
  if (kw && kw in STAT_WORDS) {
    const stat = STAT_WORDS[kw];
    if (from() === 'target') {
      if (stat === 'attack') return baseScaling('targetAttack', 1);
      if (stat === 'intelligence') return baseScaling('targetIntelligence', 1);
      if (stat === 'defense') return baseScaling('targetDefense', 1);
      if (stat === 'speed') return baseScaling('targetSpeed', 1);
    }
    return scalingForStat(stat, 1, from());
  }
  return baseScaling('highestStat', 1, { from: from() });
}

// ---------------------------------------------------------------------------
// Spell damage / attacks
// ---------------------------------------------------------------------------

function parseSpellDamageQualitative(draft: ClauseDraft, source: EffectSourceInfo): void {
  const re = /\b(?:deal(?:s|ing)?|take(?:s|n)?|taking|dealing|inflict(?:s|ed)?|takes?)?\s*(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+damage\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(draft.workText)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // "Barrier that absorbs a large amount of damage" is a Barrier grant, not damage dealt.
    const beforeDamage = draft.normText.slice(Math.max(0, start - 24), start);
    if (/\babsorbs?\s*(?:up\s+to\s+)?(?:a\s+|an\s+)?$/i.test(beforeDamage)) continue;
    const word = m[1].toLowerCase();
    const tier: SpellTier = tierFromWord(word);
    // Find hits/continuous from nearby text.
    const before = draft.normText.slice(Math.max(0, start - 40), start);
    const after = draft.normText.slice(end, Math.min(draft.normText.length, end + 60));
    let hits = 1;
    const timesAfter = /^(\s+)(\d+|once|twice|three times|two times)\s+times?\b/i.exec(after);
    const timesBefore = /(\d+)\s+times?\s*$/i.exec(before);
    if (timesAfter) hits = numberFromWord(timesAfter[2]) ?? 1;
    else if (timesBefore) hits = Number(timesBefore[1]);
    const continuous = /\bcontinuously\b/i.test(after) || /\bcontinuously\b/i.test(before) || /\bcontinuously\b/i.test(m[0]);
    if (continuous) {
      draft.meta.continuous = true;
      addAssumption(draft, 'parser.unstated_magnitude');
      draft.notes.push('continuous damage modeled as one hit per activation');
    }
    let targetPhrase: string | undefined;
    const targetM = /\b(?:deal(?:s|ing)?|take(?:s|n)?|dealing|taking)\s+(?:[^.;]{0,35}?)\bto\s+(all enemies|each enemy|enemies|the target|target|random enemies?|a random enemy|all creatures|your creatures|allies|caster)\b/i.exec(
      draft.normText.slice(Math.max(0, start - 80), end + 20),
    );
    if (targetM) targetPhrase = targetM[1];
    if (!targetPhrase) {
      const subj = draft.normText.slice(Math.max(0, start - 70), start);
      if (/\ball enemies\b|\beach enemy\b|\benemies\b/i.test(subj)) targetPhrase = 'enemies';
      else if (/\btarget takes?\b|\bthe target takes?\b|\btarget\b/i.test(subj)) targetPhrase = 'target';
      else if (/\ball creatures\b/i.test(subj)) targetPhrase = 'all creatures';
      else if (/\bcaster\b/i.test(subj)) targetPhrase = 'caster';
      else if (/\byour creatures\b|\ballies\b/i.test(subj)) targetPhrase = 'your creatures';
    }
    // "or a massive amount of damage if ..." -> conditional second damage handled naturally
    const action: DealDamageAction = {
      type: 'dealDamage',
      damageKind: 'spell',
      amount: baseScaling('stat', tier.potency, {
        stat: 'intelligence',
        from: 'actor',
        formula: `${tier.label} spell damage (${Math.round(tier.potency * 100)}% potency)`,
      }),
      hits: hits > 1 ? hits : undefined,
      spellId: source.sourceKind === 'spell' ? source.sourceId : undefined,
      spellName: source.sourceKind === 'spell' ? source.name : undefined,
      tags: ['spell', tier.key, ...(hits > 1 ? ['multi-hit'] : [])],
    };
    if (source.spellClass) action.note = `${source.spellClass} spell`;
    applyTarget(draft, source, action, /\b(?:your creatures|allies|caster)\b/i.test(targetPhrase ?? '') && /\b(?:defend|heal|shield)\b/i.test(draft.normText) ? 'beneficial' : 'harmful', targetPhrase, start, end);
    if (source.sourceKind === 'spell' && source.meta?.spellTargets) {
      // keep explicit target inferred from spell text; targetOverride set above
    }
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', 'spell');
    // consume trailing "N times" token from residual
    if (timesAfter) {
      const tStart = end;
      const tEnd = end + timesAfter[0].length;
      draft.ranges.push({ start: tStart, end: tEnd, kind: 'action' });
    }
  }
}

function parseAttackActions(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  // Multi-hit / percentage-normal-damage attack actions.
  const attackMoveRe = /\b(?:attacks?|attacking)\b([^.;]{0,90}?)(?:\bfor\s+(\d+(?:\.\d+)?)%\s+normal\s+damage|\b(\d+(?:\.\d+)?)%\s+normal\s+damage)/gi;
  let m: RegExpExecArray | null;
  while ((m = attackMoveRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pctMatch = m[2] ?? m[3];
    const pct = Number(pctMatch) / 100;
    const timesM = /\b(\d+|one|two|three|four|five|six)\s+times\b/i.exec(m[1]);
    const hits = timesM ? numberFromWord(timesM[1]) ?? 1 : 1;
    const before = draft.normText.slice(Math.max(0, start - 20), start);
    if (/\bcounter-?$/i.test(before) || /^counter/i.test(draft.normText.slice(start, end))) continue;
    let targetPhrase: string | undefined;
    if (/\brandom enem/i.test(m[0])) targetPhrase = 'random enemy';
    else if (/\ball enem/i.test(m[0])) targetPhrase = 'all enemies';
    else if (/\bthe enemy\b/i.test(m[0])) targetPhrase = 'enemy';
    else if (/\bthe target\b/i.test(m[0])) targetPhrase = 'target';
    else if (/\bcaster\b/i.test(m[0])) targetPhrase = 'caster';
    const action: EffectAction = {
      type: 'attack',
      mode: /\badditional\b/i.test(m[0]) ? 'additional' : 'normal',
      hits: hits > 1 ? hits : undefined,
      multiplier: pct,
      canDodge: !/cannot be dodged/i.test(draft.normText),
      canCrit: !/cannot deal critical|always deal critical/i.test(draft.normText) ? undefined : true,
    };
    applyTarget(draft, source, action, targetPhrase && /caster/.test(targetPhrase) ? 'self' : 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack');
  }

  // "attacks the enemy 2 times" / "attacks random enemies 3 times" / "attacks a total of 4 times"
  const multiAttackRe = /\b(?:attacks?|attacking)\s+([^.;]{0,70}?)\b(\d+|one|two|three|four|five|six)\s+times\b/gi;
  while ((m = multiAttackRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\bfor\s+\d+(?:\.\d+)?%\s+normal damage\b/i.test(m[0])) continue;
    const hits = numberFromWord(m[2]) ?? 1;
    const action: EffectAction = {
      type: 'attack',
      mode: 'normal',
      hits,
      multiplier: 1,
    };
    const tp = /\brandom enem/i.test(m[1])
      ? 'random enemy'
      : /\ball enem/i.test(m[1])
        ? 'all enemies'
        : /\benem/i.test(m[1])
          ? 'enemy'
          : /\btarget\b/i.test(m[1])
            ? 'target'
            : undefined;
    applyTarget(draft, source, action, 'harmful', tp, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack');
  }

  // "attacks the enemy" (triggered additional attack) without extra/time/counter wording.
  const simpleAttackRe = /\b(?:it\s+|they\s+|this creature\s+|caster\s+|the bearer\s+|relic\s+)?attacks?\s+(?:the enemy|an enemy|a random enemy|random enemies|the target|it|them|that enemy|all enemies|each enemy)\b(?!\s+(?:deal|for\s+\d+%\s+normal|\d+\s+times))/gi;
  while ((m = simpleAttackRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\b(?:when|after|if|while|before)\b/i.test(draft.normText.slice(Math.max(0, start - 25), start))) continue;
    const action: EffectAction = {
      type: 'attack',
      mode: /\battacks?\s+it\b|\battacks?\s+the enemy\b/i.test(m[0]) ? 'additional' : 'normal',
      hits: 1,
      multiplier: 1,
    };
    const tp = /random enem/i.test(m[0]) ? 'random enemy' : /all enem|each enem/i.test(m[0]) ? 'all enemies' : /the target\b/i.test(m[0]) ? 'target' : 'enemy';
    applyTarget(draft, source, action, 'harmful', tp, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack');
  }

  // Counter-attacks / retaliate.
  const counterRe = /\bcounter-?attacks?\b(?:\s+for\s+(\d+(?:\.\d+)?)%\s+normal damage)?/gi;
  while ((m = counterRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'extraAttack',
      kind: 'retaliate',
      count: 1,
      multiplier: m[1] ? Number(m[1]) / 100 : 1,
    };
    applyTarget(draft, source, action, 'harmful', 'enemy', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'counter', 'attack');
  }
  if (/\bretaliat/i.test(draft.normText) && !draft.actions.some((a) => a.type === 'extraAttack' && a.kind === 'retaliate')) {
    const rm = /retaliat\w*[^.;]{0,30}?(\d+(?:\.\d+)?)%[^.;]{0,20}normal damage/i.exec(draft.normText);
    const action: EffectAction = { type: 'extraAttack', kind: 'retaliate', count: 1, multiplier: rm ? Number(rm[1]) / 100 : 1 };
    applyTarget(draft, source, action, 'harmful', 'enemy');
    pushAction(draft, action);
    if (!rm) addAssumption(draft, 'parser.unstated_magnitude');
    addDraftTag(draft, 'counter', 'attack');
  }

  // Standalone "X% normal damage" phrase (e.g. "Each attack deals 15% normal damage").
  const normalRe = /\b(\d+(?:\.\d+)?)%\s+normal damage\b/gi;
  while ((m = normalRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'attack',
      mode: 'normal',
      hits: 1,
      multiplier: Number(m[1]) / 100,
    };
    applyTarget(draft, source, action, 'harmful');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack');
  }
}

// ---------------------------------------------------------------------------
// Status application / removal / random status / copy
// ---------------------------------------------------------------------------

function parseStatusApplications(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;

  // 0. Immunity / negation first so "immune to Burning" is not parsed as applying Burning.
  const immuneRe = new RegExp(
    `\\b(?:immune to|can(?:'t|not) be afflicted with|can(?:'t|not) receive|cannot be given|unaffected by|resistant to)\\s+((?:all\\s+|any\\s+)?(?:debuffs?|buffs?|status effects?|${STATUS_LIST_PATTERN}))`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = immuneRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const phrase = m[1];
    const statuses = extractStatuses(phrase);
    const scope = resolveScope(draft.normText.slice(Math.max(0, start - 60), start), source.dataTags, 'self');
    if (statuses.length > 0) {
      for (const st of statuses) {
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule: 'statusImmunity',
          mode: 'flag',
          flag: true,
          status: st,
          scope,
          note: `immune to ${st}`,
        };
        pushAction(draft, action, { start, end });
      }
    } else if (/debuff/i.test(phrase)) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusImmunity',
        mode: 'percent',
        value: 1,
        limitCategory: 'debuff',
        scope,
        note: 'immune to debuffs',
      };
      pushAction(draft, action, { start, end });
    } else if (/buff/i.test(phrase)) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusImmunity',
        mode: 'percent',
        value: 1,
        limitCategory: 'buff',
        scope,
        note: 'immune to buffs',
      };
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'status', 'immunity');
  }

  // 1. "afflicts <target> with <statuses>" / "inflicts ... with"
  const afflictRe = new RegExp(
    `\\b(?:afflict(?:s|ed|ing)?|inflict(?:s|ed|ing)?)\\s+(?:(?:the|a|an|each|all|every|random|that|those|its|their|your)\\s+)?([A-Za-z][A-Za-z' ]{0,32}?)\\s+with\\s+((?:a\\s+)?(?:random\\s+)?(?:buff|debuff|status)(?:es)?|${STATUS_LIST_PATTERN}|(?:both\\s+|either\\s+)?${STATUS_LIST_PATTERN})(?:\\s+(?:for|each|and|or)\\b[^.;]*)?`,
    'gi',
  );
  while ((m = afflictRe.exec(text)) !== null) {
    let start = m.index;
    let end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const tailTrim = /^((?:(?:a\s+)?(?:random\s+)?(?:buff|debuff|status)(?:es)?|(?:both\s+|either\s+)?[A-Za-z]+(?:[ ,]+(?:and|or)?\s*[A-Za-z]+)*))/i.exec(m[2] ?? '');
    const statusPhrase = m[2];
    // Restrict claimed range to the status list portion when a trailing clause follows.
    const statusMatchEnd = statusPhrase
      ? m.index + m[0].indexOf(statusPhrase) + statusPhrase.length
      : end;
    end = Math.min(end, statusMatchEnd);
    const targetPhrase = m[1].trim();
    const chanceInPhrase = /\b(\d+(?:\.\d+)?)%\s+chance\b/i.exec(m[0]);
    const result = applyStatusPhrase(draft, source, statusPhrase, targetPhrase ?? undefined, start, end, { harmful: true, chance: chanceInPhrase ? Number(chanceInPhrase[1]) / 100 : undefined });
    if (result) {
      pushRanges(draft, result, start, end);
    }
    void tailTrim;
  }

  // 2. "<target> is/are/be afflicted with <statuses>" and "gets afflicted with"
  const afflictedRe = new RegExp(
    `\\b(?:is|are|be|being|gets?|becomes?)\\s+(?:afflicted|inflicted)\\s+with\\s+((?:a\\s+)?(?:random\\s+)?(?:buff|debuff|status)(?:es)?|(?:both\\s+|either\\s+)?${STATUS_LIST_PATTERN})`,
    'gi',
  );
  while ((m = afflictedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    const targetPhrase = lastSubjectPhrase(before) ?? undefined;
    const chanceM = /(\d+(?:\.\d+)?)%\s+chance\s+to\s*$/i.exec(before);
    const result = applyStatusPhrase(draft, source, m[1], targetPhrase, start, end, { harmful: true, chance: chanceM ? Number(chanceM[1]) / 100 : undefined });
    if (result) pushRanges(draft, result, start, end);
  }

  // 2b. "grant/give <target> <statuses>" e.g. "grant this creature Shelled".
  const grantStatusRe = new RegExp(
    `\\b(?:grant(?:s|ed|ing)?|give(?:s)?|bestow(?:s)?)\\s+(?:the\\s+|a\\s+|an\\s+)?([A-Za-z][A-Za-z' ]{0,26}?)\\s+((?:a\\s+)?(?:random\\s+)?(?:buff|debuff|status)(?:es)?|(?:both\\s+|either\\s+)?${STATUS_LIST_PATTERN})`,
    'gi',
  );
  while ((m = grantStatusRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const targetPhrase = m[1].trim();
    const statusPhrase = m[2];
    const harmful = /\benem/i.test(targetPhrase);
    const result = applyStatusPhrase(draft, source, statusPhrase, targetPhrase, start, end, { harmful });
    if (result) pushRanges(draft, result, start, end);
  }

  // 3. "<target> gains/has/receives/always have/start battle with <statuses>"
  const gainRe = new RegExp(
    `\\b(?:gain(?:s|ed|ing)?|receives?|receiving|gets?|has|have|always\\s+have|always\\s+has|start(?:s|ed)?\\s+(?:the\\s+)?battles?\\s+with|begin(?:s)?\\s+(?:the\\s+)?battle\\s+with)\\s+((?:a\\s+)?(?:random\\s+)?(?:buff|debuff|status)(?:es)?(?:\\s*\\([^)]*\\))?|(?:both\\s+|either\\s+)?${STATUS_LIST_PATTERN})`,
    'gi',
  );
  while ((m = gainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const prefixFull = draft.normText.slice(Math.max(0, start - 70), end);
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    // Determine if this is a harmful affliction ("enemies gain ...") or beneficial ("your creatures gain ...").
    const phraseBefore = before;
    const isAlways = /always\s+h(a|as)ve/i.test(m[0]);
    const isStartBattle = /start(?:s|ed)?\s+(?:the\s+)?battles?|begin(?:s)?\s+(?:the\s+)?battle/i.test(m[0]);
    const targetPhrase = lastSubjectPhrase(before);
    let harmful = false;
    if (targetPhrase && /\benem/i.test(targetPhrase)) harmful = true;
    const statusPhrase = m[1];
    if (isAlways && !draft.explicitTrigger) {
      draft.trigger = 'battle_start';
      draft.explicitTrigger = true;
      draft.meta.always = true;
      addAssumption(draft, 'parser.default_timing');
    }
    if (isStartBattle) {
      if (!draft.explicitTrigger) {
        draft.trigger = 'battle_start';
        draft.explicitTrigger = true;
      }
      draft.meta.startsBattle = true;
    }
    const result = applyStatusPhrase(draft, source, statusPhrase, targetPhrase ?? undefined, start, end, {
      harmful,
      duration: isAlways || isStartBattle ? 'permanent' : undefined,
    });
    if (result) pushRanges(draft, result, start, end);
    void prefixFull;
  }

  // 4. "targets with <status>" not action; handled by conditions.

  // 5. "remove/dispel/cleanse/steal/copy buffs/debuffs/statuses"
  parseStatusRemovalAndCopy(draft, source);

  // 6. Status-specific modifiers: "Burning deals X% more damage", "Weak debuffs are X% more effective"
  parseStatusModifiers(draft, source);
}

function lastSubjectPhrase(before: string): string | null {
  const matches: Array<{ idx: number; phrase: string }> = [];
  const patterns: RegExp[] = [
    /\b(all enemies|each enemy|enemies|an enemy|the enemy|enemy creatures?)\b/gi,
    /\b(your creatures|allies|your other creatures|all creatures|every creature|the target|target|this creature|the bearer|bearer|caster|it|they|them|random enemy|a random enemy|adjacent allies|adjacent enemies)\b/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(before)) !== null) matches.push({ idx: m.index + m[0].length, phrase: m[1] });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.idx - a.idx);
  return matches[0].phrase;
}

function applyStatusPhrase(
  draft: ClauseDraft,
  source: EffectSourceInfo,
  statusPhrase: string,
  targetPhrase: string | undefined,
  start: number,
  end: number,
  opts: { harmful?: boolean; duration?: number | 'permanent'; chance?: number } = {},
): EffectAction[] | null {
  const actions: EffectAction[] = [];
  const phrase = statusPhrase.trim();
  const lower = phrase.toLowerCase();
  // Random buff/debuff/status pool
  const randomM = new RegExp(
    `(?:(\\d+|one|two|three|four|five|six)\\s+)?(?:a\\s+)?random\\s+(?:(\\d+|one|two|three|four|five|six)\\s+)?(buff|debuff|status)s?`,
    'i',
  ).exec(phrase);
  if (randomM) {
    let rawPool = (randomM[3] ?? 'status').toLowerCase();
    // "random buff or debuff" style handled if present in surrounding text
    const around = draft.normText.slice(Math.max(0, start - 25), end + 25);
    if (/buff\s+or\s+(?:a\s+)?debuff|debuff\s+or\s+(?:a\s+)?buff/i.test(around)) {
      rawPool = 'any';
    }
    const pool = rawPool as 'buff' | 'debuff' | 'status' | 'all';
    const count = numberFromWord(randomM[1] ?? randomM[2]) ?? 1;
    const action: EffectAction = {
      type: 'applyRandomStatus',
      pool: pool === 'status' ? (opts.harmful ? 'debuff' : 'status') : pool,
      count,
      exclude: pool === 'debuff' ? ['inverted', 'mania'] : undefined,
      turns: typeof opts.duration === 'number' ? opts.duration : opts.duration === 'permanent' ? 'permanent' : undefined,
      chance: opts.chance,
    };
    if (opts.duration === 'permanent') action.duration = 'permanent';
    applyTarget(draft, source, action, opts.harmful ? 'harmful' : 'beneficial', targetPhrase, start, end);
    actions.push(action);
    addDraftTag(draft, 'status', 'random');
    return actions;
  }
  // "a copy of <target>'s <statuses>" or "a copy of their debuffs"
  if (/\bcopy of\b/i.test(phrase) || /\bcopy of\b/i.test(draft.normText.slice(Math.max(0, start - 35), start))) {
    const around = draft.normText.slice(Math.max(0, start - 60), end + 40);
    const sts = extractStatuses(around);
    const kind = /\bdebuff/i.test(around) && sts.length === 0 ? 'debuff' : /\bbuff/i.test(around) && sts.length === 0 ? 'buff' : 'any';
    const action: EffectAction = {
      type: 'copyBuff',
      mode: 'copy',
      kind,
      statuses: sts.length ? sts : undefined,
      from: /\btarget\b/i.test(around) ? 'target' : /\benem/i.test(around) ? 'enemy' : /\bally|allies\b/i.test(around) ? 'ally' : 'triggerSubject',
    };
    applyTarget(draft, source, action, 'beneficial', targetPhrase, start, end);
    actions.push(action);
    addDraftTag(draft, 'status', 'copy');
    return actions;
  }
  const statuses = extractStatuses(phrase);
  if (statuses.length === 0) return null;
  const isOneOf = /\b(?:either|or)\b/i.test(phrase) && statuses.length > 1;
  for (const st of statuses) {
    const action: EffectAction = {
      type: 'applyStatus',
      status: st,
      turns: typeof opts.duration === 'number' ? opts.duration : opts.duration === 'permanent' ? 'permanent' : 'default',
      chance: opts.chance,
    };
    if (opts.duration === 'permanent') action.duration = 'permanent';
    applyTarget(draft, source, action, opts.harmful ? 'harmful' : 'beneficial', targetPhrase, start, end);
    actions.push(action);
    addDraftTag(draft, 'status', st);
  }
  if (isOneOf) {
    draft.meta.oneOfStatuses = statuses;
    addAssumption(draft, 'parser.partial_text');
    draft.notes.push(`one-of status selection among ${statuses.join(', ')}`);
  }
  void lower;
  return actions;
}

function pushRanges(draft: ClauseDraft, actions: EffectAction[], start: number, end: number): void {
  for (const action of actions) pushAction(draft, action, { start, end });
}

function parseStatusRemovalAndCopy(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Copy/steal/share buffs
  const copyBuffRe = /\b(?:copy|steal|share)\s+(?:a\s+|all\s+|the\s+|its\s+|their\s+)?(?:copy\s+of\s+)?(?:(?:all|one|\d+)\s+)?(?:of\s+)?(?:the\s+)?(target's|enemy's|their|its|this creature's)?\s*(buffs?|debuffs?|status(?:es)?)\b/gi;
  while ((m = copyBuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const verb = /^steal/i.test(m[0]) ? 'steal' : /^share/i.test(m[0]) ? 'share' : 'copy';
    const kind = /debuff/i.test(m[2]) ? 'debuff' : /buff/i.test(m[2]) ? 'buff' : 'any';
    const from = /target/i.test(m[1] ?? '') ? 'target' : /enemy/i.test(m[1] ?? '') ? 'enemy' : /\benem/i.test(draft.normText.slice(Math.max(0, start - 40), start)) ? 'enemy' : 'target';
    const action: EffectAction = {
      type: 'copyBuff',
      mode: verb,
      kind,
      from,
      statuses: extractStatuses(draft.normText.slice(Math.max(0, start - 30), end + 30)),
    };
    if (!action.statuses?.length) delete action.statuses;
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) ?? undefined;
    applyTarget(draft, source, action, verb === 'copy' ? 'beneficial' : 'beneficial', targetPhrase ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'copy');
  }

  // Remove/dispel/cleanse statuses
  const removeRe = /\b(remov(?:e|es|ed|ing)|dispel(?:s|led|ling)?|cleanse(?:s|d|ing)?|purge(?:s|d|ing)?|steal(?:s|ing)?)\s+(?:(?:up to\s+)?(\d+|one|two|three|four|all|any)\s+)?(?:of\s+)?(?:(?:the\s+)?(?:target's|enemy's|their|its)\s+)?(buffs?|debuffs?|status(?:es)?|effects?|(?:a\s+)?(?:single\s+)?(?:random\s+)?(?:buff|debuff|status))(?:\s+(?:from|on|off)\s+([A-Za-z0-9' ]{1,30}))?/gi;
  while ((m = removeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // Skip "remove ... from the game / removed from battle" style non-status removals (handled later).
    const verb = m[1].toLowerCase();
    const isSteal = /^steal/.test(verb);
    const countRaw = m[2]?.toLowerCase();
    const count = countRaw && countRaw !== 'all' && countRaw !== 'any' ? numberFromWord(countRaw) ?? undefined : undefined;
    const kind = /buff/i.test(m[3]) ? 'buff' : /debuff/i.test(m[3]) ? 'debuff' : 'any';
    const statuses = extractStatuses(draft.normText.slice(Math.max(0, start - 10), end + 10));
    // Only include statuses explicitly mentioned within the match or immediately after ("removes Burning").
    const explicitStatuses = extractStatuses(m[0]);
    const targetPhrase = m[4]?.trim() || lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) || undefined;
    let mode: 'cleanse' | 'dispel' | 'remove' | 'steal' = isSteal ? 'steal' : /cleanse/i.test(verb) ? 'cleanse' : /dispel/i.test(verb) ? 'dispel' : 'remove';
    if (mode === 'remove' && kind === 'debuff' && targetPhrase && /\b(?:your|ally|allies|this creature|it)\b/i.test(targetPhrase)) mode = 'cleanse';
    if (mode === 'remove' && kind === 'buff' && targetPhrase && /\b(?:enem|target)\b/i.test(targetPhrase)) mode = 'dispel';
    if (isSteal) {
      const action: EffectAction = { type: 'copyBuff', mode: 'steal', kind, statuses: explicitStatuses.length ? explicitStatuses : statuses.length ? statuses : undefined, from: 'target', count };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
    } else {
      const action: EffectAction = {
        type: 'removeStatus',
        mode,
        statuses: explicitStatuses.length ? explicitStatuses : statuses.length ? statuses : undefined,
        kind: statuses.length ? undefined : kind,
        count,
      };
      applyTarget(draft, source, action, mode === 'cleanse' ? 'beneficial' : 'harmful', targetPhrase, start, end);
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'status', 'remove');
  }

  // "removes <Status>" e.g. "removes this debuff", "removes Burning from the target"
  const removeNamedRe = new RegExp(
    `\\b(remov(?:e|es|ed|ing)|cleanse(?:s|d)?|dispel(?:s)?)\\s+(?:the\\s+|this\\s+|a\\s+|an\\s+|all\\s+)?(${STATUS_LIST_PATTERN}|debuff|buff)\\b`,
    'gi',
  );
  while ((m = removeNamedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const statuses = extractStatuses(m[2]);
    if (!statuses.length && !/debuff|buff/.test(m[2])) continue;
    const action: EffectAction = {
      type: 'removeStatus',
      mode: /cleans/i.test(m[1]) ? 'cleanse' : /dispel/i.test(m[1]) ? 'dispel' : 'remove',
      statuses: statuses.length ? statuses : undefined,
      kind: statuses.length ? undefined : /debuff/.test(m[2]) ? 'debuff' : 'buff',
    };
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined;
    applyTarget(draft, source, action, /buff /.test(draft.normText.slice(Math.max(0, start - 55), start)) ? 'beneficial' : 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'remove');
  }

  // "Buffs are converted to random debuffs" / "debuffs are converted to random buffs"
  const convertRe = /\b(buffs?|debuffs?|status(?:es)?)\s+are\s+converted\s+(?:in)?to\s+(?:(?:a\s+)?random\s+)?(buffs?|debuffs?)\b/gi;
  while ((m = convertRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const fromKind = /debuff/i.test(m[1]) ? 'debuff' : 'buff';
    const toPool = /debuff/i.test(m[2]) ? 'debuff' : 'buff';
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 40), start)) ?? undefined;
    const remove: EffectAction = { type: 'removeStatus', mode: 'remove', kind: fromKind };
    const apply: EffectAction = { type: 'applyRandomStatus', pool: toPool, count: 1, exclude: toPool === 'debuff' ? ['inverted', 'mania'] : undefined };
    applyTarget(draft, source, remove, 'harmful', targetPhrase, start, end);
    applyTarget(draft, source, apply, 'harmful', targetPhrase, start, end);
    pushActions(draft, [remove, apply], { start, end });
    addDraftTag(draft, 'status', 'convert');
  }
}

function parseStatusModifiers(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  // "Enemies' Burning debuffs deal 20% more damage" / "Burning deals 50% more damage"
  const re1 = new RegExp(
    `\\b(?:${STATUS_LIST_PATTERN})\\s+(?:debuffs?|buffs?)?\\s*(?:deal(?:s)?|are|is)\\s+(?:deals?\\s+)?(\\d+(?:\\.\\d+)?)%\\s+(more|less)\\s+(?:damage|effective|potent|powerful)\\b`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = re1.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const statuses = extractStatuses(m[0]);
    const pct = Number(m[1]) / 100;
    const sign = m[2].toLowerCase() === 'less' ? -1 : 1;
    const scope = resolveScope(draft.normText.slice(Math.max(0, start - 50), start), source.dataTags, /\benem/i.test(draft.normText.slice(Math.max(0, start - 50), start)) ? 'enemies' : 'self');
    for (const st of statuses) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusPotency',
        mode: 'percent',
        value: sign * pct,
        status: st,
        scope,
        note: `${st} ${sign > 0 ? 'more' : 'less'} effective`,
      };
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'status');
  }
  // "Enemies' Weak debuffs are 5% more effective per rank" handled with per-rank numbers etc.
  const re2 = /(?:potency|effectiveness)\s+of\s+[^.;]{0,50}?\bby\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = re2.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const statuses = extractStatuses(m[0]);
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: statuses.length ? 'statusPotency' : 'spellPotency',
      mode: 'percent',
      value: pct,
      status: statuses[0],
      scope: resolveScope(draft.normText, source.dataTags, 'self'),
    };
    pushAction(draft, action, { start, end });
  }
}

// ---------------------------------------------------------------------------
// Damage scaling expressions & damage modifiers
// ---------------------------------------------------------------------------

function parseExplicitDamage(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // "deals/takes damage equal to X% of <scaling>"
  const equalRe = /\b(?:deal(?:s|ing)?|take(?:s|n)?|taking|dealing)?\s*(?:additional\s+)?damage(?:\s+(?:to\s+[^,.;]{0,40}?|with\s+(?:attacks?|spells?|an?\s+attack|a\s+spell)))?\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]+?)(?=(?:\s*(?:[,.;]|$))|\s+and\s+(?:this|it|they|the|remove(?:s)?|gain(?:s)?|heal(?:s)?|inflict(?:s)?|afflict(?:s)?|add(?:s)?|attack(?:s)?|cast(?:s)?|kill(?:s)?|draw|deal(?:s)?)\b)/gi;
  while ((m = equalRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/equal to/i.test(m[0]) && !/damage/i.test(m[0])) continue;
    const pct = Number(m[1]) / 100;
    const scalingPhrase = m[2];
    const matchText = m[0];
    const before = draft.normText.slice(Math.max(0, start - 80), start);
    const subjectTakes = /takes?\s+(?:additional\s+)?damage\s+equal/i.test(matchText) || /\b(?:target|enemy|enemies)\s+takes?\b/i.test(before);
    const scale = parseScalingPhrase(scalingPhrase, { defaultFrom: 'self', subjectTakes: subjectTakes && /\b(?:target|enemy|enemies)\b/i.test(before) });
    scale.value = pct;
    if (scale.formula) scale.formula = `${Math.round(pct * 100)}% of ${scale.formula}`;
    else if (scale.scaling !== 'stat' || scale.stat) {
      scale.formula = `${Math.round(pct * 100)}% of ${scalingPhrase.trim()}`;
    }
    const additional = /\badditional\b/i.test(matchText) || /(?:deals?|deal)\s+additional/i.test(before.slice(-30));
    // Damage kind
    let kind = damageKindFromText(matchText + ' ' + scalingPhrase, 'indirect');
    if (source.sourceKind === 'spell' && !/\battack/i.test(matchText)) kind = 'spell';
    if (/additional damage with (?:attacks? and spells?|spells? and attacks?)/i.test(draft.normText)) kind = 'spell';
    const action: DealDamageAction = {
      type: 'dealDamage',
      damageKind: kind,
      amount: scale,
      additional,
      tags: kind === 'indirect' ? ['indirect'] : [kind],
    };
    // Subject target
    let targetPhrase: string | undefined;
    if (/\bto\s+(all enemies|each enemy|enemies|a random enemy|random enemies|the target|target|all creatures)\b/i.test(matchText)) {
      targetPhrase = /\bto\s+(all enemies|each enemy|enemies|a random enemy|random enemies|the target|target|all creatures)\b/i.exec(matchText)?.[1];
    } else if (subjectTakes) {
      targetPhrase = lastSubjectPhrase(before) ?? undefined;
    }
    const harmful = true;
    applyTarget(draft, source, action, harmful ? 'harmful' : 'beneficial', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', kind, ...(additional ? ['additional-damage'] : []));
    // If "additional damage with attacks" or "with spells" appear in same clause, attach kind context
    if (/\bwith attacks\b/i.test(draft.normText) && !/\bspells\b/i.test(draft.normText)) action.damageKind = 'attack';
    if (/\bwith spells\b/i.test(draft.normText) && !/\battacks\b/i.test(draft.normText)) action.damageKind = 'spell';
    if (/\bwith attacks and spells\b|\bwith spells and attacks\b/i.test(draft.normText)) {
      const other: DealDamageAction = { ...action, damageKind: action.damageKind === 'attack' ? 'spell' : 'attack', tags: [action.damageKind === 'attack' ? 'spell' : 'attack'] };
      pushAction(draft, other, { start, end });
    }
  }

  // "gains Maximum health equal to X% of its defense" / "gain X equal to Y% of stat"
  const statEqualRe = /\b(?:gains?|have|has|increases?|reduces?|loses?)\s+(?:a\s+|an\s+)?(?:(maximum|max)\s+)?(health|attack|intelligence|defense|speed)\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+(?:its|their|this creature's|the target's)?\s*(health|attack|intelligence|defense|speed|maximum health|highest stat)/gi;
  while ((m = statEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[(m[1] ? `maximum ${m[2]}` : m[2]).toLowerCase()] ?? STAT_WORDS[m[2].toLowerCase()];
    const fromStat = STAT_WORDS[m[4].toLowerCase().replace(/^maximum /, '')] ?? (m[4].toLowerCase() === 'highest stat' ? 'highestStat' : undefined);
    const pct = Number(m[3]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: /reduc|lose/i.test(m[0]) ? 'subtract' : 'add',
      stats: stat ? [stat] : undefined,
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      fromStat: /lose|reduc/i.test(m[0]) ? undefined : fromStat,
      note: `${Math.round(pct * 100)}% of ${m[4]} as ${m[2]}`,
    };
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) ?? undefined;
    const beneficial = !/reduc|lose/i.test(m[0]);
    applyTarget(draft, source, action, beneficial ? 'beneficial' : 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
    draft.scaling = { per: 'custom', amount: pct, basis: fromStat, formula: `${Math.round(pct * 100)}% of ${m[4]}` };
  }

  // "deals X% of their damage using intelligence instead of attack"
  const convertRe = /\b(?:attacks?\s+)?deal(?:s)?\s+(\d+(?:\.\d+)?)%\s+of\s+their\s+damage\s+using\s+(attack|intelligence|defense|speed)\s+instead\s+of\s+(attack|intelligence|defense|speed)/gi;
  while ((m = convertRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const toStat = STAT_WORDS[m[2].toLowerCase()];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'attackDamage',
      mode: 'percent',
      value: 1,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      stat: toStat,
      damageKind: 'attack',
      note: `${Math.round(pct * 100)}% of attack damage uses ${toStat} instead of attack`,
    };
    draft.meta.attackStatBlend = { pct, stat: toStat };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'stats', 'conversion');
  }

  // "additional damage with attacks/spells equal to X% of <stat>" handled by equalRe above when "equal to" present.
  // "as additional damage" / "deal extra damage" qualitative
  const extraDmgRe = /\b(?:deal(?:s)?\s+additional\s+damage|additional\s+damage\s+with\s+(attacks?|spells?))\b(?!\s+equal)/gi;
  while ((m = extraDmgRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'dealDamage' && a.additional)) continue;
    const kind = /spell/i.test(m[1] ?? '') ? 'spell' : /attack/i.test(m[1] ?? '') ? 'attack' : source.sourceKind === 'spell' ? 'spell' : 'attack';
    const action: DealDamageAction = {
      type: 'dealDamage',
      damageKind: kind,
      amount: { scaling: 'highestStat', value: PARSER_DEFAULTS.unstatedPercent, from: 'self', formula: 'unstated additional damage' },
      additional: true,
      note: 'unstated additional damage magnitude',
    };
    applyTarget(draft, source, action, 'harmful', undefined, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', kind, 'additional-damage');
  }
  void m;
}

const DAMAGE_TAIL_CLASS = '(Chaos|Death|Life|Nature|Sorcery)';

function classWord(word: string): string | undefined {
  const w = word.toLowerCase();
  return CLASS_NAMES.find((c) => c.toLowerCase() === w) ?? undefined;
}

function parseDamageAndHealingModifiers(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // "deals/takes N% more/less damage" with optional qualifiers after "damage".
  const dmgModRe = /\b(?:deal(?:s|ing)?|take(?:s|n)?|taking|dealing)\s+(\d+(?:\.\d+)?)%\s+(more|less|additional)\s+damage\b((?:\s+(?:from|with|to|against|while|when|as|for|on|of)\b[^.;]*)?)/gi;
  while ((m = dmgModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // Skip "takes N% less damage ..." if part of "would take damage ... have X% chance to take 0 damage" etc? damage phrase still valid modifier.
    const pct = Number(m[1]) / 100;
    const more = m[2].toLowerCase() !== 'less';
    const tail = m[3] ?? '';
    const before = draft.normText.slice(Math.max(0, start - 90), start);
    const phrase = `${before} ${m[0]}`;
    const isTakes = /^tak/i.test(m[0]) || /\b(?:takes?|take|taking)\s+\d+(?:\.\d+)?%\s+(?:more|less)\s+damage/i.test(m[0]);
    // Determine whether subject is attacks / spells / indirect / general.
    const subjectText = before.slice(-70);
    let rule: RuleModifierKey = isTakes ? 'damageTaken' : 'damageDealt';
    let damageKind: 'attack' | 'spell' | 'indirect' | undefined;
    let klass: string | undefined;
    let status: StatusId | undefined;
    let note: string | undefined;
    const tagsForAction: string[] = ['damage-modifier'];
    if (/attacks?\s*$/i.test(subjectText) && !isTakes) {
      rule = 'attackDamage';
      damageKind = 'attack';
    } else if (/spells?\s*(?:that[^.]{0,30})?\s*$/i.test(subjectText) && !isTakes) {
      rule = 'spellDamage';
      damageKind = 'spell';
    }
    if (/\bwith attacks\b/i.test(tail + m[0])) {
      rule = isTakes ? 'damageTaken' : 'attackDamage';
      damageKind = 'attack';
    } else if (/\bwith spells\b/i.test(tail + m[0])) {
      rule = isTakes ? 'damageTaken' : 'spellDamage';
      damageKind = 'spell';
    } else if (/\bwith indirect damage\b|\bindirect damage\b/i.test(tail + m[0])) {
      rule = isTakes ? 'damageTaken' : 'indirectDamage';
      damageKind = 'indirect';
    } else if (/\b(?:from|with) (?:attacks?|an attack)\b/i.test(tail)) {
      damageKind = 'attack';
    } else if (/\b(?:from|with) (?:spells?|a spell)\b/i.test(tail)) {
      damageKind = 'spell';
    } else if (/\b(?:from|with) indirect damage\b/i.test(tail)) {
      damageKind = 'indirect';
    }
    // Class/race filters
    const toClass = new RegExp(`\\bto\\s+${DAMAGE_TAIL_CLASS}\\s+creatures?\\b`, 'i').exec(tail);
    const fromClass = new RegExp(`\\bfrom\\s+(?:attacks?\\s+from\\s+)?${DAMAGE_TAIL_CLASS}\\s+(?:creatures?|spells?)`, 'i').exec(tail);
    const fromClassSpell = new RegExp(`\\bfrom\\s+${DAMAGE_TAIL_CLASS}\\s+spells?\\b`, 'i').exec(tail);
    const toClassSpell = new RegExp(`\\bto\\s+${DAMAGE_TAIL_CLASS}\\s+spells?\\b`, 'i').exec(tail);
    if (toClass) {
      klass = classWord(toClass[1]);
      if (/spells?/i.test(tail) && !/creatures?/i.test(tail)) {
        rule = isTakes ? 'damageTaken' : 'spellDamage';
        damageKind = 'spell';
      }
    } else if (fromClass || fromClassSpell) {
      klass = classWord((fromClass ?? fromClassSpell)![1]);
      if (fromClassSpell) damageKind = 'spell';
    } else if (toClassSpell) {
      klass = classWord(toClassSpell[1]);
      damageKind = 'spell';
    }
    // Status source/target ("from Burning", "with Burning"?)
    const fromStatus = new RegExp(`\\bfrom\\s+(${STATUS_LIST_PATTERN})`, 'i').exec(tail);
    if (fromStatus) {
      const sts = extractStatuses(fromStatus[1]);
      status = sts[0];
    }
    // Status-specific damage "take N% less damage from Burning" -> damageTaken status
    if (status) {
      rule = 'damageTaken';
      tagsForAction.push('status-damage');
    }
    // "while dead" / "while defending" conditions were already parsed from normText, no tail needed.
    const scopeText = `${subjectText} ${tail}`;
    let scope = resolveScope(subjectText, source.dataTags, isTakes ? 'self' : 'self');
    if (/\ball enemies\b|\benemies\b/i.test(subjectText) && !/\byour creatures\b/i.test(subjectText)) scope = 'enemies';
    if (/\byour creatures\b|\ballies\b/i.test(subjectText)) scope = 'allies';
    if (/\bthis creature\b|\bit\b|\bbearer\b/i.test(subjectText) && !/\byour creatures\b/i.test(subjectText)) scope = 'self';
    // For "enemies take N% more damage" scope enemies (damageTaken on enemies)
    if (isTakes && /\benem/i.test(subjectText)) scope = 'enemies';
    if (!isTakes && /\benem/i.test(subjectText) && !/\byour creatures\b/i.test(subjectText) && !/attacks?\s+deal/i.test(subjectText)) {
      // "attacks deal X% more damage to enemies" remains self/allies scope
      if (/\bdeal(?:s)?\s+\d+(?:\.\d+)?%\s+(?:more|less)\s+damage\s+to\s+enem/i.test(m[0])) scope = resolveScope(subjectText.replace(/\benem\w*/gi, ''), source.dataTags, 'self');
    }
    const value = (more ? 1 : -1) * pct;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule,
      mode: 'percent',
      value,
      scope,
      damageKind,
      klass,
      status,
      stacking: 'additive',
      note,
    };
    const targetPhrase = isTakes && /\benem/i.test(subjectText) ? 'enemies' : undefined;
    applyTarget(draft, source, action, isTakes && scope === 'enemies' ? 'harmful' : scope === 'allies' ? 'beneficial' : 'beneficial', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, ...tagsForAction);
    if (scope === 'allies' && (rule === 'damageDealt' || rule === 'attackDamage' || rule === 'spellDamage')) addDraftTag(draft, 'team-wide');
    void phrase;
  }

  // "N% more/less critical damage" / "N% additional critical damage"
  const critDmgRe = /\b(?:deals?\s+)?(\d+(?:\.\d+)?)%\s+(more|less|additional)\s+critical damage\b/gi;
  while ((m = critDmgRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100 * (m[2].toLowerCase() === 'less' ? -1 : 1);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'critDamage',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    addAssumption(draft, 'crit.damage_stacking');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'crit');
  }

  // "spells are/deal N% more potent/damage"
  const spellModRe = /\bspells?\s+(?:that\s+[^.;]{0,45}?\s+)?(?:are|deal|deals)\s+(\d+(?:\.\d+)?)%\s+more\s+(potent|damage)\b([^.;]*)/gi;
  while ((m = spellModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const isPotency = m[2].toLowerCase() === 'potent';
    const offClass = /don'?t belong to their class|do not belong to their class|off-class|other classes/i.test(m[0]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: isPotency ? 'spellPotency' : 'spellDamage',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      limitCategory: offClass ? 'offClassSpell' : undefined,
      note: offClass ? 'off-class spells' : undefined,
    };
    const healMatch = /\bhealing effects?\s+(?:are|is)\s+(\d+(?:\.\d+)?)%\s+more\s+(?:powerful|effective|potent)/i.exec(m[0]);
    if (healMatch) continue;
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
    if (offClass) draft.meta.offClassSpellPct = pct;
  }

  // "casts <Class> spells as if they have N% more intelligence"
  const castBoostRe = /\bcasts?\s+(Chaos|Death|Life|Nature|Sorcery)\s+spells?\s+as\s+if\s+they\s+have\s+(\d+(?:\.\d+)?)%\s+more\s+intelligence\b/gi;
  while ((m = castBoostRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellPotency',
      mode: 'percent',
      value: Number(m[2]) / 100,
      klass: m[1],
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      note: `${m[1]} spells use +${m[2]}% Intelligence`,
    };
    applyTarget(draft, source, action, 'beneficial', 'your creatures', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
  }

  // "deal N% more/less damage with spells that don't belong to their class" (reverse word order)
  const offClassRe = /\b(?:deal|deals)\s+(\d+(?:\.\d+)?)%\s+more\s+damage\s+with\s+spells?\s+that\s+(?:do not|don'?t)\s+belong\s+to\s+their\s+class\b/gi;
  while ((m = offClassRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellDamage',
      mode: 'percent',
      value: Number(m[1]) / 100,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      limitCategory: 'offClassSpell',
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    draft.meta.offClassSpellPct = Number(m[1]) / 100;
    addDraftTag(draft, 'spell');
  }

  // Healing modifiers (including "gains N% less healing", "gives N% more healing", "healing effects are N% more powerful")
  const healGainRe = /\b(?:gain(?:s)?|receive(?:s)?|get(?:s)?|have|has)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+healing(?:\s+(?:from\s+[^.;]+|given|received|done))?/gi;
  while ((m = healGainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100 * (m[2].toLowerCase() === 'less' ? -1 : 1);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /\breceived\b|\bfrom all sources\b|\bfrom\b/i.test(m[0]) ? 'healingReceived' : 'healingReceived',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
    };
    if (/\benem/i.test(draft.normText.slice(Math.max(0, start - 80), start))) action.scope = 'enemies';
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  const healGiveRe = /\b(?:give(?:s)?|grant(?:s)?|deal(?:s)?|provide(?:s)?)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+healing\b/gi;
  while ((m = healGiveRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100 * (m[2].toLowerCase() === 'less' ? -1 : 1);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'healingDone',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  const healPotencyRe = /\b(?:healing effects?|heals?)\s+(?:are|is|done|received)?\s*(\d+(?:\.\d+)?)%\s+(more|less)\s+(?:powerful|effective|potent)/gi;
  while ((m = healPotencyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100 * (m[2].toLowerCase() === 'less' ? -1 : 1);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /\breceived\b/i.test(m[0]) ? 'healingReceived' : 'healingDone',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  // Healing modifiers
  const healModRe = /\b(?:heal(?:ing)?(?:\s+effects?)?|heals?)\s+(?:are|is|deal|do|done|received|given)?\s*(\d+(?:\.\d+)?)%\s+(more|less)\s+(powerful|effective|potent|healing|health)?/gi;
  while ((m = healModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (!/heal/i.test(m[0])) continue;
    const pct = Number(m[1]) / 100 * (m[2].toLowerCase() === 'less' ? -1 : 1);
    const received = /\breceived\b|\btaken\b/i.test(m[0]) || /\bfrom all sources\b/i.test(draft.normText.slice(start, end + 20));
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: received ? 'healingReceived' : /\bgiven\b/i.test(m[0]) ? 'healingDone' : 'healingDone',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  // "take N% less damage" already handled; "takes N% less damage while ..." conditions extracted.

  // "N% more/less damage" bare with subject implied? handled by parents mostly.
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function parseStatChanges(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Percent stat changes: "have 5% more defense", "gain 20% attack", "lose 30% defense", "reduces ... by 20%"
  const pctStatRe = new RegExp(
    `\\b(have|has|gain(?:s|ed|ing)?|increases?|increase|increasing|decreases?|decrease|decreasing|reduce(?:s|d)?|reducing|lose(?:s|s|ing)?|lost|lower(?:s|ed|ing)?)\\s+(?:the\\s+|a\\s+|an\\s+)?(?:(\\d+(?:\\.\\d+)?)%\\s+(more|less|additional|extra)?\\s*|(\\d+(?:\\.\\d+)?)%?\\s+(?:of\\s+)?)?(?:(maximum|max)\\s+)?(health|attack|intelligence|defense|speed)((?:\\s*(?:,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*\\/\\s*)\\s*(?:(?:maximum|max)\\s+)?(?:health|attack|intelligence|defense|speed))*)\\b`,
    'gi',
  );
  while ((m = pctStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const verb = m[1].toLowerCase();
    const hasPercent = m[2] !== undefined;
    const pctVal = hasPercent ? Number(m[2]) / 100 : m[4] !== undefined ? Number(m[4]) / 100 : undefined;
    if (pctVal === undefined) continue;
    // Skip damage modifiers accidentally matched? stat pattern requires stat word directly, fine.
    const isLoss = /^(decrease|reduce|lose|lost|lower)/.test(verb) || m[3]?.toLowerCase() === 'less';
    const statsText = `${m[5] ? 'max ' : ''}${m[6]}${m[7] ?? ''}`;
    const stats = extractStats(statsText);
    if (stats.length === 0) continue;
    const before = draft.normText.slice(Math.max(0, start - 80), start);
    const targetPhrase = lastSubjectPhrase(before) ?? undefined;
    const isEnemies = /\benem/i.test(before.slice(-50));
    const beneficial = !isLoss;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: isLoss ? 'subtract' : 'add',
      stats,
      amount: pctVal,
      mode: 'percent',
      permanence: /from stat-boosting effects|permanently/i.test(draft.normText) ? 'permanent' : 'battle',
    };
    applyTarget(draft, source, action, beneficial && !isEnemies ? 'beneficial' : 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', isLoss ? 'stat-loss' : 'stat-gain');
  }

  // "reduces the enemies' X by N% of this creature's Y"
  const reduceByStatRe = /\b(?:reduces?|lowers?|decreases?)\s+(?:the\s+)?(?:enemies'?|enemy's|target's)?\s*(health|attack|intelligence|defense|speed)\s+by\s+(\d+(?:\.\d+)?)%\s+of\s+(?:this creature's|its|their|caster's)\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = reduceByStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const statToken = m[1].toLowerCase();
    if (draft.actions.some((a) => a.type === 'modifyStats' && JSON.stringify(a).includes(statToken))) continue;
    const targetStat = STAT_WORDS[statToken];
    const fromStat = STAT_WORDS[m[3].toLowerCase()];
    const pct = Number(m[2]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'subtract',
      stats: targetStat ? [targetStat] : undefined,
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'self',
      fromStat,
      note: `reduces ${targetStat} by ${Math.round(pct * 100)}% of caster's ${fromStat}`,
    };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    pushAction(draft, action, { start, end });
    draft.scaling = { per: 'custom', amount: pct, basis: fromStat === 'health' ? 'maxHp' : fromStat, formula: `${Math.round(pct * 100)}% of caster ${fromStat}` };
    addDraftTag(draft, 'stats');
  }

  // Qualitative stat changes: "lose a large amount of defense", "gain a small amount of attack, ..."
  const qualStatRe = /\b(gain|gains|reduce|reduces|decrease|decreases|lose|loses|lower|lowers)\s+(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+([^.;]+)/gi;
  while ((m = qualStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stats = extractStats(m[3]);
    if (stats.length === 0) {
      // Qualitative damage/heal handled elsewhere.
      if (/\bdamage\b/i.test(m[3])) continue;
    }
    if (stats.length === 0) continue;
    const word = m[2].toLowerCase();
    const amount = QUALITATIVE_HEAL_PCT[word] ?? PARSER_DEFAULTS.unstatedPercent;
    const isLoss = /^(reduce|decrease|lose|lower)/.test(m[1].toLowerCase());
    const action: EffectAction = {
      type: 'modifyStats',
      operation: isLoss ? 'subtract' : 'add',
      stats,
      amount,
      mode: 'percent',
      permanence: 'battle',
    };
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined;
    const isEnemy = /\benem/i.test((targetPhrase ?? '') + beforeOr(draft.normText, start, 60));
    applyTarget(draft, source, action, isLoss || isEnemy ? 'harmful' : 'beneficial', targetPhrase, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', isLoss ? 'stat-loss' : 'stat-gain');
    draft.scaling = { per: 'custom', amount, formula: `qualitative ${word} stat amount` };
  }

  // Flat stat changes: "1 more base attack", "gain 2 attack", "have 10 additional defense"
  const flatStatRe = /\b(?:have|has|gain|gains|get|gets)\s+(\d+|one|two|three|four|five|ten)\s+(?:more\s+|additional\s+)?(?:(base|permanent)\s+)?(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = flatStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const n = numberFromWord(m[1]) ?? Number(m[1]);
    if (!Number.isFinite(n)) continue;
    const stat = STAT_WORDS[m[3].toLowerCase()];
    if (!stat) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: [stat],
      amount: n,
      mode: 'flat',
      permanence: m[2] ? 'permanent' : 'battle',
    };
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined;
    applyTarget(draft, source, action, 'beneficial', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'stat-gain');
  }

  // "gains X% of Y's stat", "steals X% of target's stat", "shares X% of their X", "copy stats"
  const shareRe = /\b(?:share|shares|steal|steals|steals?|give|gives|grants?)\s+(?:(\d+(?:\.\d+)?)%\s+of\s+)?(?:their|its|this creature's|the target's|target's)?\s*(health|attack|intelligence|defense|speed|stats)\s*(?:with|to)\s*([^.;]+)/gi;
  while ((m = shareRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = m[1] ? Number(m[1]) / 100 : 1;
    const statWord = m[2].toLowerCase();
    const stats = statWord === 'stats' ? [...(['health', 'attack', 'intelligence', 'defense', 'speed'] as const)] : STAT_WORDS[statWord] ? [STAT_WORDS[statWord]] : [];
    const verb = /steal/i.test(m[0]) ? 'steal' : /share/i.test(m[0]) ? 'share' : 'share';
    const action: EffectAction = {
      type: 'modifyStats',
      operation: verb,
      stats,
      fraction: pct,
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      source: verb === 'steal' ? 'target' : 'self',
      toTarget: undefined,
    } as EffectAction;
    const targetPhrase = verb === 'steal' ? 'the target' : m[3].trim().slice(0, 30);
    applyTarget(draft, source, action, verb === 'steal' ? 'harmful' : 'beneficial', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', verb);
  }
  const stealPctRe = /\bsteal(?:s|ing)?\s+(?:(\d+(?:\.\d+)?)%\s+(?:of\s+)?)?(?:the target's|its|their|your other creatures'?)?\s*(health|attack|intelligence|defense|speed|stats)\b/gi;
  while ((m = stealPctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = m[1] ? Number(m[1]) / 100 : PARSER_DEFAULTS.unstatedPercent;
    if (!m[1]) addAssumption(draft, 'parser.unstated_magnitude');
    const stats = m[2].toLowerCase() === 'stats' ? (['attack', 'intelligence', 'defense', 'speed'] as const).slice() : STAT_WORDS[m[2].toLowerCase()] ? [STAT_WORDS[m[2].toLowerCase()]] : [];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'steal',
      stats: [...stats],
      fraction: pct,
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'target',
    };
    const before = draft.normText.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, 'beneficial', /\bgive|your creatures|all creatures\b/i.test(before) ? 'your creatures' : undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'steal');
  }

  // "swap X with Y" / "set X equal to Y" / "converted into stat"
  const swapRe = /\bswap(?:s|ped|ping)?\s+(?:their|its|this creature's)?\s*(health|attack|intelligence|defense|speed)\s+with\s+(?:their|its|this creature's)?\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = swapRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const s1 = STAT_WORDS[m[1].toLowerCase()];
    const s2 = STAT_WORDS[m[2].toLowerCase()];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'copy',
      stats: s1 ? [s1] : undefined,
      fromStat: s2,
      amount: 1,
      mode: 'flat',
      permanence: 'battle',
      note: `swap ${s1} with ${s2}`,
    };
    const targetPhrase = lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? 'self';
    applyTarget(draft, source, action, 'beneficial', targetPhrase, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'swap');
  }
  const setRe = /\b(?:set(?:s|ting)?|is set|are set|equal to|becomes?)\s+(?:the\s+)?(?:target'?s?|its|their|this creature'?s|caster'?s)?\s*(health|attack|intelligence|defense|speed)\s+(?:equal\s+to|to|=)\s+(?:the\s+|its|their|target's|this creature's)?\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = setRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const s1 = STAT_WORDS[m[1].toLowerCase()];
    const s2 = STAT_WORDS[m[2].toLowerCase()];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'set',
      stats: s1 ? [s1] : undefined,
      fromStat: s2,
      amount: 1,
      mode: 'flat',
      permanence: 'battle',
      note: `${s1} set equal to ${s2}`,
    };
    const before = draft.normText.slice(Math.max(0, start - 60), start);
    const targetPhrase = lastSubjectPhrase(before) ?? 'the target';
    applyTarget(draft, source, action, /\bcaster|this creature\b/i.test(before) ? 'beneficial' : 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  const setPctRe = /\b(?:health|maximum health)\s+(?:is|are)\s+set\s+to\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = setPctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'set',
      stats: ['health'],
      amount: Number(m[1]) / 100,
      mode: 'percent',
      permanence: 'battle',
    };
    const before = draft.normText.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // "gains X% of <something>'s stats" / "grant copy of innate trait" / "share 15% of their defense with each other"
  const percentOfStatsRe = /\b(?:gain(?:s)?|grant(?:s)?)\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]{0,50}?)\s+stats\b/gi;
  while ((m = percentOfStatsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stats = extractStats(m[2]).length ? extractStats(m[2]) : (['attack', 'intelligence', 'defense', 'speed'] as const).slice();
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: [...stats],
      amount: Number(m[1]) / 100,
      mode: 'percent',
      permanence: 'battle',
      note: `${m[1]}% of ${m[2].trim()} stats`,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // Spell gems ignore defense
  const gemIgnoreDefRe = /\b((?:Ethereal\s+)?(?:damaging\s+)?(?:Chaos|Death|Life|Nature|Sorcery)?\s*(?:spells?|Spell Gems?))(?:\s+that\s+[^.;]{0,40}?)?\s+ignore\s+(\d+(?:\.\d+)?)%\s+of\s+(?:their\s+|the\s+)?(?:enemies'?|target'?s?)?\s*defense\b/gi;
  while ((m = gemIgnoreDefRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const subjectGroup = m[1];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellIgnoreDefense',
      mode: 'flat',
      value: pct,
      scope: /\byour creatures\b|\ballies\b/i.test(draft.normText.slice(Math.max(0, start - 70), start)) ? 'allies' : 'self',
      klass: CLASS_NAMES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(subjectGroup)),
      note: `${m[2]}% Defense ignored${/Ethereal/i.test(subjectGroup) ? ' (Ethereal Spell Gems)' : ''}`,
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'defense');
    if (/Ethereal/i.test(subjectGroup)) addDraftTag(draft, 'ethereal', 'gem');
  }
  // "spell gems ... N% more potency/damage/healing/stats"
  const gemModRe = /\b((?:Ethereal\s+)?Spell Gems?|Ethereal Spell Gems?|Spell Gems? that belong to other classes|spells? that belong to other classes)(?:\s+that\s+[^.;]{0,35}?)?\s+(?:have|has|are|is|deal|deals|grant|grants|heal|heals)?\s*(\d+(?:\.\d+)?)%\s+more\s+(potent(?:cy)?|potency|damage|healing|stats?)\b/gi;
  while ((m = gemModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const word = m[3].toLowerCase();
    const rule: RuleModifierKey = /potent/.test(word) ? 'spellPotency' : /damage/.test(word) ? 'spellDamage' : /heal/.test(word) ? 'healingDone' : 'statGain';
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule,
      mode: 'percent',
      value: pct,
      scope: /\byour creatures\b|\ballies\b/i.test(draft.normText.slice(Math.max(0, start - 70), start)) ? 'allies' : 'self',
      limitCategory: /other classes/i.test(m[1]) ? 'offClassSpellGem' : /Ethereal/i.test(m[1]) ? 'etherealSpellGem' : 'spellGem',
      note: `${m[0].trim()}`,
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'gem');
    if (/Ethereal/i.test(m[1])) addDraftTag(draft, 'ethereal');
    if (/other classes/i.test(m[1])) draft.meta.offClassSpellGemPct = pct;
  }
  const gemHealStatsRe = /\b((?:Ethereal\s+)?Spell Gems?)\s+(heal|increase\/decrease|increase|decrease|grant)\s+(?:stats\s+|health\s+|healing\s+)?(\d+(?:\.\d+)?)%\s+more(?:\s+(healing|stats?))?/gi;
  while ((m = gemHealStatsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[3]) / 100;
    const isHeal = /^heal/i.test(m[2]) || /healing/i.test(m[4] ?? '');
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: isHeal ? 'healingDone' : 'statGain',
      mode: 'percent',
      value: pct,
      scope: /\byour creatures\b|\ballies\b/i.test(draft.normText.slice(Math.max(0, start - 70), start)) ? 'allies' : 'self',
      limitCategory: /Ethereal/i.test(m[1]) ? 'etherealSpellGem' : 'spellGem',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'gem', isHeal ? 'healing' : 'stats');
    if (/Ethereal/i.test(m[1])) addDraftTag(draft, 'ethereal');
  }
  // Spells have N% additional charges
  const spellChargePctRe = /\b((?:Ethereal\s+)?Spell Gems?|(?:Chaos|Death|Life|Nature|Sorcery)?\s*spells?)\s+(?:that\s+[^.;]{0,35}?\s+)?have\s+(\d+(?:\.\d+)?)%\s+(?:additional|more)\s+charges?\b/gi;
  while ((m = spellChargePctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const subjectGroup = m[1];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'resourceGain',
      mode: 'percent',
      value: pct,
      scope: /\byour creatures\b|\ballies\b/i.test(draft.normText.slice(Math.max(0, start - 70), start)) ? 'allies' : 'self',
      klass: CLASS_NAMES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(subjectGroup)),
      limitCategory: 'spellCharges',
      note: `${m[2]}% additional charges`,
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'charges');
  }
  // Potency based on another stat
  const potencyStatRe = /\b(?:spell(?:'s)?\s+|attack(?:'s)?\s+)?potency\b[^.;]{0,50}?\bbased on\s+(?:(\d+(?:\.\d+)?)%\s+of\s+)?(?:its|their|the caster's|the bearer's|the target's)?\s*(maximum health|max health|current health|health|attack|intelligence|defense|speed)\s+(?:instead of|rather than)\s+(?:its|their|the target's)?\s*(attack|intelligence|defense|speed)\b/gi;
  while ((m = potencyStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = m[1] ? Number(m[1]) / 100 : 1;
    const statWord = m[2].toLowerCase().replace(/^max(?:imum)? health$/, 'health');
    const statKey = STAT_WORDS[statWord] ?? STAT_WORDS[m[2].toLowerCase()];
    const isAttack = /\battacks?\b/i.test(m[0]) && !/\bspells?\b/i.test(m[0]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: isAttack ? 'attackDamage' : 'spellPotency',
      mode: 'set',
      value: pct,
      scope: 'self',
      stat: statKey,
      limitCategory: 'potencyBasedOnStat',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, isAttack ? 'attack' : 'spell', 'stats');
    if (statKey) addDraftTag(draft, statKey);
    draft.meta.potencyStat = statKey;
    draft.meta.potencyStatPct = pct;
  }
  const potencySimpleRe = /\b(?:spell|attack)\s+potency\s+(?:is|are)\s+based on\s+(?:its|their|the caster's|the bearer's)?\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = potencySimpleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'potencyBasedOnStat')) continue;
    const statKey = STAT_WORDS[m[1].toLowerCase()];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellPotency',
      mode: 'set',
      value: 1,
      scope: 'self',
      stat: statKey,
      limitCategory: 'potencyBasedOnStat',
      note: `spell potency based on ${m[1]}`,
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'stats');
    draft.meta.potencyStat = statKey;
  }
  // Doubles/halves/triples the potency/duration/chance/effect of ...
  const doubleRe = /\b(doubles?|halves?|triples?)\s+the\s+(potency|duration|chance|effect(?:iveness)?)\s+of\s+([^.;]+)/gi;
  while ((m = doubleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const mult = /double/i.test(m[1]) ? 2 : /triple/i.test(m[1]) ? 3 : 0.5;
    const kindWord = m[2].toLowerCase();
    const rule: RuleModifierKey = /potency|effect/.test(kindWord) ? 'statusPotency' : /duration/.test(kindWord) ? 'statusDuration' : 'statusChance';
    const mentioned = extractStatuses(m[3]);
    const statusTags = (source.dataTags?.statusInteractions ?? [])
      .map((s) => normalizeStatusId(s.split('|')[0]))
      .filter((s): s is StatusId => !!s);
    const statuses: Array<StatusId | undefined> = mentioned.length ? mentioned : statusTags.length ? [...new Set(statusTags)] : [undefined];
    for (const st of statuses) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule,
        mode: 'multiplier',
        value: mult,
        status: st,
        scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, /\benem/i.test(draft.normText.slice(Math.max(0, start - 70), start)) ? 'enemies' : 'allies'),
        note: `${m[1]} the ${m[2]} of ${m[3].trim()}`,
      };
      pushAction(draft, action, { start, end });
      if (st) addDraftTag(draft, st);
    }
    addDraftTag(draft, 'status', 'modifier');
  }
  // Spells that interact with X / apply X deal more damage/potency
  const interactSpellRe = /\bspells?\s+that\s+interact\s+with\s+([A-Z][a-z]+)\s+have\s+(\d+(?:\.\d+)?)%\s+more\s+(potency|damage)\b/gi;
  while ((m = interactSpellRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    const value = Number(m[2]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /potency/i.test(m[3]) ? 'spellPotency' : 'spellDamage',
      mode: 'percent',
      value,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      status: sts[0],
      limitCategory: 'statusInteractingSpell',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
    for (const st of sts) addDraftTag(draft, st);
  }
  const applyStatusSpellRe = /\bspells?\s+that\s+apply\s+(?:the\s+)?([A-Z][a-z]+)\s+(?:debuff|buff)?\s*(?:deal|deals|have|are)?\s*(\d+(?:\.\d+)?)%\s+more\s+(damage|potency)\b/gi;
  while ((m = applyStatusSpellRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    const value = Number(m[2]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /potency/i.test(m[3]) ? 'spellPotency' : 'spellDamage',
      mode: 'percent',
      value,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      status: sts[0],
      limitCategory: 'statusApplyingSpell',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
    for (const st of sts) addDraftTag(draft, st);
  }
  if (/\bbattle fatigue\b/i.test(draft.normText) && /\b(?:is|are)\s+(?:doubled|halved|tripled)\b/i.test(draft.normText)) {
    const mult = /doubled/i.test(draft.normText) ? 2 : /tripled/i.test(draft.normText) ? 3 : 0.5;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'multiplier', value: mult, scope: 'allCreatures', limitCategory: 'battleFatigue', note: draft.normText.trim() };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'rule');
  }
  if (/\bcannot deal direct damage\b/i.test(draft.normText)) {
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'damageDealt',
      mode: 'set',
      value: 0,
      scope: 'self',
      damageKind: undefined,
      limitCategory: 'directDamage',
      note: 'cannot deal direct damage with attacks or spells',
    };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage-modifier');
  }
  const loseExtraTraitsRe = /\b(?:loses?|lose)\s+access\s+to\s+(?:the\s+)?extra\s+traits?\b/gi;
  while ((m = loseExtraTraitsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'extraTraitLimit',
      mode: 'set',
      value: 0,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, /\ball creatures|any creature/i.test(draft.normText) ? 'allCreatures' : 'self'),
      note: 'loses access to extra traits gained during battle',
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'trait', 'limit');
  }
  const prioritizeRe = /\bprioritizes?\s+the\s+bearer\b/gi;
  while ((m = prioritizeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'targeting', mode: 'flag', flag: true, scope: 'self', limitCategory: 'prioritize-bearer', note: 'prioritizes the bearer' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'targeting');
  }
  // "acts as if" / "act as if" (generic counts-as / adjacency / turn-count semantics)
  const genericActsAsIfRe = /\b(?:acts?|act)\s+as\s+if\b[^.;]*/gi;
  while ((m = genericActsAsIfRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'countsAs')) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      value: Number(/(\d+)/.exec(m[0])?.[1] ?? 1),
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      limitCategory: 'countsAs',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const actsAsIfRe = /\b(?:acts?|act)\s+as\s+if\s+(?:it|they|your creatures|this creature)\s+(?:have|has|had|take|takes|is|are|was|were)?\s*([^.;]+)/gi;
  while ((m = actsAsIfRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'countsAs')) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      value: Number(/(\d+)/.exec(m[1])?.[1] ?? 1),
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      limitCategory: 'countsAs',
      note: `acts as if ${m[1].trim()}`,
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const countsAsRe = /\b(?:counts?|count)\s+as\s+(?:an?\s+)?([^.;]+)/gi;
  while ((m = countsAsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\bacts? as if\b/i.test(draft.normText.slice(0, start)) && draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'countsAs')) continue;
    if (/\bacts? as if\b/i.test(draft.normText)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      limitCategory: 'countsAs',
      note: `counts as ${m[1].trim()}`,
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const adjacentAllRe = /\b(?:adjacent to all|receives all effects that require it to be adjacent)\b[^.;]*/gi;
  while ((m = adjacentAllRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'adjacentAll')) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      limitCategory: 'adjacentAll',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'adjacency');
  }
  const statSlotEffectRe = /\b(?:increases?|increase)\s+the\s+effectiveness\s+of\s+[^.;]{0,60}?\bby\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = statSlotEffectRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'artifactStatSlots')) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statGain',
      mode: 'percent',
      value: Number(m[1]) / 100,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      limitCategory: 'artifactStatSlots',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'artifact', 'stats');
  }
  const onlyAlliesRe = /\bonly\s+works?\s+on\s+your\s+creatures\b/gi;
  while ((m = onlyAlliesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'targeting', mode: 'flag', flag: true, scope: 'allies', limitCategory: 'onlyAllies', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'targeting');
  }
  const gemsReplacedRe = /\b(?:spell gems?|Ethereal spell gems?)\b[^.;]{0,40}?\b(?:are|is)\s+replaced\b[^.;]*/gi;
  while ((m = gemsReplacedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyRule' && a.limitCategory === 'replace-spell-gems')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: resolveScope(draft.normText, source.dataTags, 'allies'), limitCategory: 'replace-spell-gems', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'gem');
  }
  const noChargeLossRe = /\b(?:spell gems?|spells?)\s+(?:do(?:es)?n'?t|do(?:es)? not|never)\s+lose\s+charges?\b[^.;]*/gi;
  while ((m = noChargeLossRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'modifyCharges')) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'charges');
  }
  const castFavorRe = /\b(?:casts?|cast)\s+(?:all\s+)?(?:of\s+)?(?:its|their|the target's|target's|caster's)?\s*(?:(\d+|all)\s+)?(?:of\s+(?:its|their|the target's)\s+)?((?:healing|buffing|damaging|random|Chaos|Death|Life|Nature|Sorcery)?\s*(?:Spell Gems?|spells?))(?:\s+in\s+(?:your|this creature's|the caster's)\s+favor)?/gi;
  while ((m = castFavorRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (draft.actions.some((a) => a.type === 'castSpell')) continue;
    const countRaw = m[1] !== undefined ? numberFromWord(m[1]) ?? 1 : undefined;
    const obj = m[2] ?? '';
    if (!/\bspells?\b|\bSpell Gems?\b/i.test(obj)) continue;
    const descriptor = /(healing|buffing|damaging|Chaos|Death|Life|Nature|Sorcery)/i.exec(obj)?.[1];
    const action: EffectAction = {
      type: 'castSpell',
      random: 'known',
      automatic: true,
      count: m[1] && m[1].toLowerCase() !== 'all' ? countRaw : undefined,
      spellClass: descriptor && (CLASS_NAMES as readonly string[]).includes(descriptor) ? descriptor : undefined,
      note: `casts ${m[0].trim()}${/favor/i.test(m[0]) ? ' (controlled by caster)' : ''}${descriptor && !(CLASS_NAMES as readonly string[]).includes(descriptor) ? `; ${descriptor} spells` : ''}`,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast');
    if (/Ethereal/i.test(draft.normText.slice(Math.max(0, start - 50), end + 30))) addDraftTag(draft, 'ethereal');
  }
  const recastLastRe = /\b(?:the\s+)?last\s+(\d+)\s+Spell Gems?\b[^.;]*?\bcast\s+again\b[^.;]*/gi;
  while ((m = recastLastRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'castSpell', random: 'known', automatic: true, count: Number(m[1]), note: `recasts the last ${m[1]} Spell Gems cast in the current battle` };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'cast');
  }
  void m;
}

function beforeOr(text: string, start: number, len: number): string {
  return text.slice(Math.max(0, start - len), start);
}

// ---------------------------------------------------------------------------
// Healing, barrier, resurrect, kill, minions, timeline, spells, charges, etc.
// ---------------------------------------------------------------------------

function parseHealingAndBarrier(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Explicit percent/shape healing
  const healPctRe = /\b(?:recover(?:s|ed|ing)?|heal(?:s|ed|ing)?|restore(?:s|d)?)\s+(?:up to\s+)?(?:(?:the bearer|the target|a random ally|an ally|itself|your creatures|allies|target|it)\s+)?(?:for\s+)?(?:up to\s+)?(\d+(?:\.\d+)?)%\s+(?:of\s+(?:its|their|the target's|caster's|maximum\s+|max\s+)?)?(?:health|hp|maximum health)\b/gi;
  while ((m = healPctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'heal',
      amount: { scaling: 'maxHp', value: pct, from: 'target', pool: 'maxHp', formula: `${m[1]}% maximum health` },
    };
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    const targetPhrase = lastSubjectPhrase(before) ?? undefined;
    applyTarget(draft, source, action, 'beneficial', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }

  // "recover health equal to X% of <stat/damage>"
  const healEqualRe = /\b(?:recover(?:s|ed|ing)?|heal(?:s|ed|ing)?|restore(?:s|d)?)\s+(?:for\s+)?(?:health|hp)?\s*(?:equal\s+to\s+)?(\d+(?:\.\d+)?)%\s+of\s+([^.;]+?)(?=(?:\s*(?:[,.;]|$))|\s+and\s+(?:gain(?:s)?|remove(?:s)?|afflict(?:s)?|deal(?:s)?|it|the|they|cast(?:s)?|this|draw)\b)/gi;
  while ((m = healEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const scale = parseScalingPhrase(m[2], { defaultFrom: 'self' });
    scale.value = pct;
    scale.formula = `${m[1]}% of ${m[2].trim()}`;
    const action: EffectAction = { type: 'heal', amount: scale };
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }

  // Qualitative healing ("recover a small amount of health")
  const healQualRe = /\b(?:recover(?:s|ed|ing)?|heal(?:s|ed|ing)?|restore(?:s|d)?)\s+(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+(health|hp)\b/gi;
  while ((m = healQualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const word = m[1].toLowerCase();
    const tier = SPELL_TIERS.find((t) => t.key === word);
    const pct = QUALITATIVE_HEAL_PCT[word] ?? PARSER_DEFAULTS.unstatedHealPct;
    const action: EffectAction = {
      type: 'heal',
      amount: { scaling: tier ? 'stat' : 'maxHp', value: tier ? tier.potency : pct, stat: tier ? 'intelligence' : undefined, from: tier ? 'actor' : 'target', formula: `qualitative ${word} healing` },
    };
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }

  // "heals for N" / "heal for N health"
  const healForRe = /\b(?:heal(?:s|ed|ing)?|recover(?:s|ed)?)\s+(?:itself\s+|an ally\s+|allies\s+|all creatures\s+|target\s+)?(?:for\s+)?(\d+)\s+health\b/gi;
  while ((m = healForRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'heal', amount: { scaling: 'flat', value: Number(m[1]) } };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }

  // "recovers health equal to the damage dealt" (no percent)
  const healDmgRe = /\b(?:recover(?:s)?|heal(?:s)?)\s+(?:health\s+)?equal\s+to\s+(?:the\s+)?damage\s+dealt\b/gi;
  while ((m = healDmgRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'heal', amount: { scaling: 'damageDealt', value: 1, from: 'self', formula: '100% of damage dealt' } };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? 'self', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing', 'leech');
  }

  // Barrier: "gains a Barrier that absorbs damage equal to N% of its highest stat/X"
  // or qualitative absorption: "gains a Barrier that absorbs a moderate amount of damage".
  const barrierRe = /\b(?:gain(?:s|ed|ing)?|receive(?:s|d)?|get(?:s)?|grant(?:s)?)\s+(?:a\s+|an\s+)?Barrier(?:\s+that\s+absorbs\s+(?:(?:up\s+to\s+)?damage\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]+?)|(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+damage))?(?=\s*(?:[,.;]|$)|\s+and\b|\s+for\b)/gi;
  while ((m = barrierRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    let amount: ScalingAmount;
    if (m[1] && m[2]) {
      const pct = Number(m[1]) / 100;
      amount = parseScalingPhrase(m[2], { defaultFrom: 'self' });
      amount.value = pct;
      amount.formula = `${m[1]}% of ${m[2].trim()}`;
    } else if (m[3]) {
      const tier = tierFromWord(m[3].toLowerCase());
      amount = { scaling: 'stat', value: tier.potency, stat: 'intelligence', from: 'actor', formula: `qualitative ${tier.key} Barrier` };
      addAssumption(draft, 'parser.unstated_magnitude');
    } else {
      amount = { scaling: 'highestStat', value: 1, from: 'self', formula: 'unstated Barrier (100% highest stat assumed)' };
      addAssumption(draft, 'parser.unstated_magnitude');
    }
    const action: EffectAction = {
      type: 'grantBarrier',
      amount,
      capHighestStatPct: 2,
    };
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'barrier', 'status');
    draft.meta.grantsBarrier = true;
  }

  // "Barrier ... absorbs damage equal to X% of ..." without gain verb (e.g. passive descriptions)
  if (!draft.actions.some((a) => a.type === 'grantBarrier') && /\bBarrier\b/.test(draft.normText) && !/status:barrier/.test([...draft.tags].join(' '))) {
    const bm = /Barrier[^.;]{0,60}?equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]+)/i.exec(draft.normText);
    if (bm) {
      const amount = parseScalingPhrase(bm[2], { defaultFrom: 'self' });
      amount.value = Number(bm[1]) / 100;
      amount.formula = `${bm[1]}% of ${bm[2].trim()}`;
      const action: EffectAction = { type: 'grantBarrier', amount, capHighestStatPct: 2 };
      applyTarget(draft, source, action, 'beneficial', 'self');
      pushAction(draft, action);
      addDraftTag(draft, 'barrier', 'status');
    }
  }
}

function parseKillResurrectAndMinions(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Kill / destroy / execute
  const killRe = /\b(?:instantly\s+)?(?:kill(?:s|ed|ing)?|destroy(?:s|ed)?|execute(?:s|d)?)\s+(?:the\s+|a\s+|an\s+|all\s+|each\s+|every\s+|that\s+|this\s+)?(?:target|enemy|enemies|creature|creatures|it|them|an enemy)?\b/gi;
  while ((m = killRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 50), start);
    if (/\b(?:cannot|can't|unable to|prevent)\b/i.test(before)) continue;
    const hpM = /(?:below|under|less than|at or below)\s+(\d+(?:\.\d+)?)%\s+(?:health|hp)/i.exec(draft.normText);
    const action: EffectAction = {
      type: 'kill',
      execute: /\bexecute|instant/i.test(m[0]) || hpM != null,
      hpThresholdPct: hpM ? Number(hpM[1]) / 100 : undefined,
      bossImmune: /\bboss/i.test(draft.normText) ? undefined : true,
    };
    const tp = /\benemies|all enemies|each enemy/i.test(m[0]) ? 'all enemies' : /\brandom enemy/i.test(m[0]) ? 'random enemy' : undefined;
    applyTarget(draft, source, action, 'harmful', tp ?? lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'kill');
  }
  const diesRe = /\b(?:the\s+|a\s+|an\s+)?(?:target|enemy|creature|it|they)\s+(?:dies|die|is killed|are killed|is destroyed)\b/gi;
  while ((m = diesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // Trigger prefixes were masked; this is an effect clause ("the target dies").
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    if (/\b(?:after|when|if|that|who)\b/i.test(before.trim().slice(-15))) {
      // "if the target dies" may be a condition not action; skip if masked? Not masked; only create kill if clause says dies as consequence.
      if (/\b(?:if|when|after)\s*$/i.test(before.trim())) continue;
    }
    const hpM = /(?:below|under|less than|at or below)\s+(\d+(?:\.\d+)?)%\s+(?:health|hp)/i.exec(draft.normText);
    const action: EffectAction = { type: 'kill', execute: true, hpThresholdPct: hpM ? Number(hpM[1]) / 100 : undefined, cause: 'death' };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'kill');
  }

  // Resurrect / revive
  const resRe = /\b(?:resurrect(?:s|ed|ing)?|revive(?:s|d|ing)?)\s*(?:with|at)?\s*(?:(\d+(?:\.\d+)?)%\s*(?:health|hp|of (?:its|their|the target's) (?:maximum )?health)?|full health)?/gi;
  while ((m = resRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/^resurrection\b/i.test(m[0])) continue;
    const hpPct = m[1] ? Number(m[1]) / 100 : /full health/i.test(m[0]) ? 1 : undefined;
    const action: EffectAction = {
      type: 'resurrect',
      hpPct: hpPct ?? 0.5,
      fullHp: /full health/i.test(m[0]) ? true : undefined,
      consumesStatus: /rebirth/i.test(draft.normText) ? 'rebirth' : undefined,
    };
    if (hpPct === undefined) addAssumption(draft, 'resurrection.rules');
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    const targetPhrase = /\b(dead|fallen)\b/i.test(before) ? 'dead ally' : lastSubjectPhrase(before) ?? 'dead ally';
    applyTarget(draft, source, action, 'dead', targetPhrase, start, end);
    if (action.targetOverride?.kind !== 'deadAlly') action.targetOverride = { kind: 'deadAlly' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'resurrection');
  }

  // "resurrect with N% less health" (enemy modifier)
  const resLessRe = /\bresurrect(?:s|ed)?\s+with\s+(\d+(?:\.\d+)?)%\s+less\s+health\b/gi;
  while ((m = resLessRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'resurrectionLimit',
      mode: 'percent',
      value: -Number(m[1]) / 100,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 60), start), source.dataTags, 'enemies'),
      note: 'resurrects with less health',
      limitCategory: 'resurrectHealth',
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'resurrection');
  }

  // Summon / minion stacks
  const minionNames = 'Amalgamation|Animated Gem|Animated Weapon|Asmodeus|Beelzebub|Belphegor|Brim Fiends|Chaos Satyrs|Conquest|Death|Dire Wolves|Doppelganger|Famine|Fire Imps|Guardian of Surathli|Illusion|Leviathan|Lucifer|Mammon|Microbots|Satanachia|Spiderlings|Torun Junior|Unstable Horror|War|Writhelings|Zombies';
  // Only summon verbs may introduce an arbitrary capitalized name; gain/add/create require a known minion name or "minion"/"stacks of".
  const summonRe = new RegExp(
    `\\b(?:summon(?:s|ed|ing)?\\s+(?:(?:\\d+|an?|one|two|three|four|five)\\s+)?(?:stacks?\\s+of\\s+)?(?:a\\s+|an\\s+|the\\s+)?([A-Z][A-Za-z']+(?:\\s+[A-Z][A-Za-z']+){0,3}|minion)|(?:gain(?:s|ed|ing)?|add(?:s|ed|ing)?|create(?:s|d)?)\\s+(?:(?:\\d+|an?|one|two|three|four|five)\\s+)?(?:stacks?\\s+of\\s+)?(?:a\\s+|an\\s+|the\\s+)?(${minionNames}|minion))\\b`,
    'g',
  );
  while ((m = summonRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const name = m[1] ?? m[2];
    if (/spell|gem|charge|trait|status|buff|debuff|copy|card|relic/i.test(name)) continue;
    if (name === 'minion' && !/summon/i.test(m[0])) continue;
    const count = numberFromWord(/\d+|one|two|three|four|five/i.exec(m[0])?.[0]) ?? 1;
    const action: EffectAction = /stack/i.test(m[0])
      ? { type: 'addMinionStack', minionName: name === 'minion' ? undefined : name, stacks: count }
      : { type: 'summonMinion', minionName: name === 'minion' ? undefined : name, stacks: count, owner: 'self' };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? 'self', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
  // "N stacks of <Minion>" generic
  const stacksRe = /\b(\d+|one|two|three|four|five|nine)\s+stacks?\s+of\s+([A-Z][A-Za-z']+(?:\s+[A-Z][A-Za-z']+)*)/g;
  while ((m = stacksRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'addMinionStack', minionName: m[2], stacks: (numberFromWord(m[1]) ?? Number(m[1])) || 1 };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) ?? 'self', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
  // "remove/lose/depart minion"
  const removeMinionRe = /\b(?:remov(?:e|es|ing)|lose|loses|dismiss(?:es)?|sacrifice(?:s)?)\s+(?:a\s+|an\s+|all\s+)?(?:minion|minions|stacks? of [A-Z][A-Za-z']+)\b/gi;
  while ((m = removeMinionRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'removeMinion', all: /\ball\b/i.test(m[0]) || true };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
}

function parseTimelineAndActions(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Timeline moves
  const moveRe = /\b(?:send(?:s|ing)?|sent|move(?:s|d|ing)?|moved|place(?:s|d)?|put(?:s)?|knock(?:s|ed)?|pushed?|teleport(?:s|ed)?)\s+([^.;]{0,60}?)\bto\s+the\s+(top|bottom)\s+of\s+the\s+Timeline\b/gi;
  while ((m = moveRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const targetPhrase = m[1].trim();
    const to = m[2].toLowerCase() as 'top' | 'bottom';
    const action: EffectAction = { type: 'moveTimeline', to, resetTurnLimits: to === 'top' ? true : undefined, ignoresBossImmunity: undefined };
    applyTarget(draft, source, action, 'harmful', targetPhrase, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'timeline');
  }
  const toTimelineRe = /\b(?:to the |at the )(top|bottom) of the Timeline\b/gi;
  while ((m = toTimelineRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    if (/\b(?:is|are|be|start|starts|begin)\b/i.test(before) || /\b(?:sent|moved|placed|put|start battles?)\b/i.test(before)) {
      const action: EffectAction = { type: 'moveTimeline', to: m[1].toLowerCase() as 'top' | 'bottom', resetTurnLimits: m[1].toLowerCase() === 'top' ? true : undefined };
      applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(before) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'timeline');
    }
  }
  const swapPosRe = /\bswap(?:s|ped)?\s+positions?\s+with\s+(?:the\s+)?target\s+on\s+the\s+Timeline\b/gi;
  while ((m = swapPosRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'moveTimeline', to: 'position', note: 'swaps timeline position with target' };
    applyTarget(draft, source, action, 'harmful', 'the target', start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'timeline');
  }

  // Extra attacks / casts / turns
  const extraAtkRe = /\b(?:attacks?|attack)\s+(?:an?\s+)?(?:(\d+|one|two|three|four|five)\s+)?(additional|extra|more)\s+times?\b/gi;
  while ((m = extraAtkRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // "for each" scaling etc. apply through clause
    const count = m[1] ? numberFromWord(m[1]) ?? 1 : 1;
    const action: EffectAction = { type: 'extraAttack', count };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'extra-action');
  }
  const extraCastRe = /\bcasts?\s+(?:spells?\s+)?(?:an?\s+)?(?:(\d+|one|two|three|four|five)\s+)?(additional|extra|more)\s+times?\b/gi;
  while ((m = extraCastRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const count = m[1] ? numberFromWord(m[1]) ?? 1 : 1;
    const action: EffectAction = { type: 'extraCast', count };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast', 'extra-action');
  }
  // "attack and cast N additional times"
  const bothRe = /\battack\s+and\s+cast\s+(\d+|one|two|three|four|five)\s+additional\s+times?\b/gi;
  while ((m = bothRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    const count = numberFromWord(m[1]) ?? 1;
    for (const action of [{ type: 'extraAttack', count } as EffectAction, { type: 'extraCast', count } as EffectAction]) {
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'attack', 'spell', 'extra-action');
  }
  const extraTurnRe = /\b(?:takes?|take|gains?|gain|gets?|get)\s+(?:an?\s+)?(?:(\d+|one|two|three)\s+)?(extra|additional|another)\s+turn\b|\btakes?\s+(?:an?\s+)?extra\s+turn\b/gi;
  while ((m = extraTurnRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const count = m[1] ? numberFromWord(m[1]) ?? 1 : 1;
    const action: EffectAction = { type: 'extraTurn', count, immediate: true };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'turn', 'extra-action');
  }

  // Defend / provoke
  const defProvRe = /\b(defend(?:s|ing)?|provoke(?:s|d|ing)?)(?:\s+or\s+(defend(?:s)?|provoke(?:s)?))?\b/gi;
  while ((m = defProvRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // "on-defend"/"on-provoke" trigger references are not actual actions.
    if (/on-$/i.test(text.slice(Math.max(0, start - 3), start))) continue;
    if (/^\s*effects?\b/i.test(text.slice(end))) continue;
    const before = draft.normText.slice(Math.max(0, start - 26), start);
    if (/\b(?:while|when|after|if|before)\b/i.test(before)) continue;
    if (/\b(?:that|who)\s+(?:is|are)\s*$/i.test(before)) continue;
    const verb0 = m[1].toLowerCase();
    const verbs: string[] = [verb0.startsWith('defend') ? 'defend' : 'provoke'];
    if (m[2]) verbs.push(m[2].toLowerCase().startsWith('defend') ? 'defend' : 'provoke');
    const both = verbs.length > 1;
    for (const v of verbs) {
      const action: EffectAction = { type: v === 'defend' ? 'defend' : 'provoke' } as EffectAction;
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
    }
    if (both) {
      draft.meta.choices = [...(Array.isArray(draft.meta.choices) ? draft.meta.choices as string[] : []), ...verbs];
      addAssumption(draft, 'parser.partial_text');
    }
    addDraftTag(draft, verbs.includes('defend') ? 'defend' : 'provoke');
  }

  // "its turn ends" / "then its turn ends"
  if (/\bturn ends\b|\bends (?:its|their|the) turn\b/i.test(draft.normText)) {
    draft.meta.endsTurn = true;
    addDraftTag(draft, 'turn');
  }
}

function parseSpellCastingAndCharges(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Cast spell (named spell, generic spell, Spell Gem, random/class/count variants)
  const castRe = /\b(?:casts?|casting)\s+((?:(\d+)\s+of\s+)?(?:a\s+|an\s+|one of (?:its|their|your|the target's)\s+|its\s+|their\s+|your\s+|the target's\s+)?(?:random(?:,?\s+)?(?:powerful\s+|damaging\s+|healing\s+|buffing\s+)?)?(?:(?:Chaos|Death|Life|Nature|Sorcery|Booze|Ethereal|Arsenal|Ultimate)\s+)?(?:multiple-target\s+)?(?:equipped\s+)?(?:[A-Z][A-Za-z'\-]+\s+)?(?:spells?|Spell Gems?)|[A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){0,5}|(?:that|the|this)\s+spell|the most recent spell|a powerful spell|a spell)\b/gi;
  while ((m = castRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/^casting/i.test(m[0]) && /\b(?:after|when|by|of)\s*$/i.test(draft.normText.slice(Math.max(0, start - 12), start))) continue;
    const obj = m[1].trim();
    const isGenericWords = /^(?:a|an|the|this|that|its|their|your|one|random|equipped|powerful|damaging|healing|buffing|multiple|spell|spells|gem|gems|of|each)$/i.test(obj);
    const startsLower = /^[a-z]/.test(obj);
    const isNamed = /^[A-Z]/.test(obj) && !/^(Chaos|Death|Life|Nature|Sorcery|Booze|Ethereal|Arsenal|Ultimate|Spell|Random|The|This|That|Your|Its|Their|One)\b/.test(obj);
    const isSpellish = /spell|Spell Gem|spell gem/i.test(obj);
    if (!isSpellish && !isNamed && !/^the most recent spell/i.test(obj) && startsLower) continue;
    if (isGenericWords && !isSpellish && !isNamed) continue;
    const spellClassM = /\b(Chaos|Death|Life|Nature|Sorcery|Booze|Ethereal|Arsenal|Ultimate)\b/.exec(obj);
    const countM = /^(\d+)\s+of\b/.exec(obj);
    const random = /\brandom\b/i.test(obj) || /\bone of (?:its|their|your|the target's)\b/i.test(obj) || /^a spell$/i.test(obj);
    const spellName = isNamed ? obj : undefined;
    if (!spellName && !isSpellish && !random && !/^that\b|^this\b|^the most recent/i.test(obj)) continue;
    const count = countM ? Number(countM[1]) : undefined;
    const action: EffectAction = {
      type: 'castSpell',
      spellName,
      spellClass: spellClassM?.[1],
      random: random ? (spellClassM ? 'sameClass' : /\beach class\b/i.test(draft.normText) ? 'any' : 'known') : undefined,
      automatic: true,
      manual: /\bmanually\b/i.test(draft.normText.slice(Math.max(0, start - 20), end + 20)) ? true : undefined,
      chargeCost: /\bdo not consume|doesn't consume|without consuming|no charges?\b/i.test(draft.normText) ? 'none' : undefined,
      ignoreSilence: /\bignoring silence\b/i.test(draft.normText) ? true : undefined,
      count,
    };
    if (/\bmultiple-target\b/i.test(obj)) action.note = 'multiple-target spell';
    if (/\bthat spell\b|\bthis spell\b|^the most recent spell\b|^it\b|^them\b/i.test(obj)) {
      action.note = action.note ? `${action.note}; casts ${obj}` : `casts ${obj}`;
      if (!/most recent/i.test(obj)) addAssumption(draft, 'parser.partial_text');
    }
    if (/\bfrom each class\b/i.test(draft.normText.slice(start, end + 40))) {
      action.count = action.count ?? 5;
      action.random = 'any';
      action.note = action.note ? `${action.note}; one spell from each class` : 'one spell from each class';
    }
    const afterText = draft.normText.slice(end, end + 45);
    let explicitTarget: string | undefined;
    if (/\bon the bearer\b|\bon itself\b|\bon this creature\b|\bon the caster\b/i.test(afterText) || /\bon the bearer\b|\bon itself\b/i.test(obj)) explicitTarget = 'this creature';
    else if (/\bon (?:the )?target\b|\bon it\b/i.test(afterText)) explicitTarget = 'target';
    else if (/\bon (?:its|their) allies\b/i.test(afterText)) explicitTarget = 'allies';
    applyTarget(draft, source, action, 'beneficial', explicitTarget ?? lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast');
    if (/\b(?:in your favor|in this creature's favor)\b/i.test(draft.normText.slice(Math.max(0, start - 20), end + 35))) addDraftTag(draft, 'controlled');
  }

  // "each of their permanent Spell Gems has a N% chance to be cast" / "Spell Gems ... chance to be cast"
  const gemCastChanceRe = /\b(?:(?:each of (?:their|its|your creatures')?\s*)?(?:permanent\s+)?Spell Gems?|spells?)\s+(?:each\s+)?has\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+be\s+cast\b/gi;
  while ((m = gemCastChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'castSpell',
      random: 'known',
      automatic: true,
      chance: Number(m[1]) / 100,
      note: `each Spell Gem has a ${m[1]}% chance to be cast`,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast', 'chance');
  }

  // "cannot be cast manually, but has a N% chance to cast when/at ..." (self-casting spell clause)
  const autoCastRe = /\bhas\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+cast\s+(?:when|at)\s+([^.;]+)/gi;
  while ((m = autoCastRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'castSpell',
      random: 'known',
      automatic: true,
      chance: Number(m[1]) / 100,
      note: `casts automatically ${/^when/i.test(m[0]) ? 'when' : 'at'} ${m[2].trim()}`,
    };
    // Map when clause to trigger
    const whenText = m[2].toLowerCase();
    if (/takes? damage/.test(whenText)) draft.trigger = 'after_damage_taken';
    else if (/defends?/.test(whenText)) draft.trigger = 'after_defend';
    else if (/provokes?/.test(whenText)) draft.trigger = 'after_provoke';
    else if (/attacks?/.test(whenText)) draft.trigger = 'after_attack';
    else if (/casts?/.test(whenText)) draft.trigger = 'after_cast';
    else if (/start of (?:their|its|each|the caster's|caster's)?\s*turns?/.test(whenText)) draft.trigger = 'turn_start';
    else if (/dies?/.test(whenText)) draft.trigger = 'after_death';
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    draft.explicitTrigger = true;
    addDraftTag(draft, 'spell', 'cast');
  }

  // Charges
  const chargeGainRe = /\b(?:gain(?:s)?|have|has|gives?|grant(?:s)?|add(?:s)?|refund(?:s)?|restore(?:s)?)\s+(?:(\d+|one|two|three|four|five)\s+)?(additional|extra|more)?\s*charges?\b/gi;
  while ((m = chargeGainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const n = m[1] ? numberFromWord(m[1]) ?? Number(m[1]) : 1;
    const action: EffectAction = {
      type: 'modifyCharges',
      mode: /refund|restore/i.test(m[0]) ? 'refill' : 'gain',
      amount: n,
      allSpells: /\bspell gems?\b|\bspells?\b/i.test(draft.normText.slice(Math.max(0, start - 30), end + 20)),
      spellName: undefined,
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges');
  }
  const chargeSpendRe = /\b(?:cost(?:s)?|consume(?:s)?|spend(?:s)?|uses?)\s+(\d+|one|two|three|four|five)\s+(more|fewer|less|additional)?\s*charges?\b/gi;
  while ((m = chargeSpendRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyCharges',
      mode: 'spend',
      amount: (numberFromWord(m[1]) ?? Number(m[1])) * (/fewer|less/i.test(m[2] ?? '') ? -1 : 1),
      allSpells: true,
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges');
  }
  const preventChargeRe = /\b(?:do(?:es)?\s+not|don'?t|doesn'?t|won'?t|never|without)\s+consume\s+(?:any\s+|a\s+)?charges?\b|\b(?:do(?:es)?\s+not|don'?t|doesn'?t|never)\s+lose\s+charges?\b/gi;
  while ((m = preventChargeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyCharges',
      mode: 'prevent_spend',
      allSpells: true,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges');
  }
  // "N% chance for their spell gems to not consume charges"
  const chargeChanceRe = /\b(\d+(?:\.\d+)?)%\s+chance\s+(?:for|that)\s+[^.;]{0,40}?(?:not consume|not to consume|to not consume)\s+(?:any\s+)?charges?\b/gi;
  while ((m = chargeChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, chance: Number(m[1]) / 100 };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges');
  }
  // Sealing
  const sealRe = /\b(seal(?:s|ed|ing)?|unseal(?:s|ed|ing)?)\b/gi;
  while ((m = sealRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\b(?:cannot|can't|not)\s+(?:be\s+)?(?:sealed|seal)\b/i.test(draft.normText.slice(Math.max(0, start - 16), end + 4))) continue;
    const unseal = /^unseal/i.test(m[1]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      limitCategory: unseal ? 'unseal-spell-gems' : 'seal-spell-gems',
      note: unseal ? 'unseals Spell Gems' : 'seals Spell Gems',
    };
    applyTarget(draft, source, action, unseal ? 'beneficial' : 'harmful', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.tag_fallback');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'seal');
  }
}

function parseDodgeCritNegation(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Chance to dodge / crit / avoid damage / debuffs / negate
  const chanceActionRe =
    /\b(?:have|has|gain|gains|with|an?)\s+(?:(?:a|an|another)\s+)?(independent\s+)?(\d+(?:\.\d+)?)%\s+(?:independent\s+)?(?:greater\s+|higher\s+|lower\s+|additional\s+)?chance\s+(?:to|for each [^,.;]+? to)\s+(dodge(?:\s+attacks?)?|deal critical damage(?:\s+and\s+dodge(?:\s+attacks?)?)?|dodge(?:\s+attacks?)?\s+and\s+deal critical damage|avoid\s+[^,.;]{1,45}|resist\s+[^,.;]{1,45}|negate\s+[^,.;]{1,45}|ignore\s+[^,.;]{1,45}|prevent\s+[^,.;]{1,45}|take\s+0\s+damage|not consume\s+(?:any\s+)?charges?|take\s+another turn|be removed|activate[^,.;]{0,30})/gi;
  while ((m = chanceActionRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const independent = !!m[1];
    const pct = Number(m[2]) / 100;
    const what = m[3].toLowerCase();
    const before = draft.normText.slice(Math.max(0, start - 80), start);
    const scope = resolveScope(before, source.dataTags, /\benem/i.test(before) && /\bchance\b/i.test(before) && /lower/i.test(m[0]) ? 'enemies' : 'self');
    if (/^(dodge|deal critical)/.test(what) || /dodge.*critical|critical.*dodge/.test(what)) {
      if (/dodge/.test(what)) {
        const action: EffectAction = {
          type: 'modifyDodge',
          mode: 'flat',
          value: /lower/i.test(m[0]) ? -pct : pct,
          independent,
          scope,
          stacking: independent ? 'independent' : 'additive',
        };
        applyTarget(draft, source, action, 'beneficial', undefined, start, end);
        pushAction(draft, action, { start, end });
        addAssumption(draft, 'dodge.stacking');
        addDraftTag(draft, 'dodge');
      }
      if (/critical/.test(what)) {
        const action: EffectAction = {
          type: 'modifyCrit',
          stat: 'chance',
          mode: 'flat',
          value: /lower/i.test(m[0]) ? -pct : pct,
          independent,
          scope,
          stacking: independent ? 'independent' : 'additive',
        };
        applyTarget(draft, source, action, 'beneficial', undefined, start, end);
        pushAction(draft, action, { start, end });
        addAssumption(draft, 'crit.damage_stacking');
        addDraftTag(draft, 'crit');
      }
    } else if (/^avoid|^resist|^negate|^ignore|^prevent/.test(what) || what.includes('avoid damage') || what.includes('negate')) {
      if (/debuff|status|silenc|scorn|confus|blind|frozen|sleep|snare|stone|weak|vulnerable|cursed/.test(what)) {
        const statuses = extractStatuses(what);
        const action: EffectAction = {
          type: 'negate',
          what: statuses.length ? 'status' : 'debuff',
          mode: 'chance',
          chance: pct,
          tags: statuses,
        };
        applyTarget(draft, source, action, 'beneficial', undefined, start, end);
        pushAction(draft, action, { start, end });
      } else {
        const kind = /\bspells?\b/.test(what) ? 'spell' : /\battacks?\b/.test(what) ? 'attack' : /\bindirect\b/.test(what) ? 'indirect' : 'any';
        const action: EffectAction = {
          type: 'avoidDamage',
          kind,
          mode: 'chance',
          chance: pct,
          canDodge: kind === 'attack' && /dodge/.test(what) ? true : undefined,
        };
        applyTarget(draft, source, action, 'beneficial', undefined, start, end);
        pushAction(draft, action, { start, end });
      }
      addDraftTag(draft, 'dodge', 'avoidance');
    } else if (/take\s+another\s+turn|take\s+an?\s+extra\s+turn/.test(what)) {
      const action: EffectAction = { type: 'extraTurn', count: 1, immediate: true, chance: pct };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'turn');
    } else if (/not consume/.test(what)) {
      const action: EffectAction = { type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, chance: pct };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'charges');
    } else if (/^activate\b/.test(what)) {
      const extraMatch = /(\d+|one|two|three|four)\s+additional\s+times?/i.exec(what);
      const extra = extraMatch ? (numberFromWord(extraMatch[1]) ?? Number(extraMatch[1])) : 1;
      const filter = actionChanceTriggerFilter(draft.normText.slice(Math.max(0, start - 110), Math.min(draft.normText.length, end + 30)));
      const action: ModifyRuleAction = {
        type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: extra, chance: pct, scope,
        ...(filter ? { triggerFilter: filter } : {}),
        note: m[0].trim(),
      };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'parser.partial_text');
      addDraftTag(draft, 'trigger', 'chance', 'modifier');
    } else if (/be removed/.test(what)) {
      const action: EffectAction = { type: 'avoidDamage', kind: 'any', mode: 'chance', chance: pct, note: m[0].trim() };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
    }
  }

  // "25% chance to avoid damage" without have/has prefix
  const bareChanceRe = /\b(\d+(?:\.\d+)?)%\s+chance\s+to\s+(dodge(?:\s+attacks?)?|deal critical damage|avoid\s+[^,.;]{1,45}|negate\s+[^,.;]{1,45}|resist\s+[^,.;]{1,45}|take\s+another turn)\b/gi;
  while ((m = bareChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const what = m[2].toLowerCase();
    const before = draft.normText.slice(Math.max(0, start - 80), start);
    const scope = resolveScope(before, source.dataTags, 'self');
    if (/dodge/.test(what)) {
      const action: EffectAction = { type: 'modifyDodge', mode: 'flat', value: pct, independent: /\bindependent\b/i.test(draft.normText), scope, stacking: /\bindependent\b/i.test(draft.normText) ? 'independent' : 'additive' };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'dodge.stacking');
      addDraftTag(draft, 'dodge');
    } else if (/critical/.test(what)) {
      const action: EffectAction = { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: pct, independent: /\bindependent\b/i.test(draft.normText), scope, stacking: 'additive' };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      addAssumption(draft, 'crit.damage_stacking');
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'crit');
    } else if (/avoid|negate|resist/.test(what)) {
      const kind = /spells?/.test(what) ? 'spell' : /attacks?/.test(what) ? 'attack' : /indirect/.test(what) ? 'indirect' : 'any';
      const action: EffectAction = { type: 'avoidDamage', kind, mode: 'chance', chance: pct };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'dodge', 'avoidance');
    } else if (/another turn/.test(what)) {
      const action: EffectAction = { type: 'extraTurn', count: 1, immediate: true, chance: pct };
      applyTarget(draft, source, action, 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'turn');
    }
  }

  // Always/never/cannot dodge or crit
  const alwaysRe = /\b(?:always|never|cannot|can'?t)\s+(?:dodges?(?:\s+attacks?)?|dodge|deals?\s+critical\s+damage|deal\s+critical\s+damage|critically\s+hit)\b/gi;
  while ((m = alwaysRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 60), start);
    const neg = /\b(?:never|cannot|can'?t)\b/i.test(m[0]);
    const scope = resolveScope(before, source.dataTags, 'self');
    if (/dodg/.test(m[0])) {
      const action: EffectAction = { type: 'modifyDodge', mode: 'set', value: neg ? 0 : 1, scope };
      applyTarget(draft, source, action, neg ? 'harmful' : 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'dodge');
    }
    if (/critical|critically/.test(m[0])) {
      const action: EffectAction = { type: 'modifyCrit', stat: 'chance', mode: 'set', value: neg ? 0 : 1, scope };
      applyTarget(draft, source, action, neg ? 'harmful' : 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'crit');
    }
  }
  // "cannot dodge or deal critical damage" combined
  const cannotBothRe = /\b(?:cannot|can'?t)\s+(?:dodge\s+or\s+deal\s+critical\s+damage|deal\s+critical\s+damage\s+or\s+dodge)\b/gi;
  while ((m = cannotBothRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 70), start);
    const scope = resolveScope(before, source.dataTags, /\benem/i.test(before) ? 'enemies' : 'self');
    const a1: EffectAction = { type: 'modifyDodge', mode: 'set', value: 0, scope };
    const a2: EffectAction = { type: 'modifyCrit', stat: 'chance', mode: 'set', value: 0, scope };
    pushActions(draft, [a1, a2], { start, end });
    addDraftTag(draft, 'dodge', 'crit');
  }
  // "attacks cannot be dodged" / "cannot be dodged"
  const undodgeableRe = /\b(?:attacks?|spells?)\s+(?:cannot|can'?t)\s+be\s+dodged\b|\bcannot\s+be\s+dodged\b/gi;
  while ((m = undodgeableRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'dodgeChance',
      mode: 'set',
      value: 0,
      scope: 'enemies',
      damageKind: /\bspells?\b/i.test(m[0]) ? 'spell' : /\battacks?\b/i.test(m[0]) ? 'attack' : undefined,
      note: 'cannot be dodged',
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'dodge', 'targeting');
  }
  // "enemies cannot dodge"/"enemies have N% lower chance to dodge"
  const enemyDodgeLowerRe = /\b(?:enemies|enemy creatures?)\s+have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+lower\s+chance\s+to\s+dodge(?:\s+attacks?)?\b/gi;
  while ((m = enemyDodgeLowerRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'modifyDodge', mode: 'flat', value: -Number(m[1]) / 100, scope: 'enemies', stacking: 'additive' };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'dodge.stacking');
    addDraftTag(draft, 'dodge');
  }
  // "N% greater chance to dodge attacks" (no "have a ... chance to" prefix)
  const greaterDodgeRe = /\b(\d+(?:\.\d+)?)%\s+(greater|higher|lower)\s+chance\s+to\s+(dodge(?:\s+attacks?)?|deal\s+critical\s+damage)\b/gi;
  while ((m = greaterDodgeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = draft.normText.slice(Math.max(0, start - 80), start);
    const scope = resolveScope(before, source.dataTags, /\benem/i.test(before) ? 'enemies' : 'self');
    const sign = m[2].toLowerCase() === 'lower' ? -1 : 1;
    if (/dodge/.test(m[3])) {
      const action: EffectAction = { type: 'modifyDodge', mode: 'flat', value: sign * Number(m[1]) / 100, scope, stacking: 'additive' };
      applyTarget(draft, source, action, sign > 0 ? 'beneficial' : 'harmful', undefined, start, end);
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'dodge.stacking');
      addDraftTag(draft, 'dodge');
    } else {
      const action: EffectAction = { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: sign * Number(m[1]) / 100, scope, stacking: 'additive' };
      applyTarget(draft, source, action, sign > 0 ? 'beneficial' : 'harmful', undefined, start, end);
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'crit.damage_stacking');
      addDraftTag(draft, 'crit');
    }
  }

  // "ignore/avoid/prevent damage" actions without chance
  const avoidRe = /\b(?:avoid(?:s|ed)?|ignore(?:s)?|prevent(?:s|ed)?)\s+(?:all\s+)?(?:(?:incoming\s+)?damage(?:\s+from\s+(attacks?|spells?|indirect damage))?|([A-Z][a-z]+)\s+damage)\b/gi;
  while ((m = avoidRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\b(?:immune|resistant|can(?:'t|not))\b/i.test(draft.normText.slice(Math.max(0, start - 20), start))) continue;
    const kind = /spells?/i.test(m[1] ?? '') ? 'spell' : /attacks?/i.test(m[1] ?? '') ? 'attack' : /indirect/i.test(m[1] ?? '') ? 'indirect' : 'any';
    const statusWords = extractStatuses(m[0]);
    const action: EffectAction = statusWords.length
      ? { type: 'negate', what: 'status', mode: 'always', tags: statusWords }
      : { type: 'avoidDamage', kind, mode: 'always' };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'dodge', 'avoidance');
  }
  // Negate next attack/spell
  const negateNextRe = /\b(?:negate(?:s)?|avoid(?:s)?|ignore(?:s)?)\s+(?:the\s+)?next\s+(?:incoming\s+)?(attack|spell|attack or spell|debuff|effect)\b/gi;
  while ((m = negateNextRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const what = /attack or spell/i.test(m[1]) ? 'attackOrSpell' : /spell/i.test(m[1]) ? 'spell' : /attack/i.test(m[1]) ? 'attack' : /debuff/i.test(m[1]) ? 'debuff' : 'effect';
    const action: EffectAction = { type: 'negate', what, mode: 'next', count: 1 };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'negate');
  }
  // "takes 0 damage" / "prevent X% damage" / "takes X% less damage" handled above modifiers
  const zeroDmgRe = /\btakes?\s+0\s+damage\b/gi;
  while ((m = zeroDmgRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'preventDamage', mode: 'all' };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'avoidance');
  }
}

function parseRuleModifiers(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Stat-boosting effects amplification: "gain N% more attack from stat-boosting effects"
  const statBoostRe = /\b(?:gain(?:s)?|have|has|increases?)\s+(\d+(?:\.\d+)?)%\s+(?:\(additive\)\s*)?(?:more|additional)\s+(?:benefit\s+from|(?:health|attack|intelligence|defense|speed)\s+from|of)\s+(?:their\s+|its\s+)?(?:artifact'?s\s+stat slots?|stat-boosting effects?|stat slots?|personality|personalities)\b/gi;
  while ((m = statBoostRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const kind = /personality/i.test(m[0]) ? 'personality' : /artifact|stat slots?/i.test(m[0]) ? 'artifactStatSlots' : 'statGain';
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: kind === 'personality' ? 'statGain' : kind === 'artifactStatSlots' ? 'statGain' : 'statGain',
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      limitCategory: kind,
      note: `${m[1]}% more from ${kind}`,
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', kind === 'personality' ? 'personality' : kind === 'artifactStatSlots' ? 'artifact' : 'stat-gain');
    if (kind === 'personality') draft.meta.personalityBonus = pct;
    if (kind === 'artifactStatSlots') draft.meta.artifactStatBoostPct = pct;
  }

  // "deal N% more damage to/with ...": covered by dmgModRe.

  // "always deal damage as if strong against enemy class"
  if (/\b(?:deal(?:s)?\s+damage\s+)?as if (?:they are|it is|they're) strong against\b/i.test(draft.normText)) {
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'damageDealt',
      mode: 'percent',
      value: 0.5,
      scope: resolveScope(draft.normText, source.dataTags, 'allies'),
      note: 'always treated as strong against the enemy class (assumed +50% class modifier)',
    };
    applyTarget(draft, source, action, 'beneficial', 'your creatures');
    addAssumption(draft, 'parser.unstated_magnitude');
    pushAction(draft, action);
    draft.meta.alwaysStrong = true;
    addDraftTag(draft, 'damage', 'class');
  }

  // "takes N% less damage from indirect damage" / "immune to indirect damage"
  const indirectImmuneRe = /\bimmune to indirect damage\b/gi;
  while ((m = indirectImmuneRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'damageTaken', mode: 'percent', value: -1, damageKind: 'indirect', scope: resolveScope(draft.normText.slice(Math.max(0, start - 80), start), source.dataTags, 'self') };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', 'indirect');
  }

  // "spell gems ... N% more damage for each time they've been cast"
  const perCastRe = /\bspells?\s*(?:gems?)?\s+(?:deal|deals)\s+(\d+(?:\.\d+)?)%\s+more\s+damage\s+for\s+each\s+(?:time|cast)\b/gi;
  while ((m = perCastRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellDamage',
      mode: 'percent',
      value: Number(m[1]) / 100,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      note: `+${m[1]}% spell damage per prior cast`,
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
    draft.meta.perCastBonus = Number(m[1]) / 100;
  }

  // "cannot lose stats" / "cannot gain stats" / "stat changes persist through death" / "stats cannot be reduced"
  const statRuleRe = /\b(?:cannot|can'?t|unable to)\s+(?:(lose|reduced|lowered|decreased)\s+(?:their\s+|its\s+)?stats?|gain\s+stats?|(reduce|lose)\s+(?:their\s+|its\s+)?stats?)\b/gi;
  while ((m = statRuleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const loss = /lose|reduc|lower|decreas/i.test(m[0]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: loss ? 'statLoss' : 'statGain',
      mode: 'set',
      value: 0,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      note: loss ? 'cannot lose stats' : 'cannot gain stats',
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
    if (/persist through death|persist after death/i.test(draft.normText)) draft.meta.persistStatsOnDeath = true;
  }
  if (/\bstat changes persist (?:through|after) death\b|\bdoes not lose stats on death\b/i.test(draft.normText)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statLoss', mode: 'flag', flag: false, limitCategory: 'deathReset', note: 'stats persist through death' };
    applyTarget(draft, source, action, 'beneficial', undefined);
    pushAction(draft, action);
    addDraftTag(draft, 'stats', 'death');
    draft.meta.persistStatsOnDeath = true;
  }

  // Action limits / extra traits / resurrection limits
  const extraTraitRe = /\b(?:have|gain|can have)\s+(\d+)\s+(?:additional|extra|more)\s+traits?\b/gi;
  while ((m = extraTraitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'extraTraitLimit', mode: 'flat', value: Number(m[1]), scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies') };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'limit');
  }
  const limitRe = /\b(?:activate|trigger|occur|attack|cast|use)\s+(?:(\d+|one|two|three|four|five)\s+)?(additional|extra|more)\s+times?\b/gi;
  while ((m = limitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const n = m[1] ? numberFromWord(m[1]) ?? 1 : 1;
    const ruleForText: ModifyRuleAction['rule'] = /attack/i.test(m[0]) ? 'extraAttackChance' : /cast/i.test(m[0]) ? 'extraCastChance' : 'actionChance';
    const triggerFilter = ruleForText === 'actionChance' ? actionChanceTriggerFilter(text) : undefined;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: ruleForText,
      mode: 'flat',
      value: n,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self'),
      note: `triggers ${n} additional time(s)`,
      ...(triggerFilter ? { triggerFilter } : {}),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'trigger', 'modifier');
  }

  // Damage/healing/status/action "cannot be" / immunity-style
  // Healing received modifiers are handled in damage/heal modifiers above.

  // Redirect / intercept
  const interceptRe = /\b(?:intercept(?:s)?|redirect(?:s)?|becomes? the new target)\b/gi;
  while ((m = interceptRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'redirectTarget',
      redirectTo: { kind: 'self' },
      mode: /intercept/i.test(m[0]) ? 'permanent' : 'permanent',
      attackOnly: /\battacks?\b/i.test(draft.normText) && !/\bspells?\b/i.test(draft.normText),
      spellOnly: /\bspells?\b/i.test(draft.normText) && !/\battacks?\b/i.test(draft.normText),
    };
    applyTarget(draft, source, action, 'beneficial', 'self', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'redirect');
  }

  // Reflect damage
  const reflectRe = /\b(?:reflect(?:s)?|bounce(?:s)?)\s+(?:back\s+)?(?:(\d+(?:\.\d+)?)%\s+of\s+)?(?:the\s+)?(?:incoming\s+)?damage(?:\s+back\s+to\s+(?:the\s+)?attacker)?\b/gi;
  while ((m = reflectRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const frac = m[1] ? Number(m[1]) / 100 : PARSER_DEFAULTS.unstatedPercent;
    if (!m[1]) addAssumption(draft, 'parser.unstated_magnitude');
    const action: EffectAction = { type: 'reflectDamage', fraction: frac, mode: 'percent', damageKind: 'attack', source: 'attacker' };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'reflect', 'damage');
  }

  // Dodge/crit rule references "dodges and deal critical damage as if they have N% more speed"
  const speedAsIfRe = /\b(?:dodge|critical|crit)\b[^.;]{0,70}?\bas if they have\s+(\d+(?:\.\d+)?)%\s+more\s+speed\b/gi;
  while ((m = speedAsIfRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const scope = resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'self');
    const actions: EffectAction[] = [];
    if (/dodge/i.test(m[0])) {
      actions.push({ type: 'modifyRule', rule: 'speed', mode: 'percent', value: pickSpeedRuleValue(draft, 'dodge'), scope, note: `+${m[1]}% effective Speed for dodge` });
    }
    if (/critical|crit/i.test(m[0])) {
      actions.push({ type: 'modifyRule', rule: 'speed', mode: 'percent', value: pickSpeedRuleValue(draft, 'crit'), scope, note: `+${m[1]}% effective Speed for crit` });
    }
    for (const a of actions) {
      applyTarget(draft, source, a, 'beneficial', undefined, start, end);
      pushAction(draft, a, { start, end });
    }
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'dodge', 'crit', 'speed');
    void pct;
  }

  // "minions have N% lower chance to go away" / "minions ... N% more ..."
  const minionModRe = /\b(?:your creatures'?|this creature's?|allies'?)?\s*minions?\s+(?:have\s+a\s+(\d+(?:\.\d+)?)%\s+(?:lower|higher|greater)\s+chance\s+to\s+(?:go away|leave)|(?:deal|do)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+(?:damage|effectiveness|health|healing)|(?:have|gain)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+[a-z ]+)/gi;
  while ((m = minionModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const scope = resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies');
    if (m[1]) {
      const less = /lower/i.test(m[0]);
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'percent', value: (less ? -1 : 1) * Number(m[1]) / 100, scope, limitCategory: 'minionLeaveChance', note: 'minion chance to leave modified' };
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'parser.partial_text');
    } else {
      const val = Number(m[2] ?? m[4] ?? 0) / 100 * (/(less)/i.test(m[3] ?? m[5] ?? '') ? -1 : 1);
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'minionEffectiveness', mode: 'percent', value: val, scope };
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'minion');
  }

  // "spell gems have ... charges" etc handled in cast/charge parser.
  // "artifact's ... properties are N% more powerful" / nether stones / relics deal N% more damage
  const equipModRe = /\b(?:artifacts?'?|relics?'?|nether stones?'?)(?:\s+"?([a-z ]+)"?\s+(?:properties?|stats?))?\s*(?:are|is|deal|deals|heal|heals|modify|modifies|have)?\s*(\d+(?:\.\d+)?)%\s+(more|less)\s+(?:powerful|damage|healing|effect|effective|stats?)?/gi;
  while ((m = equipModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100 * (m[3].toLowerCase() === 'less' ? -1 : 1);
    const rule: RuleModifierKey = /damage/i.test(m[0]) ? 'damageDealt' : /heal/i.test(m[0]) ? 'healingDone' : 'statGain';
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule,
      mode: 'percent',
      value: pct,
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      limitCategory: /relic/i.test(m[0]) ? 'relic' : /nether/i.test(m[0]) ? 'netherStone' : 'artifact',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'equipment', /relic/i.test(m[0]) ? 'relic' : /nether/i.test(m[0]) ? 'nether' : 'artifact');
  }

  // "minions ... last forever" / "buffs and minions last forever"
  if (/\b(?:buffs?|debuffs?|minions?)[^.;]{0,30}\blast forever\b/i.test(draft.normText)) {
    const forever = /\bdebuffs?\b[^.;]{0,20}last forever/i.test(draft.normText);
    const buffs = /\bbuffs?\b[^.;]{0,20}last forever/i.test(draft.normText);
    const minions = /\bminions?\b[^.;]{0,20}last forever/i.test(draft.normText);
    if (buffs || forever) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusDuration', mode: 'set', value: 999, scope: resolveScope(draft.normText, source.dataTags, 'allies'), limitCategory: buffs ? 'buff' : 'debuff', note: 'lasts forever' };
      pushAction(draft, action);
      addAssumption(draft, 'parser.unstated_magnitude');
      addDraftTag(draft, 'status');
    }
    if (minions) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'minionStacks', mode: 'set', value: 999, scope: resolveScope(draft.normText, source.dataTags, 'allies'), note: 'minions last forever' };
      pushAction(draft, action);
      addDraftTag(draft, 'minion');
    }
  }
}

function pickSpeedRuleValue(_draft: ClauseDraft, _kind: 'dodge' | 'crit'): number {
  return 1;
}

function parseCopyTransformAndMisc(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  let m: RegExpExecArray | null;

  // Copy trait / spell / ability
  const copyTraitRe = /\b(?:gain(?:s)?|copy(?:ies)?|receive(?:s)?|grants?|give(?:s)?)\s+(?:a\s+)?copy\s+of\s+([^.;]{0,70}?)\s+(trait|spell|spell gem|buff|debuff|stats?|ability)\b/gi;
  while ((m = copyTraitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const what = m[2].toLowerCase();
    const obj = m[1].trim();
    if (what === 'trait') {
      const action: EffectAction = {
        type: 'grantTrait',
        copy: true,
        source: /\btarget\b/i.test(obj) ? 'target' : /\benem/i.test(obj) ? 'enemy' : /\bally|allies\b/i.test(obj) ? 'ally' : /\bcreature\b/i.test(obj) ? 'ally' : 'triggerSubject',
        traitName: /this creature's|its own|their own/i.test(obj) ? source.name : undefined,
      };
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'trait', 'copy');
      draft.meta.copyTrait = true;
    } else if (what === 'spell' || what === 'spell gem') {
      const action: EffectAction = { type: 'castSpell', random: /\brandom\b/i.test(obj) ? 'known' : undefined, note: `gains a copy of ${obj}` };
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? 'self', start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'spell', 'copy');
    } else if (what === 'buff' || what === 'debuff') {
      applyCopyStatus(draft, source, what, obj, start, end);
    } else if (what === 'stat' || what === 'stats') {
      const action: EffectAction = { type: 'modifyStats', operation: 'copy', stats: ['attack', 'intelligence', 'defense', 'speed'], fraction: 1, amount: 1, mode: 'flat', permanence: 'battle', source: 'target' };
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
      addDraftTag(draft, 'stats', 'copy');
    } else if (what === 'ability') {
      const action: EffectAction = { type: 'grantAbility', ability: 'other', abilityName: obj, description: m[0] };
      applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'parser.partial_text');
    }
  }

  // "gains a copy of ...'s buffs" / "gain a copy of that buff"
  const copyStatusRe = /\b(?:gain(?:s)?|get(?:s)?|receive(?:s)?|share(?:s)?|gives?)\s+(?:a\s+|an\s+)?copy\s+of\s+([^.;]{0,70}?)\s+(buffs?|debuffs?|status(?:es)?)\b/gi;
  while ((m = copyStatusRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const kind = /debuff/i.test(m[2]) ? 'debuff' : /buff/i.test(m[2]) ? 'buff' : 'any';
    const from = /\btarget\b/i.test(m[1]) ? 'target' : /\benem/i.test(m[1]) ? 'enemy' : /\bally|allies\b/i.test(m[1]) ? 'ally' : 'triggerSubject';
    const action: EffectAction = { type: 'copyBuff', mode: 'copy', kind, from, preserveDuration: true };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'copy');
  }

  // "copy of ... Spell Gem" / "copy of that Spell Gem"
  const copyGemRe = /\b(?:gain(?:s)?|get(?:s)?|receive(?:s)?|add(?:s)?)\s+(?:a\s+|an\s+)?copy\s+of\s+([^.;]{0,60}?)\s+Spell Gem\b/gi;
  while ((m = copyGemRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'grantAbility', ability: 'spell', abilityName: `copy of ${m[1].trim()} Spell Gem`, description: m[0] };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'copy');
    addAssumption(draft, 'parser.partial_text');
  }

  // Class/race changes (approximate rule modifier)
  const changeRe = /\b(?:races?|classes?|class|race)\b[^.;]{0,90}?\b(?:changed|change(?:s|d)?|becomes?|randomized|set)\b[^.;]*/gi;
  while ((m = changeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/\b(?:cannot|can't|not)\s+(?:change|be changed)\b/i.test(m[0])) continue;
    const isClass = /\bclass/i.test(m[0]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      limitCategory: `${isClass ? 'class' : 'race'}-change`,
      note: m[0].trim(),
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, isClass ? 'class-change' : 'race-change');
  }
  const sameClassRe = /\b(?:set\s+to\s+the\s+same|same)\s+(class|race)\b[^.;]*/gi;
  while ((m = sameClassRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const isClass = /^class$/i.test(m[1]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      limitCategory: `${isClass ? 'class' : 'race'}-change`,
      note: m[0].trim(),
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, isClass ? 'class-change' : 'race-change');
  }
  // "count their debuffs as well" / "count debuffs as buffs and vice versa"
  const countSwapRe = /\bcount\s+(?:their\s+|its\s+)?(debuffs?|buffs?|minions?)\s+as\s+well\b[^.;]*/gi;
  while ((m = countSwapRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      limitCategory: 'count-conversion',
      note: m[0].trim(),
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }

  // "cannot ... be targeted" / invisible-like etc handled by statuses.

  // "spells ... cannot be dodged / cannot be blocked" ok.
  // "increases the chance for X to spawn" (non-combat) leave for utility.

  // Trait/ability grants: "gains the <Name> trait", "gain <Name> trait"
  const grantTraitRe = /\b(?:gain(?:s)?|receive(?:s)?|grants?|give(?:s)?|add(?:s)?)\s+(?:the\s+|a\s+|an\s+)?([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){0,4})?\s*trait\b/gi;
  while ((m = grantTraitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/copy of/i.test(m[0])) continue;
    const name = m[1]?.trim();
    const action: EffectAction = {
      type: 'grantTrait',
      traitName: name,
      temporary: !/\bpermanently\b/i.test(draft.normText),
      source: /\btarget\b/i.test(draft.normText.slice(Math.max(0, start - 50), start)) ? 'target' : /\benem/i.test(draft.normText.slice(Math.max(0, start - 50), start)) ? 'enemy' : 'self',
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'trait', 'grant');
  }

  // "grant(s) ... a random trait" / "gains a random trait"
  const randomTraitRe = /\b(?:gain(?:s)?|grant(?:s)?|receive(?:s)?)\s+(?:a\s+|an\s+)?random\s+trait\b/gi;
  while ((m = randomTraitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'grantTrait', source: 'random', temporary: true };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'trait', 'grant');
  }

  // Grant ability / spell / perk / rule
  const grantAbilityRe = /\b(?:gain(?:s)?|grant(?:s)?|learn(?:s)?|equip(?:s)?|add(?:s)?)\s+(?:a\s+|an\s+|(\d+)\s+)?(random\s+)?([A-Z][A-Za-z'\- ]{1,40}?)\s+(Spell|Trait|Perk|Ability|Artifact|Relic|Card|Minion)s?\b/g;
  while ((m = grantAbilityRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (/copy of/i.test(m[0])) continue;
    const kind = m[4].toLowerCase();
    const action: EffectAction = {
      type: 'grantAbility',
      ability: kind === 'spell' ? 'spell' : kind === 'trait' ? 'trait' : kind === 'perk' ? 'perk' : kind === 'minion' ? 'minion' : 'other',
      abilityName: m[3]?.trim() || undefined,
      charges: m[1] ? Number(m[1]) : undefined,
      description: m[0],
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'grant');
  }

  // "this creature cannot ..." / "immune to ..." etc handled.
  // "detonate" / "consume status for damage"
  const detonateRe = new RegExp(`\\b(?:detonat(?:e|es|ed|ing)|consum(?:e|es|ed|ing)|triggers?)\\s+(?:all\\s+|the\\s+|a\\s+|each\\s+)?(?:of\\s+their\\s+|its\\s+)?(${STATUS_LIST_PATTERN}|Bomb|debuffs?)\\b`, 'gi');
  while ((m = detonateRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    if (!sts.length) continue;
    for (const st of sts) {
      const action: DealDamageAction = {
        type: 'dealDamage',
        damageKind: 'indirect',
        amount: { scaling: 'custom', value: 1, from: 'target', formula: `${st} detonation damage`, note: 'status detonation' },
        statusSource: st,
        additional: true,
        tags: ['detonate', st],
      };
      applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
      addAssumption(draft, 'parser.partial_text');
      pushAction(draft, action, { start, end });
      const remove: EffectAction = { type: 'removeStatus', mode: 'expire', statuses: [st] };
      pushAction(draft, remove, { start, end });
    }
    addDraftTag(draft, 'status', 'detonate');
  }

  // "increases/decreases the duration of X by N turns" / "duration ... increased/reduced by N"
  const durationModRe = /\b(?:increases?|reduces?|decreases?|extends?|lowers?)\s+(?:the\s+)?(?:duration|potency)\s+of\s+([^.;]{0,60}?)\s+by\s+(\d+(?:\.\d+)?)\s*(turns?|%)?/gi;
  while ((m = durationModRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    const isDuration = /duration/i.test(m[0]) || /turns?/i.test(m[3] ?? '');
    const raw = Number(m[2]);
    const value = /\b(reduces?|decreases?|lowers?)\b/i.test(m[0]) ? -raw : raw;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: isDuration ? 'statusDuration' : 'statusPotency',
      mode: /%/.test(m[3] ?? '') ? 'percent' : 'flat',
      value: /%/.test(m[3] ?? '') ? value / 100 : (isDuration ? value : value / 100),
      status: sts[0],
      scope: resolveScope(draft.normText.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'modifier');
  }
}

function applyCopyStatus(draft: ClauseDraft, source: EffectSourceInfo, kind: 'buff' | 'debuff', obj: string, start: number, end: number): void {
  const from = /\btarget\b/i.test(obj) ? 'target' : /\benem/i.test(obj) ? 'enemy' : /\bally|allies\b/i.test(obj) ? 'ally' : 'triggerSubject';
  const action: EffectAction = { type: 'copyBuff', mode: 'copy', kind, from, preserveDuration: true };
  applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(draft.normText.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
  pushAction(draft, action, { start, end });
  addDraftTag(draft, 'status', 'copy');
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Additional cluster patterns (status modifiers, special stat rules, charges,
// minions/buff removals, kill chances, spell metacommands, class/race changes)
// ---------------------------------------------------------------------------

function parseExtraPatterns(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  const norm = draft.normText;
  let m: RegExpExecArray | null;
  const hasAction = (pred: (a: EffectAction) => boolean) => draft.actions.some(pred);

  // ------------------------------------------------------------------
  // Status duration/potency/chance modifiers
  // ------------------------------------------------------------------
  const lastsRe = new RegExp(
    `\\b(?:(Your creatures'|Enemies'|The target's|Its|Their)\\s+)?((?:${STATUS_LIST_PATTERN})(?:\\s+(?:debuffs?|buffs?|status))?|buffs?|debuffs?|status effects?)\\s+(?:now\\s+)?(?:lasts?|last)\\s+forever\\b`,
    'gi',
  );
  while ((m = lastsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const prefix = m[1] ?? '';
    const statuses = extractStatuses(m[2]);
    const isEnemies = /enem/i.test(prefix) || (/^enem/i.test(norm.slice(Math.max(0, start - 20), start)));
    const scope: RuleModifierScope = isEnemies ? 'enemies' : /your creatures|allies/i.test(norm.slice(Math.max(0, start - 50), start)) || /your creatures'/i.test(prefix) ? 'allies' : 'self';
    const kindNote = /debuff/i.test(m[2]) ? 'debuff' : /buff/i.test(m[2]) ? 'buff' : undefined;
    const targets: Array<StatusId | undefined> = statuses.length ? statuses : [undefined];
    for (const st of targets) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusDuration',
        mode: 'flag',
        flag: true,
        duration: 'permanent',
        status: st,
        scope,
        limitCategory: st ? undefined : kindNote,
        note: `${st ? st + ' ' : kindNote ?? 'status '}lasts forever`,
      };
      pushAction(draft, action, { start, end });
      if (st) addDraftTag(draft, st);
    }
    addDraftTag(draft, 'status', 'duration');
  }

  const statusPotencyPatterns: Array<{ re: RegExp; scopeFrom?: (m: RegExpExecArray, before: string) => RuleModifierScope }> = [
    {
      re: new RegExp(`\\b(?:(${STATUS_LIST_PATTERN})\\s+(?:buffs?|debuffs?|status)\\s+(?:absorb(?:s|ing)?|deal(?:s)?|do(?:es)?|grant(?:s)?|heal(?:s)?)\\s+(\\d+(?:\\.\\d+)?)%\\s+more)\\s+(?:damage|healing|effect(?:iveness)?|potent(?:cy)?)`, 'gi'),
    },
    {
      re: /\b(?:recover(?:s)?|heal(?:s)?)\s+(\d+(?:\.\d+)?)%\s+more\s+health\s+from\s+(?:enemies'?\s+|your creatures'?\s+)?([A-Z][a-z]+)\b/gi,
      scopeFrom: () => 'allies',
    },
    {
      re: /\bincreases?\s+the\s+amount\s+of\s+[a-z]+\s+added\s+to\s+the\s+([A-Z][a-z]+)\s+debuffs?\s+your\s+creatures\s+apply\s+by\s+(\d+(?:\.\d+)?)%/gi,
      scopeFrom: () => 'allies',
    },
    {
      re: new RegExp(`\\b([A-Z][a-z]+)\\s+(?:debuffs?|buffs?)\\s+(?:lasts?\\s+forever\\s+and\\s+)?(?:deal(?:s)?|do(?:es)?)\\s+(\\d+(?:\\.\\d+)?)%\\s+more\\s+damage`, 'gi'),
    },
  ];
  for (const p of statusPotencyPatterns) {
    while ((m = p.re.exec(text)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      if (overlaps(draft, start, end)) continue;
      const g1 = m[1];
      const g2 = m[2];
      // Determine which capture is status vs percentage.
      const statuses = extractStatuses(g1);
      let pctRaw: string | undefined;
      let stList: StatusId[] = statuses;
      if (statuses.length === 0) {
        // pattern 2/3: pct in m[1], status in m[2]
        pctRaw = g1;
        stList = extractStatuses(g2);
      } else {
        pctRaw = g2;
      }
      if (stList.length === 0 || !pctRaw || !/%?/.test(pctRaw)) continue;
      const pct = Number(pctRaw.replace(/%/g, '')) / 100;
      if (!Number.isFinite(pct)) continue;
      const before = norm.slice(Math.max(0, start - 60), start);
      const scope = p.scopeFrom ? p.scopeFrom(m, before) : /enem/i.test(before) && !/your creatures/i.test(before) ? 'enemies' : /your creatures|allies/i.test(before) ? 'allies' : 'self';
      for (const st of stList) {
        const action: ModifyRuleAction = {
          type: 'modifyRule',
          rule: 'statusPotency',
          mode: 'percent',
          value: pct,
          status: st,
          scope,
          note: m[0].trim(),
        };
        pushAction(draft, action, { start, end });
        addDraftTag(draft, st);
      }
      addDraftTag(draft, 'status');
    }
  }

  // "Enemies' Confused debuffs have an independent 20% chance to activate" / greater chance to activate
  const statusChanceRe = new RegExp(
    `\\b(?:(Your creatures'|Enemies'|The target's|Its|Their)\\s+)?(${STATUS_LIST_PATTERN})\\s+(?:debuffs?|buffs?|status effects?)\\s+(?:each\\s+)?(?:have|has)\\s+(?:an?\\s+)?(independent\\s+)?(\\d+(?:\\.\\d+)?)%\\s+(greater\\s+|higher\\s+|lower\\s+)?chance\\s+to\\s+activate\\b`,
    'gi',
  );
  while ((m = statusChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const statuses = extractStatuses(m[2]);
    if (!statuses.length) continue;
    const prefix = m[1] ?? '';
    const independent = !!m[3];
    const sign = /lower/i.test(m[5] ?? '') ? -1 : 1;
    const pct = sign * (Number(m[4]) / 100);
    const scope: RuleModifierScope = /enem/i.test(prefix) ? 'enemies' : /your creatures/i.test(prefix) ? 'allies' : /enem/i.test(norm.slice(Math.max(0, start - 20), start)) ? 'enemies' : 'self';
    for (const st of statuses) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusChance',
        mode: 'flat',
        value: pct,
        status: st,
        scope,
        stacking: independent ? 'independent' : undefined,
      };
      pushAction(draft, action, { start, end });
      addDraftTag(draft, st);
    }
    addDraftTag(draft, 'status', 'chance');
  }

  // Frozen/Snared thaw/break-free modifiers
  const thawRe = /\b(?:(Frozen|Snared)\s+enemies[^.;]*?|(?:Enemies'|Your creatures')\s+(Frozen|Snared)\s+(?:debuffs?|buffs?)[^.;]*?)(?:thaw|break\s+free|break)[^.;]*/gi;
  while ((m = thawRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const status = normalizeStatusId(m[1] ?? m[2] ?? '') ?? null;
    if (!status) continue;
    const pctM = /(\d+(?:\.\d+)?)%/.exec(m[0]);
    const neg = /\b(?:lower|decrease|reduc|not|prevent)\b/i.test(m[0]);
    const pct = pctM ? Number(pctM[1]) / 100 : 0.1;
    if (!pctM) addAssumption(draft, 'parser.unstated_magnitude');
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusChance',
      mode: 'flat',
      value: neg ? -pct : pct,
      status,
      scope: 'enemies',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, status, 'status');
  }

  // "duration of your creatures' debuffs is reduced by 1 turn" etc.
  const durationChangeRe = /\b(?:duration\s+of\s+([^.;]{0,60}?)\s+(?:is|are)\s+)?(increased|reduced|decreased|extended)\s+by\s+(\d+)\s+turns?\b/gi;
  while ((m = durationChangeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sign = /reduc|decreas/i.test(m[2]) ? -1 : 1;
    const sts = extractStatuses(m[1] ?? '');
    const before = norm.slice(Math.max(0, start - 70), start);
    const isDebuff = /\bdebuffs?\b/i.test(m[0]);
    const scope = /enem/i.test(m[0]) || /enemies'/i.test(before) ? 'enemies' : /your creatures|allies/i.test(m[0] + before) ? 'allies' : 'self';
    for (const st of sts.length ? sts : [undefined]) {
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusDuration',
        mode: 'flat',
        value: sign * Number(m[3]),
        status: st,
        scope,
        limitCategory: st ? undefined : isDebuff ? 'debuff' : undefined,
        note: m[0].trim(),
      };
      pushAction(draft, action, { start, end });
      if (st) addDraftTag(draft, st);
    }
    addDraftTag(draft, 'status', 'duration');
  }
  const debuffRemovalChanceRe = /\b(?:debuffs?\s+each\s+have\s+a\s+(\d+(?:\.\d+)?)%\s+chance\s+to\s+be\s+removed\s+at\s+the\s+start\s+of\s+their\s+turns?)/gi;
  while ((m = debuffRemovalChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusDuration',
      mode: 'percent',
      value: -pct,
      scope: /your creatures|allies/i.test(norm.slice(Math.max(0, start - 70), start)) ? 'allies' : 'enemies',
      limitCategory: 'debuffRemovalChance',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'status', 'duration');
  }

  // "Splashing buff deals its damage to N additional enemy" / "Barrier buffs absorb X% more"
  const statusExtraTargetRe = new RegExp(`\\b(${STATUS_LIST_PATTERN})\\s+(?:buff|debuff)\\s+(?:deals?\\s+its\\s+damage\\s+to\\s+(\\d+)\\s+additional\\s+enem(?:y|ies)|(?:buffs?\\s+)?(?:have|has)\\s+(?:an?\\s+)?(\\d+(?:\\.\\d+)?)%\\s+chance\\s+to\\s+persist[^.;]*)`, 'gi');
  while ((m = statusExtraTargetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = normalizeStatusId(m[1]);
    if (!st) continue;
    const action: ModifyRuleAction = m[2]
      ? { type: 'modifyRule', rule: 'other', mode: 'flat', value: Number(m[2]), status: st, scope: 'allies', limitCategory: 'status-extra-target', note: m[0].trim() }
      : { type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: Number(m[3]) / 100, status: st, scope: 'allies', limitCategory: 'status-persist', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, st, 'status');
  }

  // Barrier absorption boost ("Barrier buffs absorb 15% more damage")
  const barrierAbsorbRe = /\bBarrier(?:\s+buffs?)?\s+absorb(?:s)?\s+(\d+(?:\.\d+)?)%\s+more\s+damage\b/gi;
  while ((m = barrierAbsorbRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusPotency',
      mode: 'percent',
      value: Number(m[1]) / 100,
      status: 'barrier',
      scope: /your creatures|allies/i.test(norm.slice(Math.max(0, start - 60), start)) ? 'allies' : 'self',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'barrier', 'status');
  }

  // ------------------------------------------------------------------
  // Special stat patterns
  // ------------------------------------------------------------------
  const moreStatsRe = /\b(?:gain(?:s|ed)?|have|has|get(?:s)?)\s+(\d+(?:\.\d+)?)%\s+(?:more\s+)?stats?(?:\s*\(other than health\))?\b/gi;
  while ((m = moreStatsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const otherThanHealth = /other than health/i.test(m[0]);
    const stats = (otherThanHealth ? ['attack', 'intelligence', 'defense', 'speed'] : ['health', 'attack', 'intelligence', 'defense', 'speed']) as Array<'health' | 'attack' | 'intelligence' | 'defense' | 'speed'>;
    const before = norm.slice(Math.max(0, start - 70), start);
    const action: EffectAction = { type: 'modifyStats', operation: 'add', stats, amount: pct, mode: 'percent', permanence: 'battle' };
    const targetPhrase = lastSubjectPhrase(before) ?? (source.dataTags?.targets?.includes('allies') ? 'your creatures' : undefined);
    applyTarget(draft, source, action, /\benem/i.test(before) ? 'harmful' : 'beneficial', targetPhrase ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'stat-gain');
  }

  const statAvgRe = /\b(?:stats?|stat)(?:\s*\(other than health\))?\s+(?:are|is)\s+averaged\b[^.;]*/gi;
  while ((m = statAvgRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'modifyStats', operation: 'set', amount: 1, mode: 'flat', permanence: 'battle', note: 'stats are averaged' };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
  }

  const statMassPctRe = /\bstats?\s+(?:are|is)\s+(?:then\s+)?(increased|reduced|lowered|decreased)\s+by\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = statMassPctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sign = /reduc|lower|decreas/i.test(m[1]) ? -1 : 1;
    const pct = sign * (Number(m[2]) / 100);
    const action: EffectAction = { type: 'modifyStats', operation: sign > 0 ? 'add' : 'subtract', stats: ['health', 'attack', 'intelligence', 'defense', 'speed'], amount: Math.abs(pct), mode: 'percent', permanence: 'battle' };
    applyTarget(draft, source, action, sign > 0 ? 'beneficial' : 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }

  const statShareRe = /\b(\d+(?:\.\d+)?)%\s+of\s+(?:this creature's|its|their)\s+(health|attack|intelligence|defense|speed|maximum health)\s+is\s+added\s+to\s+(?:that of\s+)?(your other creatures|allies|all of your other creatures|adjacent allies)/gi;
  while ((m = statShareRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const stat = STAT_WORDS[m[2].toLowerCase().replace(/^maximum /, '')];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'share',
      stats: stat ? [stat] : undefined,
      amount: pct,
      fraction: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'self',
      fromStat: stat,
      targetOverride: { kind: 'allAllies', excludeSelf: true },
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'share');
  }

  const statAddToRe = /\b(?:this creature's|its|their)\s+(health|attack|intelligence|defense|speed)\s+is\s+added\s+to\s+(?:its|their)\s+((?:health|attack|intelligence|defense|speed)(?:\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*(?:health|attack|intelligence|defense|speed))*)/gi;
  while ((m = statAddToRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const fromStat = STAT_WORDS[m[1].toLowerCase()];
    const stats = extractStats(m[2]);
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'share',
      stats,
      amount: 1,
      fraction: 1,
      mode: 'flat',
      permanence: 'battle',
      source: 'self',
      fromStat,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? 'self', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }

  const loseHighestRe = /\b(?:lose(?:s|d)?|lowers?|reduces?)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:their|its|the target's)?\s*(highest stat|lowest stat)\b/gi;
  while ((m = loseHighestRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const which = /highest/i.test(m[2]) ? 'highestStat' : 'lowestStat';
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'subtract',
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      fromStat: which,
      stats: ['health', 'attack', 'intelligence', 'defense', 'speed'],
      note: `lose ${m[1]}% of ${m[2]}`,
    };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'stat-loss');
  }

  const qualRandomStatRe = /\b(gain(?:s)?|lose(?:s)?|reduce(?:s)?)\s+(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+(?:a\s+)?random\s+stat\b/gi;
  while ((m = qualRandomStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const amount = QUALITATIVE_HEAL_PCT[m[2].toLowerCase()] ?? PARSER_DEFAULTS.unstatedPercent;
    const isLoss = /lose|reduc/i.test(m[1]);
    const action: EffectAction = {
      type: 'modifyStats',
      operation: isLoss ? 'subtract' : 'add',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount,
      mode: 'percent',
      permanence: 'battle',
      note: `${m[0].trim()} (random stat modeled across all non-health stats)`,
    };
    applyTarget(draft, source, action, isLoss ? 'harmful' : 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    addDraftTag(draft, 'stats', 'random');
    pushAction(draft, action, { start, end });
  }
  const thatStatRe = /\b(?:your creatures|allies|the caster|it)\s+gain(?:s)?\s+(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+that stat\b/gi;
  while ((m = thatStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const amount = QUALITATIVE_HEAL_PCT[m[1].toLowerCase()] ?? PARSER_DEFAULTS.unstatedPercent;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount,
      mode: 'percent',
      permanence: 'battle',
      note: 'gain that stat (modeled across stats)',
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }

  const qualStealRe = /\bsteal(?:s|ing)?\s+(?:a\s+|an\s+)?(small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+([^.;]+)/gi;
  while ((m = qualStealRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stats = extractStats(m[2]);
    const amount = QUALITATIVE_HEAL_PCT[m[1].toLowerCase()] ?? PARSER_DEFAULTS.unstatedPercent;
    if (stats.length === 0) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'steal',
      stats,
      amount,
      fraction: amount,
      mode: 'percent',
      permanence: 'battle',
      source: 'target',
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', 'self', start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    addDraftTag(draft, 'stats', 'steal');
    pushAction(draft, action, { start, end });
  }

  // Stat list equal to X% of Y: "gain attack, intelligence, defense, and speed equal to 30% of the damage dealt"
  const statListEqualRe = /\b(?:gain(?:s)?|add(?:s)?|increase(?:s)?)\s+((?:health|attack|intelligence|defense|speed)(?:\s*(?:,\s*(?:and\s+)?|and\s+)\s*(?:health|attack|intelligence|defense|speed))*)\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]+)/gi;
  while ((m = statListEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stats = extractStats(m[1]);
    if (!stats.length) continue;
    const pct = Number(m[2]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats,
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      fromStat: /damage dealt/i.test(m[3]) ? undefined : extractStats(m[3])[0],
      note: `stats equal to ${m[2]}% of ${m[3].trim()}`,
    };
    const before = norm.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: pct, basis: /damage dealt/i.test(m[3]) ? 'damageDealt' : 'count', formula: `${m[2]}% of ${m[3].trim()}` };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }

  // "lowest stat is set equal to its highest stat"
  const statSetStatRe = /\b(lowest stat|highest stat|stat)\s+(?:is|are)\s+(?:set\s+)?equal\s+to\s+(?:its|their|the target's)?\s*(highest stat|lowest stat|stat)\b/gi;
  while ((m = statSetStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'set',
      amount: 1,
      mode: 'flat',
      permanence: 'battle',
      fromStat: /lowest/i.test(m[1]) ? 'lowestStat' : /highest/i.test(m[1]) ? 'highestStat' : 'all',
      toStat: /highest/i.test(m[2]) ? 'highestStat' : /lowest/i.test(m[2]) ? 'lowestStat' : undefined,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  const minValueRe = /\b(?:its|their|this creature's|the target's)?\s*(health|attack|intelligence|defense|speed)\s+is\s+set\s+to\s+(?:its|their)\s+minimum\s+value\b/gi;
  while ((m = minValueRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[m[1].toLowerCase()];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'set',
      stats: stat ? [stat] : undefined,
      amount: 0,
      mode: 'flat',
      permanence: 'battle',
      note: `${stat} set to minimum value`,
    };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 70), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }

  // "reduce target's Maximum health by the same amount of damage dealt"
  const reduceByDamageRe = /\b(?:reduce(?:s)?|lower(?:s)?|decrease(?:s)?)\s+(?:the target's|its|their)?\s*(maximum health|health)\s+by\s+(?:the same amount of\s+)?damage dealt\b/gi;
  while ((m = reduceByDamageRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'subtract',
      stats: ['health'],
      amount: 1,
      mode: 'flat',
      permanence: 'battle',
      note: 'health reduction equal to damage dealt',
    };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: 1, basis: 'damageDealt', formula: 'equal to damage dealt' };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats', 'stat-loss');
    pushAction(draft, action, { start, end });
  }

  // "stats gained from this trait do not activate effects that occur when stats are gained"
  if (/\bstats?\s+gained\s+from\s+this\s+trait\s+do\s+not\s+activate\b/i.test(norm)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'flag', flag: false, scope: 'self', limitCategory: 'noStatGainTriggers', note: 'stats gained from this trait do not trigger on-stat-gain effects' };
    pushAction(draft, action);
    addDraftTag(draft, 'stats', 'trigger');
  }
  // "no longer subject to diminishing returns"
  if (/\b(?:no longer|not)\s+subject\s+to\s+diminishing\s+returns\b/i.test(norm)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGainLimit', mode: 'flag', flag: true, scope: resolveScope(norm, source.dataTags, 'allies'), limitCategory: 'noDiminishingReturns', note: 'stat gains are no longer subject to diminishing returns' };
    pushAction(draft, action);
    addDraftTag(draft, 'stats');
  }

  // "increases its/their/bearer's/stat by N%" / "increase the target's X by N%"
  const increaseByRe = /\b(?:increases?|reduces?|decreases?|lowers?)\s+(?:its|their|the bearer's|the target's|this creature's|the caster's|a random)?\s*(health|maximum health|max health|attack|intelligence|defense|speed|highest stat|lowest stat)\s+by\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = increaseByRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const isLoss = /^reduc|^decreas|^lower/i.test(m[0]);
    const statWord = m[1].toLowerCase();
    const stats = statWord === 'highest stat' || statWord === 'lowest stat' ? undefined : (() => { const s = STAT_WORDS[statWord.replace(/^max(?:imum)? health$/, 'health')]; return s ? [s] : undefined; })();
    const action: EffectAction = {
      type: 'modifyStats',
      operation: isLoss ? 'subtract' : 'add',
      stats,
      amount: Number(m[2]) / 100,
      mode: 'percent',
      permanence: 'battle',
      fromStat: statWord === 'highest stat' ? 'highestStat' : statWord === 'lowest stat' ? 'lowestStat' : undefined,
      note: m[0].trim(),
    };
    const before = norm.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, isLoss ? 'harmful' : 'beneficial', lastSubjectPhrase(before) ?? (/\bthe bearer|its\b/i.test(m[0]) ? 'this creature' : undefined), start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', isLoss ? 'stat-loss' : 'stat-gain');
  }
  // "gains stats (other than health) equal to X% of ..."
  const statsEqualRe = /\b(?:gain(?:s)?|has|have)\s+stats(?:\s*\(other than health\))?\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+([^.;]+)/gi;
  while ((m = statsEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const otherThanHealth = /other than health/i.test(m[0]);
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: otherThanHealth ? ['attack', 'intelligence', 'defense', 'speed'] : ['health', 'attack', 'intelligence', 'defense', 'speed'],
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      note: `stats equal to ${m[1]}% of ${m[2].trim()}`,
    };
    const before = norm.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    const scalingBasis = /highest stat/i.test(m[2]) ? 'highestStat' : /current health/i.test(m[2]) ? 'currentHp' : /maximum health/i.test(m[2]) ? 'maxHp' : extractStats(m[2])[0];
    draft.scaling = { per: 'event', amount: pct, basis: scalingBasis as ScalingExpr['basis'], formula: `${m[1]}% of ${m[2].trim()}` };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  // "gains X equal to Y% of the amount healed / this amount / damage dealt / etc."
  const amountEqualRe = /\b(?:gain(?:s)?|add(?:s)?|increase(?:s)?)\s+((?:maximum health|max health|health|attack|intelligence|defense|speed)(?:\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*(?:health|attack|intelligence|defense|speed))*)\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(amount healed|this amount|the amount gained|damage dealt|damage received|the damage dealt|the damage received|its speed|its defense|its attack|its intelligence)\b/gi;
  while ((m = amountEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stats = extractStats(m[1]);
    if (!stats.length) continue;
    const pct = Number(m[2]) / 100;
    const basisWord = m[3].toLowerCase();
    const basis: ScalingExpr['basis'] = /amount healed/.test(basisWord) ? 'healingDone' : /this amount|amount gained/.test(basisWord) ? 'count' : /damage dealt/.test(basisWord) ? 'damageDealt' : /damage received/.test(basisWord) ? undefined : (() => { const st = extractStats(basisWord)[0]; return st ? (st === 'health' ? 'maxHp' : st) : 'count'; })();
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats,
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      note: `equal to ${m[2]}% of ${m[3]}`,
    };
    const before = norm.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: pct, basis, formula: `${m[2]}% of ${m[3]}` };
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  // "This relic has additional attack equal to its bearer's intelligence" / "additional defense equal to 15% of its speed"
  const additionalStatEqualRe = /\b(?:has|have|gains?|gives?)\s+additional\s+(health|attack|intelligence|defense|speed)\s+equal\s+to\s+(?:(\d+(?:\.\d+)?)%\s+of\s+)?(?:its bearer's|the bearer's|its|their|this creature's)?\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = additionalStatEqualRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const targetStat = STAT_WORDS[m[1].toLowerCase()];
    const fromStat = STAT_WORDS[m[3].toLowerCase()];
    const pct = m[2] ? Number(m[2]) / 100 : 1;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: targetStat ? [targetStat] : undefined,
      fromStat,
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? 'this creature', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // "X% of this creature's defense is added to that of your other creatures"
  const statShareTargetRe = /\b(\d+(?:\.\d+)?)%\s+of\s+(?:this creature's|its|their)\s+(health|attack|intelligence|defense|speed|maximum health)\s+is\s+added\s+to\s+(?:that of\s+)?(?:your other creatures|allies|another creature|the target)\b/gi;
  while ((m = statShareTargetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[m[2].toLowerCase().replace(/^maximum /, '')];
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'share',
      stats: stat ? [stat] : undefined,
      amount: pct,
      fraction: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'self',
      fromStat: stat,
      targetOverride: { kind: 'allAllies', excludeSelf: true },
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'share');
  }

  // "normal" damage / additional status trigger damage / heal etc.
  const healByStatRe = /\b(?:heal(?:s|ed)?\s+for|healed\s+for)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?([^.;]+)/gi;
  while ((m = healByStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'heal')) continue;
    const pct = Number(m[1]) / 100;
    const scale = parseScalingPhrase(m[2], { defaultFrom: 'self' });
    scale.value = pct;
    scale.formula = `${m[1]}% of ${m[2].trim()}`;
    const action: EffectAction = { type: 'heal', amount: scale };
    const before = norm.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  // "a random enemy takes X% of that damage as well" / "all other enemies take X% of that damage"
  const echoDamageRe = /\b(?:a random enemy|all other enemies|all enemies|the enemy|they)\s+takes?\s+(\d+(?:\.\d+)?)%\s+of\s+that\s+damage(?:\s+as well)?/gi;
  while ((m = echoDamageRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'dealDamage')) continue;
    const pct = Number(m[1]) / 100;
    const action: DealDamageAction = {
      type: 'dealDamage',
      damageKind: 'indirect',
      amount: { scaling: 'damageDealt', value: pct, from: 'triggerSubject', formula: `${m[1]}% of triggering damage` },
      additional: true,
      tags: ['echo'],
    };
    applyTarget(draft, source, action, 'harmful', /all other enemies/.test(m[0]) ? 'all enemies' : /random/.test(m[0]) ? 'random enemy' : 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage');
  }
  // "all other enemies take 50% of that damage as well" (no takes? maybe already echo)
  const belowHealthConditionText = /\bbelow\s+(\d+(?:\.\d+)?)%\s+health\b/i.exec(norm);

  // ------------------------------------------------------------------
  // Charges / spell gems / casting metacommands
  // ------------------------------------------------------------------
  const gemChargeLoseRe = /\b(?:(?:the\s+)?(?:target's|enemies'|its|their|caster's)?\s*(?:other\s+)?Spell Gems?|spells?)\s+(?:each\s+)?(?:lose(?:s)?|spend(?:s)?)\s+(\d+|one|two|three|four|five)\s+charges?\b/gi;
  while ((m = gemChargeLoseRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const n = numberFromWord(m[1]) ?? 1;
    const action: EffectAction = { type: 'modifyCharges', mode: 'spend', amount: n, allSpells: false, note: m[0].trim() };
    const before = norm.slice(Math.max(0, start - 40), start);
    applyTarget(draft, source, action, /enem|target/i.test(m[0] + before) ? 'harmful' : 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell');
  }
  const gemChargeGainRe = /\b(?:(?:its|their|the caster's|your creatures'?)\s*(?:other\s+)?Spell Gems?|spells?)\s+(?:each\s+)?(?:gain(?:s)?|have)\s+(\d+|one|two|three|four|five)\s+(?:additional\s+)?charges?\b/gi;
  while ((m = gemChargeGainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyCharges' && a.mode === 'gain')) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'gain', amount: numberFromWord(m[1]) ?? 1, allSpells: true, note: m[0].trim() };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell');
  }
  const gemChargeSetPctRe = /\b(?:(?:target's|its|their|enemies')\s*)?Spell Gems?'?\s*charges?\s+(?:are|is)\s+set\s+to\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = gemChargeSetPctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'set', amount: Number(m[1]) / 100, allSpells: true, note: `charges set to ${m[1]}%` };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell');
  }
  const gemChargeLosePctRe = /\b(?:(?:the\s+)?(?:target's|its)\s*)?Spell Gems?\b[^.;]*?\blose(?:s)?\s+(\d+(?:\.\d+)?)%\s+of\s+its\s+charges\b/gi;
  while ((m = gemChargeLosePctRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyCharges')) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = pct >= 1 ? { type: 'modifyCharges', mode: 'set', amount: 0, allSpells: true, note: 'all charges removed' } : { type: 'modifyCharges', mode: 'spend', amount: pct, allSpells: true, note: `loses ${m[1]}% of charges` };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell');
  }
  const gemFewerChargesRe = /\b(Spell Gems?|spells?)\b[^.;]*?\bhave\s+(\d+(?:\.\d+)?)%\s+fewer\s+charges\b/gi;
  while ((m = gemFewerChargesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'resourceGain',
      mode: 'percent',
      value: -pct,
      scope: /enem/i.test(norm.slice(Math.max(0, start - 40), start)) ? 'enemies' : 'self',
      limitCategory: 'spellCharges',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell');
  }
  const castTimesRe = /\b(?:casts?|cast)\s+(?:this\s+spell\s+)?(?:a\s+)?number\s+of\s+times\s+equal\s+to\s+([^.;]+)/gi;
  while ((m = castTimesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'extraCast',
      count: 1,
      note: `casts a number of times equal to ${m[1].trim()}`,
    };
    draft.scaling = { per: 'event', amount: 1, basis: 'count', formula: `times equal to ${m[1].trim()}` };
    addAssumption(draft, 'parser.partial_text');
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast', 'scaling');
  }
  const spellEndChanceRe = /\b(?:this spell|this effect)\s+has\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+(end|repeat\s+indefinitely|repeat)\b/gi;
  while ((m = spellEndChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'percent',
      value: pct,
      scope: 'self',
      limitCategory: /end/i.test(m[2]) ? 'spellEndChance' : 'spellRepeatChance',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'chance');
  }
  // "casts a random spell ... on ..." etc. handled in cast function; "One of the five Nether Orbs ... cast a powerful spell"
  if (/\bcast\s+a\s+(?:powerful|random)\s+spell\b/i.test(norm) && !hasAction((a) => a.type === 'castSpell')) {
    const start = text.search(/\bcast\s+a\s+(?:powerful|random)\s+spell\b/i);
    if (start >= 0) {
      const mm = /\bcast\s+a\s+(?:powerful|random)\s+spell\b/i.exec(text.slice(start))!;
      const action: EffectAction = { type: 'castSpell', random: 'any', automatic: true, note: 'casts a powerful/random spell' };
      pushAction(draft, action, { start, end: start + mm[0].length });
      addDraftTag(draft, 'spell', 'cast', 'random');
    }
  }
  const mostRecentSpellRe = /\bcasts?\s+the\s+most\s+recent\s+spell\s+(?:it|they|the\s+caster)\s+cast\s+again\b/gi;
  while ((m = mostRecentSpellRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'castSpell')) continue;
    const action: EffectAction = { type: 'castSpell', random: 'known', automatic: true, note: 'recasts the most recent spell cast' };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'cast');
  }
  const cantBeSealedRe = /\b(?:Spell Gems?|spells?)\s+cannot\s+be\s+Sealed\b|\bcannot\s+be\s+Sealed\b/gi;
  while ((m = cantBeSealedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'self'), limitCategory: 'cannot-seal', note: 'Spell Gems cannot be Sealed' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'immunity', 'charges');
  }
  // "Spell Gems are Sealed" / "Spell Gem is Sealed" passive
  const passiveSealRe = /\b(?:Spell Gems?|spell gem)\b[^.;]*?\b(?:is|are)\s+Sealed\b[^.;]*/gi;
  while ((m = passiveSealRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && (a.limitCategory === 'seal-spell-gems' || a.limitCategory === 'cannot-seal'))) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: resolveScope(norm.slice(Math.max(0, start - 40), start), source.dataTags, /enem/i.test(norm.slice(Math.max(0, start - 40), start)) ? 'enemies' : 'self'), limitCategory: 'seal-spell-gems', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell', 'seal');
  }

  // ------------------------------------------------------------------
  // Passive removals / minion interactions / kills by chance
  // ------------------------------------------------------------------
  const passiveRemoveRe = /\b((?:(?:all\s+)?(?:its|their|the target's|target's|enemies'?)\s+)?(?:buffs?|debuffs?|status(?:es)?)(?:\s*(?:,|and)\s*(?:buffs?|debuffs?|status(?:es)?))*)\s+(?:are|is|were)\s+(?:removed|cleansed|dispelled|stolen)\b/gi;
  while ((m = passiveRemoveRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const before = norm.slice(Math.max(0, start - 50), start);
    const statuses = extractStatuses(m[1]);
    const kind = /\bbuff/i.test(m[1]) && /\bdebuff/i.test(m[1]) ? 'any' : /\bbuff/i.test(m[1]) ? 'buff' : /\bdebuff|status/i.test(m[1]) ? 'debuff' : 'any';
    const harmful = /\b(?:enem|target)\b/i.test(before) || /\b(?:enem|target)/i.test(m[1]);
    const action: EffectAction = {
      type: 'removeStatus',
      mode: /\bstolen/i.test(m[0]) ? 'steal' : kind === 'debuff' && !harmful ? 'cleanse' : kind === 'buff' && harmful ? 'dispel' : 'remove',
      statuses: statuses.length ? statuses : undefined,
      kind: statuses.length ? undefined : kind,
    };
    applyTarget(draft, source, action, harmful ? 'harmful' : 'beneficial', harmful ? 'target' : /your creatures|allies/i.test(before) ? 'your creatures' : undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'remove');
  }
  const passiveMinionRemoveRe = /\b(?:(?:target's|enemies'|its|their)\s+)?minions?\s+(?:are|is)\s+(?:removed|destroyed|dismissed)\b/gi;
  while ((m = passiveMinionRemoveRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'removeMinion')) continue;
    const action: EffectAction = { type: 'removeMinion', all: true };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
  const minionGainStackRe = /\bminions?\s+(?:each\s+)?gain(?:s)?\s+(\d+|one|two|three)\s+stacks?\b/gi;
  while ((m = minionGainStackRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'addMinionStack')) continue;
    const action: EffectAction = { type: 'addMinionStack', stacks: numberFromWord(m[1]) ?? 1 };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
  const killChanceRe = /\b(?:(\d+(?:\.\d+)?)%\s+chance\s+to\s+(?:be\s+killed|die)|(?:has|have)\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+be\s+killed)\b/gi;
  while ((m = killChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'kill')) continue;
    const pct = Number(m[1] ?? m[2]) / 100;
    const action: EffectAction = { type: 'kill', chance: pct, execute: false };
    const before = norm.slice(Math.max(0, start - 70), start);
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(before) ?? 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'kill', 'chance');
  }
  const passiveKilledRe = /\b(?:the\s+)?(?:caster|target|target ally|ally|enemy|it)\s+(?:is|are)\s+killed\b/gi;
  while ((m = passiveKilledRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'kill')) continue;
    const before = norm.slice(Math.max(0, start - 50), start);
    const who = /caster/i.test(m[0]) ? 'self' : /target ally|ally/i.test(m[0]) || /\btarget ally\b/.test(m[0]) ? 'target ally' : 'target';
    const action: EffectAction = { type: 'kill', execute: false };
    applyTarget(draft, source, action, 'harmful', who === 'self' ? 'this creature' : who, start, end);
    if (who === 'self') action.targetOverride = { kind: 'self' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'kill');
    void before;
  }

  // ------------------------------------------------------------------
  // Defense / immunity / healing / misc rules
  // ------------------------------------------------------------------
  const immuneDamageRe = /\bimmune to (?:all )?(?:damage from\s+(minions|[^.;]+?)|([A-Z][a-z]+)\s+damage|damage from\s+(attacks?|spells?|indirect damage))\b/gi;
  while ((m = immuneDamageRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const srcWord = (m[1] ?? m[2] ?? m[3] ?? '').toLowerCase();
    const damageKind = /spell/.test(srcWord) ? 'spell' : /attack/.test(srcWord) ? 'attack' : /indirect/.test(srcWord) ? 'indirect' : undefined;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'damageTaken',
      mode: 'percent',
      value: -1,
      scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, /your creatures|adjacent allies/i.test(norm.slice(Math.max(0, start - 70), start)) ? 'allies' : 'self'),
      damageKind,
      limitCategory: !damageKind && srcWord ? srcWord.replace(/\s+/g, '-') : undefined,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'defense', 'immunity');
  }
  const cannotBeHealedRe = /\b(?:cannot|can'?t)\s+be\s+healed\b/gi;
  while ((m = cannotBeHealedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'healingReceived',
      mode: 'set',
      value: 0,
      scope: /enem/i.test(norm.slice(Math.max(0, start - 60), start)) ? 'enemies' : /your creatures|allies/i.test(norm.slice(Math.max(0, start - 60), start)) ? 'allies' : 'self',
      note: 'cannot be healed',
    };
    applyTarget(draft, source, action, 'harmful', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing', 'status');
  }
  const indirectLessRe = /\b(?:take(?:s)?|receive(?:s)?)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+indirect\s+damage\b/gi;
  while ((m = indirectLessRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.damageKind === 'indirect' && a.value != null)) continue;
    const more = m[2].toLowerCase() === 'more';
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'damageTaken',
      mode: 'percent',
      value: more ? pct : -pct,
      damageKind: 'indirect',
      scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, /enem/i.test(norm.slice(Math.max(0, start - 70), start)) ? 'enemies' : 'self'),
    };
    applyTarget(draft, source, action, 'beneficial', undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage-modifier', 'indirect');
  }
  // "immune to being afflicted by debuffs" / "immune to debuffs" already status immunity handled
  // "direct damage" rule / damage cap / ignore defense
  const damageCapRe = /\b(?:the\s+)?damage\s+cannot\s+exceed\s+(\d+(?:\.\d+)?)%\s+of\s+(?:each creature's|the target's|its|their)?\s*(current health|maximum health|health)\b/gi;
  while ((m = damageCapRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      value: Number(m[1]) / 100,
      scope: 'allCreatures',
      limitCategory: `damage-cap-${/current/i.test(m[2]) ? 'current' : 'max'}-hp`,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage', 'limit');
  }
  const ignoresDefenseRe = /\b(?:this\s+)?damage\s+ignores\s+(?:the\s+target's\s+)?(?:(\d+(?:\.\d+)?)%\s+of\s+)?(?:its\s+|their\s+)?defense\b/gi;
  while ((m = ignoresDefenseRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = m[1] ? Number(m[1]) / 100 : 1;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellIgnoreDefense',
      mode: 'flat',
      value: pct,
      scope: 'self',
      limitCategory: 'damageIgnoresDefense',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'defense');
  }
  const damageStatBasisRe = /\b(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?damage(?:\s+dealt)?\s+is\s+based\s+on\s+(?:the\s+caster's|its|their)?\s*(highest stat|lowest stat|attack|intelligence|defense|speed)\s+instead\s+of\s+(attack|intelligence|defense|speed)\b/gi;
  while ((m = damageStatBasisRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const statWord = m[2].toLowerCase();
    const stat = statWord === 'highest stat' || statWord === 'lowest stat' ? undefined : STAT_WORDS[statWord];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: source.sourceKind === 'spell' ? 'spellDamage' : 'attackDamage',
      mode: 'percent',
      value: pct,
      stat,
      scope: 'self',
      limitCategory: statWord === 'highest stat' ? 'damageBasisHighestStat' : statWord === 'lowest stat' ? 'damageBasisLowestStat' : `damageBasis:${stat ?? statWord}`,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage', 'stats');
  }
  // "damage is reduced/increased by N% for each ..."
  const damageScaleRe = /\b(?:the\s+)?damage\s+(?:is|are)\s+(reduced|increased)\s+by\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = damageScaleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100 * (/reduc/i.test(m[1]) ? -1 : 1);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: source.sourceKind === 'spell' ? 'spellDamage' : 'damageDealt',
      mode: 'percent',
      value: pct,
      scope: 'self',
      limitCategory: 'spellDamageScaling',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage-modifier');
  }
  // "spell's class is considered to be ..." / "type of X spell is based on ..."
  const spellClassRuleRe = /\b(?:spell'?s?\s+class\s+is\s+considered\s+to\s+be|type\s+of\s+[^.;]*?spell\s+is\s+based\s+on)\b[^.;]*/gi;
  while ((m = spellClassRuleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: 'spellClassRule', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell');
  }
  // "minions perform their effects twice" / "effects activate 1 additional time" / "chance ... is doubled"
  const minionTwiceRe = /\bminions?\s+perform\s+(?:their|its)\s+effects?\s+twice\b/gi;
  while ((m = minionTwiceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'minionEffectiveness', mode: 'multiplier', value: 2, scope: resolveScope(norm, source.dataTags, 'allies'), note: 'minions perform their effects twice' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion');
  }
  const chanceDoubledRe = /\b(?:the\s+)?chance\s+(?:for\s+[^.;]{0,60}?\s+)?(?:to\s+activate\s+)?is\s+doubled\b/gi;
  while ((m = chanceDoubledRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'actionChance', mode: 'multiplier', value: 2, scope: resolveScope(norm, source.dataTags, 'allies'), note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'chance');
  }
  const effectivenessRe = /\b(?:their|its|this creature'?s?)\s+(?:innate\s+)?(?:traits?|effects?|spells?)\s+(?:are|is)\s+(\d+(?:\.\d+)?)%\s+more\s+(?:powerful|effective|potent)\b/gi;
  while ((m = effectivenessRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /trait/i.test(m[0]) ? 'other' : /spell/i.test(m[0]) ? 'spellPotency' : 'other',
      mode: 'percent',
      value: Number(m[1]) / 100,
      scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      limitCategory: /trait/i.test(m[0]) ? 'traitEffectiveness' : undefined,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    if (/trait/i.test(m[0])) addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  // Artifact/relic/gem equipment modifiers
  const relicHealRe = /\b(?:relics?|artifacts?)\s+heal(?:s)?\s+for\s+(\d+(?:\.\d+)?)%\s+more\b/gi;
  while ((m = relicHealRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.rule === 'healingDone' && a.limitCategory === 'relic')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'healingDone', mode: 'percent', value: Number(m[1]) / 100, scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'), limitCategory: /relic/i.test(m[0]) ? 'relic' : 'artifact', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'equipment', 'healing');
  }
  const relicDamageRe = /\b(?:relics?|artifacts?)\s+deal(?:s)?\s+(\d+(?:\.\d+)?)%\s+more\s+damage\b/gi;
  while ((m = relicDamageRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.rule === 'damageDealt' && a.limitCategory === 'relic')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: Number(m[1]) / 100, scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'), limitCategory: /relic/i.test(m[0]) ? 'relic' : 'artifact', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'equipment', 'damage-modifier');
  }
  const statSlotPowerRe = /\b((?:Your|Enemies'?|The target's)?\s*Artifacts?'?\s*Stat Slots?|Stat Slots?)(?:\s+that\s+boost\s+their\s+(health|attack|intelligence|defense|speed))?\s+(?:are|is)\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+powerful\b/gi;
  while ((m = statSlotPowerRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'artifactStatSlots')) continue;
    const pct = Number(m[3]) / 100 * (m[4].toLowerCase() === 'less' ? -1 : 1);
    const stat = m[2] ? STAT_WORDS[m[2].toLowerCase()] : undefined;
    const scope: RuleModifierScope = /enem/i.test(m[1]) ? 'enemies' : /your/i.test(m[1]) ? 'allies' : 'allies';
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'percent', value: pct, scope, stat, limitCategory: 'artifactStatSlots', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'artifact', 'stats');
  }
  const statSlotBenefitRe = /\bEnemies\s+have\s+(\d+(?:\.\d+)?)%\s+less\s+benefit\s+from\s+their\s+Artifacts?'?\s*Stat Slots?(?:\s+that\s+boost\s+their\s+(health|attack|intelligence|defense|speed))?/gi;
  while ((m = statSlotBenefitRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'artifactStatSlots')) continue;
    const pct = Number(m[1]) / 100;
    const stat = m[2] ? STAT_WORDS[m[2].toLowerCase()] : undefined;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'percent', value: -pct, scope: 'enemies', stat, limitCategory: 'artifactStatSlots', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'artifact', 'stats');
  }
  const gainStatBoostRe = /\b(?:gain(?:s)?)\s+(\d+(?:\.\d+)?)%\s+more\s+stats?\s+from\s+stat-boosting\s+effects?\b/gi;
  while ((m = gainStatBoostRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'statGain')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'percent', value: Number(m[1]) / 100, scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'), limitCategory: 'statGain', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  const loseStatReductionRe = /\bEnemies\s+lose\s+(\d+(?:\.\d+)?)%\s+more\s+stats?\s+from\s+stat-reducing\s+effects?\b/gi;
  while ((m = loseStatReductionRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'statLoss')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statLoss', mode: 'percent', value: Number(m[1]) / 100, scope: 'enemies', limitCategory: 'statLoss', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // "This creature and its adjacent allies are ..." target scope adjustment not needed here.

  // Additional heal / resurrection-heal effects
  const extraHealRe = /\b(?:recover(?:s)?|heal(?:s)?)\s+(?:an?\s+additional\s+)?(\d+(?:\.\d+)?)%\s+(?:more\s+)?health\b(?!\s+from)/gi;
  while ((m = extraHealRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'heal',
      amount: { scaling: 'maxHp', value: pct, from: 'target', pool: 'maxHp', formula: `${m[1]}% maximum health${/additional|more/i.test(m[0]) ? ' bonus heal' : ''}` },
      targetOverride: { kind: /your creatures|allies/i.test(norm.slice(Math.max(0, start - 70), start)) ? 'allAllies' : 'self' },
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing');
  }
  // "When this relic attacks, it has a 25% chance to damage all enemies."
  const chanceDamageAllRe = /\bhas\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+damage\s+(all enemies|a random enemy|the target|all creatures)\b/gi;
  while ((m = chanceDamageAllRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'dealDamage')) continue;
    const targetPhrase = m[2];
    const action: EffectAction = {
      type: 'dealDamage',
      damageKind: 'indirect',
      amount: { scaling: 'highestStat', value: 0.5, from: 'self', formula: 'unstated damage amount (50% highest stat assumed)' },
      chance: Number(m[1]) / 100,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'harmful', targetPhrase, start, end);
    addAssumption(draft, 'parser.unstated_magnitude');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', 'chance');
  }
  // "Enemies with X have a N% chance for their spells to fizzle" / lose turn / ...
  const enemiesSpellFizzleRe = /\b(?:enemies|enemy creatures?)\s+(?:with\s+([A-Z][a-z]+)\s+)?have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+for\s+their\s+spells?\s+to\s+fizzle\b/gi;
  while ((m = enemiesSpellFizzleRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1] ?? '');
    const action: EffectAction = { type: 'negate', what: 'spell', mode: 'chance', chance: Number(m[2]) / 100, tags: sts };
    applyTarget(draft, source, action, 'beneficial', 'enemies', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'chance');
  }
  const loseTurnChanceRe = /\b(?:enemies|enemy creatures?|target)\s+(?:with\s+([A-Z][a-z]+)\s+)?have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+lose\s+their\s+turn\b/gi;
  while ((m = loseTurnChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'negate', what: 'action', mode: 'chance', chance: Number(m[2]) / 100 };
    applyTarget(draft, source, action, 'beneficial', 'enemies', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'control', 'chance');
  }
  const chanceDoubleStatusDamageRe = /\b(?:enemies|enemy creatures?)\b[^.;]*?\b(\d+(?:\.\d+)?)%\s+chance\s+to\s+take\s+double\s+damage\s+from\s+([A-Z][a-z]+)\b/gi;
  while ((m = chanceDoubleStatusDamageRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(m[2])[0];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'damageTaken',
      mode: 'multiplier',
      value: 2,
      chance: Number(m[1]) / 100,
      status: st,
      scope: 'enemies',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage-modifier');
    if (st) addDraftTag(draft, st);
  }
  const thisDamageDoubledRe = /\bthere\s+is\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+this\s+damage\s+will\s+be\s+doubled\b/gi;
  while ((m = thisDamageDoubledRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(norm);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'multiplier',
      value: 2,
      chance: Number(m[1]) / 100,
      status: sts[0],
      scope: 'enemies',
      limitCategory: 'damage-doubled',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage', 'chance');
    if (sts[0]) addDraftTag(draft, sts[0]);
  }
  const healingDoubledRe = /\b(?:the\s+)?amount\s+of\s+healing\s+has\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+be\s+doubled\b/gi;
  while ((m = healingDoubledRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'healingDone', mode: 'multiplier', value: 2, chance: Number(m[1]) / 100, scope: 'allies', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'healing', 'chance');
  }
  const doublesChanceRe = /\bdoubles?\s+the\s+chance\s+for\s+(?:these\s+)?effects?\s+to\s+occur\b/gi;
  while ((m = doublesChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.mode === 'multiplier')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'actionChance', mode: 'multiplier', value: 2, scope: 'allies', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'chance');
  }
  const afterProvokeExtraRe = /\b(?:with\s+([A-Z][a-z]+)\s+)?have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+for\s+effects\s+that\s+occur\s+after\s+they\s+provoke\s+to\s+occur\s+an\s+additional\s+time\b/gi;
  while ((m = afterProvokeExtraRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'actionChance',
      mode: 'flat',
      value: 1,
      chance: Number(m[2]) / 100,
      scope: 'allies',
      triggerFilter: ['provoke'],
      limitCategory: 'afterProvoke',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'provoke', 'chance');
  }
  const durationThisDebuffRe = /\b(?:the\s+)?duration\s+of\s+this\s+debuff\s+increases?\s+by\s+(\d+)\b/gi;
  while ((m = durationThisDebuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
    const st = extractStatuses(norm)[0] ?? prev[prev.length - 1];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusDuration',
      mode: 'flat',
      value: Number(m[1]),
      status: st,
      scope: 'enemies',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'duration');
    if (st) addDraftTag(draft, st);
  }
  // Start battle with 1 health
  const startBattleHealthRe = /\bhas\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+start\s+the\s+battle\s+with\s+(\d+)\s+health\b/gi;
  while ((m = startBattleHealthRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'set',
      stats: ['health'],
      amount: Number(m[2]),
      mode: 'flat',
      permanence: 'battle',
      chance: Number(m[1]) / 100,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'harmful', 'enemies', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'battle-start', 'chance');
  }

  // ------------------------------------------------------------------
  // Misc spell/clause metacommands & chance/conditional patterns
  // ------------------------------------------------------------------
  const attackAgainChanceRe = /\b(?:has|have)\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+attack\s+again\b/gi;
  while ((m = attackAgainChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack' || a.type === 'extraAttack')) continue;
    const action: EffectAction = { type: 'extraAttack', count: 1, chance: Number(m[1]) / 100, note: 'chance to attack again' };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'chance');
  }
  const attackAllyChanceRe = /\b(?:has|have)\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+attack\s+(?:one\s+of\s+)?(?:their|its)\s+all(?:y|ies)\b/gi;
  while ((m = attackAllyChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const action: EffectAction = { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, chance: Number(m[1]) / 100, targetOverride: { kind: 'randomAlly' }, note: 'attacks one of its allies' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'chance');
  }
  const randomStatusCountRe = new RegExp(`\\b(?:afflict(?:s|ed)?\\s+with\\s+|gain(?:s)?\\s+|are\\s+afflicted\\s+with\\s+)?(\\d+|one|two|three|four|five)\\s+random\\s+(buffs?|debuffs?|status(?:es)?)`, 'gi');
  while ((m = randomStatusCountRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'applyRandomStatus')) continue;
    const count = numberFromWord(m[1]) ?? 1;
    const pool = /debuff/i.test(m[2]) ? 'debuff' : /buff/i.test(m[2]) ? 'buff' : 'status';
    const action: EffectAction = { type: 'applyRandomStatus', pool, count, exclude: pool === 'debuff' ? ['inverted', 'mania'] : undefined };
    const before = norm.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, pool === 'debuff' ? 'harmful' : 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'random');
  }
  const randomPlusRe = /\bplus\s+(\d+|one|two|three)\s+random\s+(buffs?|debuffs?)\s+for\s+each\b[^.;]*/gi;
  while ((m = randomPlusRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const count = numberFromWord(m[1]) ?? 1;
    const pool = /debuff/i.test(m[2]) ? 'debuff' : 'buff';
    const existing = draft.actions.find((a): a is Extract<EffectAction, { type: 'applyRandomStatus' }> => a.type === 'applyRandomStatus');
    if (existing) {
      existing.count = (existing.count ?? 1) + count;
      existing.note = `${existing.note ? `${existing.note}; ` : ''}+${count} ${pool} per scaling unit`;
      draft.meta.randomStatusPerUnit = { count, pool };
      addAssumption(draft, 'parser.partial_text');
      pushAction(draft, existing, { start, end });
    } else {
      const action: EffectAction = { type: 'applyRandomStatus', pool, count, exclude: pool === 'debuff' ? ['inverted', 'mania'] : undefined };
      applyTarget(draft, source, action, pool === 'debuff' ? 'harmful' : 'beneficial', undefined, start, end);
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'status', 'random', 'scaling');
  }
  const buffsSpreadChanceRe = /\b(?:each of\s+)?(?:the\s+target's|its|their)\s+buffs?\s+(?:each\s+)?(?:have|has)\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+spread\b/gi;
  while ((m = buffsSpreadChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'copyBuff', mode: 'share', kind: 'buff', from: 'target', chance: Number(m[1]) / 100, note: 'buffs have a chance to spread to allies' };
    applyTarget(draft, source, action, 'beneficial', 'allies', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'copy');
  }
  const buffsCopiedRe = /\b(?:gain|gains|receive|receives)\s+copies?\s+of\s+(?:all\s+)?(?:the\s+target's|its|their)\s+(buffs?|debuffs?|status(?:es)?)\b/gi;
  while ((m = buffsCopiedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'copyBuff')) continue;
    const kind = /debuff/i.test(m[1]) ? 'debuff' : /buff/i.test(m[1]) ? 'buff' : 'any';
    const action: EffectAction = { type: 'copyBuff', mode: 'copy', kind, from: 'target', preserveDuration: true };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'copy');
  }
  // "Target's buffs are removed, and your creatures gain those buffs"
  const removalGainRe = /\b(?:enemies'?|target's?)\s+(buffs?|debuffs?)\s+are\s+removed,?\s+and\s+your\s+creatures\s+gain\s+those\s+(buffs?|debuffs?)\b/gi;
  while ((m = removalGainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const kind = /debuff/i.test(m[1]) ? 'debuff' : 'buff';
    const removeAction: EffectAction = { type: 'removeStatus', mode: kind === 'buff' ? 'dispel' : 'cleanse', kind };
    const copyAction: EffectAction = { type: 'copyBuff', mode: 'copy', kind, from: 'target', preserveDuration: true };
    applyTarget(draft, source, removeAction, 'harmful', 'enemies', start, end);
    applyTarget(draft, source, copyAction, 'beneficial', 'your creatures', start, end);
    pushAction(draft, removeAction, { start, end });
    pushAction(draft, copyAction, { start, end });
    addDraftTag(draft, 'status', 'remove', 'copy');
  }
  // "X% of the damage is based on ..." / "damage dealt is based on ..." handled above
  // "deal damage to enemies equal to X% of ..." already equalRe
  // "damage equal to the potency of its Bomb" etc.
  const damageStatusPotencyRe = new RegExp(`\\b(?:damage[^.;]{0,45}?equal\\s+to\\s+(?:the\\s+)?(\\d+)?\\s*turns?\\s+of\\s+(?:the\\s+|its\\s+|their\\s+|this\\s+)?(?:(?:bearer's|target's|caster's)\\s+)?(?:(${STATUS_LIST_PATTERN}|this debuff|that debuff|its debuff|the debuff))|(?:damage\\s+)?equal\\s+to\\s+the\\s+potency\\s+of\\s+(?:its\\s+|their\\s+|the\\s+target's\\s+)?(${STATUS_LIST_PATTERN}|this debuff))\\b`, 'gi');
  while ((m = damageStatusPotencyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'dealDamage' && !!a.statusSource)) continue;
    const turns = m[1] ? Number(m[1]) : 1;
    const rawStatus = m[2] ?? m[3] ?? '';
    let sts = extractStatuses(rawStatus);
    if (!sts.length && /this debuff|that debuff|its debuff/i.test(rawStatus)) {
      const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
      sts = prev.length ? [prev[prev.length - 1]!] : [];
    }
    const st = sts[0] ?? 'burning';
    const action: EffectAction = {
      type: 'dealDamage',
      damageKind: 'indirect',
      amount: { scaling: 'custom', value: turns, from: 'target', formula: m[1] ? `${turns} turns of ${st} debuff` : `potency of ${st} debuff` },
      statusSource: st,
      additional: true,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? 'target', start, end);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage', st, 'status');
    pushAction(draft, action, { start, end });
  }
  // "this debuff is removed" / "and this debuff is removed"
  const removeThisDebuffRe = /\b(?:and\s+)?(?:this|that|the)\s+debuff\s+is\s+removed\b/gi;
  while ((m = removeThisDebuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'removeStatus')) continue;
    const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
    const action: EffectAction = { type: 'removeStatus', mode: 'remove', statuses: prev.length ? prev : undefined, kind: prev.length ? undefined : 'debuff' };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'remove');
  }
  // "If they do not already have this debuff, they are afflicted with it"
  const reapplyThisDebuffRe = /\bthey\s+are\s+afflicted\s+with\s+it\b/gi;
  while ((m = reapplyThisDebuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
    const status = prev[prev.length - 1];
    if (!status) continue;
    if (hasAction((a) => a.type === 'applyStatus' && a.status === status)) continue;
    const action: EffectAction = { type: 'applyStatus', status, turns: 'default' };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', status);
  }
  // "Target gains X and loses Y" etc; "gained additional time" / "healed an additional time"
  const healedAgainRe = /\b(?:is|are)\s+healed\s+an\s+additional\s+time\b/gi;
  while ((m = healedAgainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'heal',
      amount: { scaling: 'healingDone', value: 1, from: 'triggerSubject', formula: 'repeat the triggering heal' },
      note: 'healed an additional time',
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'healing');
    pushAction(draft, action, { start, end });
  }
  const statsAgainRe = /\b(?:gain|gains)\s+these\s+stats\s+an\s+additional\s+time\b/gi;
  while ((m = statsAgainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'multiplier', value: 2, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'), note: 'gain the same stats an additional time' };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
  }
  const receiveBuffAgainRe = /\b(?:gain|gains)\s+an?\s+additional\s+random\s+(buff|debuff)\b/gi;
  while ((m = receiveBuffAgainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'applyRandomStatus', pool: /debuff/i.test(m[1]) ? 'debuff' : 'buff', count: 1, exclude: /debuff/i.test(m[1]) ? ['inverted', 'mania'] : undefined };
    applyTarget(draft, source, action, /debuff/i.test(m[1]) ? 'harmful' : 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'random');
  }
  // "When one of your creatures dies..." trigger scope; "this spell cannot be cast manually" prefix handled in parser
  // "target has X% chance to be afflicted..." handled by afflictedRe with chance extraction
  // "This effect cannot ..." etc

  // "Whenever X ... class" / "class strengths and weaknesses are reversed"
  if (/\bclass strengths and weaknesses are reversed\b/i.test(norm)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'allCreatures', limitCategory: 'class-reversal', note: 'class strengths and weaknesses are reversed' };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'class');
  }
  if (/\bTimeline\b[^.;]*\b(?:is|are)\s+shuffled\b/i.test(norm)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'allCreatures', limitCategory: 'timeline-shuffle', note: 'the Timeline is shuffled' };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'timeline');
  }
  if (/\bTimeline order is determined by\b/i.test(norm)) {
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'allCreatures', limitCategory: 'timeline-order-rule', note: norm.trim() };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'timeline');
  }
  const cannotBeReanimatedRe = /\bcannot\s+be\s+resurrected\b/gi;
  while ((m = cannotBeReanimatedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'resurrectionLimit', mode: 'set', value: 0, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'), note: 'cannot be resurrected' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'resurrection', 'limit');
  }
  // "This bonus is doubled if ..." / "effect is doubled"
  const bonusDoubledRe = /\b(?:this\s+)?(?:bonus|effect|damage|healing)\s+is\s+(doubled|halved|tripled)\b[^.;]*/gi;
  while ((m = bonusDoubledRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.mode === 'multiplier')) continue;
    const mult = /doubled/i.test(m[1]) ? 2 : /tripled/i.test(m[1]) ? 3 : 0.5;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'multiplier', value: mult, scope: resolveScope(norm.slice(Math.max(0, start - 50), start), source.dataTags, 'self'), limitCategory: 'conditional-doubling', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
  }
  // "when a creature gains or loses stats, its allies gain or lose 25% of those stats as well"
  const statEchoRe = /\b(?:its|their)\s+allies\s+(gain|gains|lose|loses)\s+(\d+(?:\.\d+)?)%\s+of\s+those\s+stats\b/gi;
  while ((m = statEchoRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const isLoss = /lose/i.test(m[1]);
    const pct = Number(m[2]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: isLoss ? 'subtract' : 'add',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      note: `allies ${isLoss ? 'lose' : 'gain'} ${m[2]}% of the triggering stat change`,
    };
    const before = norm.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, isLoss ? 'harmful' : 'beneficial', /\bcreature\b/i.test(before) ? 'allies' : undefined, start, end);
    draft.scaling = { per: 'event', amount: pct, basis: 'count', formula: `${m[2]}% of triggering stat change` };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  // "Enemies with X cannot dodge or deal critical damage" handled by modifyDodge/modifyCrit? Might be parsed; ensure:
  const enemiesCannotDodgeRe = /\b(?:enemies|enemy creatures?|target)\b[^.;]*?\b(?:cannot|can'?t)\s+(?:dodge|deal critical damage)\b/gi;
  while ((m = enemiesCannotDodgeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    // usually already handled by alwaysRe for "cannot dodge"/"cannot deal critical damage"; skip if actions exist
    if (hasAction((a) => a.type === 'modifyDodge' || a.type === 'modifyCrit')) continue;
    const action: EffectAction = /dodge/i.test(m[0]) ? { type: 'modifyDodge', mode: 'set', value: 0, scope: 'enemies' } : { type: 'modifyCrit', stat: 'chance', mode: 'set', value: 0, scope: 'enemies' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, /\bdodge\b/i.test(m[0]) ? 'dodge' : 'crit');
  }
  // "cannot lose stats" / "cannot gain stats" handled in rule modifiers; "stats cannot be reduced" etc.
  const statLockRe = /\b(?:stats?|health|attack|intelligence|defense|speed)\s+(?:cannot|can'?t)\s+(?:be\s+)?(reduced|lowered|decreased|lost|stolen)\b/gi;
  while ((m = statLockRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.rule === 'statLoss')) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statLoss', mode: 'set', value: 0, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'), note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // "enemies ... cannot ..." control prevention (stun/freeze etc): status patterns might miss "cannot ..."
  // "Target loses X% of its ..." handled pctStatRe/loseHighest.
  // "can't be healed" done.
  // "Caster casts one of its spells from each class" handled castRe.
  // "immunity to silence/..." generic conditions:
  const statModSkipRe = /\bcan(?:'t|not)\s+be\s+(?:slowed|slowed down|prevented)\b/gi;
  void statModSkipRe;

  // "These bonuses apply to buffs as well." -> flag extension
  if (/\b(?:these\s+bonuses|this\s+effect)\s+appl(?:y|ies)\s+to\s+buffs?\s+as\s+well\b/i.test(norm)) {
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(norm, source.dataTags, 'allies'),
      limitCategory: 'applies-to-buffs-as-well',
      note: 'these bonuses apply to buffs as well',
    };
    pushAction(draft, action);
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier', 'buff');
  }

  // ------------------------------------------------------------------
  // Final cluster patterns (act-as-if, copy/fuse, relic & perk extras)
  // ------------------------------------------------------------------
  // "act as if ..." (even when "as if" is followed by nouns)
  const actsAsIfAnyRe = /\b(?:acts?|act)\s+as\s+if\b[^.;]*/gi;
  while ((m = actsAsIfAnyRe.exec(norm)) !== null) {
    // Use normText coordinates; mask/claim same offsets.
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'countsAs')) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      value: Number(/(\d+)/.exec(m[0])?.[1] ?? 1),
      scope: resolveScope(norm.slice(Math.max(0, start - 80), start), source.dataTags, 'allies'),
      limitCategory: 'countsAs',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const receiveAdjacentRe = /\b(?:receive|receives|gets?)\s+all\s+effects?\s+that\s+require\s+(?:it|them)\s+to\s+be\s+adjacent\b[^.;]*/gi;
  while ((m = receiveAdjacentRe.exec(norm)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(norm.slice(Math.max(0, start - 80), start), source.dataTags, 'allies'),
      limitCategory: 'adjacentAll',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'adjacency');
  }
  const turnCounterRe = /\bturn\s+counter\s+(?:is\s+)?(?:increased|increases|reduced|reduces)\s+by\s+(\d+)(?:\s+additional)?(?:\s+turns?)?\b/gi;
  while ((m = turnCounterRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sign = /reduc/i.test(m[0]) ? -1 : 1;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flat',
      value: sign * Number(m[1]),
      scope: resolveScope(norm.slice(Math.max(0, start - 80), start), source.dataTags, 'self'),
      limitCategory: 'turnCounter',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'turn');
  }
  const changePossessiveClassRe = /\bchange(?:s)?\s+(?:their|its)\s+(class|race)\s+to\b[^.;]*/gi;
  while ((m = changePossessiveClassRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && /change/.test(a.limitCategory ?? ''))) continue;
    const isClass = /^class/i.test(m[1]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(norm.slice(Math.max(0, start - 80), start), source.dataTags, 'allies'),
      limitCategory: `${isClass ? 'class' : 'race'}-change`,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, isClass ? 'class-change' : 'race-change');
  }
  const resourceStatRe = /\bgains?\s+(\d+(?:\.\d+)?)%\s+of\s+whichever\s+stat\s+corresponds\s+to\s+your\s+(highest|lowest)\s+amount\s+of\s+resources\b/gi;
  while ((m = resourceStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      note: `${m[1]}% of a resource-corresponding stat (modeled across stats)`,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 80), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'resource');
  }
  const losesResourceStatRe = /\blose(?:s)?\s+(\d+(?:\.\d+)?)%\s+of\s+whichever\s+stat\s+corresponds\s+to\s+your\s+(highest|lowest)\s+amount\s+of\s+resources\b/gi;
  while ((m = losesResourceStatRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'subtract',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount: pct,
      mode: 'percent',
      permanence: 'battle',
      note: `${m[1]}% of a resource-corresponding stat (modeled across stats)`,
    };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 80), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'resource');
  }
  // "fuses with a copy of the second creature in your party"
  const fuseCopyRe = /\bfuses?\s+with\s+a\s+copy\s+of\s+[^.;]+/gi;
  while ((m = fuseCopyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const grant: EffectAction = { type: 'grantTrait', copy: true, source: 'triggerSubject', note: m[0].trim() };
    const stats: EffectAction = { type: 'modifyStats', operation: 'copy', stats: ['health', 'attack', 'intelligence', 'defense', 'speed'], amount: 1, fraction: 1, mode: 'flat', permanence: 'battle', source: 'self', note: m[0].trim() };
    applyTarget(draft, source, grant, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, grant, { start, end });
    pushAction(draft, stats, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'copy', 'trait', 'stats');
  }
  const perkListRe = /\bbenefit\s+from\s+the\s+following\s+perks\b[^.;]*/gi;
  while ((m = perkListRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'allies', limitCategory: 'perk-enablement', note: 'benefits from listed perks while corresponding relic equipped' };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'perk');
  }
  const doubleActionsRe = /\bdouble\s+the\s+value\s+of\s+all\s+(?:their|its)\s+actions\b/gi;
  while ((m = doubleActionsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'multiplier', value: 2, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'), limitCategory: 'double-action-values', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const transformSpellGemsRe = /\b(?:spell\s+gems?|Ethereal\s+Spell\s+Gems?)\s+(?:are|is)\s+transformed\s+into\b[^.;]*/gi;
  while ((m = transformSpellGemsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'), limitCategory: 'transform-spell-gems', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'gem', 'transform');
  }
  const battleFatigueRe = /\bbattle\s+fatigue\b[^.;]*/gi;
  while ((m = battleFatigueRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'battleFatigue')) continue;
    const pctM = /(\d+(?:\.\d+)?)%/.exec(m[0]);
    const turnM = /(\d+)\s+turn/.exec(m[0]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: pctM ? 'percent' : 'flat',
      value: pctM ? Number(pctM[1]) / 100 : turnM ? Number(turnM[1]) : 1,
      scope: 'allCreatures',
      limitCategory: 'battleFatigue',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'rule');
  }
  const workWithDeadRe = /\bwork\s+with\s+dead\s+creatures\s+as\s+well\b/gi;
  while ((m = workWithDeadRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'allies', limitCategory: 'countsDeadCreatures', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'modifier');
  }
  const rerollRe = /\bre-?rolled\s+an\s+additional\s+time\b/gi;
  while ((m = rerollRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: 1, scope: 'allies', limitCategory: 'reroll-failed-effects', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'chance');
  }
  // Relic-specific remnants
  const potencyOfDebuffRe = /\bthe\s+potency\s+of\s+this\s+debuff\s+is\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+the\s+bearer's\s+(highest stat|lowest stat|attack|intelligence|defense|speed)\b/gi;
  while ((m = potencyOfDebuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
    const st = extractStatuses(norm)[0] ?? prev[prev.length - 1] ?? 'inverted';
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusPotency',
      mode: 'set',
      value: pct,
      status: st,
      scope: 'enemies',
      limitCategory: `potencyBasedOn:${m[2]}`,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, st, 'status');
  }
  const healAdditionalInvertedRe = /\b(?:enemies|allies)\s+heal\s+your\s+creatures\s+(\d+)\s+additional\s+time\s+with\s+([A-Z][a-z]+)\b/gi;
  while ((m = healAdditionalInvertedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(m[2])[0] ?? 'inverted';
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusChance', mode: 'flat', value: Number(m[1]), status: st, scope: 'enemies', limitCategory: 'extra-status-activation', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, st, 'status');
  }
  const attacksSameTargetRe = /\battacks?\s+the\s+same\s+target\b/gi;
  while ((m = attacksSameTargetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const action: EffectAction = { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, targetOverride: { kind: 'primaryTarget' } };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack');
  }
  const extraEnemyAttackRe = /\bhas\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+attack\s+an?\s+additional\s+enemy\b/gi;
  while ((m = extraEnemyAttackRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const action: EffectAction = { type: 'attack', mode: 'additional', hits: 1, multiplier: 1, chance: Number(m[1]) / 100, targetOverride: { kind: 'allEnemies' }, note: 'attacks an additional enemy' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'chance');
  }
  const removeProvokeRe = /\bremove\s+the\s+enemy's\s+provoking\s+status\b/gi;
  while ((m = removeProvokeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'removeStatus')) continue;
    const action: EffectAction = { type: 'removeStatus', mode: 'remove', statuses: ['taunting'] };
    applyTarget(draft, source, action, 'beneficial', 'the enemy', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'taunting', 'status');
  }
  const noCostChanceRe = /\b(?:has\s+)?(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+(?:not\s+cost\s+(?:any\s+)?charges?|not\s+consume\s+(?:any\s+)?charges?)\b/gi;
  while ((m = noCostChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyCharges')) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'prevent_spend', allSpells: true, chance: Number(m[1]) / 100 };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'chance');
  }
  const gemGainChargeChanceRe = /\bhas\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+for\s+(?:that\s+|this\s+)?Spell\s+Gem\s+to\s+gain\s+(?:a\s+)?(\d+)?\s*charges?\b/gi;
  while ((m = gemGainChargeChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyCharges')) continue;
    const action: EffectAction = { type: 'modifyCharges', mode: 'gain', amount: Number(m[2] ?? 1), allSpells: false, chance: Number(m[1]) / 100 };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'chance');
  }
  const ignoreResistanceRe = /\b(?:enemies'?|target's?)\s+resistance\s+to\s+([A-Z][a-z]+)\s+is\s+ignored\b/gi;
  while ((m = ignoreResistanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(m[1])[0];
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusImmunity', mode: 'flag', flag: false, status: st, scope: 'enemies', limitCategory: 'ignore-resistance', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    if (st) addDraftTag(draft, st);
    addDraftTag(draft, 'status');
  }
  const statAddedToSpellPotencyRe = /\b(\d+(?:\.\d+)?)%\s+of\s+its\s+(attack|intelligence|defense|speed|health)\s+is\s+added\s+to\s+the\s+potency\s+of\s+its\s+spells\b/gi;
  while ((m = statAddedToSpellPotencyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[m[2].toLowerCase()];
    const pct = Number(m[1]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'spellPotency',
      mode: 'percent',
      value: pct,
      stat,
      scope: 'self',
      limitCategory: 'spellPotencyFromStat',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'stats');
  }
  const damageBasedOnRe = /\b(?:the\s+)?(?:amount\s+of\s+)?damage(?:\s+dealt)?(?:\s+of\s+[^.;]{0,50}?)?\s+is\s+based\s+on\s+(?:the\s+bearer's|its|their|the\s+caster's)?\s*(attack|intelligence|defense|speed|health)\b/gi;
  while ((m = damageBasedOnRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[m[1].toLowerCase()];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /\bspells?\b/i.test(norm) ? 'spellDamage' : /\battacks?\b/i.test(norm) ? 'attackDamage' : 'damageDealt',
      mode: 'percent',
      value: 1,
      stat,
      scope: 'self',
      limitCategory: 'damageStatBasis',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'damage', 'stats');
  }
  const takeDamageDebuffRe = /\b(?:has\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+)?(?:take|continue\s+taking)\s+damage\s+from\s+this\s+debuff(?:\s+immediately)?\b/gi;
  while ((m = takeDamageDebuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'dealDamage')) continue;
    const prev = (draft.meta.__prevStatuses as StatusId[] | undefined) ?? [];
    const st = extractStatuses(norm)[0] ?? prev[prev.length - 1] ?? 'burning';
    const action: DealDamageAction = {
      type: 'dealDamage',
      damageKind: 'indirect',
      amount: { scaling: 'custom', value: 1, from: 'target', formula: `1 turn of ${st} debuff` },
      statusSource: st,
      additional: true,
      chance: m[1] ? Number(m[1]) / 100 : undefined,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'damage', st);
  }
  // "cast ... on ..." named spells that failed due to lowercase descriptors
  if (!draft.actions.some((a) => a.type !== 'doNothing') && /\bcasts?\b/i.test(norm)) {
    const cm = /\bcasts?\s+([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){0,4})/i.exec(norm);
    if (cm) {
      const name = cm[1].trim();
      if (name && !normalizeStatusId(name) && name.length > 2 && !/^(?:a|an|the|it|them|this|that)\b/i.test(name)) {
        const action: EffectAction = { type: 'castSpell', spellName: name, automatic: true };
        applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, cm.index - 50), cm.index)) ?? undefined, cm.index, cm.index + cm[0].length);
        pushAction(draft, action, { start: cm.index, end: cm.index + cm[0].length });
        addDraftTag(draft, 'spell', 'cast');
      }
    }
  }
  // "When enemies take damage..." triggers etc handled structurally.
  // "can target Invisible enemies"
  const canTargetRe = /\bcan\s+target\s+([A-Z][a-z]+)\s+enemies\b|\bcan\s+target\s+enemies\s+with\s+([A-Z][a-z]+)\b/gi;
  while ((m = canTargetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(m[1] ?? m[2] ?? '')[0];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'targeting',
      mode: 'flag',
      flag: true,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'),
      status: st,
      limitCategory: 'canTargetStatus',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    if (st) addDraftTag(draft, st);
    addDraftTag(draft, 'targeting');
  }
  const equipAllGemsRe = /\bcan\s+equip\s+all\s+Spell\s+Gems(?:\s*,?\s*regardless of (?:their|its) class)?\b/gi;
  while ((m = equipAllGemsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'),
      limitCategory: 'all-class-spell-gems',
      note: 'can equip all Spell Gems regardless of class',
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'gem', 'legality');
  }
  // "grants 25% of their intelligence and defense to all your creatures"
  const statGrantRe = /\b(?:grant(?:s)?|give(?:s)?|share(?:s)?)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:their|its|this creature's)\s+((?:health|attack|intelligence|defense|speed)(?:\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*(?:health|attack|intelligence|defense|speed))*)\s+to\s+([^.;]+)/gi;
  while ((m = statGrantRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyStats' && a.operation === 'share')) continue;
    const pct = Number(m[1]) / 100;
    const stats = extractStats(m[2]);
    if (!stats.length) continue;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'share',
      stats,
      amount: pct,
      fraction: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'self',
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', m[3].trim().slice(0, 40), start, end);
    if (action.targetOverride && action.targetOverride.kind === 'allAllies') action.targetOverride.excludeSelf = true;
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'share');
  }
  // "gain(s) an equal amount of attack"
  const equalStatGainRe = /\b(?:gain(?:s)?|give(?:s)?)\s+an\s+equal\s+amount\s+of\s+(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = equalStatGainRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const stat = STAT_WORDS[m[1].toLowerCase()];
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: stat ? [stat] : undefined,
      amount: 1,
      mode: 'flat',
      permanence: 'battle',
      note: `equal amount of ${stat}`,
    };
    const before = norm.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: 1, basis: 'count', formula: 'equal to triggering stat gain' };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  // "apply an additional random debuff" / "their buffs only last for 1 turn"
  const additionalRandomRe = /\b(?:apply|gain|inflict|receive)\s+an?\s+additional\s+random\s+(buff|debuff)\b/gi;
  while ((m = additionalRandomRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'applyRandomStatus')) continue;
    const pool = /debuff/i.test(m[1]) ? 'debuff' : 'buff';
    const action: EffectAction = { type: 'applyRandomStatus', pool, count: 1, exclude: pool === 'debuff' ? ['inverted', 'mania'] : undefined };
    applyTarget(draft, source, action, pool === 'debuff' ? 'harmful' : 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'random');
  }
  const onlyLastOneTurnRe = /\b(?:their|its)\s+(buffs?|debuffs?)\s+only\s+last\s+for\s+(\d+)\s+turn/gi;
  while ((m = onlyLastOneTurnRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusDuration',
      mode: 'set',
      value: Number(m[2]),
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'),
      limitCategory: /debuff/i.test(m[1]) ? 'debuff' : 'buff',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'duration');
  }
  // Copy minions / gain random minion / gain random spell gems
  const copyMinionsRe = /\b(?:gain(?:s)?|receive(?:s)?)\s+copies\s+of\s+(?:the\s+)?(?:enemy's|target's|its)\s+minions\b/gi;
  while ((m = copyMinionsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'summonMinion' || a.type === 'addMinionStack')) continue;
    const action: EffectAction = { type: 'summonMinion', owner: 'self', note: 'copies the enemy minions' };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion', 'copy');
  }
  const randomMinionRe = /\b(?:gain(?:s)?|receive(?:s)?|summon(?:s)?)\s+(?:a\s+)?random\s+minion\b/gi;
  while ((m = randomMinionRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'summonMinion' || a.type === 'addMinionStack')) continue;
    const action: EffectAction = { type: 'summonMinion', owner: 'self', note: 'random minion' };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'minion', 'random');
  }
  const randomSpellGemsRe = /\b(?:gain(?:s)?|receive(?:s)?)\s+(\d+)?\s*random\s+Spell\s+Gems?(?:\s*,?\s*one\s+from\s+each\s+class)?/gi;
  while ((m = randomSpellGemsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = {
      type: 'grantAbility',
      ability: 'spell',
      abilityName: `${m[1] ?? 1} random Spell Gem${Number(m[1] ?? 1) === 1 ? '' : 's'}${/each class/i.test(m[0]) ? ' (one from each class)' : ''}`,
      description: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'gem', 'random');
  }
  const randomSpellGemSingularRe = /\bgains?\s+(?:a\s+)?random\s+Spell\s+Gem\b/gi;
  while ((m = randomSpellGemSingularRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'grantAbility')) continue;
    const action: EffectAction = { type: 'grantAbility', ability: 'spell', abilityName: 'random Spell Gem', description: m[0].trim() };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'gem', 'random');
  }
  // Cast N random spells / copy of that spell / casts it on bearer
  const castCountRe = /\bcasts?\s+(\d+)\s+(?:of\s+its\s+)?(random\s+)?(?:([A-Z][a-z]+)\s+)?(spells?|Spell\s+Gems?)\b/gi;
  while ((m = castCountRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'castSpell')) continue;
    const count = Number(m[1]);
    const action: EffectAction = {
      type: 'castSpell',
      count,
      random: 'known',
      automatic: true,
      spellClass: /^(Chaos|Death|Life|Nature|Sorcery)$/i.test(m[3] ?? '') ? m[3] : undefined,
      note: m[0].trim(),
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast');
  }
  const castCopyRe = /\bcasts?\s+(?:a\s+)?copy\s+of\s+(?:that|this|the)\s+spell\b(?:\s+as well)?/gi;
  while ((m = castCopyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'castSpell')) continue;
    const action: EffectAction = { type: 'castSpell', random: 'known', automatic: true, note: 'casts a copy of that spell' };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'cast');
  }
  const castItOnBearerRe = /\bcasts?\s+it\s+on\s+(?:the\s+bearer|the\s+caster|itself)\b(?:\s+as well)?/gi;
  while ((m = castItOnBearerRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'castSpell')) continue;
    const action: EffectAction = { type: 'castSpell', random: 'known', automatic: true, targetOverride: { kind: 'self' }, note: 'casts it on the bearer/caster' };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'spell', 'cast');
  }
  const castNamedSpellRe = /\bgains?\s+(?:the\s+)?([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){0,4})\s+(?:spell|Spell)\b/gi;
  while ((m = castNamedSpellRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'grantAbility')) continue;
    if (normalizeStatusId(m[1])) continue;
    const action: EffectAction = { type: 'grantAbility', ability: 'spell', abilityName: m[1], description: m[0].trim() };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'grant');
  }
  // Attacks / spells ignore defense
  const attackIgnoreDefRe = /\b(attacks?(?:\s+and\s+spells?)?|spells?(?:\s+and\s+attacks?)?)\b[^.;]{0,50}?\bignore\s+(\d+(?:\.\d+)?)%\s+of\s+(?:their\s+|the\s+)?(?:target's|enemies'?)?\s*defense\b/gi;
  while ((m = attackIgnoreDefRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const words = m[1].toLowerCase();
    if (hasAction((a) => a.type === 'modifyRule' && /IgnoreDefense|attackDefenseIgnore/.test(a.limitCategory ?? ''))) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.rule === 'spellIgnoreDefense' && /spells?/i.test(m![1]))) continue;
    const pct = Number(m[2]) / 100;
    const scope = resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self');
    if (words.includes('spell')) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'spellIgnoreDefense', mode: 'flat', value: pct, scope, note: m[0].trim() };
      pushAction(draft, action, { start, end });
    }
    if (words.includes('attack')) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'percent', value: pct, scope, limitCategory: 'attackDefenseIgnore', note: m[0].trim() };
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'defense', 'damage');
  }
  // Attacks use intelligence instead of attack to determine damage
  const useStatInsteadRe = /\b(?:attacks?|spells?)\s+use\s+([a-z]+)\s+instead\s+of\s+(attack|intelligence|defense|speed)\s+to\s+determine\s+(?:the\s+)?damage\b/gi;
  while ((m = useStatInsteadRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const newStat = STAT_WORDS[m[1].toLowerCase()];
    const oldStat = m[2].toLowerCase();
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /spell/i.test(m[0]) ? 'spellDamage' : 'attackDamage',
      mode: 'percent',
      value: 1,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'),
      stat: newStat,
      limitCategory: 'damageStatBasis',
      note: `uses ${newStat} instead of ${oldStat} to determine damage`,
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats', 'damage');
    void oldStat;
  }
  // "attacks/spells ignore ..." with accuracy phrase "The bearer's attacks and spells ignore 25% of its target's defense."
  // "The bearer attacks Frozen enemies 1 additional time."
  const attacksStatusAdditionalRe = /\battacks?\s+(?:([A-Z][a-z]+)\s+)?enemies(?:\s+with\s+([A-Z][a-z]+))?\s+(\d+)\s+additional\s+time/gi;
  while ((m = attacksStatusAdditionalRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'extraAttack')) continue;
    const statuses = extractStatuses(`${m[1] ?? ''} ${m[2] ?? ''}`);
    const action: EffectAction = {
      type: 'extraAttack',
      count: Number(m[3]),
      targetOverride: statuses.length
        ? { kind: 'statusFiltered', statuses, statusMode: 'any', side: 'enemy', count: 1 }
        : { kind: 'allEnemies' },
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    for (const st of statuses) addDraftTag(draft, st);
    addDraftTag(draft, 'attack');
  }
  const attackStatusTargetRe = /\battacks?\s+(?:all\s+)?enemies\s+with\s+([A-Z][a-z]+)\b/gi;
  while ((m = attackStatusTargetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const st = extractStatuses(m[1])[0];
    const action: EffectAction = {
      type: 'attack',
      mode: 'normal',
      hits: 1,
      multiplier: 1,
      targetOverride: st ? { kind: 'statusFiltered', statuses: [st], statusMode: 'any', side: 'enemy' } : { kind: 'allEnemies' },
    };
    pushAction(draft, action, { start, end });
    if (st) addDraftTag(draft, st);
    addDraftTag(draft, 'attack');
  }
  const attackBottomEnemyRe = /\battacks?\s+(?:the\s+)?(bottom-most|top-most)\s+enemy(?:\s+on\s+the\s+Timeline)?/gi;
  while ((m = attackBottomEnemyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const action: EffectAction = {
      type: 'attack',
      mode: 'normal',
      hits: 1,
      multiplier: 1,
      targetOverride: { kind: 'specific', name: `${m[1]} enemy on the Timeline`, note: `${m[1]} enemy on the Timeline` },
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'attack', 'timeline');
  }
  const attacksSelfRe = /\battacks?\s+itself\b/gi;
  while ((m = attacksSelfRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'attack')) continue;
    const action: EffectAction = { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, targetOverride: { kind: 'primaryTarget' }, note: 'the enemy attacks itself' };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'attack');
  }
  const takesTurnsAtATimeRe = /\btakes?\s+(\d+)\s+turns?\s+at\s+a\s+time\b/gi;
  while ((m = takesTurnsAtATimeRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'extraTurn')) continue;
    const action: EffectAction = { type: 'extraTurn', count: Math.max(1, Number(m[1]) - 1), immediate: false, note: m[0].trim() };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 50), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'turn');
  }
  const healedInsteadRe = /\b(?:is|are)\s+healed\s+instead\s+of\s+taking\s+damage\s+from\s+([A-Z][a-z]+)\b/gi;
  while ((m = healedInsteadRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(m[1])[0];
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      status: st,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'),
      limitCategory: 'status-heals-instead-of-damage',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    if (st) addDraftTag(draft, st);
    addDraftTag(draft, 'healing', 'status');
  }
  // Status buff activates twice / N times
  const statusActivatesTimesRe = new RegExp(`\\b(?:(${STATUS_LIST_PATTERN})\\s+(?:buff|debuff|status)\\s+)?activates?\\s+(twice|(\\d+)\\s+times?|an? additional time)\\b`, 'gi');
  while ((m = statusActivatesTimesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const st = extractStatuses(norm.slice(Math.max(0, start - 50), start + m[0].length))[0];
    if (!st) {
      // No status named: "your creatures' innate traits activate 1 additional time" is a targeted
      // actionChance (trigger-category gated), not a global statusChance multiplier.
      const extra = /twice/i.test(m[2]) ? 1 : m[3] ? Math.max(1, Number(m[3]) - 1) : 1;
      const filter = actionChanceTriggerFilter(text);
      const action: ModifyRuleAction = {
        type: 'modifyRule', rule: 'actionChance', mode: 'flat', value: extra,
        scope: resolveScope(norm.slice(Math.max(0, start - 50), start), source.dataTags, 'self'),
        ...(filter ? { triggerFilter: filter } : {}),
        note: m[0].trim(),
      };
      pushAction(draft, action, { start, end });
      addAssumption(draft, 'parser.partial_text');
      addDraftTag(draft, 'trigger', 'modifier');
      continue;
    }
    const mult = /twice/i.test(m[2]) ? 2 : m[3] ? Number(m[2]) : 2;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusChance', mode: 'multiplier', value: mult, status: st, scope: resolveScope(norm.slice(Math.max(0, start - 50), start), source.dataTags, 'self'), note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, st);
    addDraftTag(draft, 'status');
  }
  // "status debuffs gain X% potency"
  const statusGainPotencyRe = new RegExp(`\\b(${STATUS_LIST_PATTERN})\\s+(?:debuffs?|buffs?)\\s+gain(?:s)?\\s+(\\d+(?:\\.\\d+)?)%\\s+potency\\b`, 'gi');
  while ((m = statusGainPotencyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    for (const st of sts) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statusPotency', mode: 'percent', value: Number(m[2]) / 100, status: st, scope: 'enemies', note: m[0].trim() };
      pushAction(draft, action, { start, end });
      addDraftTag(draft, st);
    }
    addDraftTag(draft, 'status');
  }
  // "spells heal for N% more" / "spells have N% more potency"
  const spellHealMoreRe = /\bspells?\s+heal(?:s)?\s+for\s+(\d+(?:\.\d+)?)%\s+more\b/gi;
  while ((m = spellHealMoreRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'healingDone', mode: 'percent', value: Number(m[1]) / 100, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'), limitCategory: 'spellHealing', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell', 'healing');
  }
  const spellHavePotencyRe = /\b((?:healing|stat-modifying|damaging)?\s*spells?)\b[^.;]{0,60}?\bhave\s+(\d+(?:\.\d+)?)%\s+more\s+potency\b/gi;
  while ((m = spellHavePotencyRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /healing/i.test(m[1]) ? 'healingDone' : 'spellPotency',
      mode: 'percent',
      value: Number(m[2]) / 100,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'),
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'spell');
  }
  const statReducingPotentRe = /\bstat-reducing\s+effects\s+are\s+(\d+(?:\.\d+)?)%\s+more\s+potent(?:\s+when\s+used\s+on\s+([A-Z][a-z]+)\s+enemies)?/gi;
  while ((m = statReducingPotentRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[2] ?? '');
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statLoss',
      mode: 'percent',
      value: Number(m[1]) / 100,
      scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self'),
      conditions: sts.map((st) => ({ type: 'targetHasStatus', status: st })),
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    for (const st of sts) addDraftTag(draft, st);
    addDraftTag(draft, 'stats');
  }
  // "Increases the amount of damage/healing ... by N%"
  const increaseAmountRe = /\bincreases?\s+the\s+amount\s+of\s+(damage|healing|stats?)\s+([^.;]{0,80}?)\bby\s+(\d+(?:\.\d+)?)%/gi;
  while ((m = increaseAmountRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[3]) / 100;
    const sts = extractStatuses(m[2]);
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /heal/i.test(m[1]) ? 'healingDone' : /stat/i.test(m[1]) ? 'statGain' : 'damageDealt',
      mode: 'percent',
      value: pct,
      scope: resolveScope(norm.slice(Math.max(0, start - 70), start), source.dataTags, 'allies'),
      status: sts[0],
      limitCategory: sts[0] ? 'status-conditioned' : undefined,
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, /heal/i.test(m[1]) ? 'healing' : /stat/i.test(m[1]) ? 'stats' : 'damage-modifier');
  }
  // "Relics modify stats N% more"
  const relicModStatsRe = /\b(?:relics?|artifacts?)\s+modify\s+stats?\s+(\d+(?:\.\d+)?)%\s+more\b/gi;
  while ((m = relicModStatsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'statGain', mode: 'percent', value: Number(m[1]) / 100, scope: resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'allies'), limitCategory: /relic/i.test(m[0]) ? 'relic' : 'artifact', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats', 'equipment');
  }
  // "stat gains and losses (other than health) are removed"
  const removeStatChangesRe = /\bstat\s+gains?\s+and\s+losses?\b[^.;]*?\b(?:are|is)\s+removed\b/gi;
  while ((m = removeStatChangesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    for (const [rule, value] of [['statGain', 0] as const, ['statLoss', 0] as const]) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule, mode: 'set', value, scope: resolveScope(norm.slice(Math.max(0, start - 50), start), source.dataTags, 'self'), note: m[0].trim() };
      pushAction(draft, action, { start, end });
    }
    addDraftTag(draft, 'stats');
  }
  // "stats become equal to its lowest stat" / stat is set equal to stat
  const statBecomesRe = /\bstats?\s+become(?:s)?\s+equal\s+to\s+(?:its|their|the target's)?\s*(lowest stat|highest stat|health|attack|intelligence|defense|speed)\b/gi;
  while ((m = statBecomesRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const targetSrc = m[1].toLowerCase();
    const fromStat = targetSrc === 'lowest stat' ? 'lowestStat' : targetSrc === 'highest stat' ? 'highestStat' : STAT_WORDS[targetSrc];
    const action: EffectAction = { type: 'modifyStats', operation: 'set', stats: ['health', 'attack', 'intelligence', 'defense', 'speed'], fromStat, amount: 1, mode: 'flat', permanence: 'battle', note: m[0].trim() };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  const statIsSetRe = /\b(health|attack|intelligence|defense|speed)\s+is\s+(?:set\s+)?equal\s+to\s+(?:its|their|the target's|this creature's)?\s*(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = statIsSetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyStats' && a.operation === 'set')) continue;
    const s1 = STAT_WORDS[m[1].toLowerCase()];
    const s2 = STAT_WORDS[m[2].toLowerCase()];
    const action: EffectAction = { type: 'modifyStats', operation: 'set', stats: s1 ? [s1] : undefined, fromStat: s2, amount: 1, mode: 'flat', permanence: 'battle', note: m[0].trim() };
    applyTarget(draft, source, action, 'harmful', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  const statAddToRe2 = /\b(?:target's|the target's|its|their|this creature's)?\s*(health|attack|intelligence|defense|speed)\s+is\s+added\s+to\s+(?:its|their|the target's)\s+(health|attack|intelligence|defense|speed)\b/gi;
  while ((m = statAddToRe2.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyStats' && a.operation === 'share')) continue;
    const fromStat = STAT_WORDS[m[1].toLowerCase()];
    const stats = m[2] ? [STAT_WORDS[m[2].toLowerCase()]] : [];
    const action: EffectAction = { type: 'modifyStats', operation: 'share', stats, fromStat, amount: 1, fraction: 1, mode: 'flat', permanence: 'battle', source: 'self', note: m[0].trim() };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
  }
  // "target's spell gems sealed" / "charges set" etc covered above.
  // "Advances the timeline"? no.
  // Steal target's lowest stat amount equal to X% damage dealt
  const stealLowestRe = /\bsteals?\s+an\s+amount\s+of\s+(?:the\s+target's\s+)?(lowest stat|highest stat)\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(damage dealt|damage received|current health|maximum health)\b/gi;
  while ((m = stealLowestRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'steal',
      amount: pct,
      fraction: pct,
      mode: 'percent',
      permanence: 'battle',
      source: 'target',
      fromStat: /lowest/i.test(m[1]) ? 'lowestStat' : 'highestStat',
      note: m[0].trim(),
    };
    const before = norm.slice(Math.max(0, start - 60), start);
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(before) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: pct, basis: /damage dealt/i.test(m[3]) ? 'damageDealt' : /damage received/i.test(m[3]) ? undefined : 'currentHp', formula: `${m[2]}% of ${m[3]}` };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats', 'steal');
    pushAction(draft, action, { start, end });
  }
  // "gain(s) 200% of this amount of another stat (other than health)"
  const gainPctAmountRe = /\bgains?\s+(\d+(?:\.\d+)?)%\s+of\s+this\s+amount\s+of\s+another\s+stat(?:\s*\(other than health\))?/gi;
  while ((m = gainPctAmountRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[1]) / 100;
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: ['attack', 'intelligence', 'defense', 'speed'],
      amount: pct,
      mode: 'flat',
      permanence: 'battle',
      note: `${m[1]}% of the triggering stat gain to another stat`,
    };
    applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(Math.max(0, start - 60), start)) ?? undefined, start, end);
    draft.scaling = { per: 'event', amount: pct, basis: 'count', formula: `${m[1]}% of triggering stat gain` };
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'stats');
    pushAction(draft, action, { start, end });
  }
  // "Target's health is inverted" / "its health is inverted"
  const healthInvertedRe = /\b(?:its|their|the target's|target's)\s+health\s+is\s+inverted\b/gi;
  while ((m = healthInvertedRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'triggerSubject', limitCategory: 'invert-health', note: 'health is inverted' };
    applyTarget(draft, source, action, 'harmful', 'target', start, end);
    addAssumption(draft, 'parser.partial_text');
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'health');
  }
  // "Enemies with Cursed attack their allies at random" / "Enemies with Confused ... attack or cast"
  const enemiesWithStatusAttackRe = /\benemies\s+with\s+([A-Z][a-z]+)\s+attack\s+(?:their\s+allies\s+at\s+random|a\s+random\s+enemy|one\s+of\s+their\s+allies)\b/gi;
  while ((m = enemiesWithStatusAttackRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const sts = extractStatuses(m[1]);
    const action: EffectAction = { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, targetOverride: { kind: 'randomAlly' } };
    const cond = sts[0];
    if (cond) action.conditions = [{ type: 'targetHasStatus', status: cond }];
    pushAction(draft, action, { start, end });
    for (const st of sts) addDraftTag(draft, st);
    addDraftTag(draft, 'attack');
  }
  const enemiesConfusedActRe = /\benemies\s+with\s+Confused\s+either\s+attack\s+or\s+cast\b/gi;
  while ((m = enemiesConfusedActRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action1: EffectAction = { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, conditions: [{ type: 'targetHasStatus', status: 'confused' }] };
    const action2: EffectAction = { type: 'castSpell', random: 'known', automatic: true, conditions: [{ type: 'targetHasStatus', status: 'confused' }] };
    pushAction(draft, action1, { start, end });
    pushAction(draft, action2, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'confused', 'attack', 'spell');
  }
  // "increases ... highest stat by X%" etc already increaseByRe; "increases the bearer's highest stat by 5%" matched? bearer's in regex yes.
  // "After this relic attacks, the bearer has a ... chance to gain a random buff" gainRe handles; "After the bearer ... gain Invisible" handles.
  // "When the bearer is damaged by an attack or spell..." triggers should handle after we add trigger rules.
  // "the enemy loses one of its buffs"
  const enemyLosesBuffRe = /\b(?:the\s+)?enemy\s+(?:loses?|lose)\s+(?:one|a|\d+)\s+of\s+its\s+(buffs?|debuffs?)\b/gi;
  while ((m = enemyLosesBuffRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'removeStatus')) continue;
    const action: EffectAction = { type: 'removeStatus', mode: /buff/i.test(m[1]) ? 'dispel' : 'cleanse', kind: /buff/i.test(m[1]) ? 'buff' : 'debuff', count: 1 };
    applyTarget(draft, source, action, /buff/i.test(m[1]) ? 'harmful' : 'beneficial', 'the enemy', start, end);
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'status', 'remove');
  }
  // "This relic's attacks and spells ignore..." covered? cast pattern maybe; add broad for attacks and spells ignore
  const attacksAndSpellsIgnoreRe = /\b(attacks?|spells?)\s+and\s+(spells?|attacks?)\s+ignore\s+(\d+(?:\.\d+)?)%\s+of\s+(?:its\s+|their\s+|the\s+)?(?:target's|enemies'?)?\s*defense\b/gi;
  while ((m = attacksAndSpellsIgnoreRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[3]) / 100;
    const scope = resolveScope(norm.slice(Math.max(0, start - 60), start), source.dataTags, 'self');
    if (hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'attackDefenseIgnore')) {
      // add spell ignore too
    } else {
      pushAction(draft, { type: 'modifyRule', rule: 'other', mode: 'percent', value: pct, scope, limitCategory: 'attackDefenseIgnore', note: m[0].trim() }, { start, end });
    }
    if (!hasAction((a) => a.type === 'modifyRule' && a.rule === 'spellIgnoreDefense')) {
      pushAction(draft, { type: 'modifyRule', rule: 'spellIgnoreDefense', mode: 'flat', value: pct, scope, note: m[0].trim() }, { start, end });
    }
    addDraftTag(draft, 'defense', 'attack', 'spell');
  }
  // "spell gems each have a N% chance to be sealed"
  const gemsSealedChanceRe = /\b((?:enemies'|target's|your creatures')?\s*Spell Gems?)\s+each\s+have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+chance\s+to\s+be\s+Sealed\b/gi;
  while ((m = gemsSealedChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'other',
      mode: 'flag',
      flag: true,
      chance: pct,
      scope: /enem/i.test(m[1]) ? 'enemies' : /your creatures/i.test(m[1]) ? 'allies' : resolveScope(norm.slice(Math.max(0, start - 50), start), source.dataTags, 'enemies'),
      limitCategory: 'seal-spell-gems',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'charges', 'spell', 'chance');
  }
  // "enemies have N% maximum chance to deal critical damage"
  const critMaxChanceRe = /\benemies\s+have\s+(?:a\s+)?(\d+(?:\.\d+)?)%\s+maximum\s+chance\s+to\s+deal\s+critical\s+damage\b/gi;
  while ((m = critMaxChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: EffectAction = { type: 'modifyCrit', stat: 'maxChance', mode: 'set', value: Number(m[1]) / 100, scope: 'enemies' };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'crit');
  }
  const receiveStatGainsRe = /\b(?:enemies|enemy creatures?|target)\s+(?:with\s+([A-Z][a-z]+)\s+)?receive\s+(\d+(?:\.\d+)?)%\s+(more|less)\s+stat\s+gains?\b/gi;
  while ((m = receiveStatGainsRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const pct = Number(m[2]) / 100 * (m[3].toLowerCase() === 'less' ? -1 : 1);
    const sts = extractStatuses(m[1] ?? '');
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statGain',
      mode: 'percent',
      value: pct,
      scope: 'enemies',
      conditions: sts.map((st) => ({ type: 'targetHasStatus', status: st })),
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, 'stats');
    for (const st of sts) addDraftTag(draft, st);
  }
  // "When ... is resurrected ... recover additional X% health" triggers done; "When creatures resurrect with X% less health"? etc.
  // "Enemies' ... debuff": handled lasts/potency etc.
  // "[Status] debuffs have a N% chance to ..." generic statusChance fallback
  const statusDebuffChanceRe = new RegExp(`\\b((?:Enemies'|Your creatures'|The target's)\\s+)?(${STATUS_LIST_PATTERN})\\s+(?:debuffs?|buffs?)\\s+(?:have|has)\\s+(?:a\\s+)?(\\d+(?:\\.\\d+)?)%\\s+chance\\s+to\\s+([^.;]+)`, 'gi');
  while ((m = statusDebuffChanceRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    if (hasAction((a) => a.type === 'modifyRule' && a.rule === 'statusChance' && !!a.status)) continue;
    const st = extractStatuses(m[2])[0];
    if (!st) continue;
    const pct = Number(m[3]) / 100;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: /duration|last/i.test(m[4]) ? 'statusDuration' : /potency|damage|effective/i.test(m[4]) ? 'statusPotency' : 'statusChance',
      mode: 'flat',
      value: /lower|less|reduc/i.test(m[4]) ? -pct : pct,
      status: st,
      scope: /Enemies'/i.test(m[1] ?? '') ? 'enemies' : /Your creatures'/i.test(m[1] ?? '') ? 'allies' : 'self',
      note: m[0].trim(),
    };
    pushAction(draft, action, { start, end });
    addDraftTag(draft, st, 'status', 'chance');
  }
  // generic status thaw / wake / break-free / confused redirect modifiers
  if (!hasAction((a) => a.type === 'modifyRule' && a.limitCategory === 'statusThaw')) {
    const sts = extractStatuses(norm);
    const thawMatch = /(thaw|break\s+free|wake\s+up|not\s+wake\s+up|wake)/i.exec(norm);
    if (thawMatch && (sts.includes('frozen') || sts.includes('snared') || sts.includes('sleeping'))) {
      const st = sts.includes('frozen') ? 'frozen' : sts.includes('snared') ? 'snared' : 'sleeping';
      const pctM = /(\d+(?:\.\d+)?)%/.exec(text);
      const pct = pctM ? Number(pctM[1]) / 100 : 0.1;
      const neg = /\b(?:lower|decrease|reduc|not|prevent)\b/i.test(text);
      const action: ModifyRuleAction = {
        type: 'modifyRule',
        rule: 'statusChance',
        mode: 'flat',
        value: neg ? -pct : pct,
        status: st,
        scope: 'enemies',
        limitCategory: 'statusThaw',
        note: text.trim(),
      };
      pushAction(draft, action);
      if (!pctM) addAssumption(draft, 'parser.unstated_magnitude');
      addAssumption(draft, 'parser.partial_text');
      addDraftTag(draft, st, 'status');
    }
  }
  if (/\bConfused\b/i.test(text) && /\b(?:greater|more)\s+chance\s+to\s+(?:attack\s+their\s+allies|cast\s+harmful\s+spells\s+on\s+(?:their\s+)?allies)/i.test(text)) {
    const pctM = /(\d+(?:\.\d+)?)%/.exec(text);
    const pct = pctM ? Number(pctM[1]) / 100 : 0.1;
    const action: ModifyRuleAction = {
      type: 'modifyRule',
      rule: 'statusChance',
      mode: 'flat',
      value: pct,
      status: 'confused',
      scope: 'enemies',
      limitCategory: 'confusionRedirectChance',
      note: text.trim(),
    };
    pushAction(draft, action);
    if (!pctM) addAssumption(draft, 'parser.unstated_magnitude');
    addDraftTag(draft, 'confused', 'status', 'chance');
  }
  // "When this creature casts this spell..." trigger patterns handled structurally.
  // "Special: 'gains <Name>.' no Spell word" at end of clause if still empty (generic spell grant)
  if (!draft.actions.some((a) => a.type !== 'doNothing')) {
    const gm = /\b(?:this creature|your creatures|the bearer|it)\s+gains?\s+(?:the\s+)?([A-Z][A-Za-z' -]{2,35}?)(?:\s+spell)?[.]?$/i.exec(norm);
    if (gm) {
      const name = gm[1].trim();
      if (name && !normalizeStatusId(name) && !/^(?:a|an|the)\b/i.test(name)) {
        const action: EffectAction = { type: 'grantAbility', ability: 'spell', abilityName: name, description: gm[0].trim() };
        applyTarget(draft, source, action, 'beneficial', lastSubjectPhrase(norm.slice(0, Math.max(0, norm.length - gm[0].length))) ?? undefined);
        pushAction(draft, action);
        addDraftTag(draft, 'spell', 'grant');
      }
    }
  }
  // "The number of turns ... is set to 0" (Universal Recall)
  const turnCounterResetRe = /\b(?:the\s+)?number\s+of\s+turns\b[^.;]*?\bset\s+to\s+(\d+)\b/gi;
  while ((m = turnCounterResetRe.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (overlaps(draft, start, end)) continue;
    const action: ModifyRuleAction = { type: 'modifyRule', rule: 'other', mode: 'set', value: Number(m[1]), scope: 'allCreatures', limitCategory: 'turn-counter-reset', note: m[0].trim() };
    pushAction(draft, action, { start, end });
    addAssumption(draft, 'parser.partial_text');
    addDraftTag(draft, 'turn');
  }
  // "damage is increased by N% for each ..." / "reduced by N% for each ..." handled damageScaleRe but ensure not requires "damage is" at start; regex `(?:the )?damage is (reduced|increased) by` matches substring "damage is reduced..." anywhere good.
  // "the damage is split amongst all enemies" / "damage is increased based on..." generic note actions
  if (!draft.actions.some((a) => a.type !== 'doNothing')) {
    if (/\bdamage\s+is\s+(?:split|increased|reduced|doubled|based|chosen|randomized)\b/i.test(norm)) {
      const action: ModifyRuleAction = { type: 'modifyRule', rule: source.sourceKind === 'spell' ? 'spellDamage' : 'damageDealt', mode: 'percent', value: 1, scope: 'self', limitCategory: 'damage-rule', note: norm.trim() };
      pushAction(draft, action);
      addAssumption(draft, 'parser.partial_text');
      addDraftTag(draft, 'damage');
    }
  }
}

export function extractActions(draft: ClauseDraft, source: EffectSourceInfo): void {
  // Run in priority order: explicit/strongest patterns first, then generic modifiers.
  parseSpellDamageQualitative(draft, source);
  parseAttackActions(draft, source);
  parseStatusApplications(draft, source);
  parseDodgeCritNegation(draft, source);
  parseHealingAndBarrier(draft, source);
  parseKillResurrectAndMinions(draft, source);
  parseTimelineAndActions(draft, source);
  parseSpellCastingAndCharges(draft, source);
  parseExplicitDamage(draft, source);
  parseStatChanges(draft, source);
  parseDamageAndHealingModifiers(draft, source);
  parseRuleModifiers(draft, source);
  parseCopyTransformAndMisc(draft, source);
  parseExtraPatterns(draft, source);

  // Alternative tiered damage: "or a massive amount of damage if ..." -> move clause conditions to second damage action.
  if (
    /\bor\s+(?:a\s+|an\s+)?(?:small|moderate|large|massive|devastating|tiny|huge|significant)\s+amount\s+of\s+damage\s+(?:instead\s+)?if\b/i.test(draft.normText) &&
    draft.conditions.length > 0
  ) {
    const dmgActions = draft.actions.filter((a): a is DealDamageAction => a.type === 'dealDamage');
    if (dmgActions.length >= 2) {
      const last = dmgActions[dmgActions.length - 1];
      last.conditions = [...(last.conditions ?? []), ...draft.conditions];
      draft.conditions = [];
    }
  }
}
