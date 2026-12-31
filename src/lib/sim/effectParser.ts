/**
 * Full effect-text parser: splits every effect source into clause-level
 * EffectIR with original text spans, normalized triggers/conditions/targets/
 * actions, coverage tiers and assumption ids.
 *
 * Layers per clause:
 *   1. metadata/boilerplate exclusion (does not stack, Maximum Bonus, ...)
 *   2. named rule fragments (effectRules.ts) for irregular high-value effects
 *   3. structural extraction (trigger/conditions/chance/duration/per-unit)
 *   4. ordered action pattern library (parsers/actions.ts)
 *   5. tag-based approximate fallback (parsers/fallback.ts)
 *   6. utility/non-combat classification -> unmodeled, residual tracking
 */

import type { ArtifactMod, CardSet, GemProp, Perk, Relic, RelicRank, Spell, Trait } from '../types';
import {
  summarizeEffectIR,
  type CoverageTier,
  type EffectAction,
  type EffectCondition,
  type EffectCoverage,
  type EffectIR,
  type EffectSourceKind,
  type ModifyRuleAction,
  type ScalingExpr,
  type TargetSelector,
} from './ir';
import type { TriggerId } from './triggerRegistry';
import { normalizeStatusId, type StatusId } from './statusRegistry';
import {
  CLASS_NAMES,
  STAT_WORDS,
  extractStatuses,
  extractStats,
  numberFromWord,
  splitClauseSlices,
} from './effectLexicon';
import { SPELL_TIERS, gemCastTwiceChanceAtTier, gemPropertyPctAtTier } from './assumptions';
import {
  applyPerkRankScaling,
  extractChance,
  extractConditions,
  extractDurationAndCaps,
  extractTrigger,
} from './parsers/structural';
import { extractActions, pushAction } from './parsers/actions';
import {
  classifyUtilityClause,
  computeResidualText,
  residualIsSignificant,
  runTagFallback,
} from './parsers/fallback';
import {
  addAction,
  addAssumption,
  addCondition,
  addDraftTag,
  createDraft,
  finalizeClause,
  irSourceMeta,
  type ClauseDraft,
  type EffectSourceInfo,
} from './parsers/shared';
import { matchNamedClause, type NamedClauseFragment } from './effectRules';

// ---------------------------------------------------------------------------
// Source info builders / slugs
// ---------------------------------------------------------------------------

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

interface ParseTextOptions {
  /** Optional offset added to clause spans (used when concatenating relic lines). */
  spanOffset?: number;
  /** Clause id start index (used for concatenated multi-line sources). */
  clauseIndexStart?: number;
  /** Pre-parsed named-rule source id if it differs from sourceId (e.g. relic base id). */
  ruleSourceId?: string;
  /** Additional context for named rules (rank/maxRank). */
  rank?: number;
  maxRank?: number;
  metaKeyPrefix?: string;
}

// ---------------------------------------------------------------------------
// Metadata / boilerplate sentences
// ---------------------------------------------------------------------------

interface ParsedMetaSentence {
  kind: 'meta' | 'restriction';
  metaKey: string;
  metaValue: unknown;
  condition?: EffectCondition;
  restriction?: 'oncePerTurn' | 'oncePerBattle';
}

export function classifyMetaSentence(text: string): ParsedMetaSentence | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (/^This (?:trait|effect|spell|perk|relic|modifier) does not stack\b[^.]*\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'doesNotStack', metaValue: true };
  }
  if (/^This (?:trait|effect) does not work with creatures that also have this trait\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'noDuplicate', metaValue: true };
  }
  if (/^This trait does not (?:work|affect)\b[^.]*\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'exclusions', metaValue: t };
  }
  if (/^This trait does not stack, whatever\b[^.]*\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'doesNotStack', metaValue: true };
  }
  if (/^This (?:effect|trait) can only be applied to each creature once per battle\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'oncePerCreaturePerBattle', metaValue: true };
  }
  if (/^This (?:effect|trait)'?s? effects? (?:do|does) not stack\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'doesNotStack', metaValue: true };
  }
  if (/^This effect does not change a creature's race if it is (?:an? )?[A-Z]/i.test(t)) {
    return { kind: 'meta', metaKey: 'raceChangeExclusion', metaValue: t };
  }
  if (/^whichever is (?:lowest|highest)\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'statChoiceNote', metaValue: t };
  }
  const spellKind = /^This spell is an? ([A-Z][A-Za-z\- ]*?) Spell\.?$/i.exec(t);
  if (spellKind) {
    return { kind: 'meta', metaKey: 'spellKind', metaValue: spellKind[1].trim() };
  }
  if (/^This spell cannot be cast manually\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'cannotCastManually', metaValue: true };
  }
  if (/^This spell cannot be sealed\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'cannotBeSealed', metaValue: true };
  }
  if (/^Maximum Bonus:/i.test(t)) {
    return { kind: 'meta', metaKey: 'maxBonus', metaValue: t.replace(/^Maximum Bonus:\s*/i, '').replace(/\.$/, '') };
  }
  if (/^Each of the five types of Artifacts determines when the spell will be cast:/i.test(t)) {
    return { kind: 'meta', metaKey: 'artifactSpellCastTiming', metaValue: t };
  }
  if (/^This (?:trait|effect|spell|perk)'?s? (?:effect )?can only (?:activate|occur|trigger) once per (turn|battle)\.?$/i.test(t)) {
    const m = /\bonce per (turn|battle)/i.exec(t)!;
    const which = m[1].toLowerCase() === 'battle' ? 'oncePerBattle' : 'oncePerTurn';
    return {
      kind: 'restriction',
      metaKey: 'oncePer',
      metaValue: which,
      restriction: which,
      condition: which === 'oncePerBattle' ? { type: 'oncePerBattle' } : { type: 'oncePerTurn' },
    };
  }
  if (/^(?:This|These) (?:effect|effects|ability) (?:can|will) only (?:activate|occur|trigger) once per (turn|battle)\.?$/i.test(t)) {
    const which = /once per battle/i.test(t) ? 'oncePerBattle' : 'oncePerTurn';
    return {
      kind: 'restriction',
      metaKey: 'oncePer',
      metaValue: which,
      restriction: which,
      condition: which === 'oncePerBattle' ? { type: 'oncePerBattle' } : { type: 'oncePerTurn' },
    };
  }
  if (/^(?:This|These) (?:effect|effects) can only occur once per turn\.?$/i.test(t)) {
    return { kind: 'restriction', metaKey: 'oncePer', metaValue: 'oncePerTurn', restriction: 'oncePerTurn', condition: { type: 'oncePerTurn' } };
  }
  if (/^This (?:trait|effect|spell|perk) can only be applied to each creature once per battle\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'oncePerCreaturePerBattle', metaValue: true };
  }
  const maxActs = /^This (?:effect|trait|spell|ability) can (?:activate|occur|trigger) a maximum of (\d+) times? per (battle|turn)\.?$/i.exec(t);
  if (maxActs) {
    return { kind: 'meta', metaKey: maxActs[2].toLowerCase() === 'battle' ? 'maxActivationsPerBattle' : 'maxActivationsPerTurn', metaValue: Number(maxActs[1]) };
  }
  if (/^This (?:effect|trait|spell|ability) can (?:occur|activate|trigger) repeatedly\.?$/i.test(t) || /^This (?:effect|trait|spell|ability) can repeat multiple times in a row\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'repeatable', metaValue: true };
  }
  if (/^This (?:effect|trait) cannot (?:activate|occur) more than once per (turn|battle)\.?$/i.test(t)) {
    const which = /battle/i.test(t) ? 'oncePerBattle' : 'oncePerTurn';
    return {
      kind: 'restriction',
      metaKey: 'oncePer',
      metaValue: which,
      restriction: which,
      condition: which === 'oncePerBattle' ? { type: 'oncePerBattle' } : { type: 'oncePerTurn' },
    };
  }
  if (/^This (?:trait|effect) can only activate once per side\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'oncePerSide', metaValue: true };
  }
  if (/^Only one of these effects can be active at a time\.?$/i.test(t)) {
    return { kind: 'meta', metaKey: 'exclusive', metaValue: true };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Named fragment application
// ---------------------------------------------------------------------------

function applyNamedFragment(draft: ClauseDraft, frag: NamedClauseFragment): void {
  if (frag.trigger) {
    draft.trigger = frag.trigger;
    draft.explicitTrigger = frag.trigger !== 'passive';
  }
  for (const c of frag.conditions ?? []) addCondition(draft, c);
  if (frag.chance != null) draft.chance = frag.chance;
  if (frag.target) {
    draft.target = frag.target;
    for (const action of frag.actions) {
      if (!action.targetOverride) action.targetOverride = frag.target;
    }
  }
  draft.actions = frag.actions.map((a) => ({ ...a }));
  draft.duration = frag.duration;
  draft.stacks = frag.stacks;
  draft.scaling = frag.scaling;
  draft.tier = frag.tier ?? (frag.assumptionIds?.length ? 'approx' : frag.actions.some((a) => a.type !== 'doNothing') ? 'exact' : 'unmodeled');
  for (const id of frag.assumptionIds ?? []) addAssumption(draft, id);
  for (const tag of frag.tags ?? []) addDraftTag(draft, tag);
  if (frag.note) draft.notes.push(frag.note);
  if (frag.meta) Object.assign(draft.meta, frag.meta);
  if (frag.unmodeledReason) draft.unmodeledReason = frag.unmodeledReason;
}

// ---------------------------------------------------------------------------
// Clause parsing
// ---------------------------------------------------------------------------

interface ParsedClausesResult {
  clauses: ReturnType<typeof finalizeClause>[];
  meta: Record<string, unknown>;
  unmodeledParts: string[];
}

function parseTextToDrafts(
  source: EffectSourceInfo,
  opts: ParseTextOptions = {},
): { drafts: ClauseDraft[]; meta: Record<string, unknown>; restrictions: Array<{ index: number; condition: EffectCondition }> } {
  const slices = splitClauseSlices(source.rawText);
  const drafts: ClauseDraft[] = [];
  const meta: Record<string, unknown> = {};
  const restrictions: Array<{ index: number; condition: EffectCondition }> = [];
  const ruleSourceId = opts.ruleSourceId ?? source.sourceId;
  let clauseIndex = opts.clauseIndexStart ?? 0;
  const normalizedMeta: Record<string, unknown> = { ...(source.meta ?? {}) };

  for (const slice of slices) {
    const metaInfo = classifyMetaSentence(slice.text);
    if (metaInfo) {
      if (metaInfo.kind === 'meta') {
        meta[metaInfo.metaKey] = metaInfo.metaValue;
      } else if (metaInfo.condition) {
        restrictions.push({ index: drafts.length - 1, condition: metaInfo.condition });
        meta[metaInfo.metaKey] = metaInfo.metaValue;
      }
      continue;
    }
    const sliceNorm = slice.normText
      .replace(/\bThis relic\b/g, 'The bearer')
      .replace(/\bthis relic\b/g, 'the bearer')
      .replace(/\bThis relic's\b/g, "The bearer's")
      .replace(/\bthis relic's\b/g, "the bearer's")
      .replace(/\bIts bearer\b/g, 'The bearer')
      .replace(/\bits bearer\b/g, 'the bearer')
      .replace(/\bits bearer's\b/g, "the bearer's")
      .replace(/\bIts bearer's\b/g, "The bearer's");
    const draft = createDraft({
      normText: sliceNorm,
      rawText: slice.text,
      span: { start: slice.start + (opts.spanOffset ?? 0), end: slice.end + (opts.spanOffset ?? 0) },
    });
    draft.meta = { __clauseIndex: clauseIndex };
    // Track previous applied statuses for "this debuff"/"it" back-references.
    const prevStatuses: StatusId[] = [];
    for (let pi = drafts.length - 1; pi >= 0 && prevStatuses.length === 0; pi -= 1) {
      for (const action of drafts[pi]!.actions) {
        if (action.type === 'applyStatus' && !prevStatuses.includes(action.status)) prevStatuses.push(action.status);
      }
    }
    draft.meta.__prevStatuses = prevStatuses;
    // Mask common self-referential prefix so the effect verb parses cleanly.
    const manualPrefix = /^This spell cannot be cast manually,\s*but\s+/i.exec(draft.workText);
    if (manualPrefix) {
      draft.meta.cannotCastManually = true;
      draft.workText = ' '.repeat(manualPrefix[0].length) + draft.workText.slice(manualPrefix[0].length);
      draft.ranges.push({ start: 0, end: manualPrefix[0].length, kind: 'meta' });
    }
    // Perk rank scaling first (mutates workText only, keeping raw text/span).
    if (source.sourceKind === 'perk' && opts.rank != null) {
      applyPerkRankScaling(draft, opts.rank, source.rawText);
    }

    const named = matchNamedClause(
      ruleSourceId,
      {
        source,
        clauseText: slice.text,
        normText: slice.normText,
        rank: opts.rank,
        maxRank: opts.maxRank,
      },
      clauseIndex,
    );
    if (named) {
      applyNamedFragment(draft, named.fragment);
    } else {
      extractTrigger(draft, source);
      extractConditions(draft, source);
      extractDurationAndCaps(draft);
      extractActions(draft, source);
      extractChance(draft);
      const hasExecutable = draft.actions.some((a) => a.type !== 'doNothing');
      if (!hasExecutable) {
        const utility = classifyUtilityClause(slice.text);
        if (utility) {
          draft.unmodeledReason = utility.reason;
          draft.utility = utility.utility;
          for (const tag of utility.tags) addDraftTag(draft, tag);
          draft.tier = 'unmodeled';
        } else if (runTagFallback(draft, source)) {
          draft.tier = 'approx';
        } else {
          // Fallback produced no usable primitive: keep the clause honestly unmodeled with doNothing only.
          draft.actions = [];
          draft.actionRanges = [];
          // Truly unmapped: classify reason from wording; keep original text.
          const lower = slice.text.toLowerCase();
          if (/\btransform(?:s|ed|ing)?\b|\bbecomes? an? (?:copy|avatar|creature)\b|\bchanged? into\b/.test(lower)) {
            draft.unmodeledReason = 'transformation/copy semantics not representable safely';
          } else if (/\bcopy\b|\bsteal\b|\bswap\b/.test(lower) && /\btrait|spell|class|race|gem|card|relic\b/.test(lower)) {
            draft.unmodeledReason = 'copy/steal/transform semantic outside current IR primitives';
          } else if (/\b(?:notoriety|glory|experience|resources?|gold|favor|card drops?|spawn|crafting|merchant|shop)\b/.test(lower)) {
            draft.unmodeledReason = 'non-combat utility';
            draft.utility = 'non_combat';
          } else {
            draft.unmodeledReason = 'unparsed effect text';
          }
          draft.utility = draft.utility ?? (/transform|copy/.test(lower) ? 'unsupported' : 'other');
          draft.tier = 'unmodeled';
        }
      } else {
        const residual = computeResidualText(draft);
        if (residualIsSignificant(residual)) {
          draft.residual = true;
          addAssumption(draft, 'parser.partial_text');
          draft.meta.residualText = residual;
          draft.notes.push(`unresolved wording: ${residual}`);
          draft.tier = 'approx';
        } else if (draft.assumptions.size > 0) {
          draft.tier = 'approx';
        } else {
          draft.tier = 'exact';
        }
      }
    }
    if (named) {
      const residual = computeResidualText(draft);
      // Named fragments are authoritative; record leftover wording only if it is substantive.
      if (residual && residualIsSignificant(residual) && !named.fragment.note) {
        draft.meta.residualText = residual;
      }
    }
    drafts.push(draft);
    clauseIndex += 1;
  }
  return { drafts, meta, restrictions };
}

// ---------------------------------------------------------------------------
// Tag enrichment
// ---------------------------------------------------------------------------

const VERB_TO_MECHANIC: Record<string, string> = {
  deal_damage: 'damage',
  apply_status: 'status',
  stat_change: 'stats',
  damage_modifier: 'damage-modifier',
  cast: 'cast',
  heal: 'healing',
  spell_modifier: 'spell-modifier',
  attack: 'attack',
  grant_ability: 'grant',
  status_modifier: 'status-modifier',
  activation_modifier: 'activation-modifier',
  copy: 'copy',
  dodge_modifier: 'dodge',
  resurrect: 'resurrection',
  timeline_move: 'timeline',
  prevent_status: 'immunity',
  prevent_action: 'control',
  kill: 'kill',
  summon_minion: 'minion',
  crit_chance_modifier: 'crit',
  transform: 'transform',
  trait_modifier: 'trait-modifier',
  minion_modifier: 'minion',
  limit_modifier: 'limit',
  equipment_modifier: 'equipment',
  redirect_target: 'redirect',
  remove_status: 'cleanse',
  defend: 'defend',
  stat_rule: 'stat-rule',
  charge_modifier: 'charges',
  gain_charges: 'charges',
  detonate: 'detonate',
  provoke: 'provoke',
  healing_modifier: 'healing-modifier',
  extra_turn: 'turn',
  steal_status: 'steal',
  resource_gain: 'resource',
};

const RULE_TO_TAG: Record<string, string[]> = {
  dodgeChance: ['dodge'],
  dodgeChanceIndependent: ['dodge'],
  critChance: ['crit'],
  critChanceIndependent: ['crit'],
  critChanceMin: ['crit'],
  critChanceMax: ['crit'],
  critDamage: ['crit'],
  damageDealt: ['damage-modifier'],
  damageTaken: ['damage-modifier'],
  attackDamage: ['damage-modifier', 'attack'],
  spellDamage: ['damage-modifier', 'spell'],
  indirectDamage: ['damage-modifier', 'indirect'],
  spellPotency: ['spell'],
  spellIgnoreDefense: ['spell', 'defense'],
  healingDone: ['healing'],
  healingReceived: ['healing'],
  healingEffectiveness: ['healing'],
  statGain: ['stats'],
  statLoss: ['stats'],
  statGainLimit: ['stats'],
  statusDuration: ['status'],
  statusPotency: ['status'],
  statusChance: ['status'],
  statusImmunity: ['immunity', 'status'],
  actionChance: ['trigger'],
  extraActionChance: ['trigger'],
  extraAttackChance: ['attack'],
  extraCastChance: ['cast'],
  speed: ['speed'],
  targeting: ['targeting'],
  damageReductionCap: ['defense'],
  minionEffectiveness: ['minion'],
  minionStacks: ['minion'],
  resourceGain: ['charges'],
  resurrectionLimit: ['resurrection'],
  extraTraitLimit: ['trait'],
  actionLimit: ['limit'],
};

function actionTags(action: EffectAction): string[] {
  const tags: string[] = [];
  switch (action.type) {
    case 'applyStatus':
      tags.push('status', action.status);
      break;
    case 'applyRandomStatus':
      tags.push('status', 'random');
      break;
    case 'removeStatus':
      tags.push('status', 'remove', action.mode);
      break;
    case 'dealDamage':
      tags.push('damage', action.damageKind);
      if (action.statusSource) tags.push(action.statusSource);
      if (action.additional) tags.push('additional-damage');
      break;
    case 'heal':
      tags.push('healing');
      break;
    case 'modifyStats':
      tags.push('stats', action.operation);
      break;
    case 'grantBarrier':
      tags.push('barrier', 'status');
      break;
    case 'gainShield':
    case 'negate':
    case 'avoidDamage':
    case 'preventDamage':
      tags.push('defense', 'avoidance');
      break;
    case 'resurrect':
      tags.push('resurrection');
      break;
    case 'kill':
      tags.push('kill');
      break;
    case 'summonMinion':
    case 'addMinionStack':
    case 'removeMinion':
      tags.push('minion');
      break;
    case 'extraAttack':
    case 'attack':
      tags.push('attack');
      break;
    case 'extraCast':
    case 'castSpell':
      tags.push('spell', 'cast');
      break;
    case 'extraTurn':
      tags.push('turn');
      break;
    case 'defend':
      tags.push('defend');
      break;
    case 'provoke':
      tags.push('provoke');
      break;
    case 'moveTimeline':
      tags.push('timeline');
      break;
    case 'modifyCharges':
      tags.push('charges', 'spell');
      break;
    case 'grantTrait':
      tags.push('trait', 'grant');
      break;
    case 'grantAbility':
      tags.push('grant', action.ability);
      break;
    case 'copyBuff':
      tags.push('status', action.mode, 'copy');
      break;
    case 'redirectTarget':
      tags.push('redirect');
      break;
    case 'reflectDamage':
      tags.push('reflect', 'damage');
      break;
    case 'modifyRule':
      for (const t of RULE_TO_TAG[action.rule] ?? []) tags.push(t);
      if (action.status) tags.push(action.status);
      if (action.klass) tags.push(action.klass.toLowerCase());
      break;
    case 'modifyDodge':
      tags.push('dodge');
      break;
    case 'modifyCrit':
      tags.push('crit');
      break;
    case 'doNothing':
      tags.push('utility');
      break;
    default:
      break;
  }
  return tags;
}

function conditionTags(condition: EffectCondition): string[] {
  const tags: string[] = [];
  switch (condition.type) {
    case 'hasStatus':
    case 'lacksStatus':
    case 'targetHasStatus':
      tags.push('status', condition.status);
      break;
    case 'targetBurning':
      tags.push('status', 'burning');
      break;
    case 'targetBleeding':
      tags.push('status', 'bleeding');
      break;
    case 'targetPoisoned':
      tags.push('status', 'poisoned');
      break;
    case 'targetWeak':
      tags.push('status', 'weak');
      break;
    case 'targetVulnerable':
      tags.push('status', 'vulnerable');
      break;
    case 'targetBerserk':
      tags.push('status', 'berserk');
      break;
    case 'targetCursed':
      tags.push('status', 'cursed');
      break;
    case 'targetBlinded':
      tags.push('status', 'blind');
      break;
    case 'targetSilenced':
      tags.push('status', 'silenced');
      break;
    case 'targetFrozen':
      tags.push('status', 'frozen');
      break;
    case 'targetSleeping':
      tags.push('status', 'sleeping');
      break;
    case 'targetSnared':
      tags.push('status', 'snared');
      break;
    case 'targetConfused':
      tags.push('status', 'confused');
      break;
    case 'targetFeared':
      tags.push('status', 'feared');
      break;
    case 'statusCount':
      tags.push('status', 'count');
      break;
    case 'allRace':
    case 'isRace':
      tags.push('race');
      break;
    case 'allClass':
    case 'isClass':
      tags.push('class');
      break;
    case 'teamComposition':
      tags.push('team');
      break;
    case 'isDefending':
      tags.push('defend');
      break;
    case 'isProvoking':
      tags.push('provoke');
      break;
    case 'oncePerBattle':
    case 'oncePerTurn':
      tags.push('limit');
      break;
    case 'perStack':
      tags.push('scaling');
      break;
    default:
      break;
  }
  if (condition.type === 'outcome') tags.push('outcome', condition.outcome);
  if (condition.type === 'stackCount') tags.push('stack');
  if (condition.type === 'hasTrait') tags.push('trait');
  if (condition.type === 'hasSpell') tags.push('spell');
  if (condition.type === 'hasMinion') tags.push('minion');
  if (condition.type === 'timelinePosition') tags.push('timeline');
  if (condition.type === 'damageThreshold') tags.push('damage');
  if (condition.type === 'resourceThreshold') tags.push('resource');
  if (condition.type === 'count') tags.push('count');
  return tags;
}

function enrichClause(draft: ClauseDraft, clause: ReturnType<typeof finalizeClause>): void {
  const tags = new Set<string>(clause.tags);
  for (const tag of draft.tags) tags.add(tag);
  if (clause.trigger && clause.trigger !== 'passive') tags.add(clause.trigger);
  for (const cond of clause.conditions) {
    for (const t of conditionTags(cond)) tags.add(t);
    if ('status' in cond && typeof cond.status === 'string') tags.add(cond.status);
  }
  for (const action of clause.actions) {
    for (const t of actionTags(action)) tags.add(t);
    if (action.type === 'applyStatus') tags.add(action.status);
    if (action.type === 'copyBuff' && action.statuses) for (const st of action.statuses) tags.add(st);
    if (action.type === 'removeStatus' && action.statuses) for (const st of action.statuses) tags.add(st);
    if (action.type === 'dealDamage' && action.statusSource) tags.add(action.statusSource);
  }
  // Every status mentioned in the original clause text is always tagged (no silent status drops).
  const mentionedStatuses = extractStatuses(clause.text);
  if (mentionedStatuses.length > 0) tags.add('status');
  for (const st of mentionedStatuses) tags.add(st);
  clause.tags = [...tags];
}

function sourceTagsFromMetadata(source: EffectSourceInfo): string[] {
  const tags = new Set<string>();
  const implicitTags = (source.meta?.tags as string[] | undefined) ?? [];
  for (const t of implicitTags) tags.add(t);
  for (const verb of source.dataTags?.verbs ?? []) {
    const mapped = VERB_TO_MECHANIC[verb];
    if (mapped) tags.add(mapped);
  }
  for (const si of source.dataTags?.statusInteractions ?? []) {
    const [name, action] = si.split('|');
    const id = normalizeStatusId(name);
    if (id) {
      tags.add(id);
      tags.add('status');
      if (action === 'inflicts' || action === 'grants') tags.add('apply-status');
      if (action === 'removes') tags.add('remove-status');
      if (action === 'prevents') tags.add('immunity');
      if (action === 'modifies') tags.add('status-modifier');
      if (action === 'interacts') tags.add('status-interaction');
      if (action === 'detonates') tags.add('detonate');
    }
  }
  for (const t of source.dataTags?.triggers ?? []) {
    const mapped = t === 'passive' || t === 'non_combat' || t === 'other' ? null : t.replace(/_/g, '-');
    if (mapped) tags.add(mapped);
  }
  for (const c of source.dataTags?.conditions ?? []) {
    if (/once_per_battle/i.test(c)) tags.add('once-per-battle');
    if (/chance|per_rank/i.test(c)) tags.add('chance');
  }
  for (const m of source.dataTags?.markers ?? []) {
    if (/chance/i.test(m)) tags.add('chance');
    if (/perRank/i.test(m)) tags.add('per-rank');
    if (/noStack/i.test(m)) tags.add('no-stack');
  }
  for (const st of extractStatuses(source.rawText)) tags.add(st);
  return [...tags];
}

function enrichIR(ir: EffectIR, source: EffectSourceInfo): EffectIR {
  const tags = new Set<string>(ir.tags);
  for (const t of sourceTagsFromMetadata(source)) tags.add(t);
  for (const clause of ir.clauses) for (const t of clause.tags) tags.add(t);
  ir.tags = [...tags];
  return ir;
}

function sourceKnownFamilies(source: EffectSourceInfo): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!out.some((x) => x.toLowerCase() === trimmed.toLowerCase())) out.push(trimmed);
  };
  const family = source.meta && typeof source.meta.family === 'string' ? source.meta.family : undefined;
  push(family);
  for (const f of source.dataTags?.families ?? []) push(f);
  return out;
}

function canonicalRaceName(value: string, families: string[]): string {
  const raw = value.trim();
  if (!raw || families.length === 0) return value;
  const norm = (s: string): string => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  const simplify = (s: string): string => s.replace(/\s+(?:race|creatures?|party|members?|allies)$/i, '').trim();
  const rawNorm = norm(raw);
  const candidates = new Set<string>([rawNorm, simplify(rawNorm)]);
  for (const family of families) {
    const fl = norm(family);
    if (!fl) continue;
    const forms = new Set<string>([fl, `${fl}s`, `${fl}es`]);
    if (fl.endsWith('y')) forms.add(`${fl.slice(0, -1)}ies`);
    if (fl.endsWith('f')) forms.add(`${fl.slice(0, -1)}ves`);
    if (fl.endsWith('fe')) forms.add(`${fl.slice(0, -3)}ves`);
    if ([...candidates].some((c) => forms.has(c))) return family.trim();
  }
  return value;
}

function normalizeConditionRaceNames(conditions: EffectCondition[], families: string[]): void {
  for (const condition of conditions) {
    if (condition.type === 'allRace' || condition.type === 'isRace') {
      condition.race = canonicalRaceName(condition.race, families);
    } else if (condition.type === 'teamComposition') {
      if (condition.race) condition.race = canonicalRaceName(condition.race, families);
      if (condition.family) condition.family = canonicalRaceName(condition.family, families);
    } else if (condition.type === 'custom' && condition.params && Array.isArray(condition.params.anyOf)) {
      normalizeConditionRaceNames(condition.params.anyOf as EffectCondition[], families);
    }
  }
}

/** Build an IR from a raw text using the full parser pipeline. */
export function parseEffectIR(source: EffectSourceInfo, opts: ParseTextOptions = {}): EffectIR {
  const { drafts, meta, restrictions } = parseTextToDrafts(source, opts);
  const baseIndex = opts.clauseIndexStart ?? 0;
  const clauses = drafts.map((draft, i) => {
    // Apply trailing restriction sentences to the preceding clause.
    const clause = finalizeClause(source, draft, baseIndex + i);
    enforceAssumptionContract(clause);
    return clause;
  });
  for (const r of restrictions) {
    if (r.index >= 0 && r.index < clauses.length) {
      const target = clauses[r.index]!;
      if (!target.conditions.some((c) => JSON.stringify(c) === JSON.stringify(r.condition))) {
        target.conditions.push(r.condition);
      }
    }
  }
  // Canonicalize parsed race names against the source's known family (e.g. plural
  // "Abominations" in condition text -> trait family "Abomination").
  const knownFamilies = sourceKnownFamilies(source);
  if (knownFamilies.length > 0) {
    for (const clause of clauses) normalizeConditionRaceNames(clause.conditions, knownFamilies);
  }
  // Enrich clause tags after restrictions are attached.
  for (let i = 0; i < clauses.length; i += 1) {
    const draft = drafts[i]!;
    const clause = clauses[i]!;
    enrichClause(draft, clause);
    clause.tags = [...new Set(clause.tags)];
  }
  // Build a nested meta without leaking source.meta.tags into clause meta.
  const mergedMeta: Record<string, unknown> = { ...irSourceMeta(source), ...meta };
  if (restrictions.length > 0) {
    mergedMeta.restrictions = restrictions.map((r) => r.condition);
  }
  const ir: EffectIR = {
    sourceKind: source.sourceKind,
    sourceId: source.sourceId,
    name: source.name,
    text: source.rawText,
    clauses,
    tags: [],
    meta: mergedMeta,
  };
  return enrichIR(ir, source);
}

/** Ensure approx clauses have valid assumption ids and exact clauses have none. */
function enforceAssumptionContract(clause: ReturnType<typeof finalizeClause>): void {
  if (clause.tier === 'approx' && clause.assumptionIds.length === 0) {
    clause.assumptionIds = ['parser.partial_text'];
  }
  if (clause.tier === 'exact' && clause.assumptionIds.length > 0) {
    clause.tier = 'approx';
  }
  if (clause.tier !== 'approx') {
    // leave assumptionIds as-is for unmodeled? contract only requires approx to have ids
  }
}

// ---------------------------------------------------------------------------
// Source-specific IR builders
// ---------------------------------------------------------------------------

export function traitSourceInfo(trait: Trait): EffectSourceInfo {
  return {
    sourceKind: 'trait',
    sourceId: trait.id,
    name: trait.name,
    rawText: trait.text ?? '',
    dataTags: trait.tags as Record<string, string[]>,
    meta: {
      traitName: trait.name,
      creature: trait.creature,
      family: trait.family,
      klass: trait.class,
      doesNotStack: trait.doesNotStack === true,
      tags: trait.doesNotStack ? ['no-stack'] : [],
    },
  };
}

const traitIrCache = new WeakMap<Trait, EffectIR>();

export function parseTraitIR(trait: Trait): EffectIR {
  const cached = traitIrCache.get(trait);
  if (cached) return cached;
  const ir = parseEffectIR(traitSourceInfo(trait));
  traitIrCache.set(trait, ir);
  return ir;
}

export function spellSourceInfo(spell: Spell): EffectSourceInfo {
  return {
    sourceKind: 'spell',
    sourceId: spell.id,
    name: spell.name,
    rawText: spell.text ?? '',
    dataTags: spell.tags as Record<string, string[]>,
    spellClass: spell.klass,
    charges: spell.charges ?? null,
    meta: {
      spellName: spell.name,
      klass: spell.klass,
      charges: spell.charges ?? null,
      isNew2_0: spell.isNew2_0 === true,
      tags: spell.klass ? [`class:${spell.klass.toLowerCase()}`] : [],
    },
  };
}

const spellIrCache = new WeakMap<Spell, EffectIR>();

export function parseSpellIR(spell: Spell): EffectIR {
  const cached = spellIrCache.get(spell);
  if (cached) return cached;
  const ir = parseEffectIR(spellSourceInfo(spell));
  // Record spell damage shape in metadata for engine/legacy compatibility.
  const damageActions = ir.clauses.flatMap((c) => c.actions.filter((a): a is Extract<EffectAction, { type: 'dealDamage' }> => a.type === 'dealDamage' && a.damageKind === 'spell'));
  if (damageActions.length > 0) {
    const first = damageActions[0]!;
    const tier = SPELL_TIERS.find((t) => Math.abs(t.potency - first.amount.value) < 0.001 && first.amount.scaling === 'stat');
    ir.meta = {
      ...(ir.meta ?? {}),
      spellDamage: {
        tier: tier?.key ?? 'small',
        targets: first.targetOverride?.kind === 'allEnemies' || first.targetOverride?.kind === 'allAllies' ? 'all' : 'single',
      },
    };
  }
  spellIrCache.set(spell, ir);
  return ir;
}

export function perkSourceInfo(perk: Perk, rank: number): EffectSourceInfo {
  return {
    sourceKind: 'perk',
    sourceId: perk.id,
    name: perk.name,
    rawText: perk.text ?? '',
    dataTags: perk.tags as Record<string, string[]>,
    rank,
    maxRank: Math.max(1, perk.ranks || 1),
    meta: {
      perkName: perk.name,
      specName: perk.specName,
      specId: perk.specId,
      ranks: perk.ranks,
      rank,
      tags: [`spec:${slugify(perk.specName || 'unknown')}`],
    },
  };
}

const perkIrCache = new WeakMap<Perk, Map<number, EffectIR>>();

export function parsePerkIR(perk: Perk, rank: number): EffectIR {
  const maxRank = Math.max(1, perk.ranks || 1);
  const effectiveRank = Math.max(1, Math.min(maxRank, Math.floor(rank || 1)));
  let byRank = perkIrCache.get(perk);
  if (!byRank) {
    byRank = new Map();
    perkIrCache.set(perk, byRank);
  }
  const cached = byRank.get(effectiveRank);
  if (cached) return cached;
  const ir = parseEffectIR(perkSourceInfo(perk, effectiveRank), { rank: effectiveRank, maxRank });
  ir.rank = effectiveRank;
  ir.meta = { ...(ir.meta ?? {}), maxRank };
  byRank.set(effectiveRank, ir);
  return ir;
}

export function relicRankSourceInfo(relic: Relic, rankEntry: RelicRank): EffectSourceInfo {
  return {
    sourceKind: 'relic-rank',
    sourceId: `${relic.id}:r${rankEntry.rank}`,
    name: `${relic.name} (Rank ${rankEntry.rank})`,
    rawText: rankEntry.text ?? '',
    meta: {
      relicId: relic.id,
      relicName: relic.name,
      title: relic.title,
      god: relic.god,
      statBonus: relic.statBonus,
      rank: rankEntry.rank,
      tags: ['relic'],
    },
  };
}

export function parseRelicRankLineIR(relic: Relic, rankEntry: RelicRank): EffectIR {
  const ir = parseEffectIR(relicRankSourceInfo(relic, rankEntry), {
    rank: rankEntry.rank,
    ruleSourceId: relic.id,
  });
  ir.rank = rankEntry.rank;
  return ir;
}

const relicIrCache = new WeakMap<Relic, Map<number, EffectIR>>();

export function parseRelicIR(relic: Relic, rank: number): EffectIR {
  let byRank = relicIrCache.get(relic);
  if (!byRank) {
    byRank = new Map();
    relicIrCache.set(relic, byRank);
  }
  const cached = byRank.get(rank);
  if (cached) return cached;
  const unlocked = (relic.ranks ?? []).filter((r) => r.rank <= rank && (r.text ?? '').trim()).sort((a, b) => a.rank - b.rank);
  const clauseList: EffectIR['clauses'] = [];
  let offset = 0;
  let clauseIndex = 0;
  const lineMeta: Array<{ rank: number; text: string }> = [];
  for (const entry of unlocked) {
    const lineText = entry.text;
    const lineIR = parseEffectIR(
      {
        sourceKind: 'relic-rank',
        sourceId: `${relic.id}:r${entry.rank}`,
        name: `${relic.name} (Rank ${entry.rank})`,
        rawText: lineText,
        meta: {
          relicId: relic.id,
          rank: entry.rank,
          tags: ['relic'],
        },
      },
      { rank: entry.rank, ruleSourceId: relic.id, spanOffset: offset, clauseIndexStart: clauseIndex },
    );
    for (const clause of lineIR.clauses) {
      clauseList.push(clause);
      clauseIndex += 1;
    }
    lineMeta.push({ rank: entry.rank, text: lineText });
    offset += lineText.length + 1;
  }
  const joined = unlocked.map((r) => r.text).join('\n');
  const stat = STAT_WORDS[(relic.statBonus || '').toLowerCase()];
  const ir: EffectIR = {
    sourceKind: 'relic-rank',
    sourceId: relic.id,
    name: relic.name,
    text: joined,
    rank,
    clauses: clauseList.map((c) => ({ ...c, id: c.id.replace(`${relic.id}:r`, `${relic.id}#line-r`).replace(/#line-r(\d+)#clause-/, '#line-r$1-clause-') })),
    tags: [],
    meta: {
      relicId: relic.id,
      title: relic.title,
      god: relic.god,
      statBonus: relic.statBonus,
      statKey: stat,
      statPctPerRank: 0.001,
      rank,
      unlockedLines: lineMeta,
    },
  };
  // Renumber clause ids deterministically per source/order for this IR.
  ir.clauses = ir.clauses.map((c, i) => ({ ...c, id: `${relic.id}#clause-${i}` }));
  const sourceInfo: EffectSourceInfo = {
    sourceKind: 'relic-rank',
    sourceId: relic.id,
    name: relic.name,
    rawText: joined,
    meta: { ...(ir.meta ?? {}), tags: ['relic'] },
  };
  const enriched = enrichIR(ir, sourceInfo);
  byRank.set(rank, enriched);
  return enriched;
}

export function parseCardTierIR(
  familyOrName: string,
  text: string,
  opts: { setId?: string; tier?: number; family?: string } = {},
): EffectIR {
  const family = opts.family ?? familyOrName;
  const tierSuffix = opts.tier != null ? `:t${opts.tier}` : '';
  const sourceId = `card-tier:${slugify(opts.setId ?? family)}${tierSuffix}`;
  const source: EffectSourceInfo = {
    sourceKind: 'card-tier',
    sourceId,
    name: opts.tier != null ? `${family} T${opts.tier}` : family,
    rawText: text,
    tier: opts.tier,
    meta: {
      family,
      tier: opts.tier,
      setId: opts.setId,
      tags: ['card'],
    },
  };
  const ir = parseEffectIR(source);
  if (opts.tier != null) ir.tier = opts.tier;
  return ir;
}

export function parseCardSetTierIR(cardSet: CardSet, tier: number): EffectIR {
  const tierDef = (cardSet.tiers ?? []).find((t) => t.tier === tier);
  return parseCardTierIR(cardSet.family, tierDef?.text ?? '', { setId: cardSet.id, tier, family: cardSet.family });
}

export function parseGenericEffectIR(name: string, text: string, opts: { sourceKind?: EffectSourceKind; sourceId?: string; tier?: number; meta?: Record<string, unknown> } = {}): EffectIR {
  const sourceKind = opts.sourceKind ?? 'card-tier';
  const sourceId = opts.sourceId ?? `${sourceKind}:${slugify(name)}`;
  const source: EffectSourceInfo = {
    sourceKind,
    sourceId,
    name,
    rawText: text,
    tier: opts.tier,
    meta: { ...(opts.meta ?? {}), tags: ['generic-text'] },
  };
  return parseEffectIR(source);
}

// ---------------------------------------------------------------------------
// Artifact modifiers (all 64) and gem properties (all 28)
// ---------------------------------------------------------------------------

function buildArtifactModIR(mod: ArtifactMod): EffectIR {
  const source: EffectSourceInfo = {
    sourceKind: 'artifact-mod',
    sourceId: mod.id,
    name: mod.name,
    rawText: mod.text ?? '',
    meta: {
      category: mod.category,
      key: mod.key,
      slotType: mod.slotType,
      materialName: mod.materialName,
      stats: mod.stats,
      tags: ['artifact', mod.category],
    },
  };
  const draft = createDraft({ normText: mod.text ?? '', rawText: mod.text ?? '', span: { start: 0, end: (mod.text ?? '').length } });
  draft.trigger = 'passive';

  const statNames = (mod.stats ?? []).map((s) => String(s).toLowerCase());
  const stats = statNames.map((s) => STAT_WORDS[s]).filter((s): s is 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' => !!s);

  if (mod.category === 'stat') {
    draft.tier = 'approx';
    addAssumption(draft, 'parser.unstated_magnitude');
    const action: EffectAction = {
      type: 'modifyStats',
      operation: 'add',
      stats: stats.length ? stats : ['attack'],
      amount: 0.1,
      mode: 'percent',
      permanence: 'battle',
      note: 'Artifact Stat Slot: +10% per matching stat (assumed magnitude)',
    };
    addAction(draft, action);
    addDraftTag(draft, 'artifact', 'stats', ...stats);
    draft.notes.push(`stat slot: +10% per matching stat (assumption); stats: ${stats.join(', ')}`);
  } else if (mod.category === 'trait') {
    draft.tier = 'exact';
    const action: EffectAction = { type: 'grantTrait', source: 'self', temporary: false, note: 'Creature gains an additional trait' };
    addAction(draft, action);
    draft.meta.additionalTrait = true;
    addDraftTag(draft, 'artifact', 'trait');
  } else if (mod.category === 'spell') {
    draft.tier = 'approx';
    addAssumption(draft, 'parser.partial_text');
    const triggers: Record<string, string> = {
      swords: 'after_attack',
      staffs: 'after_cast',
      helmets: 'after_provoke',
      shields: 'after_defend',
      boots: 'turn_start',
    };
    const action: EffectAction = {
      type: 'castSpell',
      automatic: true,
      note: 'Automatically casts the socketed Artifact Spell Slot spell on the trigger determined by the artifact type',
    };
    addAction(draft, action);
    draft.meta.artifactTriggers = { Swords: 'after_attack', Staffs: 'after_cast', Helmets: 'after_provoke', Shields: 'after_defend', Boots: 'turn_start' };
    draft.notes.push('Artifact Spell Slot cast timing varies by artifact type: Swords attack, Staffs cast, Helmets provoke, Shields defend, Boots turn start');
    for (const t of Object.values(triggers)) addDraftTag(draft, t);
    addDraftTag(draft, 'artifact', 'spell', 'cast', 'trigger');
  } else {
    // trick modifiers
    const name = mod.name;
    const text = mod.text ?? '';
    if (name === 'Attack Damage') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAction(draft, { type: 'modifyRule', rule: 'attackDamage', mode: 'percent', value: 0.2, scope: 'self', damageKind: 'attack', note: 'assumed +20% attack damage' });
      addDraftTag(draft, 'artifact', 'damage-modifier', 'attack');
    } else if (name === 'Spell Potency') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAction(draft, { type: 'modifyRule', rule: 'spellPotency', mode: 'percent', value: 0.2, scope: 'self', damageKind: 'spell', note: 'assumed +20% spell potency' });
      addDraftTag(draft, 'artifact', 'spell');
    } else if (name === 'Damage Reduction') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAction(draft, { type: 'modifyRule', rule: 'damageTaken', mode: 'percent', value: -0.15, scope: 'self', note: 'assumed -15% damage taken' });
      addDraftTag(draft, 'artifact', 'damage-modifier', 'defense');
    } else if (name === 'Dodge Chance') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAssumption(draft, 'dodge.stacking');
      addAction(draft, { type: 'modifyDodge', mode: 'flat', value: 0.1, scope: 'self', stacking: 'additive', note: 'assumed +10% dodge chance' });
      addDraftTag(draft, 'artifact', 'dodge');
    } else if (name === 'Critical Chance') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAssumption(draft, 'crit.damage_stacking');
      addAction(draft, { type: 'modifyCrit', stat: 'chance', mode: 'flat', value: 0.1, scope: 'self', stacking: 'additive', note: 'assumed +10% critical chance' });
      addDraftTag(draft, 'artifact', 'crit');
    } else if (/ Strength$/.test(name)) {
      const klass = name.replace(/ Strength$/, '');
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAction(draft, { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: 0.25, scope: 'self', klass, note: `assumed +25% damage to ${klass} creatures` });
      addAction(draft, { type: 'modifyRule', rule: 'damageTaken', mode: 'percent', value: -0.25, scope: 'self', klass, note: `assumed -25% damage from ${klass} creatures` });
      addDraftTag(draft, 'artifact', 'damage-modifier', klass.toLowerCase(), 'class');
    } else if (/ On Damage$/.test(name)) {
      const statusWord = name.replace(/ On Damage$/, '');
      const status = normalizeStatusId(statusWord);
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_chance');
      draft.trigger = 'after_damage_dealt';
      addDraftTag(draft, 'trigger', 'damage');
      if (status) {
        const buff = /^(savage|berserk|warded|shelled|invisible|mending|leeching|agile|immune|rebirth|taunting|protected|splashing|barrier|arcane|repelling|defensive|proficient)$/i.test(statusWord) || ['savage', 'berserk', 'warded', 'shelled', 'invisible', 'mending', 'leeching', 'agile', 'immune', 'rebirth', 'taunting', 'protected', 'splashing', 'barrier', 'arcane', 'repelling', 'defensive', 'proficient'].includes(status);
        const action: EffectAction = {
          type: 'applyStatus',
          status,
          chance: 0.25,
          turns: 'default',
          targetOverride: buff ? { kind: 'self' } : { kind: 'primaryTarget' },
        };
        addAction(draft, action);
        addDraftTag(draft, 'status', status);
        draft.notes.push(`assumed 25% chance to ${buff ? 'gain' : 'afflict'} ${status} when dealing damage with attacks or spells`);
      } else {
        draft.unmodeledReason = `unknown status on-damage modifier: ${statusWord}`;
        draft.tier = 'unmodeled';
      }
    } else if (name === 'Spell Gem Slots') {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.unstated_magnitude');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flat', value: 1, scope: 'self', limitCategory: 'spellGemSlots', note: 'assumed +1 Spell Gem slot' });
      addDraftTag(draft, 'artifact', 'spell', 'limit');
    } else {
      draft.tier = 'approx';
      addAssumption(draft, 'parser.partial_text');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: `artifact-trick:${mod.key}`, note: text });
      addDraftTag(draft, 'artifact', 'trick');
    }
  }
  const clause = finalizeClause(source, draft, 0);
  enforceAssumptionContract(clause);
  enrichClause(draft, clause);
  const ir: EffectIR = {
    sourceKind: 'artifact-mod',
    sourceId: mod.id,
    name: mod.name,
    text: mod.text ?? '',
    clauses: [clause],
    tags: [],
    meta: irSourceMeta(source),
  };
  return enrichIR(ir, source);
}

const artifactModCache = new Map<string, EffectIR>();

export function parseArtifactModIR(mod: ArtifactMod): EffectIR {
  const key = mod.id || mod.name;
  let ir = artifactModCache.get(key);
  if (!ir) {
    ir = buildArtifactModIR(mod);
    artifactModCache.set(key, ir);
  }
  return ir;
}

const GEM_PROP_CLASSES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;

/** Scale the printed per-tier gem property values by the socketed gem's tier. */
function scaleGemPropActionsForTier(actions: EffectAction[], tier: number): EffectAction[] {
  if (!(tier > 1)) return actions;
  return actions.map((action) => {
    switch (action.type) {
      case 'modifyRule':
        if (action.value == null || action.mode === 'set' || action.mode === 'flag') return action;
        return { ...action, value: action.value * tier };
      case 'attack':
      case 'castSpell':
      case 'extraCast':
      case 'defend':
      case 'provoke':
        if (action.chance == null || action.chance >= 1) return action;
        return { ...action, chance: Math.min(1, action.chance * tier) };
      case 'modifyCharges':
        return action.amount != null ? { ...action, amount: action.amount * tier } : action;
      default:
        return action;
    }
  });
}

function buildGemPropIR(prop: GemProp, tier = 1): EffectIR {
  const source: EffectSourceInfo = {
    sourceKind: 'gem-prop',
    sourceId: prop.id,
    name: prop.name,
    rawText: prop.text ?? '',
    meta: {
      key: prop.key,
      materialName: prop.materialName,
      god: prop.god,
      tags: ['gem'],
      gemTierScaling: true,
    },
  };
  const draft = createDraft({ normText: prop.text ?? '', rawText: prop.text ?? '', span: { start: 0, end: (prop.text ?? '').length } });
  const key = prop.key;
  const name = prop.name;
  draft.trigger = 'passive';
  const perTier = (amount: number): ScalingExpr => ({ per: 'custom', amount, formula: `printed property value scales with gem tier (base ${amount})` });

  const status = (): StatusId | null => {
    switch (key) {
      case 'SAVAGEONDAMAGE': return 'savage';
      case 'BERSERKONDAMAGE': return 'berserk';
      case 'WARDEDONDAMAGE': return 'warded';
      case 'SHELLEDONDAMAGE': return 'shelled';
      case 'INVISIBLEONDAMAGE': return 'invisible';
      case 'MENDINGONDAMAGE': return 'mending';
      case 'LEECHINGONDAMAGE': return 'leeching';
      case 'AGILEONDAMAGE': return 'agile';
      case 'IMMUNEONDAMAGE': return 'immune';
      case 'REBIRTHONDAMAGE': return 'rebirth';
      case 'TAUNTINGONDAMAGE': return 'taunting';
      case 'PROTECTEDONDAMAGE': return 'protected';
      case 'SPLASHINGONDAMAGE': return 'splashing';
      case 'BARRIERONDAMAGE': return 'barrier';
      case 'ARCANEONDAMAGE': return 'arcane';
      case 'REPELLINGONDAMAGE': return 'repelling';
      case 'DEFENSIVEONDAMAGE': return 'defensive';
      case 'PROFICIENTONDAMAGE': return 'proficient';
      default: return null;
    }
  };

  switch (key) {
    case 'INCREASEDDAMAGE': {
      draft.tier = 'exact';
      const pct = gemPropertyPctAtTier(tier);
      addAction(draft, { type: 'modifyRule', rule: 'damageDealt', mode: 'percent', value: pct, scope: 'self', note: `Damage Increased By ${Math.round(pct * 100)}% (35% base +5% per gem tier in 2.0)` });
      addDraftTag(draft, 'gem', 'damage-modifier');
      break;
    }
    case 'DEFENSEPENETRATION': {
      draft.tier = 'exact';
      addAction(draft, { type: 'modifyRule', rule: 'spellIgnoreDefense', mode: 'flat', value: 0.01, scope: 'self', note: '1% Defense Penetration' });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'defense', 'spell');
      break;
    }
    case 'INCREASEDHEALING': {
      draft.tier = 'exact';
      const pct = gemPropertyPctAtTier(tier);
      addAction(draft, { type: 'modifyRule', rule: 'healingDone', mode: 'percent', value: pct, scope: 'self', note: `Healing Increased By ${Math.round(pct * 100)}% (35% base +5% per gem tier in 2.0)` });
      addDraftTag(draft, 'gem', 'healing');
      break;
    }
    case 'DURATION': {
      draft.tier = 'exact';
      addAction(draft, { type: 'modifyRule', rule: 'statusDuration', mode: 'flat', value: 1, scope: 'self', note: 'Duration Increased By 1 turn' });
      draft.scaling = perTier(1);
      addDraftTag(draft, 'gem', 'status', 'duration');
      break;
    }
    case 'STATPOTENCY': {
      draft.tier = 'exact';
      const pct = gemPropertyPctAtTier(tier);
      addAction(draft, { type: 'modifyRule', rule: 'statGain', mode: 'percent', value: pct, scope: 'self', note: `Stat changes increased by ${Math.round(pct * 100)}% (35% base +5% per gem tier in 2.0)` });
      addAction(draft, { type: 'modifyRule', rule: 'statLoss', mode: 'percent', value: pct, scope: 'self', note: `Stat changes increased by ${Math.round(pct * 100)}% (35% base +5% per gem tier in 2.0)` });
      addDraftTag(draft, 'gem', 'stats');
      break;
    }
    case 'MORECHARGES': {
      draft.tier = 'exact';
      addAction(draft, { type: 'modifyCharges', mode: 'gain', amount: 1, allSpells: true, note: '1% More Charges (modeled as +1 base charge with tier scaling)' });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'charges');
      break;
    }
    case 'CASTSONEXTRAENEMY': {
      draft.tier = 'exact';
      addAction(draft, { type: 'modifyRule', rule: 'targeting', mode: 'flag', flag: true, scope: 'enemies', limitCategory: 'extra-target', note: 'single-target spell also hits one extra enemy' });
      addDraftTag(draft, 'gem', 'targeting');
      break;
    }
    case 'ATTACKAFTER': {
      draft.trigger = 'after_cast';
      draft.tier = 'approx';
      addAssumption(draft, 'parser.default_timing');
      addAction(draft, { type: 'attack', mode: 'normal', hits: 1, multiplier: 1, chance: 0.01, targetOverride: { kind: 'primaryTarget' } });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'attack', 'trigger', 'chance');
      break;
    }
    case 'CASTONATTACK':
    case 'CASTONDEFEND':
    case 'CASTONHEAL':
    case 'CASTONPROVOKE': {
      draft.trigger = key === 'CASTONATTACK' ? 'after_attack' : key === 'CASTONDEFEND' ? 'after_defend' : key === 'CASTONHEAL' ? 'after_heal' : 'after_provoke';
      draft.tier = 'exact';
      addAction(draft, { type: 'castSpell', automatic: true, chance: 0.01, note: 'casts this Spell Gem after its trigger' });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'spell', 'cast', 'trigger', 'chance');
      break;
    }
    case 'CASTSTWICE': {
      draft.trigger = 'after_cast';
      draft.tier = 'approx';
      draft.scaling = { per: 'custom', amount: 0.03, formula: '58% at tier 1, +3% per tier, capped at 100% (precomputed)' };
      addAssumption(draft, 'parser.default_timing');
      addAction(draft, { type: 'extraCast', count: 1, chance: gemCastTwiceChanceAtTier(tier), note: `${Math.round(gemCastTwiceChanceAtTier(tier) * 100)}% chance to cast twice (58% at tier 1, +3% per tier)` });
      addDraftTag(draft, 'gem', 'spell', 'cast', 'chance');
      break;
    }
    case 'DEFENDAFTER': {
      draft.trigger = 'after_cast';
      draft.tier = 'approx';
      addAssumption(draft, 'parser.default_timing');
      addAction(draft, { type: 'defend', chance: 0.01 });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'defend', 'chance');
      break;
    }
    case 'PROVOKEAFTER': {
      draft.trigger = 'after_cast';
      draft.tier = 'approx';
      addAssumption(draft, 'parser.default_timing');
      addAction(draft, { type: 'provoke', chance: 0.01 });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'provoke', 'chance');
      break;
    }
    case 'SWAPCHAOS':
    case 'SWAPDEATH':
    case 'SWAPLIFE':
    case 'SWAPNATURE':
    case 'SWAPSORCERY': {
      const klass = name.replace(/^Class Swap:\s*/i, '');
      draft.tier = 'exact';
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: `class-swap:${klass}`, note: `allows ${klass} spells (legality)` });
      addDraftTag(draft, 'gem', klass.toLowerCase(), 'class', 'legality');
      break;
    }
    case 'SHARED': {
      draft.tier = 'approx';
      addAssumption(draft, 'gem.generous');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: 'gem-generous', note: 'Generous: other party creatures gain Ethereal copies of this Spell Gem with 1 charge' });
      addDraftTag(draft, 'gem', 'generous', 'ethereal');
      break;
    }
    case 'MAGNETIC': {
      draft.tier = 'approx';
      addAssumption(draft, 'gem.magnetic');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: 'gem-magnetic', note: 'Magnetic: +15% spell potency per copy of this spell gem across the party (including Ethereal copies)' });
      addDraftTag(draft, 'gem', 'magnetic', 'potency');
      break;
    }
    case 'SINGULAR': {
      draft.tier = 'approx';
      addAssumption(draft, 'gem.singular');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: 'gem-singular', note: 'Singular: +50% spell potency per empty Spell Gem slot (code value)' });
      addDraftTag(draft, 'gem', 'singular', 'potency');
      break;
    }
    case 'CASCADING': {
      draft.tier = 'approx';
      addAssumption(draft, 'gem.cascading');
      addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: 'gem-cascading', note: 'Cascading: +5% spell potency per missing charge (code value)' });
      addDraftTag(draft, 'gem', 'cascading', 'potency');
      break;
    }
    case 'POTENCYATTACK':
    case 'POTENCYHEALTH':
    case 'POTENCYDEFENSE':
    case 'POTENCYSPEED': {
      const stat: 'attack' | 'health' | 'defense' | 'speed' =
        key === 'POTENCYATTACK' ? 'attack' : key === 'POTENCYHEALTH' ? 'health' : key === 'POTENCYDEFENSE' ? 'defense' : 'speed';
      draft.tier = 'approx';
      addAssumption(draft, 'parser.partial_text');
      addAction(draft, {
        type: 'modifyRule',
        rule: 'spellPotency',
        mode: 'percent',
        value: 0.01,
        scope: 'self',
        stat,
        limitCategory: `potency-based-on-${stat}`,
        note: `1% of spell potency based on ${stat}`,
      });
      draft.scaling = perTier(0.01);
      addDraftTag(draft, 'gem', 'spell', 'stats', stat);
      break;
    }
    default: {
      const st = status();
      if (st) {
        draft.trigger = 'after_damage_dealt';
        draft.tier = 'approx';
        addAssumption(draft, 'parser.unstated_chance');
        addAction(draft, { type: 'applyStatus', status: st, chance: 0.25, turns: 'default', targetOverride: { kind: 'self' } });
        addDraftTag(draft, 'gem', 'status', st, 'trigger', 'chance');
        break;
      }
      // Other on-damage debuff properties (e.g. CURSEDONDAMAGE, BURNINGONDAMAGE ...)
      const debuffName = name.replace(/\s+On\s+Damage$/i, '').replace(/^Sleep$/i, 'Sleeping');
      const debuff = normalizeStatusId(debuffName);
      if (debuff) {
        draft.trigger = 'after_damage_dealt';
        draft.tier = 'approx';
        addAssumption(draft, 'parser.unstated_chance');
        addAction(draft, { type: 'applyStatus', status: debuff, chance: 0.25, turns: 'default', targetOverride: { kind: 'primaryTarget' } });
        addDraftTag(draft, 'gem', 'status', debuff, 'trigger', 'chance');
      } else {
        draft.tier = 'approx';
        addAssumption(draft, 'parser.partial_text');
        addAction(draft, { type: 'modifyRule', rule: 'other', mode: 'flag', flag: true, scope: 'self', limitCategory: `gem-prop:${prop.key}`, note: prop.text || prop.name });
        addDraftTag(draft, 'gem', 'trick');
      }
      break;
    }
  }
  if (GEM_PROP_CLASSES.some((c) => name.includes(c))) addDraftTag(draft, 'class');
  if (typeof draft.scaling?.amount === 'number' && /gem tier/i.test(draft.scaling.formula ?? '')) {
    draft.actions = scaleGemPropActionsForTier(draft.actions, Math.max(1, Math.min(15, Math.round(tier || 1))));
  }
  const clause = finalizeClause(source, draft, 0);
  enforceAssumptionContract(clause);
  enrichClause(draft, clause);
  const ir: EffectIR = {
    sourceKind: 'gem-prop',
    sourceId: prop.id,
    name: prop.name,
    text: prop.text ?? '',
    clauses: [clause],
    tags: [],
    meta: irSourceMeta(source),
  };
  return enrichIR(ir, source);
}

const gemPropCache = new Map<string, EffectIR>();

export function parseGemPropIR(prop: GemProp, tier = 1): EffectIR {
  const normalizedTier = Math.max(1, Math.min(15, Math.round(Number.isFinite(tier) ? tier : 1)));
  const key = `${prop.id || prop.name}|${normalizedTier}`;
  let ir = gemPropCache.get(key);
  if (!ir) {
    ir = buildGemPropIR(prop, normalizedTier);
    gemPropCache.set(key, ir);
  }
  return ir;
}

// ---------------------------------------------------------------------------
// Summary helper re-exports used by effects.ts / tests
// ---------------------------------------------------------------------------

export function coverageFromIR(ir: EffectIR): EffectCoverage {
  return summarizeEffectIR(ir);
}
